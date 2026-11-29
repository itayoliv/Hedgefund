import { z } from "zod";
import { CONFIG } from "../config.js";
import { getPositions } from "../lib/alpaca.js";
import { sendToOwner } from "../lib/notify.js";
import { checkOrder } from "../lib/ordergate.js";
import { ProposalStore } from "../lib/store.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbol: z.string().describe("Ticker from the fund universe."),
  side: z.enum(["buy", "sell"]).describe("buy to open, sell to close. Shorting is refused."),
  qty: z.number().int().min(1).describe("Whole shares."),
  limitPrice: z.number().positive().describe("Limit price. Market orders are refused."),
  thesisNote: z
    .string()
    .min(20)
    .describe("One or two sentences on why, plus the path of the decision memo in the brain."),
};

const tool: ToolModule = {
  name: "propose_order",
  config: {
    title: "Propose an order for the PM to approve",
    description:
      "Checks an order against every hard cap, then sends a 6-digit confirmation code to the PM's Telegram and " +
      "returns a proposal id. The code is NOT returned to you and you cannot read it: only the PM can approve " +
      "the trade, by reading the code on their phone and giving it to you for place_order. " +
      `The proposal expires after ${CONFIG.proposalTtlMinutes} minutes.`,
    inputSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const store = new ProposalStore();

    const positions = await getPositions();
    const state = {
      openPositions: positions.length,
      ordersPlacedToday: store.countPlacedToday(),
    };

    const checked = checkOrder({ ...input, orderType: "limit" }, state);
    if (!checked.ok) return fail(checked.reason, checked.details);

    const { proposal, code } = store.create({
      symbol: checked.value.symbol,
      side: checked.value.side,
      qty: checked.value.qty,
      limitPrice: checked.value.limitPrice,
      thesisNote: input.thesisNote,
      ttlMinutes: CONFIG.proposalTtlMinutes,
    });

    const message = [
      "Hedge fund: order awaiting your approval",
      "",
      `${checked.value.side.toUpperCase()} ${checked.value.qty} ${checked.value.symbol} @ limit ${checked.value.limitPrice}`,
      `Size: ${checked.value.notional} USD (paper account)`,
      "",
      input.thesisNote,
      "",
      `Confirmation code: ${code}`,
      `Proposal: ${proposal.id}`,
      `Expires: ${new Date(proposal.expiresAt).toLocaleTimeString()}`,
      "",
      "Give the code to your Bot only if you want this trade. Ignore this message to let it expire.",
    ].join("\n");

    try {
      await sendToOwner(message);
    } catch (error) {
      return fail(
        "The proposal passed every check, but the confirmation code could not be delivered to the PM, so it " +
          "cannot be approved. Tell the PM to check TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID on the server.",
        { deliveryError: error instanceof Error ? error.message : String(error), proposalId: proposal.id },
      );
    }

    return ok({
      proposalId: proposal.id,
      symbol: checked.value.symbol,
      side: checked.value.side,
      qty: checked.value.qty,
      limitPrice: checked.value.limitPrice,
      notionalUsd: checked.value.notional,
      expiresAt: proposal.expiresAt,
      account: "Alpaca PAPER",
      whatHappensNext:
        "The PM has the confirmation code on Telegram. Show them this summary and ask whether to proceed. " +
        "If they give you the code, call place_order with this proposalId and that code. " +
        "Do not guess the code: three wrong attempts lock the proposal.",
    });
  }),
};

export default tool;
