import { CONFIG } from "../config.js";
import { alpacaCredentials } from "../env.js";

export class AlpacaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = "AlpacaError";
  }
}

async function request<T>(baseUrl: string, pathname: string, params?: Record<string, string | number | undefined>, init?: RequestInit): Promise<T> {
  const { keyId, secretKey } = alpacaCredentials();
  const url = new URL(pathname, baseUrl);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, {
    ...init,
    headers: {
      "APCA-API-KEY-ID": keyId,
      "APCA-API-SECRET-KEY": secretKey,
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new AlpacaError(`Alpaca ${response.status} on ${url.pathname}`, response.status, text.slice(0, 500));
  }
  return (text ? JSON.parse(text) : {}) as T;
}

/** Trading API. The base URL comes only from CONFIG, so this is always paper. */
export const trading = {
  get: <T>(pathname: string, params?: Record<string, string | number | undefined>) =>
    request<T>(CONFIG.alpacaBaseUrl, pathname, params),
  post: <T>(pathname: string, body: unknown) =>
    request<T>(CONFIG.alpacaBaseUrl, pathname, undefined, { method: "POST", body: JSON.stringify(body) }),
};

/** Market data API. */
export const marketData = {
  get: <T>(pathname: string, params?: Record<string, string | number | undefined>) =>
    request<T>(CONFIG.alpacaDataUrl, pathname, params),
};

export type Bar = {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

type BarsResponse = { bars?: Bar[]; next_page_token?: string | null };

/** Daily or intraday bars, following pagination up to `limit` bars. */
export async function getBars(
  symbol: string,
  opts: { timeframe?: string; start?: string; end?: string; limit?: number } = {},
): Promise<Bar[]> {
  const timeframe = opts.timeframe ?? "1Day";
  const limit = Math.min(opts.limit ?? 300, CONFIG.backtest.maxBars);
  const collected: Bar[] = [];
  let pageToken: string | undefined;

  do {
    const page = await marketData.get<BarsResponse>(`/v2/stocks/${encodeURIComponent(symbol)}/bars`, {
      timeframe,
      start: opts.start,
      end: opts.end,
      limit: Math.min(10000, limit - collected.length),
      adjustment: "split",
      feed: "iex",
      page_token: pageToken,
    });
    collected.push(...(page.bars ?? []));
    pageToken = page.next_page_token ?? undefined;
  } while (pageToken && collected.length < limit);

  return collected.slice(-limit);
}

export type Position = {
  symbol: string;
  qty: string;
  avg_entry_price: string;
  market_value: string;
  unrealized_pl: string;
  unrealized_plpc: string;
  current_price: string;
  side: string;
};

export type Account = {
  account_number: string;
  status: string;
  cash: string;
  equity: string;
  buying_power: string;
  portfolio_value: string;
  pattern_day_trader: boolean;
};

export type Order = {
  id: string;
  client_order_id: string;
  symbol: string;
  qty: string;
  filled_qty: string;
  side: string;
  type: string;
  limit_price: string | null;
  status: string;
  submitted_at: string;
  filled_at: string | null;
  filled_avg_price: string | null;
};

export const getAccount = () => trading.get<Account>("/v2/account");
export const getPositions = () => trading.get<Position[]>("/v2/positions");
export const getOrders = (params?: { status?: string; limit?: number; after?: string }) =>
  trading.get<Order[]>("/v2/orders", { status: params?.status ?? "all", limit: params?.limit ?? 50, after: params?.after });

export type NewsArticle = {
  id: number;
  headline: string;
  summary: string;
  author: string;
  created_at: string;
  updated_at: string;
  url: string;
  symbols: string[];
  source: string;
};

export async function getNews(symbols: string[], limit = 20, start?: string): Promise<NewsArticle[]> {
  const response = await marketData.get<{ news?: NewsArticle[] }>("/v1beta1/news", {
    symbols: symbols.join(","),
    limit: Math.min(limit, 50),
    start,
    sort: "desc",
  });
  return response.news ?? [];
}

/** Submits a limit order. Guarded by the order gate; never call directly. */
export function submitLimitOrder(params: {
  symbol: string;
  qty: number;
  side: "buy" | "sell";
  limitPrice: number;
  timeInForce?: "day" | "gtc";
  clientOrderId?: string;
}): Promise<Order> {
  return trading.post<Order>("/v2/orders", {
    symbol: params.symbol,
    qty: String(params.qty),
    side: params.side,
    type: "limit",
    time_in_force: params.timeInForce ?? "day",
    limit_price: String(params.limitPrice),
    client_order_id: params.clientOrderId,
  });
}
