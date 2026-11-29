import { z } from "zod";
import { canonicalSymbol } from "../config.js";
import { getBars } from "../lib/alpaca.js";
import { atr, ema, last, pctChange, rsi, sma, swingLevels } from "../lib/indicators.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbol: z.string().describe("Ticker symbol from the fund universe."),
  timeframe: z.enum(["1Day", "1Hour", "1Week"]).default("1Day").describe("Bar size for the analysis."),
  lookback: z.number().int().min(60).max(1000).default(250).describe("How many bars to analyse."),
  riskPerTradeUsd: z
    .number()
    .min(1)
    .optional()
    .describe("Optional. If given, returns an ATR-based share count for that dollar risk."),
};

const tool: ToolModule = {
  name: "technicals",
  config: {
    title: "Technical analysis (computed, not estimated)",
    description:
      "Moving averages, RSI, ATR, swing support and resistance, trend state, and how extended price is. " +
      "Every number is computed from Alpaca bars in code. Never estimate these values yourself: call this tool.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const symbol = canonicalSymbol(input.symbol);
    if (!symbol) return fail(`${input.symbol} is not in the fund universe.`);

    const bars = await getBars(symbol, { timeframe: input.timeframe, limit: input.lookback });
    if (bars.length < 60) {
      return fail(`Only ${bars.length} bars available for ${symbol}; at least 60 are needed for this analysis.`);
    }

    const closes = bars.map((bar) => bar.c);
    const latest = bars[bars.length - 1]!;
    const price = latest.c;

    const sma20 = last(sma(closes, 20));
    const sma50 = last(sma(closes, 50));
    const sma200 = closes.length >= 200 ? last(sma(closes, 200)) : null;
    const ema21 = last(ema(closes, 21));
    const rsi14 = last(rsi(closes, 14));
    const atr14 = last(atr(bars, 14));
    const levels = swingLevels(bars);

    const trend =
      sma20 !== null && sma50 !== null
        ? price > sma20 && sma20 > sma50
          ? "uptrend"
          : price < sma20 && sma20 < sma50
            ? "downtrend"
            : "mixed"
        : "unknown";

    const atrPct = atr14 !== null ? Number(((atr14 / price) * 100).toFixed(2)) : null;
    const extensionFrom20 = sma20 !== null ? pctChange(sma20, price) : null;
    const extensionInAtr = sma20 !== null && atr14 ? Number(((price - sma20) / atr14).toFixed(2)) : null;

    const nearestSupport = levels.support[0] ?? null;
    const nearestResistance = levels.resistance[0] ?? null;
    const suggestedStop = nearestSupport && atr14 ? Number((nearestSupport.price - atr14 * 0.5).toFixed(2)) : null;

    const riskPerShare = suggestedStop !== null ? Number((price - suggestedStop).toFixed(2)) : null;
    const sizing =
      input.riskPerTradeUsd && riskPerShare && riskPerShare > 0
        ? {
            riskPerTradeUsd: input.riskPerTradeUsd,
            riskPerShare,
            shares: Math.floor(input.riskPerTradeUsd / riskPerShare),
            note: "Size from the stop distance. The order gate still enforces the per-order dollar cap.",
          }
        : null;

    return ok({
      symbol,
      timeframe: input.timeframe,
      source: "Alpaca bars (IEX feed), indicators computed in code",
      retrievedAt: new Date().toISOString(),
      asOfBar: latest.t,
      barsAnalysed: bars.length,
      price,
      indicators: {
        sma20: round(sma20),
        sma50: round(sma50),
        sma200: round(sma200),
        ema21: round(ema21),
        rsi14: round(rsi14),
        atr14: round(atr14),
        atrPctOfPrice: atrPct,
      },
      trend,
      extension: {
        pctAbove20dma: extensionFrom20,
        atrUnitsAbove20dma: extensionInAtr,
        reading:
          extensionInAtr === null
            ? "unknown"
            : extensionInAtr > 2
              ? "extended, a pullback entry is better than chasing"
              : extensionInAtr < -2
                ? "well below the mean, confirm the trend is intact before buying"
                : "near the mean",
      },
      levels,
      entryPlan: {
        nearestSupport: nearestSupport?.price ?? null,
        nearestResistance: nearestResistance?.price ?? null,
        suggestedStop,
        riskPerShare,
        rewardToNearestResistance:
          nearestResistance && riskPerShare && riskPerShare > 0
            ? Number(((nearestResistance.price - price) / riskPerShare).toFixed(2))
            : null,
      },
      sizing,
    });
  }),
};

function round(value: number | null): number | null {
  return value === null ? null : Number(value.toFixed(2));
}

export default tool;
