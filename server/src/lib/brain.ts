import fs from "node:fs";
import path from "node:path";
import { brainRoot, resolveInBrain } from "./paths.js";

export type NoteType = "research" | "redteam" | "technicals" | "backtest" | "decision" | "journal" | "lesson";

export type Frontmatter = {
  ticker?: string;
  type?: NoteType | string;
  date?: string;
  verdict?: string;
  score?: number;
  reasons?: string[];
  sources?: string[];
  [key: string]: unknown;
};

export type ParsedNote = {
  relativePath: string;
  frontmatter: Frontmatter;
  body: string;
};

/** Where each note type is filed. */
export const NOTE_FOLDER: Record<NoteType, string> = {
  research: "10-research",
  redteam: "20-redteam",
  technicals: "30-technicals",
  backtest: "40-backtests",
  decision: "50-decisions",
  journal: "60-journal",
  lesson: "70-lessons",
};

/**
 * Minimal YAML frontmatter reader. The brain only ever uses scalars and flat
 * string lists, so a full YAML parser would be a dependency with no payoff.
 */
export function parseFrontmatter(raw: string): { frontmatter: Frontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) return { frontmatter: {}, body: raw };

  const frontmatter: Frontmatter = {};
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!field) continue;
    const key = field[1] as string;
    const value = (field[2] ?? "").trim();

    if (value.startsWith("[") && value.endsWith("]")) {
      frontmatter[key] = value
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim().replace(/^["']|["']$/g, ""))
        .filter((item) => item.length > 0);
    } else if (value === "") {
      frontmatter[key] = "";
    } else if (/^-?\d+(\.\d+)?$/.test(value)) {
      frontmatter[key] = Number(value);
    } else {
      frontmatter[key] = value.replace(/^["']|["']$/g, "");
    }
  }
  return { frontmatter, body: match[2] ?? "" };
}

export function serializeFrontmatter(frontmatter: Frontmatter): string {
  const lines: string[] = ["---"];
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      lines.push(`${key}: [${value.map((item) => JSON.stringify(String(item))).join(", ")}]`);
    } else if (typeof value === "number" || typeof value === "boolean") {
      lines.push(`${key}: ${value}`);
    } else {
      const text = String(value);
      lines.push(`${key}: ${/[:#]|^\s|\s$/.test(text) ? JSON.stringify(text) : text}`);
    }
  }
  lines.push("---", "");
  return lines.join("\n");
}

/** Blank forms, not findings: they would otherwise pollute every count. */
const EXCLUDED_FOLDERS = new Set(["templates"]);

export function listNotes(subfolder = ""): string[] {
  const root = subfolder ? resolveInBrain(subfolder) : brainRoot;
  if (!fs.existsSync(root)) return [];

  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory() && dir === brainRoot && EXCLUDED_FOLDERS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) {
        found.push(path.relative(brainRoot, full).split(path.sep).join("/"));
      }
    }
  };
  walk(root);
  return found.sort();
}

export function readNote(relativePath: string): ParsedNote {
  const file = resolveInBrain(relativePath);
  const raw = fs.readFileSync(file, "utf8");
  const { frontmatter, body } = parseFrontmatter(raw);
  return { relativePath: relativePath.split(path.sep).join("/"), frontmatter, body };
}

export function readAllNotes(subfolder = ""): ParsedNote[] {
  return listNotes(subfolder).flatMap((relativePath) => {
    try {
      return [readNote(relativePath)];
    } catch {
      return [];
    }
  });
}

export function writeNote(relativePath: string, contents: string): string {
  const file = resolveInBrain(relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, "utf8");
  return path.relative(brainRoot, file).split(path.sep).join("/");
}

export function noteExists(relativePath: string): boolean {
  return fs.existsSync(resolveInBrain(relativePath));
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Adds a link to the ticker's hub note, creating the hub if needed. The hub is
 * what lets a Bot pick up six months of history on a name in one read.
 */
export function updateTickerHub(ticker: string, link: { relativePath: string; type: string; date: string; verdict?: string; title: string }): string {
  const hubPath = `tickers/${ticker.toUpperCase()}.md`;
  const file = resolveInBrain(hubPath);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  if (!fs.existsSync(file)) {
    const header =
      serializeFrontmatter({ ticker: ticker.toUpperCase(), type: "hub", date: link.date }) +
      `\n# ${ticker.toUpperCase()}\n\nEvery note the fund has written about this name, newest last.\n\n## Notes\n\n`;
    fs.writeFileSync(file, header, "utf8");
  }

  const verdict = link.verdict ? ` - ${link.verdict}` : "";
  const entry = `- ${link.date} [${link.type}]${verdict} [[${link.relativePath.replace(/\.md$/, "")}|${link.title}]]\n`;
  const current = fs.readFileSync(file, "utf8");
  if (!current.includes(link.relativePath.replace(/\.md$/, ""))) {
    fs.appendFileSync(file, entry, "utf8");
  }
  return hubPath;
}
