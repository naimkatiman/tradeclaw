# tradeclaw-cli

CLI tool for headless TradeClaw signal fetching. Connects to any TradeClaw instance and displays trading signals, runs backtests, and supports continuous polling -- all from the terminal.

## Installation

This package is not on npm. Run it from the monorepo:

```bash
cd packages/cli
npm install
npm run build
node dist/index.js --help
```

The examples below write `tradeclaw-cli` for `node /path/to/tradeclaw/packages/cli/dist/index.js` (or run `npm link` in `packages/cli`). This is not the `tradeclaw` package on npm, which is a different, smaller CLI: `npx tradeclaw` has no `config`, `backtest` or `watch` commands.

## Configuration

Before using the CLI, configure your TradeClaw instance URL and API key:

```bash
# Set the base URL of your TradeClaw instance
tradeclaw-cli config set url http://localhost:3000

# Set your API key for authenticated requests
tradeclaw-cli config set apikey your-api-key-here

# View current configuration
tradeclaw-cli config get
```

Configuration is stored in `~/.tradeclaw/config.json`.

## Commands

### Fetch Signals

```bash
# Fetch all signals
tradeclaw-cli signals

# Filter by symbol
tradeclaw-cli signals --symbol BTCUSDT

# Filter by direction
tradeclaw-cli signals --filter BUY

# Output raw JSON
tradeclaw-cli signals --json

# Combine filters
tradeclaw-cli signals --symbol BTCUSDT --filter BUY --json
```

### Run Backtest

```bash
# Backtest EURUSD over the last 30 days
tradeclaw-cli backtest --symbol EURUSD --days 30

# JSON output
tradeclaw-cli backtest --symbol EURUSD --days 90 --json
```

### Watch Mode

Poll signals at a regular interval:

```bash
# Watch BTCUSDT every 60 seconds (default)
tradeclaw-cli watch --symbol BTCUSDT

# Custom interval (every 30 seconds)
tradeclaw-cli watch --symbol BTCUSDT --interval 30

# JSON output for piping to other tools
tradeclaw-cli watch --symbol BTCUSDT --json
```

## Output

The CLI uses colored terminal output by default:

- **BUY** signals are displayed in green
- **SELL** signals are displayed in red
- **HOLD** signals are displayed in yellow

Use `--json` on any command to get raw JSON output for scripting and piping.

## Development

```bash
# Run in dev mode (no build required)
npm run dev -- signals --symbol BTCUSDT

# Build TypeScript
npm run build
```

## License

MIT
