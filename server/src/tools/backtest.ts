import { z } from "zod";
import { canonicalSymbol } from "../config.js";
import { getBars } from "../lib/alpaca.js";
import { runBacktest, type StrategyId } from "../lib/backtest.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbol: z.string().describe("Ticker from the fund universe."),
  strategy: z
    .enum(["sma_cross", "ema_trend", "rsi_pullback", "breakout"])
    .describe(
      "sma_cross / ema_trend: fast average crossing a slow one. rsi_pullback: buy a dip back above an RSI " +
        "threshold while above the long average. breakout: close above the prior N-bar high.",
    ),
  timeframe: z.enum(["1Day", "1Week"]).default("1Day").describe("Bar size."),
  lookback: z.number().int().min(120).max(2000).default(750).describe("How many bars of history to test over."),
  params: z
    .record(z.string(), z.number())
    .default({})
    .describe("Strategy parameters, e.g. {fast: 20, slow: 50} or {lookback: 20} or {period: 14, buyBelow: 35}."),
  stopAtrMultiple: z.number().min(0.5).max(10).optional().describe("Optional ATR stop, e.g. 2 for a 2-ATR stop."),
  targetAtrMultiple: z.number().min(0.5).max(20).optional().describe("Optional ATR target."),
  includeTrades: z.boolean().default(false).describe("Return every trade, not just the summary."),
};

const tool: ToolModule = {
  name: "backtest",
  config: {
    title: "Backtest a strategy on real bars",
    description:
      "Runs a strategy over historical Alpaca bars and reports trade count, win rate, profit factor, total " +
      "return, maximum drawdown, and buy-and-hold for comparison. Entries are taken at the next bar's open and " +
      "slippage is charged on both sides. This tool is the ONLY source of backtest numbers: never state a " +
      "historical result that did not come from a run of this tool.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const symbol = canonicalSymbol(input.symbol);
    if (!symbol) return fail(`${input.symbol} is not in the fund universe.`);

    const bars = await getBars(symbol, { timeframe: input.timeframe, limit: input.lookback });
    if (bars.length < 120) {
      return fail(`Only ${bars.length} bars available for ${symbol}; at least 120 are needed for a meaningful test.`);
    }

    const result = runBacktest(input.strategy as StrategyId, bars, input.params, {
      ...(input.stopAtrMultiple !== undefined ? { stopAtrMultiple: input.stopAtrMultiple } : {}),
      ...(input.targetAtrMultiple !== undefined ? { targetAtrMultiple: input.targetAtrMultiple } : {}),
    });

    const warnings: string[] = [];
    if (result.metrics.tradeCount < 20) {
      warnings.push(
        `Only ${result.metrics.tradeCount} trades. That is too few to judge a strategy: treat this as a sketch, not evidence.`,
      );
    }
    if (result.metrics.totalReturnPct < result.metrics.buyAndHoldReturnPct) {
      warnings.push("The strategy underperformed simply holding the stock over this period.");
    }
    warnings.push(
      "One symbol over one period is not a validated strategy. The same parameters tested until they look good " +
        "is curve fitting, and it will not repeat.",
    );

    return ok({
      symbol,
      ...result,
      trades: input.includeTrades ? result.trades : undefined,
      tradeSample: input.includeTrades ? undefined : result.trades.slice(-5),
      source: "Alpaca bars (IEX feed), simulated in code",
      retrievedAt: new Date().toISOString(),
      warnings,
    });
  }),
};

export default tool;
