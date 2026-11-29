import { z } from "zod";
import { canonicalSymbol } from "../config.js";
import { cikForTicker, conceptHistory, CONCEPTS, recentFilings } from "../lib/sec.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbol: z.string().describe("Ticker symbol from the fund universe."),
  mode: z
    .enum(["fundamentals", "filings", "both"])
    .default("both")
    .describe("fundamentals = reported XBRL figures, filings = recent forms, both = each."),
  forms: z
    .array(z.string())
    .default(["10-K", "10-Q", "8-K"])
    .describe("Form types to list when mode includes filings."),
  limit: z.number().int().min(1).max(20).default(8).describe("How many filings to list."),
  periods: z.number().int().min(1).max(8).default(4).describe("How many reported periods per metric."),
};

const tool: ToolModule = {
  name: "sec_filings",
  config: {
    title: "SEC EDGAR filings and fundamentals",
    description:
      "Company filings and reported financials straight from SEC EDGAR. Every figure carries the form it came " +
      "from, the period it covers, and the date it was filed. This is the primary source for fundamentals: " +
      "prefer it over anything recalled or read in an article.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const symbol = canonicalSymbol(input.symbol);
    if (!symbol) return fail(`${input.symbol} is not in the fund universe.`);

    const company = await cikForTicker(symbol);
    if (!company) {
      return fail(`No SEC CIK found for ${symbol}. It may be a foreign issuer that does not file with the SEC.`);
    }

    const result: Record<string, unknown> = {
      symbol,
      companyName: company.title,
      cik: company.cik,
      source: "SEC EDGAR",
      retrievedAt: new Date().toISOString(),
    };

    if (input.mode === "filings" || input.mode === "both") {
      result.filings = await recentFilings(company.cik, input.forms, input.limit);
    }

    if (input.mode === "fundamentals" || input.mode === "both") {
      const seen = new Set<string>();
      const metrics: Record<string, unknown[]> = {};

      for (const concept of CONCEPTS) {
        // Revenue has two common tags; keep whichever reports first.
        if (seen.has(concept.label)) continue;
        const history = await conceptHistory(company.cik, concept, input.periods);
        if (history.length === 0) continue;
        seen.add(concept.label);
        metrics[concept.label] = history.map((point) => ({
          value: point.value,
          unit: point.unit,
          periodEnd: point.periodEnd,
          fiscalPeriod: point.fiscalPeriod,
          form: point.form,
          filed: point.filed,
        }));
      }

      result.fundamentals = metrics;
      result.fundamentalsNote =
        "Figures are as reported in XBRL. A 10-Q value is one quarter and a 10-K value is a full year: do not " +
        "compare them directly. Metrics a company does not tag are absent, not zero.";
    }

    return ok(result);
  }),
};

export default tool;
