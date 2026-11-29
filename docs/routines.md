# Routines, alerts, and keeping the brain in sync

Set these up only after the pipeline has worked by hand at least once. A
routine runs an unreliable process more often; it does not make it reliable.

## The three routines

Ask the Bot that should own each one. Manager owns all three.

### Weeknight scan

> Every weekday at 10 PM my time, scan the fund universe for names with
> something new: an earnings date, a fresh filing, or a move of more than 4
> percent. Run the pipeline only on those, at most three. Post the shortlist
> here. If nothing qualifies, say so in one line and stop. Do not place any
> order.

The "say so and stop" part matters. Without it, a Bot with nothing to report
will find something to report.

### Weekend strategy review

> Every Saturday at 9 AM, ask Strategist to backtest the setups we are
> currently using on the names we hold, using the backtest tool. Post a
> summary with the trade count, win rate, maximum drawdown, and buy-and-hold
> for each. Include every warning the tool returns. Do not place any order.

### Weekend outcome review

> Every Sunday at 9 AM, find every decision note 2, 4, or 8 weeks old with no
> outcome recorded. For each one, compare the call with what the price actually
> did, and record it with brain_outcome. Then run brain_stats and tell me
> whether any lesson candidates came up. Do not place any order.

This is the one that makes the fund improve. Without it the brain is an
archive, not a memory.

## Checking a routine

After creating one, open the routine and read **When to run**. If the schedule
does not match what you meant, choose **Edit** and say what to fix.

A new routine waits for its next scheduled time. To try it immediately, use
**Test**.

Schedules follow the time zone in Settings, under Bot.

## TradingView alerts

TradingView watches charts and tells Manager when something happens. The alert
starts the pipeline; it never places a trade.

1. Create a webhook routine on Manager:

   > Create a routine that runs when a webhook is called. When it fires, read
   > the JSON body, confirm the symbol is in the fund universe, verify the
   > claimed price and RSI with the technicals tool, and only then decide
   > whether the setup is worth the full pipeline. Post what you found. Never
   > place an order from an alert.

   Copy the webhook URL it gives you.

2. Open a chart in TradingView for a ticker in your universe.
3. Pine Editor, paste [`tradingview/alert-template.pine`](../tradingview/alert-template.pine),
   and choose **Add to chart**.
4. Create an alert: condition is the script, with **Any alert() function call**.
5. In the alert's Notifications tab, paste the webhook URL. Leave the message
   box empty, because the script sends its own JSON.

The payload carries the symbol, the setup, the price, RSI, ATR, and volume
against average. Manager re-checks all of it with its own tools, because a
webhook is an untrusted input.

Alerts fire once per bar close, so an intraday chart will be noisy. Start on
the daily chart.

## Keeping the brain on your PC

The brain lives in the repo on the Bot's computer. To read it in Obsidian:

1. Open `c:\Users\itayo\Documents\GitHub\Hedgefund\brain` as an Obsidian vault.
2. Install the **Obsidian Git** community plugin.
3. Set it to pull every 10 minutes, and to push your own changes.

Then ask Manager:

> After every pipeline run or routine, commit the brain folder and push it.

Now notes the Bots write appear in your Obsidian, and notes you write reach the
Bots on their next pull. The ticker hub notes under `tickers/` make the graph
view useful: every note about a name links back to one hub.

If both sides edit the same note, git will report a conflict. Resolve it in
Obsidian and tell Manager to pull again.

## Cost control

- Keep the universe narrow. Scanning 50 names costs far less than scanning
  3,000, and the quality is higher.
- Cap each routine, as the weeknight scan above does with "at most three".
- Do not leave routines running hourly while you are still tuning them.
- Check usage after the first week before adding more routines.

## The pilot

Run the fund for two to four weeks on paper before changing anything:

1. Keep to a handful of tickers.
2. Read every decision memo, including the rejections. The rejections are where
   you learn whether Red is any good.
3. Let the outcome review run for a month before you judge the results.
4. Only then widen the universe or raise the caps, in `server/src/config.ts`.

Judge the process, not the profit and loss. One month of paper results tells
you almost nothing about returns, but it tells you a lot about whether the
research is honest and the memos are worth reading.
