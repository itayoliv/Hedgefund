import { CONFIG } from "../config.js";

/**
 * SEC EDGAR access. Filings are the primary source: when Research cites a
 * number, it should cite a form and a filing date from here.
 */

function headers(): Record<string, string> {
  return {
    "User-Agent": process.env.SEC_USER_AGENT?.trim() || CONFIG.secUserAgent,
    accept: "application/json",
    "accept-encoding": "gzip, deflate",
  };
}

let tickerMap: Map<string, { cik: string; title: string }> | null = null;

async function secFetch<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: headers() });
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error(
        "SEC 403: EDGAR rejected the request. It requires a User-Agent of the form " +
          '"Your Name you@yourdomain.com", and it blocks some addresses. Set SEC_USER_AGENT ' +
          "to your own contact address, or edit secUserAgent in server/src/config.ts.",
      );
    }
    throw new Error(`SEC ${response.status} on ${new URL(url).pathname}`);
  }
  return (await response.json()) as T;
}

/** Ticker to 10-digit CIK. The map is small and stable, so cache it per process. */
export async function cikForTicker(ticker: string): Promise<{ cik: string; title: string } | null> {
  if (!tickerMap) {
    const raw = await secFetch<Record<string, { cik_str: number; ticker: string; title: string }>>(
      "https://www.sec.gov/files/company_tickers.json",
    );
    tickerMap = new Map();
    for (const entry of Object.values(raw)) {
      tickerMap.set(entry.ticker.toUpperCase(), {
        cik: String(entry.cik_str).padStart(10, "0"),
        title: entry.title,
      });
    }
  }
  return tickerMap.get(ticker.toUpperCase()) ?? null;
}

export type Filing = {
  form: string;
  filingDate: string;
  reportDate: string;
  primaryDocument: string;
  url: string;
};

export async function recentFilings(cik: string, forms: string[], limit: number): Promise<Filing[]> {
  const data = await secFetch<{
    recent?: unknown;
    filings: {
      recent: {
        accessionNumber: string[];
        form: string[];
        filingDate: string[];
        reportDate: string[];
        primaryDocument: string[];
      };
    };
  }>(`https://data.sec.gov/submissions/CIK${cik}.json`);

  const recent = data.filings.recent;
  const wanted = forms.map((form) => form.toUpperCase());
  const out: Filing[] = [];

  for (let i = 0; i < recent.form.length && out.length < limit; i++) {
    const form = recent.form[i] as string;
    if (wanted.length > 0 && !wanted.includes(form.toUpperCase())) continue;
    const accession = (recent.accessionNumber[i] as string).replace(/-/g, "");
    out.push({
      form,
      filingDate: recent.filingDate[i] as string,
      reportDate: (recent.reportDate[i] as string) || "",
      primaryDocument: recent.primaryDocument[i] as string,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession}/${recent.primaryDocument[i]}`,
    });
  }
  return out;
}

/** XBRL concepts worth pulling for a swing-timeframe fundamental read. */
export const CONCEPTS: { tag: string; label: string; taxonomy: string }[] = [
  { tag: "Revenues", label: "revenue", taxonomy: "us-gaap" },
  { tag: "RevenueFromContractWithCustomerExcludingAssessedTax", label: "revenue", taxonomy: "us-gaap" },
  { tag: "NetIncomeLoss", label: "netIncome", taxonomy: "us-gaap" },
  { tag: "OperatingIncomeLoss", label: "operatingIncome", taxonomy: "us-gaap" },
  { tag: "GrossProfit", label: "grossProfit", taxonomy: "us-gaap" },
  { tag: "ResearchAndDevelopmentExpense", label: "researchAndDevelopment", taxonomy: "us-gaap" },
  { tag: "Assets", label: "totalAssets", taxonomy: "us-gaap" },
  { tag: "Liabilities", label: "totalLiabilities", taxonomy: "us-gaap" },
  { tag: "StockholdersEquity", label: "shareholdersEquity", taxonomy: "us-gaap" },
  { tag: "CashAndCashEquivalentsAtCarryingValue", label: "cash", taxonomy: "us-gaap" },
  { tag: "LongTermDebtNoncurrent", label: "longTermDebt", taxonomy: "us-gaap" },
  { tag: "NetCashProvidedByUsedInOperatingActivities", label: "operatingCashFlow", taxonomy: "us-gaap" },
];

export type ConceptPoint = {
  label: string;
  tag: string;
  unit: string;
  value: number;
  periodEnd: string;
  fiscalPeriod: string;
  form: string;
  filed: string;
};

type ConceptResponse = {
  units: Record<string, { end: string; val: number; fy?: number; fp?: string; form: string; filed: string }[]>;
};

/** Latest few observations for one XBRL concept, newest first. */
export async function conceptHistory(cik: string, concept: { tag: string; label: string; taxonomy: string }, points: number): Promise<ConceptPoint[]> {
  let data: ConceptResponse;
  try {
    data = await secFetch<ConceptResponse>(
      `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${concept.taxonomy}/${concept.tag}.json`,
    );
  } catch {
    return [];
  }

  const unit = Object.keys(data.units)[0];
  if (!unit) return [];

  return (data.units[unit] ?? [])
    .filter((point) => point.form === "10-K" || point.form === "10-Q")
    .sort((a, b) => (a.filed < b.filed ? 1 : -1))
    .slice(0, points)
    .map((point) => ({
      label: concept.label,
      tag: concept.tag,
      unit,
      value: point.val,
      periodEnd: point.end,
      fiscalPeriod: point.fp ?? "",
      form: point.form,
      filed: point.filed,
    }));
}
