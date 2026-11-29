import { z } from "zod";
import { canonicalSymbol, CONFIG } from "../config.js";
import { getBars, marketData } from "../lib/alpaca.js";
import { pctChange } from "../lib/indicators.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbol: z.string().describe("Ticker symbol. Must be in the fund universe."),
  timeframe: z
    .enum(["1Day", "1Hour", "15Min", "1Week"])
    .default("1Day")
    .describe("Bar size. Use 1Day for swing work."),
  limit: z.number().int().min(10).max(1000).default(120).describe("How many bars to return, newest last."),
  start: z.string().optional().describe("Optional ISO start date, e.g. 2026-01-01."),
  end: z.string().optional().describe("Optional ISO end date."),
};

type Snapshot = {
  latestTrade?: { p: number; t: string };
  dailyBar?: { o: number; h: number; l: number; c: number; v: number; t: string };
  prevDailyBar?: { c: number };
};

const tool: ToolModule = {
  name: "market_data",
  config: {
    title: "Market data (Alpaca)",
    description:
      "Price bars and the latest snapshot for one symbol in the fund universe. " +
      "Returns real numbers with their timestamps. Use this instead of recalling a price from memory.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const symbol = canonicalSymbol(input.symbol);
    if (!symbol) {
      return fail(`${input.symbol} is not in the fund universe.`, { universeSize: CONFIG.universe.length });
    }

    const bars = await getBars(symbol, {
      timeframe: input.timeframe,
      start: input.start,
      end: input.end,
      limit: input.limit,
    });

    if (bars.length === 0) {
      return fail(`No bars returned for ${symbol}. The symbol may not trade on the configured feed.`);
    }

    let snapshot: Snapshot | null = null;
    try {
      snapshot = await marketData.get<Snapshot>(`/v2/stocks/${symbol}/snapshot`, { feed: "iex" });
    } catch {
      snapshot = null;
    }

    const first = bars[0]!;
    const latest = bars[bars.length - 1]!;

    return ok({
      symbol,
      timeframe: input.timeframe,
      source: "Alpaca market data (IEX feed)",
      retrievedAt: new Date().toISOString(),
      barCount: bars.length,
      periodStart: first.t,
      periodEnd: latest.t,
      latestClose: latest.c,
      periodChangePct: pctChange(first.c, latest.c),
      periodHigh: Math.max(...bars.map((b) => b.h)),
      periodLow: Math.min(...bars.map((b) => b.l)),
      averageVolume: Math.round(bars.reduce((sum, b) => sum + b.v, 0) / bars.length),
      lastTradePrice: snapshot?.latestTrade?.p ?? null,
      lastTradeAt: snapshot?.latestTrade?.t ?? null,
      bars: bars.map((b) => ({ t: b.t.slice(0, 19), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })),
    });
  }),
};

export default tool;
