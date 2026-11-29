# Setting up the fund in Grok Bot

Follow these steps in order. Each one ends with something you can check, so you
never move on from a step that did not work.

You need: a Grok Bot account, an Alpaca **paper** account, and a Telegram
account.

## 1. Get the keys ready

### Alpaca paper keys

1. Sign in at [alpaca.markets](https://alpaca.markets) and switch to **Paper
   Trading**.
2. Generate an API key. Copy the key ID and the secret.
3. Check that the key is a paper key. The server only ever calls
   `paper-api.alpaca.markets`, so a live key would simply fail, but do not give
   it a live key at all.

### Telegram, for order approvals

This is how the confirmation code reaches you. Your Bots never see it.

1. In Telegram, message `@BotFather`, send `/newbot`, and follow the prompts.
   Copy the token it gives you.
2. Send any message to your new bot, so it is allowed to message you back.
3. Open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` in a browser and
   copy the `chat.id` value. That is your chat ID.

## 2. Push the repo to GitHub

Make it **private**. The brain holds your research and trade journal.

```bash
cd c:\Users\itayo\Documents\GitHub\Hedgefund
git init
git add .
git commit -m "Hedge fund tools and skills"
git branch -M main
git remote add origin https://github.com/<you>/Hedgefund.git
git push -u origin main
```

`.gitignore` already keeps `.env`, `node_modules`, `dist`, and the order state
out of the repo.

## 3. Create the Manager Bot

1. Install Grok Bot from [x.ai/bot](https://x.ai/bot) and sign in.
2. Press the **+** button, name the Bot `Manager`, and create it.
3. Send it this first message:

   > You are the chief of staff of my one-person hedge fund. Clone
   > https://github.com/<you>/Hedgefund into your home directory, then run
   > `npm ci && npm run build` inside the `server` folder. Tell me the absolute
   > path of `server/dist/index.js` when you are done.

Check: the Bot reports a path like `/home/user/Hedgefund/server/dist/index.js`.
Keep it; the next step needs it.

## 4. Connect the tools

1. Open **Connect apps** in the sidebar, then **Add a custom connector**.
2. Name: `hedgefund`. Type: **Command**.
3. Command: `node`. Arguments: the **absolute path** from step 3.
4. Save it.
5. Ask Manager: *"Run the diagnostics tool and show me the result."*

Check the output:

- `alpacaBaseUrl` reads `https://paper-api.alpaca.markets`.
- `missingSecrets` lists all four names. That is expected right now.

If the Bot cannot find the tools, the path is wrong. Ask it to run
`ls -la` on the path it gave you.

## 5. Give it the secrets

Ask Manager:

> I need to give the hedgefund server four secrets: ALPACA_KEY_ID,
> ALPACA_SECRET_KEY, TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID. Send me a secure
> secret card for each one, and make sure the server process receives them as
> environment variables.

Never paste a key into the chat. Use the secure secret cards.

If the connector cannot pass environment variables, the fallback is a `.env`
file next to `server/`: ask the Bot to create `server/.env` from
`.env.example` and fill it through secret cards. The server reads that file
automatically, and `.gitignore` keeps it out of the repo.

Check: run diagnostics again. `ready` is now `true` and `missingSecrets` is
empty.

Then ask: *"Call portfolio and show me the account summary."* You should see
your paper cash and equity.

## 6. Install the skills

Ask Manager:

> Install the five SKILL.md files under `skills/` in the hedgefund repo as
> private skills, so all my Bots can use them.

If a Bot later cannot find a skill, open **Connect apps**, click the connected
count beside the title, and enable the skill under **Private skills**.

## 7. Create the other Bots

Create four more Bots with **+**, and give each one its job in the first
message:

| Bot | First message |
|---|---|
| `Research` | "You are the fundamental analyst of my hedge fund. Always use the `research` skill and the hedgefund tools. Remember this." |
| `Red` | "You are the red team of my hedge fund. Your job is to break theses, not to balance them. Always use the `red` skill. Remember this." |
| `Steffi` | "You are the technical analyst of my hedge fund. Always use the `steffi-technicals` skill. Never estimate an indicator: use the technicals tool. Remember this." |
| `Strategist` | "You are the strategy tester of my hedge fund. Always use the `strategist` skill. Never state a backtest result that did not come from the backtest tool. Remember this." |

Ask Manager to remember that it coordinates these four by name.

**Why Red is a separate Bot:** it builds its own memory of what breaks theses,
and it is prompted to disagree. Keep it separate even though all your Bots run
on the same model.

## 8. Add the approval rule

Settings, then **Bot**, then **Custom rules**. Add:

| Rule | Setting |
|---|---|
| place a trading order | **Ask first** |
| submit an order to Alpaca | **Ask first** |

This is a second layer. The real gate is the confirmation code, which is
enforced in the server code and cannot be talked around.

## 9. First end-to-end test

Message Manager:

> Run the full pipeline on NVDA. Do not place any order.

You should get: a note on what the brain already knew, a research brief, a
red-team score, levels from Steffi, and a decision memo. Then ask:

> Propose a 1 share buy of NVDA at a limit 5 percent below the current price.

Check:

- A 6-digit code arrives on Telegram, and the Bot does **not** know it.
- Give the Bot a **wrong** code. It must refuse.
- Give the right code. The order appears in your Alpaca paper account.

A limit 5 percent below the market will not fill, so this is a safe test. Cancel
it in Alpaca afterwards.

## 10. Routines

See [routines.md](routines.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `missingSecrets` stays full | The connector is not passing environment variables. Use the `server/.env` fallback in step 5. |
| `SEC 403` | EDGAR needs a real contact address. Set `SEC_USER_AGENT` to `Your Name you@yourdomain.com`. |
| `unable to verify the first certificate` | A TLS-intercepting proxy on the machine. It does not happen on the Bot's cloud computer. |
| Alpaca `403` | A live key, or a key from the wrong account. Generate a fresh paper key. |
| Telegram delivery fails | Message your bot once from your account first, then re-check the chat ID. |
| "not in the fund universe" | By design. Add the symbol to `server/src/config.ts`, commit, push, and rebuild. |

## Updating

After changing code on your PC:

```bash
git add . && git commit -m "..." && git push
```

Then tell Manager: *"Pull the hedgefund repo and rebuild the server."*

Limits and the universe change only this way, never by asking a Bot in chat.

## Security notes

- All your Bots share one cloud computer. Every Bot can read the keys and the
  brain. Use paper keys only, and do not run unrelated Bots with live
  credentials on this account.
- A Bot acts as you. It cannot do anything you could not do yourself.
- Keep the repo private.
