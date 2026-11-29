import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { Bar } from "../src/lib/alpaca.js";
import { runBacktest } from "../src/lib/backtest.js";
import { atr, ema, rsi, sma } from "../src/lib/indicators.js";

/**
 * Synthetic bars, so the expected answer is known. A backtest engine that is
 * never checked against a known answer is just a confident number generator.
 */
function barsFromCloses(closes: number[]): Bar[] {
  return closes.map((close, index) => ({
    t: new Date(Date.UTC(2024, 0, 1 + index)).toISOString(),
    o: close,
    h: close * 1.01,
    l: close * 0.99,
    c: close,
    v: 1_000_000,
  }));
}

describe("indicators", () => {
  test("sma matches a hand-computed average", () => {
    const values = [1, 2, 3, 4, 5, 6];
    const result = sma(values, 3);
    assert.equal(result[0], null);
    assert.equal(result[1], null);
    assert.equal(result[2], 2); // (1+2+3)/3
    assert.equal(result[5], 5); // (4+5+6)/3
  });

  test("rsi is 100 when every bar rises and near 0 when every bar falls", () => {
    const rising = rsi(Array.from({ length: 40 }, (_, i) => 100 + i), 14);
    const falling = rsi(Array.from({ length: 40 }, (_, i) => 200 - i), 14);
    assert.equal(rising[39], 100);
    assert.equal(falling[39], 0);
  });

  test("rsi of a flat series is neutral or undefined, never a fabricated number", () => {
    const flat = rsi(new Array(40).fill(100), 14);
    assert.ok(flat[39] === 100 || flat[39] === null, `unexpected ${flat[39]}`);
  });

  test("ema reacts faster than sma to a jump", () => {
    const closes = [...new Array(30).fill(100), ...new Array(5).fill(130)];
    const emaValue = ema(closes, 10).at(-1) as number;
    const smaValue = sma(closes, 10).at(-1) as number;
    assert.ok(emaValue > smaValue, `${emaValue} should exceed ${smaValue}`);
  });

  test("atr of a constant-range series equals that range", () => {
    const bars: Bar[] = Array.from({ length: 40 }, (_, index) => ({
      t: new Date(Date.UTC(2024, 0, 1 + index)).toISOString(),
      o: 100,
      h: 102,
      l: 98,
      c: 100,
      v: 1000,
    }));
    assert.ok(Math.abs((atr(bars, 14).at(-1) as number) - 4) < 0.0001);
  });
});

describe("backtest engine", () => {
  const trending = barsFromCloses([
    ...Array.from({ length: 60 }, (_, i) => 100 - i * 0.5), // downtrend
    ...Array.from({ length: 120 }, (_, i) => 70 + i * 0.8), // uptrend
  ]);

  test("a crossover strategy takes a trade on a trend reversal", () => {
    const result = runBacktest("sma_cross", trending, { fast: 10, slow: 30 });
    assert.ok(result.metrics.tradeCount >= 1, "expected at least one trade on a clear reversal");
    assert.equal(result.bars, trending.length);
  });

  test("entries are taken at the next bar's open, never the signal bar's close", () => {
    const result = runBacktest("sma_cross", trending, { fast: 10, slow: 30 });
    for (const trade of result.trades) {
      const entryBar = trending.find((bar) => bar.t.startsWith(trade.entryDate));
      assert.ok(entryBar, `no bar for ${trade.entryDate}`);
      assert.equal(trade.entryPrice, Number(entryBar!.o.toFixed(2)));
    }
  });

  test("costs make a round trip at an unchanged price a small loss", () => {
    const flat = barsFromCloses(new Array(200).fill(100));
    const result = runBacktest("sma_cross", flat, { fast: 10, slow: 30 });
    for (const trade of result.trades) {
      assert.ok(trade.returnPct <= 0, `a flat round trip should not profit, got ${trade.returnPct}`);
    }
  });

  test("a stop caps the loss on a collapsing price", () => {
    // A decline first, so the averages genuinely cross on the way up, then a
    // crash fast enough that the stop fires before the crossover exit does.
    const collapse = barsFromCloses([
      ...Array.from({ length: 50 }, (_, i) => 120 - i * 0.4),
      ...Array.from({ length: 35 }, (_, i) => 100 + i), // rally that triggers entry
      ...Array.from({ length: 25 }, (_, i) => 135 - i * 8), // crash
    ]);
    const withStop = runBacktest("sma_cross", collapse, { fast: 10, slow: 30 }, { stopAtrMultiple: 2 });
    const withoutStop = runBacktest("sma_cross", collapse, { fast: 10, slow: 30 });

    assert.ok(withStop.trades.some((trade) => trade.exitReason === "stop"), "expected a stopped exit");
    assert.ok(withStop.metrics.worstTradePct !== null && withoutStop.metrics.worstTradePct !== null);
    assert.ok(
      (withStop.metrics.worstTradePct as number) > (withoutStop.metrics.worstTradePct as number),
      `the stop should cut the loss: ${withStop.metrics.worstTradePct} vs ${withoutStop.metrics.worstTradePct}`,
    );
  });

  test("buy and hold is reported for comparison", () => {
    const result = runBacktest("breakout", trending, { lookback: 20 });
    const expected = Number((((70 + 119 * 0.8 - 100) / 100) * 100).toFixed(2));
    assert.equal(result.metrics.buyAndHoldReturnPct, expected);
  });

  test("no trades yields nulls rather than invented metrics", () => {
    const flat = barsFromCloses(new Array(200).fill(50));
    const result = runBacktest("breakout", flat, { lookback: 20 });
    assert.equal(result.metrics.tradeCount, 0);
    assert.equal(result.metrics.winRatePct, null);
    assert.equal(result.metrics.averageReturnPct, null);
    assert.equal(result.metrics.totalReturnPct, 0);
  });
});
