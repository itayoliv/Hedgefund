#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { loadEnvFile } from "./env.js";
import backtest from "./tools/backtest.js";
import brainNote from "./tools/brain_note.js";
import brainOutcome from "./tools/brain_outcome.js";
import brainRead from "./tools/brain_read.js";
import brainSearch from "./tools/brain_search.js";
import brainStats from "./tools/brain_stats.js";
import diagnostics from "./tools/diagnostics.js";
import marketData from "./tools/market_data.js";
import news from "./tools/news.js";
import placeOrder from "./tools/place_order.js";
import portfolio from "./tools/portfolio.js";
import proposeOrder from "./tools/propose_order.js";
import secFilings from "./tools/sec_filings.js";
import technicals from "./tools/technicals.js";
import type { ToolModule } from "./tools/registry.js";

const tools: ToolModule[] = [
  diagnostics,
  marketData,
  technicals,
  news,
  secFilings,
  portfolio,
  backtest,
  brainRead,
  brainSearch,
  brainNote,
  brainOutcome,
  brainStats,
  proposeOrder,
  placeOrder,
];

await loadEnvFile();

const server = new McpServer(
  { name: "hedgefund", version: "0.1.0" },
  {
    instructions:
      "Tools for a one-person hedge fund running on an Alpaca PAPER account.\n\n" +
      "Rules that hold for every caller:\n" +
      "1. Numbers come from tools, never from memory. Cite the source and date of every figure.\n" +
      "2. If a tool cannot confirm something, say so rather than estimating it.\n" +
      "3. Research starts with brain_search and brain_read, so past work is not repeated.\n" +
      "4. Findings are filed with brain_note, which requires sources.\n" +
      "5. No order reaches the broker without the PM's confirmation code: propose_order sends the code to the " +
      "PM privately, and place_order needs it back. Never guess a code.",
  },
);

for (const tool of tools) {
  server.registerTool(tool.name, tool.config as never, tool.handler as never);
}

const transport = new StdioServerTransport();
await server.connect(transport);

// stdout belongs to the MCP protocol; anything human-readable goes to stderr.
process.stderr.write(`hedgefund MCP server ready with ${tools.length} tools (Alpaca PAPER)\n`);
