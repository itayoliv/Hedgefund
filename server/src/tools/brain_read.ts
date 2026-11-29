import { z } from "zod";
import { listNotes, readNote } from "../lib/brain.js";
import { fail, guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  path: z
    .string()
    .optional()
    .describe("Note path relative to the brain, e.g. tickers/NBIS.md. Omit to list the vault."),
  folder: z.string().optional().describe("Optional folder to list, e.g. 70-lessons."),
};

const tool: ToolModule = {
  name: "brain_read",
  config: {
    title: "Read the corporate brain",
    description:
      "Read one note from the brain vault, or list what is in it. Start here: the fund thesis is at " +
      "00-thesis/fund-thesis.md, a name's full history is at tickers/<TICKER>.md, and past mistakes are in " +
      "70-lessons/. Never research a name without reading its hub note first.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);

    if (!input.path) {
      const notes = listNotes(input.folder ?? "");
      return ok({
        folder: input.folder ?? "(whole vault)",
        count: notes.length,
        notes,
        hint: "Call brain_read again with one of these paths.",
      });
    }

    const relativePath = input.path.endsWith(".md") ? input.path : `${input.path}.md`;
    try {
      const note = readNote(relativePath);
      return ok({
        path: note.relativePath,
        frontmatter: note.frontmatter,
        body: note.body,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("escapes the brain")) return fail(message);
      return fail(`No note at ${relativePath}.`, { hint: "Call brain_read with no path to list the vault." });
    }
  }),
};

export default tool;
