---
type: thesis
date: 2026-11-29
status: draft
---

# Fund thesis

The standing rules for the fund. Every Bot reads this before it starts work.
Review and edit it: this draft is a starting point, not a decision you made.

## Who does what

- **You (PM)** set the thesis, make every final call, and hold the confirmation
  code. No Bot can place an order without you.
- **Manager** runs the pipeline and talks to you.
- **Research** covers fundamentals, filings, and news.
- **Red** attacks every thesis and scores it.
- **Steffi** covers levels, trend, and entry timing.
- **Strategist** runs deterministic backtests.

## Universe

Two buckets, both held in code in `server/src/config.ts`. Nothing outside the
universe can reach an order.

1. **Large-cap US tech.** Roughly the top 50 by market value.
2. **AI infrastructure and neoclouds.** NBIS, CRWV, IREN, CIFR, APLD, GLXY,
   WULF, HUT.

To change the universe, edit `config.ts`, commit, and rebuild the server.

## Timeframe and style

- **Swing trades**, held days to weeks. Not day trading and not buy-and-hold.
- Long only on the first build. No shorting and no options.
- Limit orders only. A market order gives away the price, so it is refused.

## What a good idea looks like

An idea needs all four before it reaches a decision memo:

1. **A reason the business is worth more than the price implies.** Growth,
   margins, a contract, a product cycle. Written in one sentence.
2. **Numbers with sources.** A filing, a report, or a price series with a date.
3. **A survived red-team review.** Red scored it 6 or higher out of 10.
4. **A defined entry.** A level, a stop, and a target from Steffi.

## Risk rules

These are enforced in code; the values below must match `config.ts`.

| Rule | Value |
|---|---|
| Maximum per order | 2,000 USD |
| Maximum open positions | 8 |
| Maximum orders per day | 3 |
| Account | Alpaca PAPER only |
| Shorting | Not allowed |
| Options | Not allowed |
| Order type | Limit only |

Position sizing: risk about 1 percent of the paper account per trade, sized
from the distance between the entry and the stop, and never above the per-order
cap.

## How decisions are made

Most answers are "no". The point of the team is to reject ideas cheaply, not to
find a reason to trade. A decision memo that says "pass" is a success.

## Honesty rules

- Give a source and a date for every number.
- If you do not know, say so. Never estimate a figure and present it as fact.
- Anything unconfirmed is marked `unverified`, and Red treats it as unproven.
- Never claim a backtest result that did not come from the `backtest` tool.

## Review

Read this file again whenever a lesson in `70-lessons/` contradicts it. The
lessons are the record of what actually went wrong; this file should follow
them.
