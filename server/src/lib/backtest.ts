import { CONFIG } from "../config.js";
import type { Bar } from "./alpaca.js";
import { atr, ema, rsi, sma } from "./indicators.js";

/**
 * A real backtest, run in code. A model asked to "check how this would have
 * done" will produce a confident number out of nothing, which is the single
 * easiest way to lose money with an AI. Only results from this file are real.
 */

export type StrategyId = "sma_cross" | "rsi_pullback" | "breakout" | "ema_trend";

export type Trade = {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  returnPct: number;
  barsHeld: number;
  exitReason: "signal" | "stop" | "target" | "end of data";
};

export type BacktestResult = {
  strategy: StrategyId;
  params: Record<string, number>;
  bars: number;
  periodStart: string;
  periodEnd: string;
  trades: Trade[];
  metrics: {
    tradeCount: number;
    winRatePct: number | null;
    averageReturnPct: number | null;
    medianReturnPct: number | null;
    bestTradePct: number | null;
    worstTradePct: number | null;
    profitFactor: number | null;
    totalReturnPct: number;
    maxDrawdownPct: number;
    averageBarsHeld: number | null;
    buyAndHoldReturnPct: number;
    costsAppliedBps: number;
  };
};

type Signal = { entry: boolean; exit: boolean };

/** Entry and exit signals per bar. Index i uses only data up to bar i. */
function signalsFor(strategy: StrategyId, bars: Bar[], params: Record<string, number>): Signal[] {
  const closes = bars.map((bar) => bar.c);
  const out: Signal[] = bars.map(() => ({ entry: false, exit: false }));

  if (strategy === "sma_cross" || strategy === "ema_trend") {
    const fastPeriod = params.fast ?? 20;
    const slowPeriod = params.slow ?? 50;
    const fast = strategy === "sma_cross" ? sma(closes, fastPeriod) : ema(closes, fastPeriod);
    const slow = strategy === "sma_cross" ? sma(closes, slowPeriod) : ema(closes, slowPeriod);

    for (let i = 1; i < bars.length; i++) {
      const f = fast[i];
      const s = slow[i];
      const pf = fast[i - 1];
      const ps = slow[i - 1];
      if (f === null || s === null || pf === null || ps === null) continue;
      if (f === undefined || s === undefined || pf === undefined || ps === undefined) continue;
      out[i] = { entry: pf <= ps && f > s, exit: pf >= ps && f < s };
    }
    return out;
  }

  if (strategy === "rsi_pullback") {
    const period = params.period ?? 14;
    const buyBelow = params.buyBelow ?? 35;
    const sellAbove = params.sellAbove ?? 65;
    const trendPeriod = params.trend ?? 200;
    const values = rsi(closes, period);
    const trend = sma(closes, Math.min(trendPeriod, Math.max(20, Math.floor(bars.length / 2))));

    for (let i = 1; i < bars.length; i++) {
      const value = values[i];
      const prev = values[i - 1];
      const trendValue = trend[i];
      const close = closes[i] as number;
      if (value === null || prev === null || value === undefined || prev === undefined) continue;
      const trendOk = trendValue === null || trendValue === undefined ? true : close > trendValue;
      out[i] = { entry: trendOk && prev < buyBelow && value >= buyBelow, exit: value >= sellAbove };
    }
    return out;
  }

  // breakout: close above the highest high of the lookback window, exit below the lowest low of half that window.
  const lookback = params.lookback ?? 20;
  const exitLookback = Math.max(5, Math.floor(lookback / 2));
  for (let i = lookback; i < bars.length; i++) {
    const close = (bars[i] as Bar).c;
    const priorHigh = Math.max(...bars.slice(i - lookback, i).map((bar) => bar.h));
    const priorLow = Math.min(...bars.slice(i - exitLookback, i).map((bar) => bar.l));
    out[i] = { entry: close > priorHigh, exit: close < priorLow };
  }
  return out;
}

