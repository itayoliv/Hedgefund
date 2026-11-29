import { z } from "zod";
import { readAllNotes, type ParsedNote } from "../lib/brain.js";
import { guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  since: z.string().optional().describe("ISO date. Only notes dated on or after it are counted."),
  minOccurrences: z
    .number()
    .int()
    .min(2)
    .default(3)
    .describe("How often a reason must appear before it is suggested as a lesson."),
};

/**
 * Counting is done here rather than by a model. Asked to tally rejection
 * reasons across 200 notes, a model will approximate; this returns the count.
 */
const tool: ToolModule = {
  name: "brain_stats",
  config: {
    title: "Count patterns across the brain",
    description:
      "Counts verdicts, red-team rejection reasons, decision outcomes, and hit rate across every note in the " +
      "brain, and flags reasons that recur often enough to deserve a lesson. Use this in the weekend review " +
      "to turn repeated mistakes into rules the team checks earlier.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);

    const notes = readAllNotes().filter(
      (note) => !input.since || String(note.frontmatter.date ?? "") >= input.since,
    );

    const byType = tally(notes.map((note) => String(note.frontmatter.type ?? "unknown")));
    const byVerdict = tally(
      notes.map((note) => String(note.frontmatter.verdict ?? "n/a")).filter((verdict) => verdict !== "n/a"),
    );

    const rejectionReasons = tally(
      notes
        .filter((note) => note.frontmatter.type === "redteam" && note.frontmatter.verdict === "reject")
        .flatMap((note) => asStringArray(note.frontmatter.reasons)),
    );

    const allReasons = tally(notes.flatMap((note) => asStringArray(note.frontmatter.reasons)));

    const outcomes = notes.filter((note) => note.frontmatter.outcome !== undefined);
    const correct = outcomes.filter((note) => String(note.frontmatter.outcome) === "correct").length;

    const existingLessons = new Set(
      notes
        .filter((note) => note.frontmatter.type === "lesson")
        .flatMap((note) => asStringArray(note.frontmatter.reasons)),
    );

    const lessonCandidates = Object.entries(rejectionReasons)
      .filter(([reason, count]) => count >= input.minOccurrences && !existingLessons.has(reason))
      .map(([reason, count]) => ({
        reason,
        count,
        suggestion: `Red has rejected for "${reason}" ${count} times. Write a lesson so Research checks it before the thesis is built.`,
      }));

    return ok({
      since: input.since ?? "(all time)",
      notesCounted: notes.length,
      byType,
      byVerdict,
      redTeamRejectionReasons: rejectionReasons,
      allReasons,
      outcomes: {
        scored: outcomes.length,
        correct,
        hitRatePct: outcomes.length > 0 ? Number(((correct / outcomes.length) * 100).toFixed(1)) : null,
        note: "Only decisions scored by the weekend outcome review are counted here.",
      },
      lessonCandidates,
      existingLessonTags: [...existingLessons],
    });
  }),
};

function tally(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    if (!value) continue;
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
}

function asStringArray(value: ParsedNote["frontmatter"][string]): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

export default tool;
