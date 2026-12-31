---
name: check-signal-channel
description: Checks whether a trading signal channel or group really makes money for the people who copy it. Use when the user shares a Telegram channel link (t.me/...), a Telegram Desktop export (result.json, or messages.html and its folder) or a CSV of buy and sell calls, or asks whether a gold, forex or crypto signal provider is legit, worth paying for, or deletes its losing calls. Replays every call after costs, at the posted price and at the price a follower could get, and flags missing stops, late entries, edited calls and deleted posts. Not for live prices, trade ideas, generating signals or placing trades.
license: MIT
---

# Check a signal channel

Runs with Node.js 18.17 or newer: check `node --version` first, and below that say so and stop. The user's file stays on the machine: only each call's market and dates go out, to download candles from Binance, OKX, Bybit or Yahoo Finance, unless the user gives candles.

## 1. Run it

The command line is `scripts/bin/audit.mjs` inside this skill's folder. Call it by its full path, because the user's files are usually somewhere else.

| The user has | Command |
|---|---|
| A public channel link | `node <skill>/scripts/bin/audit.mjs t.me/NAME --brief` |
| A Telegram Desktop export | `node <skill>/scripts/bin/audit.mjs result.json --brief` (or the export folder, or `messages.html`) |
| A CSV of calls (time, symbol, side, entry, sl, tp) | `node <skill>/scripts/bin/audit.mjs calls.csv --tz +08:00 --brief` |
| Their own candles, or no internet | add `--candles DIR`, one `SYMBOL.csv` per market (MT5 or TradingView exports work) |

- `--brief` prints a short JSON answer. Run once more without it, with `--out DIR`, when the user wants the full report (`report.html`, every call).
- Only if the channel tells followers to split their position across targets and move the stop to entry, add `--manage ladder`. Otherwise report the default run.
- Costs default by market (gold 0.01%, forex 0.015%, crypto 0.12% of the position, round trip). If the user knows their broker's round-trip cost, rerun with `--cost PCT` and say whether the answer changes. `--cost` replaces the default for every market, so for a crypto channel use more than 0.12, not less.
- `--tz` sets the time zone of CSV times without an offset, and of candle files too (MT5 exports are often in broker time).

Exit 0 means the audit ran, whatever the result. 1 means the input was wrong or held no calls, 2 means a source could not be reached: no prices for any call, or no answer from t.me. Both come with a sentence saying why: fix it from the sentence and run again. For 2, ask for candles or point the user to https://tradeclaw.win/audit, which works on a phone.

## 2. Read the answer

- `status`: `lost_after_costs`, `break_even`, `made_money_could_be_luck`, `made_money_random_entries_did_as_well`, `made_money_too_close_to_random_to_tell`, `made_money_not_compared_with_random`, `made_money_beyond_luck`, `too_few_calls` (not a clear loss, on under 30 scored calls) or `not_enough_data`. Only `made_money_beyond_luck` is evidence of skill, and even that is not a promise.
- `follower` is the answer: what copying the calls a minute late got, after costs. `as_posted` is what the channel implies. A big gap between them means the posted entries were prices a follower could no longer get a minute after the post.
- R is the result divided by the distance from entry to stop. +0.14R means 14% of the amount risked on each call.
- `calls.scored` counts calls with a stop and prices. Calls with no stop are left out of the averages and the win rate; `win_rate_counting_no_stop_calls` shows how much they flatter it. Copying calls with no stop carries more risk than any number here shows.
- `red_flags` and `warnings` hold the rest: deleted posts, edits, "target hit" posts the prices don't support, a short sample, missing prices.

## 3. Tell the user

Give the follower's result after costs, how many calls were scored and for which dates, the luck and random-entries result in plain words, and the red flags. Say what would settle it if the answer is not clear. It measures calls, not the people who run the channel, so don't call anyone a scammer. Never say a channel or strategy will make money. This is research, not investment advice.
