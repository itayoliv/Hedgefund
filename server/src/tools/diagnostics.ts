import { z } from "zod";
import { CONFIG } from "../config.js";
import { secretStatus } from "../env.js";
import { brainRoot, serverRoot } from "../lib/paths.js";
import { guard, ok, type ToolModule } from "./registry.js";

const tool: ToolModule = {
  name: "diagnostics",
  config: {
    title: "Server configuration and readiness",
    description:
      "Reports the fund's configured limits, which secrets the server can see (presence only, never values), " +
      "and where the brain vault is. Run this first after any setup change to confirm the server is wired up.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  handler: guard(async () => {
    const secrets = secretStatus();
    const missing = Object.entries(secrets)
      .filter(([, present]) => !present)
      .map(([name]) => name);

    return ok({
      account: "Alpaca PAPER only",
      alpacaBaseUrl: CONFIG.alpacaBaseUrl,
      serverRoot,
      brainRoot,
      universeSize: CONFIG.universe.length,
      limits: {
        maxOrderUsd: CONFIG.maxOrderUsd,
        maxOpenPositions: CONFIG.maxOpenPositions,
        maxOrdersPerDay: CONFIG.maxOrdersPerDay,
        allowShort: CONFIG.allowShort,
        allowOptions: CONFIG.allowOptions,
        orderTypes: CONFIG.orderTypes,
        proposalTtlMinutes: CONFIG.proposalTtlMinutes,
      },
      secretsPresent: secrets,
      missingSecrets: missing,
      ready: missing.length === 0,
      note:
        missing.length === 0
          ? "All secrets are visible to the server."
          : `The server cannot use these yet: ${missing.join(", ")}. Set them as environment variables or Grok Bot secret cards.`,
    });
  }),
};

export default tool;
