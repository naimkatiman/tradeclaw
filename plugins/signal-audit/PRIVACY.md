# Signal Channel Audit privacy

Applies to the TradeClaw signal audit command line tool and the Signal Channel Audit plugin.

- **What it collects:** nothing. There are no accounts, analytics, tracking or logs sent to us.
- **Your files:** read only when you or your assistant point the tool at them, and processed on the computer or workspace where it runs. They are not uploaded to us.
- **Network:** to price each call, the tool asks free public price sources (Binance, OKX, Bybit, Yahoo Finance) for candles of that market around that time. A `t.me` link is read from Telegram's public page of that channel. With your own candles (`--candles`) it asks for no prices for the markets that have a candle file. Downloaded candles are cached in `~/.cache/tradeclaw-audit` (or the folder in `TRADECLAW_AUDIT_CACHE`) unless you pass `--no-cache`.
- **What it writes:** a full run writes report.html, audit.json and badge.svg, which hold the channel's calls, to `./tradeclaw-audit` or the folder given with `--out`; `--watch` also keeps watch.json there. `--brief` writes nothing.
- **Your assistant:** an AI assistant that runs the tool can see the files you share with it and the results. Its own privacy terms cover that.
- **Questions:** open an issue at https://github.com/naimkatiman/tradeclaw/issues. Don't attach private exports.

Last updated: 31 December 2026.
