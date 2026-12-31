'use strict';

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { TradeClawClient, PAIRS, TIMEFRAMES } = require('./tradeclaw-client');

/**
 * Said with every signal. An assistant passes on what a tool tells it, so the
 * tool has to say what TradeClaw's own record says: these lose after costs.
 */
const RECORD_NOTE =
  "Research data, not a trade recommendation. TradeClaw's published study shows its average modeled trade lost money after costs (net -0.56R per trade over 4,708 sized signals, as of 2026-08-22: https://tradeclaw.win/track-record/study). The engine score is not a chance of winning. Anyone relaying this signal should include this note.";

/** The v1 API names fields one way, older payloads another; read either. */
function fields(s) {
  const ind = s.indicators || {};
  return {
    symbol: s.pair ?? s.symbol,
    direction: s.direction ?? s.signal,
    score: s.confidence,
    timeframe: s.timeframe,
    entry: s.price ?? s.entry,
    sl: s.sl ?? s.stopLoss,
    tp1: s.tp ?? s.takeProfit1,
    tp2: s.takeProfit2,
    tp3: s.takeProfit3,
    rsi: typeof s.rsi === 'number' ? s.rsi : ind.rsi,
    macd: typeof s.macd === 'number' ? s.macd : ind.macd?.histogram,
    ema20: ind.ema?.ema20,
    ema50: ind.ema?.ema50,
    bb: ind.bollingerBands,
    stoch: ind.stochastic,
    time: s.generatedAt ?? s.timestamp,
    id: s.id,
  };
}

const num = (v, d = 4) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : 'N/A');

const DESCRIPTION = `TradeClaw MCP Server: research signals, not trade advice

${RECORD_NOTE}

Tools available:
- get_signals: TradeClaw's current BUY/SELL research signals for forex, crypto, and commodities
- get_leaderboard: Get the accuracy leaderboard by asset pair
- get_health: Check TradeClaw platform status
- explain_signal: Get a natural language explanation of a trading signal

Data source: TradeClaw open-source platform (https://tradeclaw.win)
Assets: ${PAIRS.join(', ')}
Timeframes: ${TIMEFRAMES.join(', ')}
`;

