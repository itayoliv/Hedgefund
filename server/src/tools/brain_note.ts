import { z } from "zod";
import {
  NOTE_FOLDER,
  noteExists,
  serializeFrontmatter,
  slugify,
  updateTickerHub,
  writeNote,
  type NoteType,
} from "../lib/brain.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  type: z
    .enum(["research", "redteam", "technicals", "backtest", "decision", "journal", "lesson"])
    .describe("Note type. It decides which folder the note is filed in."),
  ticker: z.string().describe("Ticker the note is about, or PORTFOLIO for notes that span the book."),
  title: z.string().min(4).describe("Short human title, e.g. 'Q3 margins hold despite capex'."),
  body: z.string().min(40).describe("The note in markdown. Put the reasoning here, not in the title."),
  sources: z
    .array(z.string().min(4))
    .min(1)
    .describe(
      "Required. One line per source, each with a date, e.g. 'SEC 10-Q filed 2026-11-12' or " +
        "'Alpaca bars as of 2026-11-28'. A note without sources is refused.",
    ),
  verdict: z
    .enum(["pass", "reject", "watch", "buy", "sell", "hold", "n/a"])
    .default("n/a")
    .describe("The call this note reaches, if it reaches one."),
  score: z.number().min(0).max(10).optional().describe("Conviction or red-team score out of 10."),
  reasons: z
    .array(z.string())
    .default([])
    .describe("Short tags for the drivers, e.g. ['debt-load', 'dilution-risk']. These are what lessons are mined from."),
  unverified: z
    .array(z.string())
    .default([])
    .describe("Claims you could not confirm from a source. Red treats everything listed here as unproven."),
  date: z.string().optional().describe("ISO date. Defaults to today."),
};

const tool: ToolModule = {
  name: "brain_note",
  config: {
    title: "Write a note into the corporate brain",
    description:
      "File a research brief, red-team review, technical read, decision, journal entry, or lesson into the brain. " +
      "Sources are mandatory and the note is refused without them. The ticker's hub note is updated " +
      "automatically, so the name's whole history stays in one place.",
    inputSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);

    const unsourced = input.sources.filter((source) => !/\d{4}/.test(source));
    if (unsourced.length > 0) {
      return fail("Every source needs a date, so a later reader can tell whether it is still current.", {
        sourcesMissingADate: unsourced,
      });
    }

    const date = input.date ?? new Date().toISOString().slice(0, 10);
    const ticker = input.ticker.trim().toUpperCase();
    const type = input.type as NoteType;
    const relativePath = `${NOTE_FOLDER[type]}/${date}-${ticker}-${slugify(input.title)}.md`;

    if (noteExists(relativePath)) {
      return fail(`A note already exists at ${relativePath}.`, {
        hint: "Change the title, or read the existing note first and write a follow-up.",
      });
    }

    const frontmatter = serializeFrontmatter({
      ticker,
      type,
      date,
      verdict: input.verdict,
      ...(input.score !== undefined ? { score: input.score } : {}),
      reasons: input.reasons,
      sources: input.sources,
      ...(input.unverified.length > 0 ? { unverified: input.unverified } : {}),
    });

    const sections = [
      frontmatter,
      `\n# ${ticker}: ${input.title}\n`,
      `\n${input.body.trim()}\n`,
      `\n## Sources\n\n${input.sources.map((source) => `- ${source}`).join("\n")}\n`,
    ];

    if (input.unverified.length > 0) {
      sections.push(
        `\n## Unverified\n\nThese claims had no source and must not be treated as fact:\n\n${input.unverified
          .map((claim) => `- ${claim}`)
          .join("\n")}\n`,
      );
    }

    const written = writeNote(relativePath, sections.join(""));
    const hub =
      ticker === "PORTFOLIO"
        ? null
        : updateTickerHub(ticker, { relativePath: written, type, date, verdict: input.verdict, title: input.title });

    return ok({
      written,
      tickerHub: hub,
      ticker,
      type,
      date,
      verdict: input.verdict,
      note: "The note is in the vault and will sync to the PM's Obsidian on the next git pull.",
    });
  }),
};

export default tool;
