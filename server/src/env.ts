/**
 * Secrets come from the environment only. On the Grok Bot computer they are
 * set through secure secret cards, so they never appear in chat or in git.
 *
 * Read lazily: the process may start before the values are injected.
 */

/**
 * Loads `server/.env` when it exists, without overwriting anything already in
 * the environment. On Grok Bot hosting the secret cards win; locally the file
 * means no key has to sit in an MCP config that might get committed.
 */
export async function loadEnvFile(): Promise<void> {
  const [{ default: fs }, { default: path }, { serverRoot }] = await Promise.all([
    import("node:fs"),
    import("node:path"),
    import("./lib/paths.js"),
  ]);

  const file = path.join(serverRoot, ".env");
  if (!fs.existsSync(file)) return;

  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env) && value) process.env[key] = value;
  }
}

function read(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function require_(name: string, why: string): string {
  const value = read(name);
  if (!value) {
    throw new Error(
      `Missing ${name}. ${why} Set it as an environment variable on the server, ` +
        `or through a Grok Bot secure secret card. Never paste it into chat.`,
    );
  }
  return value;
}

export function alpacaCredentials(): { keyId: string; secretKey: string } {
  return {
    keyId: require_("ALPACA_KEY_ID", "Alpaca PAPER key ID is needed for market data and the paper account."),
    secretKey: require_("ALPACA_SECRET_KEY", "Alpaca PAPER secret key is needed for market data and the paper account."),
  };
}

export function telegramCredentials(): { botToken: string; chatId: string } {
  return {
    botToken: require_("TELEGRAM_BOT_TOKEN", "Telegram delivers the one-time order confirmation code to you."),
    chatId: require_("TELEGRAM_CHAT_ID", "Telegram delivers the one-time order confirmation code to you."),
  };
}

/** Used by the diagnostic tool: reports presence, never values. */
export function secretStatus(): Record<string, boolean> {
  return {
    ALPACA_KEY_ID: read("ALPACA_KEY_ID") !== undefined,
    ALPACA_SECRET_KEY: read("ALPACA_SECRET_KEY") !== undefined,
    TELEGRAM_BOT_TOKEN: read("TELEGRAM_BOT_TOKEN") !== undefined,
    TELEGRAM_CHAT_ID: read("TELEGRAM_CHAT_ID") !== undefined,
  };
}
