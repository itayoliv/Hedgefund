/**
 * Starts the built server over stdio, lists its tools, and calls the two
 * tools that need no network or secrets. Run with: node test/smoke-handshake.mjs
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.resolve(here, "..", "dist", "index.js");

const child = spawn(process.execPath, [entry], { stdio: ["pipe", "pipe", "pipe"] });
const pending = new Map();
let buffer = "";

child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      resolve(message);
    }
  }
});

child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));

let nextId = 1;
function send(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 20000);
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
}

const failures = [];
function check(label, condition, detail = "") {
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` - ${detail}` : ""}`);
  if (!condition) failures.push(label);
}

try {
  const init = await send("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "smoke", version: "0" },
  });
  check("initialize", init.result?.serverInfo?.name === "hedgefund", init.result?.serverInfo?.name);
  notify("notifications/initialized", {});

  const list = await send("tools/list", {});
  const tools = list.result?.tools ?? [];
  const names = tools.map((tool) => tool.name).sort();
  console.log(`      tools: ${names.join(", ")}`);
  check("14 tools registered", tools.length === 14, String(tools.length));

  const placeOrder = tools.find((tool) => tool.name === "place_order");
  check("place_order is marked destructive", placeOrder?.annotations?.destructiveHint === true);
  const marketData = tools.find((tool) => tool.name === "market_data");
  check("market_data is marked read-only", marketData?.annotations?.readOnlyHint === true);

  const diagnostics = await send("tools/call", { name: "diagnostics", arguments: {} });
  const diagnosticsText = diagnostics.result?.content?.[0]?.text ?? "";
  check("diagnostics reports the paper endpoint", diagnosticsText.includes("paper-api.alpaca.markets"));
  check("diagnostics does not leak secret values", !/APCA|[A-Z0-9]{20,}/.test(diagnosticsText));

  const escape = await send("tools/call", {
    name: "brain_read",
    arguments: { path: "../../../../Windows/System32/drivers/etc/hosts" },
  });
  const escapeText = escape.result?.content?.[0]?.text ?? "";
  check("brain_read refuses a path outside the vault", escape.result?.isError === true && /escapes the brain/.test(escapeText), escapeText.slice(0, 80));

  const thesis = await send("tools/call", { name: "brain_read", arguments: { path: "00-thesis/fund-thesis.md" } });
  check("brain_read returns the fund thesis", (thesis.result?.content?.[0]?.text ?? "").includes("Fund thesis"));

  const search = await send("tools/call", { name: "brain_search", arguments: { query: "thesis" } });
  check("brain_search runs over the vault", !search.result?.isError);

  const badNote = await send("tools/call", {
    name: "brain_note",
    arguments: {
      type: "research",
      ticker: "NVDA",
      title: "Note with a sourceless claim",
      body: "This body is long enough to pass the minimum length check for the note body field.",
      sources: ["someone said so"],
    },
  });
  check(
    "brain_note refuses a source with no date",
    badNote.result?.isError === true,
    (badNote.result?.content?.[0]?.text ?? "").slice(0, 60),
  );

  const outsideUniverse = await send("tools/call", { name: "technicals", arguments: { symbol: "GME" } });
  check("tools refuse a symbol outside the universe", outsideUniverse.result?.isError === true);
} catch (error) {
  console.error(error);
  failures.push(String(error));
} finally {
  child.kill();
}

console.log(failures.length === 0 ? "\nAll smoke checks passed." : `\n${failures.length} check(s) failed.`);
process.exit(failures.length === 0 ? 0 : 1);
