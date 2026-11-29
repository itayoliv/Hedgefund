# One-person hedge fund

A research team that runs in [Grok Bot](https://x.ai/bot), on tools whose rules
live in code rather than in prompts.

You are the portfolio manager. Five Bots do the work, and none of them can
place a trade without a confirmation code that only reaches your phone.

| Bot | Job |
|---|---|
| **Manager** | Chief of staff. The Bot you talk to. Runs the pipeline. |
| **Research** | Fundamentals, SEC filings, news. Builds the thesis. |
| **Red** | Red team. Tries to break the thesis and scores it. |
| **Steffi** | Technical analysis. Levels, trend, stop, entry timing. |
| **Strategist** | Deterministic backtests. |

```mermaid
flowchart TD
    PM[You_PM] --> Manager
    TV[TradingView_alert] --> Manager
    Routines[Scheduled_routines] --> Manager
    Manager --> Research --> Red
    Red -->|score 6 or more| Steffi
    Red -->|rejected| Brain[Corporate_brain]
    Steffi --> Memo[Decision_memo] --> PM
    PM -->|approve| Gate[Order_gate]
    Gate -->|code to your phone| You[Telegram]
    You -->|code| Gate
    Gate -->|paper only| Alpaca[Alpaca_paper]
    Strategist --> Brain
    Gate --> Brain
```

## Why the rules are in code

A language model will agree with you. Asked whether a trade is a good idea,
after you have said you like it, it will find reasons. So the things that must
not bend are not written as instructions:

- **Paper only.** `paper-api.alpaca.markets` is the only endpoint in the
  project. The live one does not appear anywhere.
- **The order gate.** A model can propose an order. It cannot approve one. The
  6-digit code goes to your Telegram and is never returned to the model.
- **Hard caps.** Per-order size, open positions, orders per day, no shorting,
  no options, limit orders only. Checked when an order is proposed and checked
  again before it is sent.
- **Real indicators and real backtests.** Computed in code. A model asked to
  estimate an RSI or a historical return will produce a confident invention.
- **Sources required.** A brain note without a dated source is refused.

[28 unit tests](server/test) cover the refusals: wrong code, expired, reused,
locked, over cap, outside the universe, short, market order.

## The corporate brain

`brain/` is an Obsidian vault and the fund's memory.

Research is filed with sources, red-team verdicts are tagged with reusable
reasons, and every trade is journalled. Each ticker gets a hub note linking its
whole history, so work starts from what is already known.

The loop that makes it worth having: every weekend, decisions 2, 4, and 8 weeks
old are scored against what the price actually did. `brain_stats` counts the
recurring rejection reasons and mistakes, and those become lessons in
`70-lessons/` that Research and Red read before they start. Checks move earlier
over time on their own.

## The tools

| Tool | What it does |
|---|---|
| `diagnostics` | Configured limits and which secrets the server can see. |
| `market_data` | Price bars and the latest snapshot. |
| `technicals` | Moving averages, RSI, ATR, swing levels, stop, sizing. |
| `news` | Recent headlines with publisher and timestamp. |
| `sec_filings` | EDGAR filings and reported XBRL financials. |
| `portfolio` | Paper account, positions, and remaining room under the caps. |
| `backtest` | Simulation over real bars, with costs and warnings. |
| `brain_read` / `brain_search` | Read and search the vault. |
| `brain_note` | File a note. Refuses one without dated sources. |
| `brain_outcome` | Score a past decision against what happened. |
| `brain_stats` | Count patterns and suggest lessons. |
| `propose_order` | Check an order, send the code to your phone. |
| `place_order` | Place it, with the code. Marked destructive. |

## Getting started

1. [docs/grokbot-setup.md](docs/grokbot-setup.md): keys, repo, Bots, connector,
   skills, and a first end-to-end test.
2. [docs/routines.md](docs/routines.md): scheduled scans and reviews,
   TradingView alerts, Obsidian sync, and the paper pilot.
3. [brain/00-thesis/fund-thesis.md](brain/00-thesis/fund-thesis.md): edit this
   first. It is your rules, and every Bot reads it.

## Local development

```bash
cd server
npm ci
npm run build
npm test                      # 28 unit tests
node test/smoke-handshake.mjs # starts the server, lists tools, checks refusals
```

Copy `.env.example` to `server/.env` for local runs. The server loads it
automatically and `.gitignore` keeps it out of the repo.

`.cursor/mcp.json` registers the server in Cursor, so you can try the tools
here before connecting them to Grok Bot.

## Changing the rules

The universe and every limit live in
[`server/src/config.ts`](server/src/config.ts). Edit, commit, push, and tell
Manager to pull and rebuild. They cannot be changed by asking a Bot.

## Limits worth knowing

- Paper trading only. Treat it as a research system, not a trading system.
- Backtests over one symbol and one period are not evidence. The tool says so
  in its own output.
- All your Bots share one cloud computer and can read these keys and notes.
- This is not investment advice, and none of it is a substitute for your own
  judgement. The point of the design is to make the team argue with you, not to
  replace you.
