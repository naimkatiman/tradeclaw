# tradeclaw-signal-audit

**Check a signal channel before you pay for it.** Feed it a Telegram channel export or a CSV of calls. It replays every call on real prices and tells you what a follower would actually have got, after costs.

```text
TradeClaw signal audit: Demo Gold Signals (synthetic)
153 calls found in 284 messages, 2026-01-05 to 2026-03-19

                               As posted   As a follower
  Win rate (target first)            64%             64%
    incl. calls with no stop         70%             70%
  Avg result, before costs        +0.41R          +0.03R
  Avg cost                        −0.04R          −0.03R
  Avg result, after costs         +0.38R           0.00R
  1%-risk account                   +59%              0%
  Worst drawdown                     −5%             −6%
  Scored calls                       126             124

R is a result divided by the distance from entry to stop: −1R is a full stop-out, +2R is twice what the stop risked.
Rough 95% range for a follower's average after costs: −0.15R to +0.16R per call, from these 124 calls, with each day's calls taken together. A few outsized results can make the real range wider; the luck test is the stricter check.
Costs charged per round trip: metals 0.01% of the position, typical retail spread and fees. Set one cost for every call with --cost.

Red flags
  - 18% of calls had no stop loss; the furthest one went 6.8% against a follower while open (XAUUSD, 2026-03-13), 25.1 times the channel's usual stop distance
  - a follower's entry was more than 0.25R worse than the posted entry on 61% of calls (median +0.35R)
  - 12 calls were edited after posting (Telegram keeps only the edited text)
  - 19 message ids are missing from the export, which usually means deleted posts; if 10 were calls, as often as in the rest of the channel, and all lost, a follower's average would be −0.07R per call
  - the channel posted 64 "target hit" updates and 17 "stop hit" updates, against 45 measured losses
  - 7 calls got a "target hit" reply after, as posted, they had already hit the stop
  - 28 of 45 losing calls (as posted) got no result reply or note, against 43 of 106 winning calls
  - as posted the calls look +0.37R per call better than a follower could get

Following these calls roughly broke even after costs (0.00R per call), over 124 scored calls (win rate 64%).
```

That output is the built-in synthetic demo (`--demo`): an invented channel on generated prices, so you can see the report without a file or a network connection. The point it makes is the one real channels hide: **the same calls look profitable as posted and earn nothing for the people copying them**, because the posted entry is a price nobody following could still get.

## For AI assistants and scripts

One job: say whether copying a trading signal channel's calls made money after costs. Input: a public `t.me/name` link, a Telegram Desktop export, or a CSV of calls. It measures calls, not the people behind them.

```bash
node packages/signal-audit/bin/audit.mjs t.me/channelname --brief   # or result.json, ChatExport/, calls.csv
```

`--brief` prints a short JSON answer (under 4 KB): `status` (`lost_after_costs`, `break_even`, `made_money_could_be_luck`, `made_money_random_entries_did_as_well`, `made_money_too_close_to_random_to_tell`, `made_money_beyond_luck` (beats zero and random entries in the same market), `made_money_not_compared_with_random`, `too_few_calls` (not a clear loss, on under 30 scored calls), `not_enough_data`), a one-sentence `summary`, the follower's and the posted average in R after costs, how many calls were found and scored, the dates, red flags, warnings and the costs used. `"synthetic": true` marks the demo.

Exit codes: `0` audited, whatever the result; `1` bad input or no calls found; `2` a source could not be reached: no prices for any call, or no answer from t.me. A failure always says why, and with `--brief` or `--json` it also prints `{"ok": false, "exit_code": ..., "error": "..."}`. With no internet, give your own candles with `--candles DIR`.

## Run it

Node 18.17 or newer. From a clone of this repo:

```bash
node packages/signal-audit/bin/audit.mjs --demo
node packages/signal-audit/bin/audit.mjs result.json        # Telegram export (JSON)
node packages/signal-audit/bin/audit.mjs ChatExport/        # Telegram export (HTML, every page)
node packages/signal-audit/bin/audit.mjs calls.csv          # your own list
node packages/signal-audit/bin/audit.mjs t.me/channelname   # a public channel, no export
```

