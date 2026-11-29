/**
 * The fund's rules. Every tool checks against this file, so a model cannot
 * argue its way past a limit by rewording a request.
 *
 * Changing a value here is a code change: edit, commit, push, rebuild.
 */

/** Large-cap US tech, the core of the universe. */
const LARGE_CAP_TECH = [
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "AVGO", "TSLA", "ORCL", "AMD",
  "CRM", "ADBE", "NFLX", "CSCO", "ACN", "INTU", "QCOM", "TXN", "IBM", "NOW",
  "AMAT", "ADI", "MU", "LRCX", "KLAC", "PANW", "SNPS", "CDNS", "ANET", "MRVL",
  "INTC", "ASML", "TSM", "ARM", "SMCI", "DELL", "HPQ", "WDC", "STX", "ON",
  "SNOW", "DDOG", "NET", "CRWD", "MDB", "TEAM", "WDAY", "ZS", "SHOP", "UBER",
] as const;

/** AI infrastructure and neocloud watchlist: the second starting thesis. */
const AI_INFRA = ["NBIS", "CRWV", "IREN", "CIFR", "APLD", "GLXY", "WULF", "HUT"] as const;

export const CONFIG = {
  /**
   * PAPER ONLY. The live endpoint is deliberately absent from this project,
   * and live keys must never be given to this server.
   */
  alpacaBaseUrl: "https://paper-api.alpaca.markets",
  alpacaDataUrl: "https://data.alpaca.markets",

  /**
   * SEC EDGAR refuses requests without a "Name email@domain" User-Agent, and
   * blocks some free mail domains. Put your own address here, or set
   * SEC_USER_AGENT in the environment to override it.
   */
  secUserAgent: "Hedgefund Research itayo@example.com",

  /** Only these symbols may be researched into an order. */
  universe: [...LARGE_CAP_TECH, ...AI_INFRA] as readonly string[],

  /** Hard caps, re-checked at proposal time and again at placement time. */
  maxOrderUsd: 2000,
  maxOpenPositions: 8,
  maxOrdersPerDay: 3,

  /** Not allowed on the first build. */
  allowShort: false,
  allowOptions: false,

  /** Market orders are not allowed: a limit price is the risk control. */
  orderTypes: ["limit"] as readonly string[],

  /** A proposal expires this many minutes after it is created. */
  proposalTtlMinutes: 30,
  /** Wrong confirmation codes allowed before a proposal locks. */
  maxCodeAttempts: 3,

  /** Paths are resolved against the server directory. */
  brainRoot: "../brain",
  stateDir: ".state",

  /** Backtest assumptions, applied to every run. */
  backtest: {
    commissionPerShare: 0,
    slippageBps: 5,
    maxBars: 2000,
  },
} as const;

export type Config = typeof CONFIG;

/** Case-insensitive universe check. Returns the canonical symbol or null. */
export function canonicalSymbol(symbol: string): string | null {
  const upper = symbol.trim().toUpperCase();
  return CONFIG.universe.includes(upper) ? upper : null;
}
