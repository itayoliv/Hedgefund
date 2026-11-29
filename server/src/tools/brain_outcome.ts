import { z } from "zod";
import { readNote, serializeFrontmatter, writeNote } from "../lib/brain.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  path: z.string().describe("Path of the decision or journal note to score, e.g. 50-decisions/2026-09-14-NBIS-....md"),
  outcome: z
    .enum(["correct", "wrong", "undecided"])
    .describe("Did the call turn out right? Judge the call that was made, including a pass that avoided a loss."),
  review: z.string().min(20).describe("What actually happened, with the price move and the dates."),
  sources: z.array(z.string().min(4)).min(1).describe("Required. Where the outcome figures came from, each with a date."),
  priceAtDecision: z.number().optional().describe("Price when the call was made."),
  priceNow: z.number().optional().describe("Price at review time."),
  lesson: z.string().optional().describe("One sentence worth remembering, if there is one."),
};

const tool: ToolModule = {
  name: "brain_outcome",
  config: {
    title: "Score a past decision",
    description:
      "Append a review to an existing decision or journal note and mark whether the call was right. This is what " +
      "makes the brain a learning loop rather than an archive: brain_stats counts these to produce the hit rate " +
      "and to suggest lessons. Use it in the weekend outcome review and whenever a position closes.",
    inputSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const relativePath = input.path.endsWith(".md") ? input.path : `${input.path}.md`;

    let note;
    try {
      note = readNote(relativePath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("escapes the brain")) return fail(message);
      return fail(`No note at ${relativePath}.`, { hint: "Use brain_search to find the decision note." });
    }

    const reviewedOn = new Date().toISOString().slice(0, 10);
    const movePct =
      input.priceAtDecision && input.priceNow
        ? Number((((input.priceNow - input.priceAtDecision) / input.priceAtDecision) * 100).toFixed(2))
        : null;

    const frontmatter = {
      ...note.frontmatter,
      outcome: input.outcome,
      reviewedOn,
      ...(movePct !== null ? { movePct } : {}),
    };

    const section = [
      `\n## Outcome review ${reviewedOn}\n`,
      `\n- Verdict on the call: **${input.outcome}**`,
      input.priceAtDecision ? `\n- Price at decision: ${input.priceAtDecision}` : "",
      input.priceNow ? `\n- Price at review: ${input.priceNow}` : "",
      movePct !== null ? `\n- Move since: ${movePct}%` : "",
      `\n\n${input.review.trim()}\n`,
      input.lesson ? `\n**Lesson:** ${input.lesson}\n` : "",
      `\n### Review sources\n\n${input.sources.map((source) => `- ${source}`).join("\n")}\n`,
    ].join("");

    const written = writeNote(relativePath, serializeFrontmatter(frontmatter) + note.body.trimEnd() + "\n" + section);

    return ok({
      updated: written,
      outcome: input.outcome,
      movePct,
      reviewedOn,
      next: input.lesson
        ? "If this lesson keeps coming back, file it with brain_note type=lesson so Research reads it up front."
        : "Run brain_stats to see whether a pattern has built up across reviews.",
    });
  }),
};

export default tool;
