# tradeclaw-mcp

> Model Context Protocol (MCP) server for TradeClaw's research signals.

> **Read this first.** These are research signals, not trade recommendations. TradeClaw's own published study shows the average modeled trade **lost money after costs** ([study](https://tradeclaw.win/track-record/study), [methodology](https://tradeclaw.win/methodology)). The "confidence" number is the engine's score, not a chance of winning. Every answer that holds a signal or a hit rate says so, and an assistant that passes one on should say so too.
>
> To check whether a signal channel's calls make money, use the [signal audit](../signal-audit) instead.

This package is not on npm. Run it from a clone, as below.

[![GitHub Stars](https://img.shields.io/github/stars/naimkatiman/tradeclaw?style=flat)](https://github.com/naimkatiman/tradeclaw)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)

Ask your AI assistant for TradeClaw's current research signals and their hit rates before costs, without writing any code.

## Quick Start

### Claude Desktop

Get the code once:

```bash
git clone https://github.com/naimkatiman/tradeclaw
cd tradeclaw/packages/tradeclaw-mcp && npm install
```

Then add to your `claude_desktop_config.json`, with the full path to that folder:

```json
{
  "mcpServers": {
    "tradeclaw": {
      "command": "node",
      "args": ["/path/to/tradeclaw/packages/tradeclaw-mcp/bin/server.js"]
    }
  }
}
```

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`  
**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

Restart Claude Desktop, then ask:

> "What's the current BTC signal from TradeClaw?"

> "Show me all BUY signals with an engine score over 75"

> "Explain the XAUUSD H4 signal"

### Other MCP Clients (Cursor, Cline, Continue, etc.)

```bash
node /path/to/tradeclaw/packages/tradeclaw-mcp/bin/server.js
```

### Self-Hosted TradeClaw

Point to your own instance:

```json
{
  "mcpServers": {
    "tradeclaw": {
      "command": "node",
      "args": ["/path/to/tradeclaw/packages/tradeclaw-mcp/bin/server.js", "--base-url", "http://localhost:3000"]
    }
  }
}
```

Or via environment variable:

```bash
TRADECLAW_BASE_URL=http://localhost:3000 node /path/to/tradeclaw/packages/tradeclaw-mcp/bin/server.js
```

## Available Tools

### `get_signals`
Fetch TradeClaw's current BUY/SELL research signals. Each answer ends with the note that the public ledger loses after costs.

Parameters:
- `pair` — Trading pair (BTCUSD, ETHUSD, XAUUSD, EURUSD, GBPUSD, USDJPY, XAGUSD, GBPJPY, AUDUSD, USDCAD)
- `timeframe` — H1, H4, or D1
- `direction` — BUY or SELL
- `minConfidence` — Minimum engine score (0-100; not a win probability)
- `limit` — Number of signals (max 50)

**Example prompts:**
- "Get the top 5 SELL signals with an engine score above 80"
- "What are the current H4 signals for EURUSD?"
- "Show all BTCUSD signals"

### `get_leaderboard`
Hit rates per asset pair, before costs. Each answer says that a hit rate before costs is not a profit.

Parameters:
- `period` — 7d, 30d, or all
- `sort` — hitRate, totalSignals, or avgConfidence
- `limit` — Number of entries

**Example prompts:**
- "Which pairs have the best signal accuracy this month?"
- "Show the 30-day leaderboard sorted by hit rate"

### `get_health`
Check TradeClaw platform status.

**Example prompt:**
- "Is TradeClaw running?"

### `explain_signal`
Get a detailed natural language explanation of a signal.

Parameters:
- `pair` — Trading pair
- `timeframe` — H1, H4, or D1

**Example prompts:**
- "Explain the current XAUUSD H1 signal"
- "Break down the BTCUSD daily signal for me"

## Example Conversations

**You:** What's the current gold signal?

**Claude (with TradeClaw MCP):**
> ## ▲ XAUUSD — BUY (engine score 82, not a win probability)
> - Timeframe: H1
> - Entry: 2648.30
> - Stop Loss: 2631.50 (risk: 0.63%)
> - Take Profit 1: 2674.80 | TP2: 2698.20
> - Risk:Reward: 1:2.4
> - RSI (38.2): neutral zone
> - MACD: above zero (bullish momentum)
>
> Research data, not a recommendation: TradeClaw's public ledger shows its average modeled trade lost money after costs.

## About TradeClaw

TradeClaw is an open-source, self-hostable trading research platform. Its engine emits BUY/SELL signals for forex, crypto and commodities from RSI, MACD, EMA, Bollinger Bands and more, and publishes the cost-adjusted result, which is negative.

- 🌐 **Live Demo:** [tradeclaw.win](https://tradeclaw.win)
- 🐙 **GitHub:** [naimkatiman/tradeclaw](https://github.com/naimkatiman/tradeclaw)
- 📖 **Docs:** [tradeclaw.win/docs](https://tradeclaw.win/docs)
- 🔌 **REST API:** [tradeclaw.win/api-docs](https://tradeclaw.win/api-docs)
- 🐳 **Docker:** `docker compose up -d`

## License

MIT — © TradeClaw Contributors
