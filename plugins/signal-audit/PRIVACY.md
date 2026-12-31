# Signal Channel Audit privacy

Applies to the TradeClaw signal audit command line tool and the Signal Channel Audit plugin.

- **What it collects:** nothing. There are no accounts, analytics, tracking or logs sent to us.
- **Your files:** read only when you or your assistant point the tool at them, and processed on the computer or workspace where it runs. They are not uploaded to us.
- **Network:** to price each call, the tool asks free public price sources (Binance, OKX, Bybit, Yahoo Finance) for candles of that market around that time. A `t.me` link is read from Telegram's public page of that channel. With your own candles (`--candles`) it asks for no prices. Downloaded candles are cached in your home folder (`~/.cache/tradeclaw-audit`) unless you pass `--no-cache`.
- **Your assistant:** an AI assistant that runs the tool can see the files you share with it and the results. Its own privacy terms cover that.
- **Questions:** open an issue at https://github.com/naimkatiman/tradeclaw/issues. Don't attach private exports.

Last updated: 31 December 2026.
