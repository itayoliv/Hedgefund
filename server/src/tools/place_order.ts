import { z } from "zod";
import { CONFIG } from "../config.js";
import { getPositions, submitLimitOrder } from "../lib/alpaca.js";
import { NOTE_FOLDER, serializeFrontmatter, slugify, updateTickerHub, writeNote } from "../lib/brain.js";
import { checkApproval, checkOrder } from "../lib/ordergate.js";
import { ProposalStore } from "../lib/store.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  proposalId: z.string().describe("The id returned by propose_order."),
  code: z.string().describe("The 6-digit code the PM received on Telegram. Never invent or guess this."),
};

const tool: ToolModule = {
  name: "place_order",
  config: {
    title: "Place an approved order on the PAPER account",
    description:
      "Submits a previously proposed order to the Alpaca PAPER account. It requires the PM's confirmation code, " +
      "re-checks every hard cap, and refuses an expired, already-used, or locked proposal. A trade journal " +
      "entry is written to the brain automatically.",
    inputSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const store = new ProposalStore();

    const approval = checkApproval(store, input.proposalId, input.code);
    if (!approval.ok) return fail(approval.reason, approval.details);

    const proposal = approval.value;

    // The caps are checked again here: the account may have changed since the
    // proposal was created, and a stale check is not a check.
    const positions = await getPositions();
    const recheck = checkOrder(
      { symbol: proposal.symbol, side: proposal.side, qty: proposal.qty, limitPrice: proposal.limitPrice, orderType: "limit" },
      { openPositions: positions.length, ordersPlacedToday: store.countPlacedToday() },
    );
    if (!recheck.ok) {
      return fail(`The code was correct, but the order no longer passes the fund's limits: ${recheck.reason}`, recheck.details);
    }

    const order = await submitLimitOrder({
      symbol: proposal.symbol,
      qty: proposal.qty,
      side: proposal.side,
      limitPrice: proposal.limitPrice,
      timeInForce: "day",
      clientOrderId: proposal.id,
    });

    store.markPlaced(proposal.id, order.id);

    const date = new Date().toISOString().slice(0, 10);
    const journalPath = `${NOTE_FOLDER.journal}/${date}-${proposal.symbol}-${proposal.side}-${slugify(order.id.slice(0, 8))}.md`;
    const journal =
      serializeFrontmatter({
        ticker: proposal.symbol,
        type: "journal",
        date,
        verdict: proposal.side,
        reasons: [],
        sources: [`Alpaca paper order ${order.id} submitted ${order.submitted_at}`],
      }) +
      `\n# ${proposal.symbol}: ${proposal.side} ${proposal.qty} @ ${proposal.limitPrice}\n` +
      `\n## Entry\n\n` +
      `| | |\n|---|---|\n` +
      `| Date | ${date} |\n| Side | ${proposal.side} |\n| Shares | ${proposal.qty} |\n` +
      `| Limit price | ${proposal.limitPrice} |\n| Dollar size | ${proposal.notional} |\n` +
      `| Alpaca order | ${order.id} |\n| Status | ${order.status} |\n` +
      `\n## Why, at the time\n\n${proposal.thesisNote}\n` +
      `\n## Exit\n\nNot closed yet. When it closes, record the exit price, the profit or loss, and the holding ` +
      `period here with brain_outcome.\n` +
      `\n## Sources\n\n- Alpaca paper order ${order.id} submitted ${order.submitted_at}\n`;

    const written = writeNote(journalPath, journal);
    updateTickerHub(proposal.symbol, {
      relativePath: written,
      type: "journal",
      date,
      verdict: proposal.side,
      title: `${proposal.side} ${proposal.qty} @ ${proposal.limitPrice}`,
    });

    return ok({
      placed: true,
      account: "Alpaca PAPER",
      orderId: order.id,
      symbol: order.symbol,
      side: order.side,
      qty: Number(order.qty),
      limitPrice: proposal.limitPrice,
      notionalUsd: proposal.notional,
      status: order.status,
      submittedAt: order.submitted_at,
      journalNote: written,
      ordersLeftToday: Math.max(0, CONFIG.maxOrdersPerDay - store.countPlacedToday()),
      reminder:
        "A limit order is not a fill. Check portfolio for the fill, and close the journal entry with " +
        "brain_outcome when the position is exited.",
    });
  }),
};

export default tool;
