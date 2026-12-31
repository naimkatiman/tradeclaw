#!/usr/bin/env node
/**
 * tradeclaw-audit: score any trading signal channel after costs.
 *
 *   tradeclaw-audit result.json        Telegram Desktop export (JSON)
 *   tradeclaw-audit messages.html      Telegram Desktop export (HTML, every page)
 *   tradeclaw-audit calls.csv          time,symbol,side,entry,sl,tp
 *   tradeclaw-audit --demo             synthetic channel, no network
 */
import { readFile, mkdir, writeFile, stat, readdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  channelFromInput,
  demoCandles,
  briefAudit,
  describeLevels,
  isTelegramHtmlExport,
  parseTelegramHtmlExport,
  sortExportPages,
  newLedger,
  demoTelegramExport,
  loadCandleDir,
  parseCallsCsv,
  parseTelegramExport,
  readLedger,
  readPublicChannel,
  renderBadge,
  renderHtml,
  renderText,
  runAudit,
  updateLedger,
} from '../src/index.mjs';

const HELP = `tradeclaw-audit: how would following these signals have gone, after costs?

Usage
  tradeclaw-audit <file or export folder> [options]
  tradeclaw-audit t.me/<channel> [options]
  tradeclaw-audit --demo

Input
  result.json   Telegram Desktop > channel > ... > Export chat history, as JSON
  messages.html the same export as HTML (Telegram's default): give it or its folder,
                and the other pages (messages2.html, ...) are read too
  calls.csv     columns: time, symbol, side, entry, sl, tp (tp2, tp3 optional)
  t.me/name     a public channel: its newest posts are read from its web page
                side may be BUY, SELL, LONG, SHORT, or "BUY LIMIT" / "SELL STOP"

Options
  --out DIR          where to write report.html, audit.json, badge.svg (default ./tradeclaw-audit)
  --candles DIR      your own candles, one CSV per symbol (XAUUSD.csv), e.g. exported from MT5
  --tz +08:00        time zone of CSV times without an offset (default UTC)
  --delay 60         seconds between a post and a follower's fill (default 60)
  --hold 7           days before an open trade is closed at the last price (default 7)
  --cost 0.1         round-trip cost in % of the position, for every call (default by asset class)
  --risk 1           % of the account risked per call in the equity curve (default 1)
  --manage tp1       tp1: exit everything at the first target (default)
                     ladder: split across all targets, stop to entry after the first
  --since 2026-01-01 / --until 2026-06-30   only calls in this window
  --no-cache         do not read or write the candle cache (~/.cache/tradeclaw-audit)
  --json             print the audit JSON to stdout instead of the summary
  --brief            print only the short answer as JSON (under 4 KB), for AI assistants and scripts
  --show-unparsed    list messages that look like calls but were not read as one
  --watch            keep every call as first seen in <out>/watch.json; later runs list
                     calls deleted or changed since, and score them as first posted
  --demo             run on a synthetic channel with generated prices (no network)
  -h, --help

Exit codes
  0  audited (whatever the result)   1  bad input or no calls   2  a source could not be reached (prices for every call, or t.me)
  With --json or --brief, a failure also prints {"ok": false, "exit_code": ..., "error": ...} to stdout.

Prices come from Binance (crypto; OKX and Bybit for coins Binance lacks) and Yahoo Finance (FX, gold, indices, stocks),
free and without keys. Nothing you load leaves your machine except the symbol
and time window needed to download candles.`;

