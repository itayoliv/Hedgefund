import { z } from "zod";
import { canonicalSymbol } from "../config.js";
import { getNews } from "../lib/alpaca.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  symbols: z.array(z.string()).min(1).max(10).describe("Ticker symbols from the fund universe."),
  limit: z.number().int().min(1).max(50).default(20).describe("How many articles to return, newest first."),
  since: z.string().optional().describe("Optional ISO date. Only articles after it are returned."),
};

const tool: ToolModule = {
  name: "news",
  config: {
    title: "Company news (Alpaca)",
    description:
      "Recent news headlines for symbols in the fund universe, each with its publisher, URL, and timestamp. " +
      "Cite the URL and date for any claim taken from here.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);

    const resolved: string[] = [];
    const rejected: string[] = [];
    for (const raw of input.symbols) {
      const symbol = canonicalSymbol(raw);
      if (symbol) resolved.push(symbol);
      else rejected.push(raw);
    }
    if (resolved.length === 0) {
      return fail("None of those symbols are in the fund universe.", { rejected });
    }

    const articles = await getNews(resolved, input.limit, input.since);

    return ok({
      symbols: resolved,
      skippedOutsideUniverse: rejected,
      source: "Alpaca news API",
      retrievedAt: new Date().toISOString(),
      count: articles.length,
      articles: articles.map((article) => ({
        headline: article.headline,
        summary: article.summary?.slice(0, 500) ?? "",
        publisher: article.source,
        author: article.author,
        publishedAt: article.created_at,
        symbols: article.symbols,
        url: article.url,
      })),
    });
  }),
};

export default tool;
