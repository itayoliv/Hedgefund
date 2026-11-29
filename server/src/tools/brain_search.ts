import { z } from "zod";
import { readAllNotes } from "../lib/brain.js";
import { guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  query: z.string().optional().describe("Free text. Matched against note titles, bodies, and reasons."),
  ticker: z.string().optional().describe("Filter to one ticker."),
  type: z
    .enum(["research", "redteam", "technicals", "backtest", "decision", "journal", "lesson", "hub"])
    .optional()
    .describe("Filter to one note type."),
  since: z.string().optional().describe("ISO date. Only notes dated on or after it."),
  limit: z.number().int().min(1).max(50).default(15).describe("How many notes to return, newest first."),
};

const tool: ToolModule = {
  name: "brain_search",
  config: {
    title: "Search the corporate brain",
    description:
      "Find what the fund already knows: past research, red-team verdicts, decisions, trades, and lessons. " +
      "Run this before any new work on a name or a theme, so the team builds on its history instead of " +
      "starting from zero every time.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const needle = input.query?.toLowerCase().trim();
    const ticker = input.ticker?.toUpperCase().trim();

    const matches = readAllNotes()
      .filter((note) => {
        if (ticker && String(note.frontmatter.ticker ?? "").toUpperCase() !== ticker) return false;
        if (input.type && String(note.frontmatter.type ?? "") !== input.type) return false;
        if (input.since && String(note.frontmatter.date ?? "") < input.since) return false;
        if (!needle) return true;
        const haystack = `${note.relativePath} ${note.body} ${JSON.stringify(note.frontmatter)}`.toLowerCase();
        return haystack.includes(needle);
      })
      .sort((a, b) => String(b.frontmatter.date ?? "").localeCompare(String(a.frontmatter.date ?? "")))
      .slice(0, input.limit);

    return ok({
      query: input.query ?? null,
      filters: { ticker: ticker ?? null, type: input.type ?? null, since: input.since ?? null },
      count: matches.length,
      results: matches.map((note) => ({
        path: note.relativePath,
        ticker: note.frontmatter.ticker ?? null,
        type: note.frontmatter.type ?? null,
        date: note.frontmatter.date ?? null,
        verdict: note.frontmatter.verdict ?? null,
        score: note.frontmatter.score ?? null,
        reasons: note.frontmatter.reasons ?? [],
        excerpt: note.body.replace(/\s+/g, " ").trim().slice(0, 280),
      })),
      hint: "Call brain_read on a path for the full note.",
    });
  }),
};

export default tool;