function parseTz(s) {
  if (!s) return 0;
  const m = String(s).match(/^([+-])(\d{1,2}):?(\d{2})?$/);
  if (!m) throw new Error(`--tz must look like +08:00, got ${s}`);
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

const INPUTS = 'a Telegram Desktop export (result.json, or messages.html and the folder it is in), a CSV of calls, or a t.me link';
const RE_PAGE = /^messages\d*\.html?$/i;

/**
 * A file or folder from the command line -> a Telegram export or CSV text.
 * Telegram Desktop exports HTML unless told otherwise, split into messages.html,
 * messages2.html, ... so a folder, or any one of those pages, reads all of them.
 */
async function readInput(arg, tz, tzGiven) {
  const path = resolve(arg);
  const info = await stat(path).catch(() => null);
  if (!info) throw new Error(`No file or folder at ${arg}. Give ${INPUTS}.`);
  if (info.isDirectory()) {
    const names = await readdir(path);
    if (names.includes('result.json')) return readInput(join(path, 'result.json'), tz, tzGiven);
    const pages = sortExportPages(names.filter((n) => RE_PAGE.test(n)));
    if (!pages.length) throw new Error(`${arg} has no result.json or messages.html. Give ${INPUTS}.`);
    return htmlInput(path, pages, basename(path), tz, tzGiven);
  }
  const text = await readFile(path, 'utf8');
  if (/\.json$/i.test(path) || text.trimStart().startsWith('{')) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error(`${basename(path)} is not valid JSON (${e.message}). If the export stopped part way, export it again.`);
    }
    return { kind: 'telegram', data, label: basename(path), notes: [] };
  }
  if (/\.html?$/i.test(path) || isTelegramHtmlExport(text)) {
    if (!isTelegramHtmlExport(text)) throw new Error(`${basename(path)} is not a Telegram Desktop export page. Give ${INPUTS}.`);
    const dir = dirname(path);
    const pages = RE_PAGE.test(basename(path)) ? sortExportPages((await readdir(dir)).filter((n) => RE_PAGE.test(n))) : [basename(path)];
    return htmlInput(dir, pages, basename(path), tz, tzGiven);
  }
  return { kind: 'csv', text, label: basename(path) };
}

async function htmlInput(dir, pages, label, tz, tzGiven) {
  const texts = await Promise.all(pages.map((p) => readFile(join(dir, p), 'utf8')));
  const data = parseTelegramHtmlExport(texts, { tzOffsetMinutes: tz });
  if (data.missingPages) {
    throw new Error(`${data.missingPages} page${data.missingPages === 1 ? ' is' : 's are'} missing from this export (read ${pages.length}, it links to ${pages.length + data.missingPages}). Put every messages*.html in one folder, or the gap would read as deleted posts.`);
  }
  const notes = [];
  if (pages.length > 1) notes.push(`Read ${pages.length} export pages (${pages[0]} to ${pages[pages.length - 1]}).`);
  if (data.timesWithoutZone && !tzGiven) {
    notes.push('This export gives post times without a time zone, so they are read as UTC. If the computer that exported it is set to another zone, pass it, e.g. --tz +08:00.');
  }
  return { kind: 'telegram', data, label, notes };
}

