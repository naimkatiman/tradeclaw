'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { FileX2, PencilLine, Trash2 } from 'lucide-react';
import {
  channelFromInput,
  demoCandles,
  describeLevels,
  EDITS_UNMARKED,
  isTelegramHtmlExport,
  newLedger,
  noStopNote,
  demoTelegramExport,
  parseCallsCsv,
  parseTelegramExport,
  parseTelegramHtmlExport,
  readLedger,
  readPublicChannel,
  redFlags,
  explainLines,
  unscoredNote,
  renderBadge,
  renderHtml,
  runAuditCore,
  sortExportPages,
  updateLedger,
  verdict,
} from 'tradeclaw-signal-audit/browser';
import { createAuditFetcher, type AuditCandle as Candle } from '../../lib/audit-candles';

type Audit = Awaited<ReturnType<typeof runAuditCore>>;
type Parsed = { calls: Parameters<typeof runAuditCore>[0]; skipped: { ref: string; reason: string }[]; channel: Record<string, unknown> };
type FetchCandles = NonNullable<Parameters<typeof runAuditCore>[1]>['fetchCandles'];

const MAX_CALLS = 500;

const CALL_NEEDS =
  'A call needs a side (BUY/SELL), a market (XAUUSD, BTC, EURUSD...) and an entry, stop or target, written together.';

/** Why nothing could be scored, with how much was read, so a non-signal channel reads as one. */
function noCallsMessage(channel: Record<string, unknown>): string {
  const posts = typeof channel.messages === 'number' ? channel.messages : 0;
  const near = typeof channel.unparsed === 'number' ? channel.unparsed : 0;
  if (!posts) return `No trading calls found. ${CALL_NEEDS}`;
  const nearLine = near
    ? ` ${near === 1 ? '1 post mentions' : `${near} posts mention`} BUY or SELL and a number, but not as a call.`
    : '';
  const lead = posts === 1 ? "The one post read here isn't a trading call" : `None of the ${posts} posts read here is a trading call`;
  return `${lead}, so there is nothing to score.${nearLine} ${CALL_NEEDS}`;
}
/** About 20 posts a page: the newest ~600 posts of a channel. */
const MAX_CHANNEL_PAGES = 30;

type Ledger = ReturnType<typeof newLedger>;
type WatchResult = ReturnType<typeof updateLedger>;
/** What the last read needs to start watching it. */
type ReadForWatch = { key: string; name: string; calls: Parsed['calls']; ids: number[]; coveredFrom?: number };

const LEDGER_PREFIX = 'tradeclaw-audit-watch:';

function loadLedger(key: string): Ledger | null {
  try {
    return readLedger(window.localStorage.getItem(LEDGER_PREFIX + key) ?? '', key) as Ledger | null;
  } catch {
    return null;
  }
}

function saveLedger(ledger: Ledger): boolean {
  try {
    window.localStorage.setItem(LEDGER_PREFIX + ledger.key, JSON.stringify(ledger));
    return true;
  } catch {
    return false;
  }
}

const fmtTime = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const fmtDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * If this channel is watched, compare this read with what was saved, save the
 * new state, and return the calls to score: as first seen, deleted ones included.
 */
function applyWatch(read: ReadForWatch, p: Parsed): { p: Parsed; watch: WatchResult | null } {
  const ledger = loadLedger(read.key);
  if (!ledger) return { p, watch: null };
  const watch = updateLedger(ledger, read.calls, read.ids, Date.now(), { coveredFrom: read.coveredFrom }) as WatchResult;
  saveLedger(ledger);
  return { p: { ...p, calls: watch.auditCalls as Parsed['calls'] }, watch };
}

type ChannelPage = { title: string | null; before: number | null; messages: unknown[]; albumIds: number[] };