Each run writes `tradeclaw-audit/report.html` (open it in a browser), `audit.json` (every call, every number) and `badge.svg`.

No API keys. No dependencies. Prices come from Binance (crypto, with OKX and Bybit for coins Binance doesn't list) and Yahoo Finance (forex, gold, indices, stocks). Your file never leaves your machine; only a symbol and a time window go out, to download candles. Candles are cached in `~/.cache/tradeclaw-audit`, so a second run is instant.

### Or just give it the channel's link

A public channel shows its newest posts on a web page (`t.me/s/channelname`), so the audit can read them straight from the link, with no export. It reads up to the newest 600 or so posts and says so when older posts are left out. Edited posts and gaps in the message ids (deleted posts) are flagged the same way as in an export. Private channels and invite links have no such page: export those.

The same works in the browser at [tradeclaw.win/audit](https://tradeclaw.win/audit), on a phone too, and `tradeclaw.win/audit?channel=channelname` opens a ready audit you can send to someone.

### Watch a channel

A channel can delete a losing call, or move its stop, after you have seen it. Telegram keeps only the latest version, so one audit can see that a post was edited but not what it said. Watching fixes that:

```bash
node packages/signal-audit/bin/audit.mjs t.me/channelname --watch
```

The first run keeps every call as it is now in `tradeclaw-audit/watch.json`. Each later run lists the calls deleted or changed since you first saw them, before and after, and scores them as first posted. On [tradeclaw.win/audit](https://tradeclaw.win/audit) the same is a "Watch this channel" button, kept in your own browser. Nothing is stored on a server.

### Get a Telegram export

Telegram Desktop → open the channel → ⋮ → **Export chat history** → untick photos and videos → Export. Point the audit at what it saves:

- **Machine-readable JSON** (`result.json`): the best choice, because it marks edited posts.
- **HTML**, Telegram's default (`messages.html`, then `messages2.html` and on, 1000 posts each): give the folder or any one page, and every page is read. HTML does not mark edits, so the report says edits were not checked. Older exports leave the time zone out of post times; pass `--tz +08:00` (the exporting computer's zone) for those.

The parser reads the formats channels actually use:

```text
XAUUSD BUY NOW @ 2345        🔥GOLD SELL 2361-2364🔥       #BTC Long Entry: 64200 - 63800
SL 2338                      ✅TP 2358  ✅TP 2355          Targets: 65000, 66000
TP1 2350  TP2 2355           ❌SL 2368                     Stoploss: 62900

GBPJPY SELL LIMIT 191.20 SL 191.80 TP 190.40     Gold beli sekarang 2340 SL 2333 TP 2348
```

Chatter, promos and "TP1 hit ✅ +50 pips" updates are not counted as calls. The updates are counted separately and compared with the measured results.

### Or write a CSV

```csv
time,symbol,side,entry,sl,tp,tp2
2026-03-10 14:05,XAUUSD,BUY,2345,2338,2350,2355
2026-03-10 15:00,EURUSD,SELL LIMIT,1.0900,1.0930,1.0850,
2026-03-11 09:00,BTCUSDT,LONG,64200,62900,65000,66000
```

Times without an offset are UTC; pass `--tz +08:00` if yours are Malaysia/Singapore time. Header names are flexible (`date`, `pair`, `direction`, `stop_loss`, `take_profit`, `entry_high` for a zone...). Comma, semicolon or tab separated.

## What it measures

| | |
|---|---|
| **As posted** | Every call filled at its stated entry, at the moment it was posted. The result the channel implies. |
| **As a follower** | Filled at the market price 60 seconds after the post (`--delay`). The result you could actually get. |
| **Late entries** | How far the market had already moved past the stated entry, in R. |
| **Missing stops** | Calls with no stop loss have no defined risk. Counted, not scored. |
| **Edited calls** | Telegram keeps only the edited text under the original time, so a call edited after the fact is scored with its edited levels. Each one is flagged. |
| **Deleted posts** | Channel message ids are sequential; ids missing from the export are usually deleted posts. |
| **Claims vs results** | "TP hit" and "SL hit" posts counted against the measured outcome. |
| **Luck, and a rising market** | Whether a result this good could come from calls with no edge after costs, and whether the calls beat random entries in the same market. In a strong uptrend random buys make money too; the second test replays every call up to 1,000 times on the command line and fewer on the web page (never under 200) at random moments in the same weeks (from the days after each call, and the week before it where other calls leave a gap), with the same stop and target distances, costs and bar size, and asks how often random did as well. When that share is too close to 5% to call on this many rounds, it says borderline. `node packages/signal-audit/scripts/random-entries-check.mjs` shows how often each test is fooled on simulated markets. |
| **Costs** | Typical retail round trip, as a share of the position: crypto 0.12%, gold 0.01%, FX 0.015%, indices 0.01%, stocks 0.05%. Every number is also shown before costs. Change it with `--cost`. |

R is the result divided by the distance from entry to stop, so a call that risks 10 pips and makes 20 is +2R. A trade ends at the stop or the first target, whichever price touches first. Channels that post a ladder of targets (TP 4193 / 4196 / 4199 ...) can be scored the way they're meant to be traded with `--manage ladder`: the position is split across every target and the stop moves to entry after the first one fills. When both are inside the same candle the order is unknown, so the stop is assumed and the trade is flagged; finer candles settle it. Gaps through a stop exit at the worse price; gaps through a target are not credited. In the candle where a limit order fills, a target counts only if the candle also closes beyond it, because the rest of the candle may be from before the fill. Trades open after 7 days (`--hold`) are closed at the last price.

### Honest limits

- **Price feed vs your broker.** Gold, oil and indices on Yahoo are futures (COMEX gold for XAUUSD), which trade a few dollars away from the spot price channels quote. The audit estimates that gap from the channel's own entries (median over nearby calls) and shifts the candles. That can absorb part of a channel's lateness, so late-entry numbers on these markets are a floor. For exact results, export your broker's 1-minute candles from MT4/MT5 and pass `--candles DIR` (one `SYMBOL.csv` per market).
- **Bar size.** Yahoo serves 1-minute bars for about the last 30 days, 5-minute for 60 days, hourly for about two years. Older calls resolve on coarser bars and more of them come out "same-bar".
- **One trade at a time.** The equity line takes calls in order at a fixed risk each. It does not model overlapping positions, leverage, margin calls or swap.
- **It audits calls, not people.** A bad score says these calls, followed this way, lost money. It does not prove intent.

## Share the result

When a channel ends above zero, the report also says whether that could be luck. A channel with no skill ends above zero about half the time, so the badge stays amber ("could be luck") until luck alone would explain the result less than 5% of the time. Calls that overlap share the same stake, so posting one trade many times adds no evidence, and a call that is still open, or was edited after posting, counts as a loss. Deleted posts leave no result to count: the report flags the missing message ids, so read a good result next to that number.

`badge.svg` is a small image for a README, a review or a channel bio. Every report carries a SHA-256 fingerprint of the parsed calls, so anyone with the same export can re-run the audit and check they get the same calls and the same numbers.

## Use it as a library

```js
import { parseTelegramExport, runAudit, renderHtml } from 'tradeclaw-signal-audit';

const { calls, channel } = parseTelegramExport(JSON.parse(text));
const audit = await runAudit(calls, { costPct: 0.03, fillDelayMs: 120_000 });
console.log(audit.scorecard.follower.avgNetR);
```

`runAudit` accepts `fetchCandles` to plug in any price source.

## Why this exists

[TradeClaw](https://github.com/naimkatiman/tradeclaw) publishes its own signal ledger, and its own calls lose money after costs. That record is public. This tool holds anyone else's calls to the same standard.

MIT licensed. Not financial advice.