/** A failure with its exit code: 1 bad input or no calls, 2 a source unreachable (prices or t.me). */
class AuditError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const wantsJson = process.argv.slice(2).some((a) => /^--(?:json|brief)(?:=|$)/.test(a));

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'tradeclaw-audit' },
      candles: { type: 'string' },
      tz: { type: 'string' },
      delay: { type: 'string' },
      hold: { type: 'string' },
      cost: { type: 'string' },
      risk: { type: 'string' },
      manage: { type: 'string', default: 'tp1' },
      since: { type: 'string' },
      until: { type: 'string' },
      'no-cache': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      brief: { type: 'boolean', default: false },
      'show-unparsed': { type: 'boolean', default: false },
      watch: { type: 'boolean', default: false },
      demo: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (!values.help && !values.demo && positionals.length === 0 && (values.json || values.brief)) {
    throw new AuditError(1, `No input. Give ${INPUTS}, or --demo.`);
  }
  if (values.help || (!values.demo && positionals.length === 0)) {
    console.log(HELP);
    return values.help ? 0 : 1;
  }

  const tz = parseTz(values.tz);
  let parsed;
  let title;
  let fetchCandles;
  /** @type {{ key: string, ids: number[], coveredFrom?: number } | null} */
  let watchable = null;
  if (values.demo) {
    const candles = demoCandles();
    parsed = parseTelegramExport(demoTelegramExport(candles));
    title = 'Demo Gold Signals (synthetic)';
    fetchCandles = async (_m, s, e) => ({ candles: candles.filter((k) => k.t >= s && k.t <= e), feed: 'synthetic', resolution: '1m', proxy: false });
  } else if (!(await stat(resolve(positionals[0])).catch(() => null)) && /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.(?:me|dog)\/|^@/i.test(positionals[0])) {
    const target = channelFromInput(positionals[0]);
    if ('error' in target) throw new Error(target.error);
    const { name } = target;
    const data = await readPublicChannel(name, {
      maxPages: 30,
      fetchPage: async (n, before) => {
        const res = await fetch(`https://t.me/s/${n}${before ? `?before=${before}` : ''}`, { redirect: 'manual', headers: { 'Accept-Language': 'en' } }).catch((err) => {
          const code = err?.cause?.code ? ` (${err.cause.code})` : '';
          throw new AuditError(2, `Could not reach t.me to read the channel${code}. Check the internet connection, or export the chat from Telegram Desktop and give the file.`);
        });
        if (res.status >= 300 && res.status < 400) throw new Error(`t.me/${n} has no public web page; export it from Telegram Desktop instead`);
        if (!res.ok) throw new Error(`t.me answered ${res.status}`);
        return res.text();
      },
      onPage: process.stderr.isTTY ? (p, m) => process.stderr.write(`\r  reading t.me/${name}: ${m} posts      `) : undefined,
    });
    if (process.stderr.isTTY) process.stderr.write('\r'.padEnd(60) + '\r');
    parsed = parseTelegramExport(data);
    parsed.channel.complete = Boolean(data.complete);
    title = parsed.channel.name || name;
    watchable = { key: `t.me/${name.toLowerCase()}`, ids: data.messages.map((m) => m.id), coveredFrom: data.complete ? 0 : undefined };
    if (!data.complete) console.error(`Read the newest ${parsed.channel.messages} posts of t.me/${name}; older posts are not in this audit.`);
  } else {
    const input = await readInput(positionals[0], tz, values.tz != null);
    if (input.kind === 'telegram') {
      parsed = parseTelegramExport(input.data);
      title = parsed.channel.name || input.label;
      if (parsed.channel.name && Array.isArray(input.data.messages)) {
        watchable = { key: `export:${parsed.channel.name}`, ids: input.data.messages.map((m) => Number(m.id)).filter(Number.isFinite), coveredFrom: 0 };
      }
      for (const note of input.notes) console.error(note);
    } else {
      parsed = { ...parseCallsCsv(input.text, { tzOffsetMinutes: tz }), channel: {} };
      title = input.label;
    }
  }

  if (values['show-unparsed']) {
    const list = parsed.channel?.unparsedExamples ?? [];
    if (!list.length) console.log('Every message that looked like a call was read.');
    for (const u of list) console.log(`--- ${u.ref}\n${u.text}`);
    if (list.length) console.log('\nIf these are calls, open an issue with a few examples (remove anything private):\nhttps://github.com/naimkatiman/tradeclaw/issues/new?template=signal-format.yml');
    return 0;
  }

  let calls = parsed.calls;
  /** @type {string[]} */
  const watchLines = [];
  if (values.watch) {
    if (!watchable) throw new Error('--watch needs a Telegram export or a t.me link (a CSV has no message ids)');
    const ledgerFile = join(resolve(values.out), 'watch.json');
    const saved = await readFile(ledgerFile, 'utf8').catch(() => null);
    const ledger = (saved && readLedger(saved, watchable.key)) || newLedger(watchable.key, title);
    const w = updateLedger(ledger, calls, watchable.ids, Date.now(), { coveredFrom: watchable.coveredFrom });
    await mkdir(resolve(values.out), { recursive: true });
    await writeFile(ledgerFile, JSON.stringify(ledger, null, 2));
    calls = w.auditCalls;
    if (w.firstVisit) {
      watchLines.push(`Watching: ${Object.keys(ledger.calls).length} calls kept in ${ledgerFile.replace(process.cwd() + '/', '')}. Run again later to see what changed.`);
    } else {
      const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
      watchLines.push(`Since the last run (${when(w.since)} UTC): ${w.newCalls.length} new, ${w.deleted.length} deleted, ${w.edited.length + w.notCalls.length} changed.`);
      for (const d of w.deleted) watchLines.push(`  deleted  ${when(d.time)}  ${describeLevels(d.first)}`);
      for (const e of w.edited) watchLines.push(`  changed  ${when(e.time)}  ${describeLevels(e.first)}  ->  ${describeLevels(e.now)}`);
      for (const e of w.notCalls) watchLines.push(`  rewritten as a non-call  ${when(e.time)}  ${describeLevels(e.first)}`);
      if (w.deleted.length + w.edited.length + w.notCalls.length) watchLines.push('  These are scored as first posted.');
      if (w.olderThanRead) watchLines.push(`  ${w.olderThanRead} saved call(s) are older than this read and were not checked.`);
    }
  }
  const since = values.since ? Date.parse(values.since) : null;
  const until = values.until ? Date.parse(values.until) + 86_400_000 : null;
  if (since) calls = calls.filter((c) => c.time >= since);
  if (until) calls = calls.filter((c) => c.time < until);
  // Missing message ids cover the whole export, so they say nothing about a window of it.
  if (since || until || values.watch) parsed.channel = { ...parsed.channel, filtered: true };

  if (!calls.length) {
    const why = parsed.skipped.slice(0, 5).map((s) => `${s.ref}: ${s.reason}`);
    const posts = parsed.channel?.messages;
    throw new AuditError(1, `No trading calls found${posts ? ` in ${posts} posts` : ''}.${why.length ? ` ${why.join('; ')}.` : ''} A call needs a side (BUY/SELL), a market (XAUUSD, BTC, EURUSD...) and at least an entry, stop or target.`);
  }

  const num = (v, name) => {
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} must be a number`);
    return n;
  };
  if (!['tp1', 'ladder'].includes(values.manage)) throw new Error('--manage must be tp1 or ladder');
  const machine = values.json || values.brief;
  const isTty = process.stderr.isTTY && !machine;
  const audit = await runAudit(calls, {
    fillDelayMs: values.delay !== undefined ? num(values.delay, 'delay') * 1000 : undefined,
    maxHoldMs: values.hold !== undefined ? num(values.hold, 'hold') * 86_400_000 : undefined,
    costPct: num(values.cost, 'cost'),
    riskPerTradePct: num(values.risk, 'risk'),
    manage: /** @type {'tp1' | 'ladder'} */ (values.manage),
    candleDir: values.candles ? await loadCandleDir(resolve(values.candles), tz) : undefined,
    cacheDir: values['no-cache'] ? null : undefined,
    fetchCandles,
    // A computer can afford more random rounds than a phone: up to 1,000, within seconds to
    // about a minute on big channels (never under 200). The web page keeps the lighter default.
    randomWork: 1e9,
    onProgress: isTty ? (d, t, sym) => process.stderr.write(`\r  downloading prices ${d}/${t} ${sym ?? ''}      `) : undefined,
  });
  if (isTty) process.stderr.write('\r'.padEnd(60) + '\r');

  // Never a score from no prices: say which source failed instead.
  if (audit.feedErrors.length && audit.rows.every((r) => r.feed.name === 'none')) {
    const e = audit.feedErrors[0];
    const advice = /could not connect|no connection|refused|HTTP \d/.test(e.error)
      ? 'Check the internet connection, give your own candles with --candles DIR, or use tradeclaw.win/audit.'
      : 'Give your own candles with --candles DIR (one SYMBOL.csv per market), or use tradeclaw.win/audit.';
    throw new AuditError(2, `Prices could not be fetched for any of the ${audit.rows.length} calls (e.g. ${e.symbol}: ${e.error}). ${advice}`);
  }

  if (values.brief) {
    const meta = { title, channel: parsed.channel, skipped: parsed.skipped, demo: values.demo, input: values.demo ? 'demo' : positionals[0] };
    console.log(JSON.stringify({ ok: true, ...briefAudit(audit, meta) }, null, 1));
    return 0;
  }
  if (values.json) {
    console.log(JSON.stringify({ ok: true, title, channel: parsed.channel, skipped: parsed.skipped, ...audit }, null, 2));
    return 0;
  }

  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  const meta = { title, channel: parsed.channel, skipped: parsed.skipped, demo: values.demo };
  const files = [join(out, 'report.html'), join(out, 'audit.json'), join(out, 'badge.svg')];
  await writeFile(files[0], renderHtml(audit, meta));
  await writeFile(files[1], JSON.stringify({ title, channel: parsed.channel, skipped: parsed.skipped, ...audit }, null, 2));
  await writeFile(files[2], renderBadge(audit));
  console.log(renderText(audit, { ...meta, files: files.map((f) => f.replace(process.cwd() + '/', '')) }));
  if (watchLines.length) console.log(`\n${watchLines.join('\n')}`);
  return 0;
}

// exitCode, not exit(): exit() cuts off output still being written to a pipe (--json | jq).
main().then((code) => { process.exitCode = code ?? 0; }).catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  const code = err instanceof AuditError ? err.code : 1;
  console.error(`tradeclaw-audit: ${message}`);
  if (wantsJson) console.log(JSON.stringify({ ok: false, exit_code: code, error: message }));
  process.exitCode = code;
});