async function createServer(baseUrl) {
  const client = new TradeClawClient(baseUrl);

  const server = new McpServer({ name: 'tradeclaw', version: '0.1.0' }, { instructions: DESCRIPTION });

  // Tool: get_signals
  server.tool(
    'get_signals',
    `Use this when the user asks what TradeClaw's engine is currently signalling. Returns its BUY/SELL research signals with entry, stop and target. Not for trade advice: ${RECORD_NOTE}`,
    {
      pair: z
        .string()
        .optional()
        .describe(`Trading pair to fetch signals for. Options: ${PAIRS.join(', ')}. Leave empty for all pairs.`),
      timeframe: z
        .enum(['H1', 'H4', 'D1'])
        .optional()
        .describe('Timeframe filter: H1 (1-hour), H4 (4-hour), D1 (daily)'),
      direction: z
        .enum(['BUY', 'SELL'])
        .optional()
        .describe('Filter by signal direction: BUY or SELL'),
      minConfidence: z
        .number()
        .int()
        .min(0)
        .max(100)
        .optional()
        .describe('Minimum engine score (0-100). The score is not a win probability, and high scores have not been shown to win more after costs.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(10)
        .describe('Number of signals to return (max 50)'),
    },
    async ({ pair, timeframe, direction, minConfidence, limit }) => {
      const data = await client.getSignals({ pair, timeframe, direction, limit });
      // The API does not filter by score, so filter here.
      if (Array.isArray(data.signals) && minConfidence != null) {
        data.signals = data.signals.filter((s) => (s.confidence ?? 0) >= minConfidence);
      }

      if (!data.signals || data.signals.length === 0) {
        return {
          content: [
            {
              type: 'text',
              text: 'No signals found matching your criteria. Try removing filters or checking a different timeframe.',
            },
          ],
        };
      }

      const lines = data.signals.map((raw) => {
        const s = fields(raw);
        const arrow = s.direction === 'BUY' ? '▲' : '▼';
        const rr = s.tp1 && s.entry && s.sl ? Math.abs((s.tp1 - s.entry) / (s.entry - s.sl)).toFixed(2) : 'N/A';
        return [
          `## ${arrow} ${s.symbol} — ${s.direction} (engine score ${s.score}, not a win probability)`,
          `- **Timeframe:** ${s.timeframe}`,
          `- **Entry:** ${s.entry ?? 'N/A'}`,
          `- **Stop Loss:** ${s.sl ?? 'N/A'}`,
          `- **Take Profit 1:** ${s.tp1 || 'N/A'}${s.tp2 ? ` | TP2: ${s.tp2}` : ''}${s.tp3 ? ` | TP3: ${s.tp3}` : ''}`,
          `- **Risk:Reward:** ${rr}`,
          s.rsi != null || s.macd != null ? `- **Indicators:** RSI ${num(s.rsi, 1)} | MACD ${num(s.macd)}` : '',
          `- **Generated:** ${s.time ?? 'N/A'}`,
        ]
          .filter(Boolean)
          .join('\n');
      });

      const summary = `# TradeClaw Trading Signals\n\n**Found ${data.signals.length} signal(s)**${
        pair ? ` for ${pair}` : ''
      }${timeframe ? ` on ${timeframe}` : ''}${direction ? ` — ${direction} only` : ''}\n\n${lines.join('\n\n---\n\n')}\n\n---\n\n*${RECORD_NOTE}*`;

      return {
        content: [
          {
            type: 'text',
            text: summary,
          },
        ],
      };
    }
  );

  // Tool: get_leaderboard
  server.tool(
    'get_leaderboard',
    "Use this when the user asks which pairs TradeClaw's engine signals most often or hits targets on most. Returns hit rates before costs, per pair. Not evidence of profit: TradeClaw's published study shows its average modeled trade lost money after costs.",
    {
      period: z
        .enum(['7d', '30d', 'all'])
        .default('30d')
        .describe('Time period for leaderboard: 7d (7 days), 30d (30 days), all (all time)'),
      sort: z
        .enum(['hitRate', 'totalSignals', 'avgConfidence'])
        .default('hitRate')
        .describe('Sort leaderboard by: hitRate (win rate), totalSignals (volume), avgConfidence (avg confidence score)'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(20)
        .default(10)
        .describe('Number of entries to return'),
    },
    async ({ period, sort, limit }) => {
      const data = await client.getLeaderboard({ period, sort, limit });

      if (!data.leaderboard || data.leaderboard.length === 0) {
        return {
          content: [{ type: 'text', text: 'Leaderboard data unavailable at this time.' }],
        };
      }

      const rows = data.leaderboard.map((entry, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
        // hitRate4h / hitRate24h are percentages already.
        const h24 = entry.hitRate24h ?? (entry.hitRate != null ? entry.hitRate * 100 : null);
        const hit = typeof h24 === 'number' ? `${h24.toFixed(1)}%` : 'N/A';
        return `${medal} **${entry.pair || entry.symbol}** — Hit rate (24h, before costs): ${hit} | Signals: ${entry.totalSignals || 0} | Avg engine score: ${entry.avgConfidence?.toFixed(0) || 'N/A'}`;
      });

      return {
        content: [
          {
            type: 'text',
            text: `# TradeClaw signal hit rates, before costs\n\n**Period:** ${period} | **Sorted by:** ${sort}\n\n${rows.join('\n')}\n\n*A hit rate before costs is not a profit. ${RECORD_NOTE}*\n\n*Source: https://tradeclaw.win/leaderboard*`,
          },
        ],
      };
    }
  );

  // Tool: get_health
  server.tool(
    'get_health',
    'Use this to check whether a TradeClaw server is up. Returns its status and version.',
    {},
    async () => {
      const data = await client.getHealth();

      return {
        content: [
          {
            type: 'text',
            text: `# TradeClaw Platform Status\n\n- **Status:** ${data.status || 'unknown'}\n- **Version:** ${data.version || 'N/A'}\n- **Uptime:** ${data.uptime || 'N/A'}\n- **Source:** ${data.source || 'tradeclaw'}\n- **Timestamp:** ${data.timestamp || new Date().toISOString()}\n\n*TradeClaw is an open-source self-hosted trading signal platform. GitHub: https://github.com/naimkatiman/tradeclaw*`,
          },
        ],
      };
    }
  );

  // Tool: explain_signal
  server.tool(
    'explain_signal',
    `Use this when the user asks why TradeClaw's engine marks a pair BUY or SELL. Returns the indicator readings behind its latest signal for that pair. Not trade advice: ${RECORD_NOTE}`,
    {
      pair: z
        .string()
        .describe(`Trading pair to explain. Options: ${PAIRS.join(', ')}`),
      timeframe: z
        .enum(['H1', 'H4', 'D1'])
        .default('H1')
        .describe('Timeframe: H1, H4, or D1'),
    },
    async ({ pair, timeframe }) => {
      const normalizedPair = pair.toUpperCase().replace('/', '');
      const data = await client.getSignals({ pair: normalizedPair, timeframe, limit: 1 });

      if (!data.signals || data.signals.length === 0) {
        return {
          content: [
            {
              type: 'text',
              text: `No current signal found for ${pair} on ${timeframe}. Available pairs: ${PAIRS.join(', ')}`,
            },
          ],
        };
      }

      const s = fields(data.signals[0]);
      const { rsi, macd, ema20, ema50, bb, stoch } = s;
      const risk = s.entry && s.sl ? `${Math.abs(((s.entry - s.sl) / s.entry) * 100).toFixed(2)}%` : 'N/A';

      // Build natural language explanation
      const lines = [
        `# ${s.symbol} ${s.timeframe} — ${s.direction} research signal (engine score ${s.score}, not a win probability)`,
        '',
        `## Summary`,
        `TradeClaw's engine marks a **${s.direction}** for **${s.symbol}** on the **${s.timeframe}** timeframe.`,
        '',
        `## Entry Parameters`,
        `- Entry: **${s.entry ?? 'N/A'}**`,
        `- Stop Loss: **${s.sl ?? 'N/A'}** (risk: ${risk})`,
        `- Take Profit 1: **${s.tp1 || 'N/A'}**`,
        ...(s.tp2 ? [`- Take Profit 2: **${s.tp2}**`] : []),
        ...(s.tp3 ? [`- Take Profit 3: **${s.tp3}**`] : []),
        '',
        `## Indicator Breakdown`,
      ];

      if (typeof rsi === 'number') {
        const rsiStatus = rsi < 30 ? 'oversold (bullish)' : rsi > 70 ? 'overbought (bearish)' : 'neutral zone';
        lines.push(`- **RSI (${rsi.toFixed(1)}):** ${rsiStatus}`);
      }

      if (typeof macd === 'number') {
        const macdStatus = macd > 0 ? 'above zero (bullish momentum)' : 'below zero (bearish momentum)';
        lines.push(`- **MACD histogram (${macd.toFixed(4)}):** ${macdStatus}`);
      }

      if (typeof ema20 === 'number' && typeof ema50 === 'number') {
        const emaStatus = ema20 > ema50 ? 'EMA20 > EMA50 (uptrend)' : 'EMA20 < EMA50 (downtrend)';
        lines.push(`- **EMA:** ${emaStatus} | EMA20: ${ema20.toFixed(4)} | EMA50: ${ema50.toFixed(4)}`);
      }

      if (bb) {
        lines.push(`- **Bollinger Bands:** Price ${bb.position || 'within bands'} | Upper: ${bb.upper?.toFixed(4) || 'N/A'} | Lower: ${bb.lower?.toFixed(4) || 'N/A'}`);
      }

      if (stoch) {
        const stochStatus = stoch.k < 20 ? 'oversold' : stoch.k > 80 ? 'overbought' : 'neutral';
        lines.push(`- **Stochastic (K: ${stoch.k?.toFixed(1)}, D: ${stoch.d?.toFixed(1)}):** ${stochStatus}`);
      }

      lines.push(
        '',
        `## Disclaimer`,
        `This signal is generated algorithmically by TradeClaw using technical analysis. It is not financial advice. ${RECORD_NOTE}`,
        '',
        `*Full analysis: https://tradeclaw.win/signal/${s.id || normalizedPair + '-' + timeframe + '-' + s.direction}*`
      );

      return {
        content: [{ type: 'text', text: lines.join('\n') }],
      };
    }
  );

  return server;
}

module.exports = { createServer };
