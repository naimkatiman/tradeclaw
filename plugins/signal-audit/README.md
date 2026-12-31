# Signal Channel Audit

Find out whether copying a trading signal channel would really have made money, before you pay for it.

Give the assistant a public Telegram channel link, the channel's Telegram Desktop export, or a CSV of its calls, and ask "Is this channel worth it?" It replays every call on real prices, twice:

- **as posted:** filled at the entry the channel wrote, which is the record the channel implies;
- **as a follower:** filled a minute later at the market price, which is what you could actually get.

Both after costs. The gap between them is what a channel's own record doesn't show.

## What it checks

- **The result after costs**, for a follower and as posted, with the win rate over the calls that had a stop.
- **Luck:** whether a record this good could come from calls with no edge, and whether random entries in the same market and days did as well.
- **Red flags:** calls with no stop, late entries, calls edited after posting, deleted posts, and "target hit" posts that the prices don't support.

"Could be luck" is a common and honest answer. It measures calls, not people, and it is not investment advice.

## What it runs and what it sends

The skill runs the TradeClaw signal audit included in this plugin, with Node.js 18.17 or newer. It reads only the file or channel you point it at. To price each call it downloads candles for that market and time from free public sources (Binance, OKX, Bybit, Yahoo Finance); nothing else about your file leaves your computer. With your own candles (`--candles`) it makes no price requests for the markets that have a candle file. A `t.me` link is read from Telegram's public web page of that channel. It needs no account or key and places no orders.

The assistant you use still sees what you share with it, under its own privacy terms. See [PRIVACY.md](PRIVACY.md).

## Install in Claude Code

    /plugin marketplace add naimkatiman/tradeclaw
    /plugin install signal-audit@tradeclaw

Or from a terminal: `claude plugin marketplace add naimkatiman/tradeclaw`, then `claude plugin install signal-audit@tradeclaw`.

On a phone, or without an assistant: https://tradeclaw.win/audit

## Help

Source, full documentation and issues: https://github.com/naimkatiman/tradeclaw (the audit lives in `packages/signal-audit`).

MIT licensed. Made by Naim Katiman.