export function runBacktest(
  strategy: StrategyId,
  bars: Bar[],
  params: Record<string, number> = {},
  options: { stopAtrMultiple?: number; targetAtrMultiple?: number } = {},
): BacktestResult {
  const signals = signalsFor(strategy, bars, params);
  const atrValues = atr(bars, 14);
  const costPct = CONFIG.backtest.slippageBps / 100; // one-way, applied on entry and exit

  const trades: Trade[] = [];
  let position: { entryIndex: number; entryPrice: number; stop: number | null; target: number | null } | null = null;

  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i] as Bar;

    if (position) {
      let exitPrice: number | null = null;
      let reason: Trade["exitReason"] = "signal";

      // A stop is checked before a target: the pessimistic assumption when a
      // single bar touches both.
      if (position.stop !== null && bar.l <= position.stop) {
        exitPrice = position.stop;
        reason = "stop";
      } else if (position.target !== null && bar.h >= position.target) {
        exitPrice = position.target;
        reason = "target";
      } else if (signals[i]?.exit) {
        exitPrice = bar.c;
        reason = "signal";
      } else if (i === bars.length - 1) {
        exitPrice = bar.c;
        reason = "end of data";
      }

      if (exitPrice !== null) {
        const netEntry = position.entryPrice * (1 + costPct / 100);
        const netExit = exitPrice * (1 - costPct / 100);
        trades.push({
          entryDate: (bars[position.entryIndex] as Bar).t.slice(0, 10),
          entryPrice: Number(position.entryPrice.toFixed(2)),
          exitDate: bar.t.slice(0, 10),
          exitPrice: Number(exitPrice.toFixed(2)),
          returnPct: Number((((netExit - netEntry) / netEntry) * 100).toFixed(2)),
          barsHeld: i - position.entryIndex,
          exitReason: reason,
        });
        position = null;
      }
    }

    // Entries are taken at the next bar's open, never at the signal bar's
    // close: acting on a close you only knew at the close is look-ahead bias.
    if (!position && signals[i]?.entry && i + 1 < bars.length) {
      const next = bars[i + 1] as Bar;
      const atrValue = atrValues[i];
      const stop = options.stopAtrMultiple && atrValue ? next.o - atrValue * options.stopAtrMultiple : null;
      const target = options.targetAtrMultiple && atrValue ? next.o + atrValue * options.targetAtrMultiple : null;
      position = { entryIndex: i + 1, entryPrice: next.o, stop, target };
      i += 1;
    }
  }

  return { strategy, params, bars: bars.length, periodStart: bars[0]?.t.slice(0, 10) ?? "", periodEnd: bars[bars.length - 1]?.t.slice(0, 10) ?? "", trades, metrics: metricsFor(trades, bars) };
}

function metricsFor(trades: Trade[], bars: Bar[]): BacktestResult["metrics"] {
  const returns = trades.map((trade) => trade.returnPct);
  const wins = returns.filter((value) => value > 0);
  const losses = returns.filter((value) => value <= 0);

  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const value of returns) {
    equity *= 1 + value / 100;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);
  }

  const sorted = [...returns].sort((a, b) => a - b);
  const median = sorted.length > 0 ? (sorted[Math.floor(sorted.length / 2)] as number) : null;
  const grossWin = wins.reduce((sum, value) => sum + value, 0);
  const grossLoss = Math.abs(losses.reduce((sum, value) => sum + value, 0));

  const firstClose = bars[0]?.c ?? 0;
  const lastClose = bars[bars.length - 1]?.c ?? 0;

  return {
    tradeCount: trades.length,
    winRatePct: trades.length > 0 ? Number(((wins.length / trades.length) * 100).toFixed(1)) : null,
    averageReturnPct: trades.length > 0 ? Number((returns.reduce((a, b) => a + b, 0) / trades.length).toFixed(2)) : null,
    medianReturnPct: median === null ? null : Number(median.toFixed(2)),
    bestTradePct: trades.length > 0 ? Math.max(...returns) : null,
    worstTradePct: trades.length > 0 ? Math.min(...returns) : null,
    profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : null,
    totalReturnPct: Number(((equity - 1) * 100).toFixed(2)),
    maxDrawdownPct: Number((maxDrawdown * 100).toFixed(2)),
    averageBarsHeld: trades.length > 0 ? Number((trades.reduce((sum, t) => sum + t.barsHeld, 0) / trades.length).toFixed(1)) : null,
    buyAndHoldReturnPct: firstClose > 0 ? Number((((lastClose - firstClose) / firstClose) * 100).toFixed(2)) : 0,
    costsAppliedBps: CONFIG.backtest.slippageBps,
  };
}
