import { canonicalSymbol, CONFIG } from "../config.js";
import { codeMatches, type Proposal, type ProposalStore } from "./store.js";

/**
 * The order gate. Every rule lives here as code, so no amount of persuasive
 * wording in a chat can get past it, and the rules are re-checked at placement
 * time rather than trusted from the proposal.
 */

export type GateRefusal = { ok: false; reason: string; details?: Record<string, unknown> };
export type GateAccept<T> = { ok: true; value: T };
export type GateResult<T> = GateAccept<T> | GateRefusal;

const refuse = (reason: string, details?: Record<string, unknown>): GateRefusal => ({ ok: false, reason, details });

export type ProposalRequest = {
  symbol: string;
  side: string;
  qty: number;
  limitPrice: number;
  orderType?: string;
};

export type PortfolioState = {
  openPositions: number;
  ordersPlacedToday: number;
};

export type CheckedOrder = {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  limitPrice: number;
  notional: number;
};

/**
 * Validates an order against every hard cap. Used both when a proposal is
 * created and again immediately before the order is sent to Alpaca.
 */
export function checkOrder(request: ProposalRequest, state: PortfolioState): GateResult<CheckedOrder> {
  const symbol = canonicalSymbol(request.symbol);
  if (!symbol) {
    return refuse(`${request.symbol} is not in the fund universe.`, {
      fix: "Add it to server/src/config.ts, commit, and rebuild the server. It cannot be added at runtime.",
    });
  }

  const side = request.side?.toLowerCase();
  if (side !== "buy" && side !== "sell") {
    return refuse(`Unknown side "${request.side}". Use buy or sell.`);
  }

  if (!CONFIG.allowShort && side === "sell" && state.openPositions === 0) {
    return refuse("Selling with no open position would be a short, and shorting is not allowed.", {
      allowShort: CONFIG.allowShort,
    });
  }

  const orderType = (request.orderType ?? "limit").toLowerCase();
  if (!CONFIG.orderTypes.includes(orderType)) {
    return refuse(`Order type "${orderType}" is not allowed. Only ${CONFIG.orderTypes.join(", ")} orders are permitted.`, {
      why: "A market order gives away the price. The limit price is the risk control.",
    });
  }

  if (!Number.isFinite(request.qty) || request.qty <= 0 || !Number.isInteger(request.qty)) {
    return refuse(`Quantity must be a whole number of shares above zero; got ${request.qty}.`);
  }

  if (!Number.isFinite(request.limitPrice) || request.limitPrice <= 0) {
    return refuse(`Limit price must be above zero; got ${request.limitPrice}.`);
  }

  const notional = Number((request.qty * request.limitPrice).toFixed(2));
  if (notional > CONFIG.maxOrderUsd) {
    return refuse(`Order size ${notional} USD is above the per-order cap of ${CONFIG.maxOrderUsd} USD.`, {
      maxSharesAtThisPrice: Math.floor(CONFIG.maxOrderUsd / request.limitPrice),
    });
  }

  if (side === "buy" && state.openPositions >= CONFIG.maxOpenPositions) {
    return refuse(`Already holding ${state.openPositions} positions, and the cap is ${CONFIG.maxOpenPositions}.`, {
      fix: "Close a position before opening another.",
    });
  }

  if (state.ordersPlacedToday >= CONFIG.maxOrdersPerDay) {
    return refuse(`${state.ordersPlacedToday} orders have been placed today, and the cap is ${CONFIG.maxOrdersPerDay}.`, {
      why: "The daily cap exists to stop a bad day from turning into a worse one.",
    });
  }

  return { ok: true, value: { symbol, side, qty: request.qty, limitPrice: request.limitPrice, notional } };
}

/**
 * Validates a confirmation code against a stored proposal. Only the person who
 * received the code on Telegram can get past this.
 */
export function checkApproval(
  store: ProposalStore,
  proposalId: string,
  code: string,
  now = new Date(),
): GateResult<Proposal> {
  const proposal = store.get(proposalId);
  if (!proposal) {
    return refuse(`No proposal with id ${proposalId}.`, { fix: "Call propose_order first." });
  }

  if (proposal.status === "placed") {
    return refuse("That proposal was already placed. A confirmation code works once.", {
      orderId: proposal.orderId,
      placedAt: proposal.placedAt,
    });
  }

  if (proposal.status === "locked") {
    return refuse("That proposal is locked after too many wrong codes. Start again with propose_order.");
  }

  if (new Date(proposal.expiresAt) <= now) {
    return refuse(`That proposal expired at ${proposal.expiresAt}.`, {
      why: `Proposals last ${CONFIG.proposalTtlMinutes} minutes, because the price moves.`,
      fix: "Call propose_order again at a current price.",
    });
  }

  if (!/^\d{6}$/.test(code.trim())) {
    return refuse("The confirmation code is the 6-digit number sent to the PM's Telegram.");
  }

  if (!codeMatches(code.trim(), proposal)) {
    const updated = store.recordFailedAttempt(proposalId, CONFIG.maxCodeAttempts);
    const left = Math.max(0, CONFIG.maxCodeAttempts - (updated?.attempts ?? 0));
    return refuse("Wrong confirmation code.", {
      attemptsLeft: left,
      note: left === 0 ? "The proposal is now locked." : "Ask the PM to read the code from Telegram again.",
    });
  }

  return { ok: true, value: proposal };
}
