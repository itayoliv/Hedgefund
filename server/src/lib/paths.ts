import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { CONFIG } from "../config.js";

/** Directory of the running server build (server/dist or server/src under tsx). */
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** server/ root, whether running from dist/lib or src/lib. */
export const serverRoot = path.resolve(moduleDir, "..", "..");

export const brainRoot = path.resolve(serverRoot, CONFIG.brainRoot);
export const stateDir = path.resolve(serverRoot, CONFIG.stateDir);

/**
 * Resolve a caller-supplied path inside the brain, refusing anything that
 * escapes it through "..", an absolute path, or a symlinked parent.
 */
export function resolveInBrain(relativePath: string): string {
  const cleaned = relativePath.replace(/^[/\\]+/, "");
  const resolved = path.resolve(brainRoot, cleaned);
  const realBrain = fs.existsSync(brainRoot) ? fs.realpathSync(brainRoot) : brainRoot;
  const probe = fs.existsSync(resolved) ? fs.realpathSync(resolved) : resolved;

  const withSep = realBrain.endsWith(path.sep) ? realBrain : realBrain + path.sep;
  if (probe !== realBrain && !probe.startsWith(withSep)) {
    throw new Error(`Path escapes the brain vault: ${relativePath}`);
  }
  return resolved;
}

export function ensureStateDir(): string {
  fs.mkdirSync(stateDir, { recursive: true });
  return stateDir;
}
