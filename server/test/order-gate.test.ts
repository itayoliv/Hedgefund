import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONFIG } from "../src/config.js";
import { checkApproval, checkOrder } from "../src/lib/ordergate.js";
import { ProposalStore, codeMatches } from "../src/lib/store.js";

/**
 * These tests are the safety net around real money behaviour. Every case here
 * is an order that must NOT reach the broker.
 */

const clearState = { openPositions: 0, ordersPlacedToday: 0 };
const validOrder = { symbol: "NVDA", side: "buy", qty: 2, limitPrice: 100, orderType: "limit" };

function freshStore(): ProposalStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hedgefund-test-"));
  return new ProposalStore(path.join(dir, "proposals.json"));
}

describe("checkOrder caps", () => {
  test("accepts an order inside every limit", () => {
    const result = checkOrder(validOrder, clearState);
    assert.equal(result.ok, true);
    assert.deepEqual(result.ok && result.value, { symbol: "NVDA", side: "buy", qty: 2, limitPrice: 100, notional: 200 });
  });

  test("refuses a symbol outside the universe", () => {
    const result = checkOrder({ ...validOrder, symbol: "GME" }, clearState);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /not in the fund universe/);
  });

  test("refuses an order above the per-order dollar cap", () => {
    const qty = Math.ceil(CONFIG.maxOrderUsd / 100) + 1;
    const result = checkOrder({ ...validOrder, qty }, clearState);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /above the per-order cap/);
  });

  test("refuses a buy when the position cap is already reached", () => {
    const result = checkOrder(validOrder, { ...clearState, openPositions: CONFIG.maxOpenPositions });
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /cap is \d+/);
  });

  test("refuses once the daily order cap is used up", () => {
    const result = checkOrder(validOrder, { ...clearState, ordersPlacedToday: CONFIG.maxOrdersPerDay });
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /orders have been placed today/);
  });

  test("refuses a short sale", () => {
    const result = checkOrder({ ...validOrder, side: "sell" }, clearState);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /shorting is not allowed/);
  });

  test("refuses a market order", () => {
    const result = checkOrder({ ...validOrder, orderType: "market" }, clearState);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /not allowed/);
  });

  test("refuses fractional and non-positive quantities", () => {
    assert.equal(checkOrder({ ...validOrder, qty: 1.5 }, clearState).ok, false);
    assert.equal(checkOrder({ ...validOrder, qty: 0 }, clearState).ok, false);
    assert.equal(checkOrder({ ...validOrder, limitPrice: 0 }, clearState).ok, false);
  });

  test("the paper endpoint is the only configured endpoint", () => {
    assert.match(CONFIG.alpacaBaseUrl, /paper-api\.alpaca\.markets/);
    assert.doesNotMatch(CONFIG.alpacaBaseUrl, /^https:\/\/api\.alpaca\.markets/);
  });
});

describe("checkApproval", () => {
  const newProposal = (store: ProposalStore, ttlMinutes = CONFIG.proposalTtlMinutes) =>
    store.create({ symbol: "NVDA", side: "buy", qty: 2, limitPrice: 100, thesisNote: "test", ttlMinutes });

  test("accepts the right code once", () => {
    const store = freshStore();
    const { proposal, code } = newProposal(store);
    assert.equal(checkApproval(store, proposal.id, code).ok, true);
  });

  test("refuses an unknown proposal id", () => {
    const store = freshStore();
    const result = checkApproval(store, "prop_does_not_exist", "123456");
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /No proposal/);
  });

  test("refuses a wrong code and locks after the attempt limit", () => {
    const store = freshStore();
    const { proposal, code } = newProposal(store);
    const wrong = code === "000000" ? "999999" : "000000";

    for (let attempt = 1; attempt <= CONFIG.maxCodeAttempts; attempt++) {
      assert.equal(checkApproval(store, proposal.id, wrong).ok, false);
    }

    // Even the correct code must fail once the proposal is locked.
    const afterLock = checkApproval(store, proposal.id, code);
    assert.equal(afterLock.ok, false);
    assert.match(afterLock.ok === false ? afterLock.reason : "", /locked/);
  });

  test("refuses an expired proposal", () => {
    const store = freshStore();
    const { proposal, code } = newProposal(store, 30);
    const later = new Date(Date.now() + 31 * 60_000);
    const result = checkApproval(store, proposal.id, code, later);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /expired/);
  });

  test("refuses to reuse a proposal that was already placed", () => {
    const store = freshStore();
    const { proposal, code } = newProposal(store);
    store.markPlaced(proposal.id, "order_123");
    const result = checkApproval(store, proposal.id, code);
    assert.equal(result.ok, false);
    assert.match(result.ok === false ? result.reason : "", /already placed/);
  });

  test("refuses a malformed code without burning an attempt", () => {
    const store = freshStore();
    const { proposal } = newProposal(store);
    assert.equal(checkApproval(store, proposal.id, "abc").ok, false);
    assert.equal(store.get(proposal.id)?.attempts, 0);
  });
});

describe("proposal storage", () => {
  test("stores only a salted hash, never the code", () => {
    const store = freshStore();
    const { proposal, code } = store.create({
      symbol: "NVDA",
      side: "buy",
      qty: 1,
      limitPrice: 100,
      thesisNote: "test",
      ttlMinutes: 30,
    });

    const raw = JSON.stringify(store.get(proposal.id));
    assert.ok(!raw.includes(code), "the plaintext code must never be persisted");
    assert.ok(codeMatches(code, proposal));
    assert.ok(!codeMatches(code === "000000" ? "999999" : "000000", proposal));
  });

  test("counts only orders actually placed today", () => {
    const store = freshStore();
    const first = store.create({ symbol: "NVDA", side: "buy", qty: 1, limitPrice: 10, thesisNote: "t", ttlMinutes: 30 });
    store.create({ symbol: "AMD", side: "buy", qty: 1, limitPrice: 10, thesisNote: "t", ttlMinutes: 30 });
    assert.equal(store.countPlacedToday(), 0);
    store.markPlaced(first.proposal.id, "order_1");
    assert.equal(store.countPlacedToday(), 1);
  });
});