/** One page of a public channel from our API, waiting out the request limit. */
async function fetchChannelPage(name: string, before: number | null, onWaiting: (w: boolean) => void): Promise<ChannelPage> {
  const url = `/api/audit/channel?name=${encodeURIComponent(name)}${before ? `&before=${before}` : ''}`;
  for (let waits = 0; ; waits++) {
    let res: Response;
    try {
      res = await fetch(url);
    } catch {
      throw new Error('Could not reach tradeclaw.win. Check your connection and try again.');
    }
    if (res.status === 429 && waits < 10) {
      onWaiting(true);
      const seconds = Math.min(120, Math.max(5, Number(res.headers.get('retry-after')) || 60));
      await new Promise((r) => setTimeout(r, seconds * 1000));
      onWaiting(false);
      continue;
    }
    const body = (await res.json().catch(() => ({}))) as Partial<ChannelPage> & { error?: string };
    if (!res.ok) throw new Error(body.error === 'rate_limited' ? 'Too many requests. Please try again in a few minutes.' : body.error || `Reading the channel failed (${res.status}).`);
    return { title: body.title ?? null, before: body.before ?? null, messages: body.messages ?? [], albumIds: body.albumIds ?? [] };
  }
}

// A value that rounds to zero prints without a sign, as in the downloaded report ("0.00R", "0%").
const r2 = (x: number | null | undefined) => (x == null ? '–' : Math.abs(x) < 0.005 ? '0.00R' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`);
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const sgnPct = (x: number | null | undefined) => (x == null ? '–' : Math.abs(x) < 0.005 ? '0%' : `${x > 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}%`);

interface Side {
  avgGrossR: number | null;
  avgNetR: number | null;
}

/**
 * The gap as a picture: for each way of filling the calls, the average result
 * before costs (open mark) and after them (filled mark), on one R axis.
 */
function GapChart({ posted, follower }: { posted: Side; follower: Side }) {
  const rows = [
    { label: 'As posted', side: posted },
    { label: 'As a follower', side: follower },
  ];
  const values = rows.flatMap(({ side }) => [side.avgGrossR, side.avgNetR]).filter((v): v is number => v != null);
  if (values.length === 0) return null;
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const at = (value: number) => 6 + ((value - lo) / span) * 88;
  return (
    <div
      role="img"
      aria-label={rows
        .map(({ label, side }) => `${label}: ${r2(side.avgGrossR)} before costs, ${r2(side.avgNetR)} after costs`)
        .join('. ')}
    >
      {rows.map(({ label, side }) => {
        const { avgGrossR: gross, avgNetR: net } = side;
        // A result that reads as 0.00R is neither a gain nor a loss.
        const color =
          net == null || Math.abs(net) < 0.005
            ? 'var(--foreground)'
            : net < 0
              ? 'var(--color-down)'
              : 'var(--color-up)';
        return (
          <div key={label} className="border-t border-[var(--lab-line)] py-3 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="font-medium">{label}</span>
              <span className="tabular-nums">
                <span className="text-[var(--text-secondary)]">{r2(gross)} before costs, </span>
                <strong className="text-xl font-semibold" style={{ color }}>{r2(net)}</strong> after
              </span>
            </div>
            <div className="relative mt-2 h-6">
              <span className="absolute inset-x-0 top-1/2 border-t border-[var(--lab-line)]" />
              <span className="absolute inset-y-0 w-px bg-[var(--foreground)]" style={{ left: `${at(0)}%` }} />
              {gross != null && net != null && (
                <span
                  className="absolute top-1/2 h-0.5 -translate-y-1/2"
                  style={{ left: `${at(Math.min(gross, net))}%`, width: `${Math.abs(at(gross) - at(net))}%`, background: color }}
                />
              )}
              {gross != null && (
                <span
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--foreground)] bg-[var(--lab-plate)]"
                  style={{ left: `${at(gross)}%` }}
                />
              )}
              {net != null && (
                <span
                  className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: `${at(net)}%`, background: color }}
                />
              )}
            </div>
          </div>
        );
      })}
      <p className="relative h-5 text-xs text-[var(--text-secondary)]">
        <span className="absolute -translate-x-1/2" style={{ left: `${at(0)}%` }}>0R</span>
      </p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">
        Average result per call in R. Open mark: before costs. Filled mark: after costs.
      </p>
    </div>
  );
}

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AuditClient() {
  const [stage, setStage] = useState<'idle' | 'parsing' | 'reading' | 'fetching' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [waiting, setWaiting] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [title, setTitle] = useState('');
  const [isDemo, setIsDemo] = useState(false);
  const [delay, setDelay] = useState('60');
  const [cost, setCost] = useState('');
  const [tz, setTz] = useState('0');
  const [manage, setManage] = useState<'tp1' | 'ladder'>('tp1');
  const [drag, setDrag] = useState(false);
  const [link, setLink] = useState('');
  const [readCount, setReadCount] = useState(0);
  const [source, setSource] = useState<{ name: string; posts: number; complete: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [readForWatch, setReadForWatch] = useState<ReadForWatch | null>(null);
  const [watching, setWatching] = useState(false);
  const [watch, setWatch] = useState<WatchResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reportRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  /** Set by the watch buttons, so focus follows the panel when it changes. */
  const focusPanelRef = useRef(false);

  /** A new read starts clean: the last channel's report never stands beside it. */
  const clearReport = useCallback(() => {
    setError('');
    setAudit(null);
    setSource(null);
    setReadForWatch(null);
    setWatch(null);
    setWatching(false);
  }, []);

  // The report and the reason for a stop both land above the controls: go there.
  useEffect(() => {
    if (stage === 'done') reportRef.current?.focus();
    if (stage === 'error') errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [stage]);

  const run = useCallback(
    async (p: Parsed, name: string, demo: boolean, fetchCandles: FetchCandles, stoppedBecause?: () => string, fetchLookback?: FetchCandles) => {
      setParsed(p);
      setTitle(name);
      setIsDemo(demo);
      setAudit(null);
      if (!p.calls.length) {
        setStage('error');
        setError(p.skipped[0]?.reason ?? noCallsMessage(p.channel));
        return;
      }
      const calls = [...p.calls].sort((a, b) => b.time - a.time).slice(0, MAX_CALLS);
      setStage('fetching');
      setProgress({ done: 0, total: calls.length });
      const costPct = cost.trim() === '' ? undefined : Number(cost);
      const result = await runAuditCore(calls, {
        fetchCandles,
        fetchLookback,
        fillDelayMs: Math.max(0, Number(delay) || 0) * 1000,
        costPct: Number.isFinite(costPct) ? costPct : undefined,
        manage,
        concurrency: 4,
        onProgress: (done: number, total: number) => setProgress({ done, total }),
      });
      const stopped = stoppedBecause?.();
      if (stopped) throw new Error(stopped);
      setAudit(result);
      setStage('done');
    },
    [cost, delay, manage],
  );

  const onFile = useCallback(
    async (files: File[]) => {
      clearReport();
      setStage('parsing');
      try {
        const total = files.reduce((n, f) => n + f.size, 0);
        if (total > 60 * 1024 * 1024) throw new Error('That is over 60 MB. Export without photos and videos.');
        const offset = Math.round(Number(tz) * 60) || 0;
        // Telegram Desktop exports HTML unless told otherwise, in pages of 1000 posts
        // (messages.html, messages2.html, ...), so every page chosen is read together.
        // An "HTML and JSON" export holds both; the JSON marks edits, so it wins.
        const jsonFile = files.find((f) => /^result\.json$/i.test(f.name)) ?? files.find((f) => /\.json$/i.test(f.name));
        const pages = jsonFile ? [] : files.filter((f) => /\.html?$/i.test(f.name));
        const file = pages.length ? null : (jsonFile ?? files[0]);
        const text = file ? await file.text() : '';
        let p: Parsed;
        let read: ReadForWatch | null = null;
        if (pages.length) {
          const byName = new Map(pages.map((f) => [f.name, f]));
          const texts = await Promise.all(sortExportPages([...byName.keys()]).map((n) => byName.get(n)!.text()));
          if (!texts.some((t) => isTelegramHtmlExport(t))) {
            throw new Error('That HTML file is not a Telegram Desktop export. Choose the messages.html files it saves, or its result.json.');
          }
          const data = parseTelegramHtmlExport(texts, { tzOffsetMinutes: offset });
          if (data.missingPages) {
            const all = data.pages + data.missingPages;
            throw new Error(`This export has ${all} pages and ${data.pages} ${data.pages === 1 ? 'was' : 'were'} chosen. Choose every messages.html file (messages2.html and on) at once, or the missing pages would read as deleted posts.`);
          }
          p = parseTelegramExport(data) as Parsed;
          const channelName = typeof p.channel?.name === 'string' ? p.channel.name : '';
          if (channelName) {
            read = { key: `export:${channelName}`, name: channelName, calls: p.calls, ids: data.messages.map((m) => m.id), coveredFrom: 0 };
          }
        } else if (file && (/\.json$/i.test(file.name) || text.trimStart().startsWith('{'))) {
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            throw new Error(`${file.name} is not complete JSON. If the export stopped part way, export it again.`);
          }
          p = parseTelegramExport(json) as Parsed;
          const channelName = typeof p.channel?.name === 'string' ? p.channel.name : '';
          if (channelName && Array.isArray(json.messages)) {
            const ids = (json.messages as { id?: unknown }[]).map((m) => Number(m.id)).filter(Number.isFinite);
            // An export holds the whole history, so a missing id is a deleted post.
            read = { key: `export:${channelName}`, name: channelName, calls: p.calls, ids, coveredFrom: 0 };
          }
        } else {
          p = { ...parseCallsCsv(text, { tzOffsetMinutes: offset }), channel: {} } as Parsed;
        }
        const name = typeof p.channel?.name === 'string' && p.channel.name ? p.channel.name : (file ?? files[0]).name;
        setWaiting(false);
        const watched = read ? applyWatch(read, p) : { p, watch: null };
        setReadForWatch(read);
        setWatching(Boolean(watched.watch));
        setWatch(watched.watch);
        const prices = createAuditFetcher({ onWaiting: setWaiting });
        await run(watched.p, name, false, prices.fetchCandles, prices.stoppedBecause, prices.fetchLookback);
      } catch (err) {
        setStage('error');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [clearReport, run, tz],
  );

  const onDemo = useCallback(async () => {
    clearReport();
    const candles = demoCandles() as Candle[];
    const p = parseTelegramExport(demoTelegramExport(candles)) as Parsed;
    await run(p, 'Demo Gold Signals (synthetic)', true, async (_m: unknown, s: number, e: number) => ({
      candles: candles.filter((k) => k.t >= s && k.t <= e),
      feed: 'synthetic',
      resolution: '1m',
      proxy: false,
    }));
  }, [clearReport, run]);

  const onChannel = useCallback(
    async (input: string) => {
      clearReport();
      const target = channelFromInput(input);
      if ('error' in target) {
        setStage('error');
        setError(target.error);
        return;
      }
      setStage('reading');
      setReadCount(0);
      setWaiting(false);
      try {
        const data = await readPublicChannel(target.name, {
          maxPages: MAX_CHANNEL_PAGES,
          fetchPage: (name: string, before: number | null) => fetchChannelPage(name, before, setWaiting),
          onPage: (_pages: number, count: number) => setReadCount(count),
        });
        const p = parseTelegramExport(data) as Parsed;
        const posts = Number(p.channel?.messages) || 0;
        // Put the channel in the address bar, so the link reruns this audit for anyone who opens it.
        const url = new URL(window.location.href);
        url.searchParams.set('channel', target.name);
        window.history.replaceState(null, '', url.toString());
        const name = typeof p.channel?.name === 'string' && p.channel.name ? p.channel.name : target.name;
        const read: ReadForWatch = {
          key: `t.me/${target.name.toLowerCase()}`,
          name,
          calls: p.calls,
          ids: (data.messages as { id: number }[]).map((m) => m.id),
          // Read back to the first post: a missing id anywhere is a deleted post.
          coveredFrom: data.complete ? 0 : undefined,
        };
        const watched = applyWatch(read, p);
        setReadForWatch(read);
        setWatching(Boolean(watched.watch));
        setWatch(watched.watch);
        const prices = createAuditFetcher({ onWaiting: setWaiting });
        await run(watched.p, name, false, prices.fetchCandles, prices.stoppedBecause, prices.fetchLookback);
        setSource({ name: target.name, posts, complete: Boolean(data.complete) });
      } catch (err) {
        setStage('error');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [clearReport, run],
  );

  // /audit?channel=name runs that channel's audit straight away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const name = new URLSearchParams(window.location.search).get('channel');
    if (name) {
      setLink(name);
      void onChannel(name);
    }
  }, [onChannel]);

  const startWatching = useCallback(() => {
    if (!readForWatch) return;
    const ledger = newLedger(readForWatch.key, readForWatch.name) as Ledger;
    updateLedger(ledger, readForWatch.calls, readForWatch.ids, Date.now(), { coveredFrom: readForWatch.coveredFrom });
    setError('');
    focusPanelRef.current = true;
    if (saveLedger(ledger)) setWatching(true);
    else setError('This browser would not save the channel (private browsing?), so it can not be watched here.');
  }, [readForWatch]);

  const stopWatching = useCallback(() => {
    if (!readForWatch) return;
    try {
      window.localStorage.removeItem(LEDGER_PREFIX + readForWatch.key);
    } catch {
      /* nothing saved */
    }
    focusPanelRef.current = true;
    setWatching(false);
    setWatch(null);
  }, [readForWatch]);

  const meta = useMemo(
    () => ({ title, channel: parsed?.channel ?? {}, skipped: parsed?.skipped ?? [], demo: isDemo }),
    [title, parsed, isDemo],
  );
  const html = useMemo(() => (audit ? renderHtml(audit, meta) : ''), [audit, meta]);
  const flags = useMemo(() => (audit ? (redFlags(audit, meta.channel) as string[]) : []), [audit, meta]);
  const s = audit?.scorecard;
  const busy = stage === 'parsing' || stage === 'reading' || stage === 'fetching';
  // What changed since the last check is a finding and follows the score. The
  // offer to watch, and the note that it is on, come after the evidence.
  const hasFindings = watching && watch != null && !watch.firstVisit;
  const watchPanel = readForWatch && (
    <WatchPanel
      watching={watching}
      watch={watch}
      problem={stage === 'done' ? error : ''}
      focusPanelRef={focusPanelRef}
      onStart={startWatching}
      onStop={stopWatching}
    />
  );

  return (
    <div className="mt-10">
      {stage === 'reading' && (
        <p className="mb-6 text-base tabular-nums" aria-live="polite">
          Reading the channel: {readCount} posts
          {waiting ? '. Waiting for the request limit to reset.' : ''}
        </p>
      )}
      {stage === 'fetching' && (
        <p className="mb-6 text-base tabular-nums" aria-live="polite">
          {progress.total > 0 && progress.done === progress.total
            ? 'Comparing the calls with random entries in the same markets'
            : `Downloading prices: ${progress.done} of ${progress.total} calls`}
          {waiting ? '. Waiting for the request limit to reset. This can take a few minutes, and no call is skipped.' : ''}
        </p>
      )}
      {stage === 'error' && (
        <p ref={errorRef} className="mb-6 max-w-[70ch] scroll-mt-24 border-s-2 border-[var(--color-down)] ps-4 text-base" role="alert">
          <strong className="font-semibold text-[var(--color-down)]">Not scored.</strong> {error}
        </p>
      )}

      {/* Once a report exists it leads, and the file controls follow it. */}
      {audit && s && (
        <section className="mb-14" aria-live="polite">
          {isDemo && (
            <p className="note mb-5">
              Synthetic demo: invented calls on generated prices. It shows what a report looks like, not any real channel.
            </p>
          )}
          <h2 ref={reportRef} tabIndex={-1} className="max-w-[32ch] scroll-mt-24 focus-visible:outline-none! text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-tight tracking-tight">{verdict(audit)}</h2>
          {s.follower.withR > 0 && s.follower.withR < 30 && (
            <p className="mt-2">
              Only {s.follower.withR} scored call{s.follower.withR === 1 ? '' : 's'}, so treat this as a first look, not a
              settled result.
            </p>
          )}
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {title} · {s.calls} calls
            {audit.repeats?.length
              ? ` (${audit.repeats.length} repeated post${audit.repeats.length === 1 ? '' : 's'} of a call counted once)`
              : ''}
            {parsed?.calls && parsed.calls.length > MAX_CALLS ? ` (newest ${MAX_CALLS} of ${parsed.calls.length})` : ''}
          </p>
          {source && (
            <p className="mt-1 max-w-[75ch] text-sm text-[var(--text-secondary)]">
              {source.complete
                ? `Every post on t.me/${source.name}'s public page (${source.posts} posts).`
                : `The newest ${source.posts} posts on t.me/${source.name}'s public page. Older calls are not in this score.`}{' '}
              This measures those posts under the assumptions in the report below, as of today. It says nothing about the
              people who run the channel.{' '}
              <button
                type="button"
                className="text-link mt-1 block w-fit pointer-coarse:py-2.5"
                onClick={() => {
                  void navigator.clipboard?.writeText(window.location.href).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  });
                }}
              >
                {copied ? 'Link copied' : 'Copy a link to this audit'}
              </button>
            </p>
          )}
          {hasFindings && watchPanel}
          {audit.feedErrors.length > 0 && (s.posted.withR > 0 || s.follower.withR > 0) && (
            <p className="note mt-4 font-semibold">
              Incomplete: there was no price data for {audit.feedErrors.length} of {s.calls} calls, so they are not in this
              score. For example {audit.feedErrors[0].symbol}: {audit.feedErrors[0].error}
            </p>
          )}
          {s.posted.withR === 0 && s.follower.withR === 0 ? (
            // Nothing to compare: an empty chart and a table of dashes would only add noise.
            <p className="mt-6 max-w-[75ch]">{unscoredNote(audit)}</p>
          ) : (
          <div className="mt-6 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div className="lab-plate self-start p-4 sm:p-6">
            <GapChart posted={s.posted} follower={s.follower} />
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" className="!text-end">As posted</th>
                  <th scope="col" className="!text-end">As a follower</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Win rate (target before stop)', pct(s.posted.winRate), pct(s.follower.winRate)],
                  ...(noStopNote(s) ? [['Win rate counting calls with no stop', pct(s.posted.winRateAll), pct(s.follower.winRateAll)]] : []),
                  ['Average result before costs', r2(s.posted.avgGrossR), r2(s.follower.avgGrossR)],
                  ['Average cost', r2(s.posted.avgCostR == null ? null : -s.posted.avgCostR), r2(s.follower.avgCostR == null ? null : -s.follower.avgCostR)],
                  ['Average result after costs', r2(s.posted.avgNetR), r2(s.follower.avgNetR)],
                  ['Account risking 1% per call', sgnPct(s.posted.equityEnd - 1), sgnPct(s.follower.equityEnd - 1)],
                  ['Worst drawdown', sgnPct(-s.posted.maxDrawdown), sgnPct(-s.follower.maxDrawdown)],
                  ['Calls scored', String(s.posted.withR), String(s.follower.withR)],
                ].map(([label, a, b]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className="text-end font-semibold">{a}</td>
                    <td className="text-end font-semibold">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 max-w-[75ch] space-y-1 text-sm text-[var(--text-secondary)]">
              {explainLines(audit, { costHint: ' Change them under options below (Round-trip cost), then run again.' }).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>
          </div>
          )}
          {!hasFindings && watchPanel}
          {flags.length > 0 && (
            <>
              <h3 className="mt-10 text-lg font-semibold">Red flags</h3>
              <ul className="mt-2 max-w-[75ch] list-disc space-y-1 ps-5">
                {flags.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
          {meta.channel.editsMarked === false && <p className="mt-4 max-w-[75ch] text-sm text-[var(--text-secondary)]">{EDITS_UNMARKED}</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" onClick={() => download('report.html', html, 'text/html')} className="premium-button-primary">
              Download full report
            </button>
            <button type="button" onClick={() => download('audit.json', JSON.stringify({ title, channel: meta.channel, ...audit }, null, 2), 'application/json')} className="premium-button-secondary">
              audit.json
            </button>
            <button type="button" onClick={() => download('badge.svg', renderBadge(audit), 'image/svg+xml')} className="premium-button-secondary">
              badge.svg
            </button>
          </div>
          {/* The summary above already gives the answer; the full report repeats it with every call,
              so it waits behind one tap instead of putting a second scrolling page inside this one. */}
          <details className="mt-8 border-t border-[var(--border)]">
            <summary className="min-h-11 cursor-pointer py-3 font-medium">Full report: every call, each market, and how it was measured</summary>
            <iframe
              title="Full audit report"
              sandbox=""
              srcDoc={html}
              className="mt-2 h-[70vh] w-full border border-[var(--border)]"
            />
          </details>
          <p className="mt-4 max-w-[75ch] text-[var(--text-secondary)]">
            Same engine as the open-source command line tool. How it measures and its limits:{' '}
            <a className="text-link" href="https://github.com/naimkatiman/tradeclaw/tree/main/packages/signal-audit">
              packages/signal-audit
            </a>
            . Not financial advice.
          </p>
        </section>
      )}

      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const fs = Array.from(e.dataTransfer.files ?? []);
          if (fs.length) void onFile(fs);
        }}
        className={`lab-plate p-5 transition-colors sm:p-8 ${drag ? '!border-[var(--brand)]' : ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void onChannel(link);
          }}
        >
          <label htmlFor="audit-link" className="font-medium">
            Paste a public channel link, like t.me/channelname
          </label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id="audit-link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="t.me/channelname"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              className="field sm:flex-1"
            />
            <button type="submit" disabled={busy || !link.trim()} className="premium-button-primary">
              Audit this channel
            </button>
          </div>
          <p className="mt-3 max-w-[70ch] text-[var(--text-secondary)]">
            Works on a phone. We read the channel&apos;s newest posts from its public Telegram page. For a private channel, or
            older posts, use an export below.
          </p>
        </form>
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--lab-line)] pt-6">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="premium-button-secondary"
          >
            Choose an export or a CSV
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDemo()}
            className="premium-button-secondary"
          >
            Try a synthetic demo
          </button>
          <span className="text-sm text-[var(--text-secondary)]">or drop the file here</span>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.html,.htm,.csv,.txt,application/json,text/html,text/csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []);
              if (fs.length) void onFile(fs);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-4 max-w-[70ch] text-[var(--text-secondary)]">
          Your file is read in this browser and never uploaded. Only each call&apos;s market and time window are sent to
          tradeclaw.win, to fetch prices from Binance, OKX or Bybit (crypto) and Yahoo Finance (forex, gold, indices, stocks).
        </p>
        <details className="mt-2 border-t border-[var(--lab-line)] text-sm text-[var(--text-secondary)]">
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--foreground)]">How to export a Telegram channel, and options</summary>
          <ol className="mt-1 list-decimal space-y-1 ps-5">
            <li>Open the channel in Telegram Desktop (the phone app can&apos;t export).</li>
            <li>Menu (⋮) → Export chat history.</li>
            <li>Untick photos and videos and export. Machine-readable JSON also shows which calls were edited.</li>
            <li>Choose the result.json it saves, or every messages.html file (messages2.html and on) for an HTML export.</li>
          </ol>
          <p className="mt-3">
            A CSV needs columns time, symbol, side, and any of entry, sl, tp, tp2. Times without an offset are read in the
            time zone below.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col justify-end gap-1">
              <span>Follower delay (seconds)</span>
              <input id="audit-delay" inputMode="numeric" value={delay} onChange={(e) => setDelay(e.target.value)} className="field" />
            </label>
            <label className="flex flex-col justify-end gap-1">
              <span>Round-trip cost, % (blank = typical)</span>
              <input id="audit-cost" inputMode="decimal" value={cost} placeholder="e.g. 0.03" onChange={(e) => setCost(e.target.value)} className="field" />
            </label>
            <label className="flex flex-col justify-end gap-1">
              <span>Trade management</span>
              <select id="audit-manage" value={manage} onChange={(e) => setManage(e.target.value === 'ladder' ? 'ladder' : 'tp1')} className="field">
                <option value="tp1">Exit at the first target</option>
                <option value="ladder">Split across all targets, stop to entry after the first</option>
              </select>
            </label>
            <label className="flex flex-col justify-end gap-1">
              <span>CSV time zone (hours from UTC)</span>
              <input id="audit-tz" inputMode="decimal" value={tz} onChange={(e) => setTz(e.target.value)} className="field" />
            </label>
          </div>
        </details>
      </section>
    </div>
  );
}

/** The levels as text, with the parts that moved since the first look in bold. */
function Levels({ text, comparedWith }: { text: string; comparedWith?: string }) {
  const before = new Set(comparedWith?.split(', '));
  return (
    <span className="tabular-nums">
      {text.split(', ').map((part, i) => (
        <span key={i}>
          {i > 0 ? ', ' : ''}
          {comparedWith && !before.has(part) ? <strong className="font-semibold">{part}</strong> : part}
        </span>
      ))}
    </span>
  );
}

function WatchPanel({
  watching,
  watch,
  problem,
  focusPanelRef,
  onStart,
  onStop,
}: {
  watching: boolean;
  watch: WatchResult | null;
  /** Why the channel could not be watched, if it could not. */
  problem: string;
  focusPanelRef: RefObject<boolean>;
  onStart: () => void;
  onStop: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusPanelRef.current) return;
    focusPanelRef.current = false;
    panelRef.current?.focus();
  }, [watching, focusPanelRef]);

  const box = 'mt-8 border-y border-[var(--border-strong)] py-5 focus-visible:outline-none!';
  if (!watching) {
    return (
      <div ref={panelRef} tabIndex={-1} className={box}>
        <p className="max-w-[75ch]">
          A channel can delete a losing call, or edit its stop, after you have seen it. Watch this channel and every call is
          kept in this browser as it is now. Next time you check it here, you&apos;ll see what was deleted or changed, and the
          score will count those calls as first posted.
        </p>
        {problem && (
          <p role="alert" className="note mt-4 max-w-[75ch]">
            {problem}
          </p>
        )}
        <button type="button" onClick={onStart} className="premium-button-secondary mt-4">
          Watch this channel
        </button>
      </div>
    );
  }
  if (!watch || watch.firstVisit) {
    return (
      <div ref={panelRef} tabIndex={-1} className={box}>
        <p className="max-w-[75ch]">
          Watching. Every call is kept in this browser. Come back to this page later to see what changed.
        </p>
        <button type="button" onClick={onStop} className="premium-button-secondary mt-4">
          Stop watching
        </button>
      </div>
    );
  }
  const changed = watch.deleted.length + watch.edited.length + watch.notCalls.length;
  const items = [
    ...watch.deleted.map((d) => ({ label: 'Deleted', Icon: Trash2, time: d.time, first: describeLevels(d.first), now: '' })),
    ...watch.edited.map((e) => ({ label: 'Changed', Icon: PencilLine, time: e.time, first: describeLevels(e.first), now: describeLevels(e.now) })),
    ...watch.notCalls.map((e) => ({ label: 'Rewritten as a non-call', Icon: FileX2, time: e.time, first: describeLevels(e.first), now: '' })),
  ];
  return (
    <div ref={panelRef} tabIndex={-1} className={box}>
      <h3 className="max-w-[60ch] text-lg font-semibold leading-snug">
        Since your last check{watch.since ? ` on ${fmtDay(watch.since)}` : ''}: {watch.newCalls.length} new call
        {watch.newCalls.length === 1 ? '' : 's'}
        {changed
          ? `, and ${changed} call${changed === 1 ? '' : 's'} deleted or changed after you first saw ${changed === 1 ? 'it' : 'them'}.`
          : ', and nothing deleted or changed.'}
      </h3>
      {changed > 0 && (
        <>
          <ul className="mt-4 border-t border-[var(--border)]">
            {items.slice(0, 12).map(({ label, Icon, time, first, now }, i) => (
              <li
                key={i}
                className="grid gap-x-6 gap-y-1 border-b border-[var(--border)] py-3 sm:grid-cols-[13rem_minmax(0,1fr)]"
              >
                <div>
                  <p className="flex items-center gap-2 font-semibold text-[var(--warn)]">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {label}
                  </p>
                  <p className="text-sm tabular-nums text-[var(--text-secondary)]">{fmtTime(time)} UTC</p>
                </div>
                <div>
                  <p className={now ? 'text-[var(--text-secondary)]' : undefined}>
                    <Levels text={first} />
                  </p>
                  {now && (
                    <p>
                      → now <Levels text={now} comparedWith={first} />
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {items.length > 12 && (
            <p className="mt-2 text-sm text-[var(--text-secondary)]">and {items.length - 12} more in the report below.</p>
          )}
          <p className="mt-3">The score above counts these calls as you first saw them.</p>
        </>
      )}
      {watch.olderThanRead > 0 && (
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {watch.olderThanRead} saved call{watch.olderThanRead === 1 ? ' is' : 's are'} older than the posts read this time, so
          {watch.olderThanRead === 1 ? ' it was' : ' they were'} not checked.
        </p>
      )}
      <button type="button" onClick={onStop} className="premium-button-secondary mt-4">
        Stop watching
      </button>
    </div>
  );
}
