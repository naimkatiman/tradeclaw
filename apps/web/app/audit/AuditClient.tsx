'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  channelFromInput,
  demoCandles,
  demoTelegramExport,
  parseCallsCsv,
  parseTelegramExport,
  readPublicChannel,
  redFlags,
  renderBadge,
  renderHtml,
  runAuditCore,
  verdict,
} from 'tradeclaw-signal-audit/browser';
import { createAuditFetcher, type AuditCandle as Candle } from '../../lib/audit-candles';

type Audit = Awaited<ReturnType<typeof runAuditCore>>;
type Parsed = { calls: Parameters<typeof runAuditCore>[0]; skipped: { ref: string; reason: string }[]; channel: Record<string, unknown> };
type FetchCandles = NonNullable<Parameters<typeof runAuditCore>[1]>['fetchCandles'];

const MAX_CALLS = 500;
/** About 20 posts a page: the newest ~600 posts of a channel. */
const MAX_CHANNEL_PAGES = 30;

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

const r2 = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`);
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const sgnPct = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}%`);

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
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useCallback(
    async (p: Parsed, name: string, demo: boolean, fetchCandles: FetchCandles, stoppedBecause?: () => string) => {
      setParsed(p);
      setTitle(name);
      setIsDemo(demo);
      setAudit(null);
      if (!p.calls.length) {
        setStage('error');
        setError(
          p.skipped[0]?.reason ??
            'No trading calls found. A call needs a side (BUY/SELL), a market (XAUUSD, BTC, EURUSD...) and an entry, stop or target.',
        );
        return;
      }
      const calls = [...p.calls].sort((a, b) => b.time - a.time).slice(0, MAX_CALLS);
      setStage('fetching');
      setProgress({ done: 0, total: calls.length });
      const costPct = cost.trim() === '' ? undefined : Number(cost);
      const result = await runAuditCore(calls, {
        fetchCandles,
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
    async (file: File) => {
      setError('');
      setSource(null);
      setStage('parsing');
      try {
        if (file.size > 60 * 1024 * 1024) throw new Error('File is over 60 MB. Export without photos and videos.');
        const text = await file.text();
        let p: Parsed;
        if (/\.json$/i.test(file.name) || text.trimStart().startsWith('{')) {
          p = parseTelegramExport(JSON.parse(text)) as Parsed;
        } else {
          const offset = Math.round(Number(tz) * 60) || 0;
          p = { ...parseCallsCsv(text, { tzOffsetMinutes: offset }), channel: {} } as Parsed;
        }
        const name = typeof p.channel?.name === 'string' && p.channel.name ? p.channel.name : file.name;
        setWaiting(false);
        const prices = createAuditFetcher({ onWaiting: setWaiting });
        await run(p, name, false, prices.fetchCandles, prices.stoppedBecause);
      } catch (err) {
        setStage('error');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [run, tz],
  );

  const onDemo = useCallback(async () => {
    setError('');
    setSource(null);
    const candles = demoCandles() as Candle[];
    const p = parseTelegramExport(demoTelegramExport(candles)) as Parsed;
    await run(p, 'Demo Gold Signals (synthetic)', true, async (_m: unknown, s: number, e: number) => ({
      candles: candles.filter((k) => k.t >= s && k.t <= e),
      feed: 'synthetic',
      resolution: '1m',
      proxy: false,
    }));
  }, [run]);

  const onChannel = useCallback(
    async (input: string) => {
      setError('');
      setSource(null);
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
        const prices = createAuditFetcher({ onWaiting: setWaiting });
        const name = typeof p.channel?.name === 'string' && p.channel.name ? p.channel.name : target.name;
        await run(p, name, false, prices.fetchCandles, prices.stoppedBecause);
        setSource({ name: target.name, posts, complete: Boolean(data.complete) });
      } catch (err) {
        setStage('error');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [run],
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

  const meta = useMemo(
    () => ({ title, channel: parsed?.channel ?? {}, skipped: parsed?.skipped ?? [], demo: isDemo }),
    [title, parsed, isDemo],
  );
  const html = useMemo(() => (audit ? renderHtml(audit, meta) : ''), [audit, meta]);
  const flags = useMemo(() => (audit ? (redFlags(audit, meta.channel) as string[]) : []), [audit, meta]);
  const s = audit?.scorecard;
  const busy = stage === 'parsing' || stage === 'reading' || stage === 'fetching';

  return (
    <div className="mt-10">
      <form
        className="mb-6 flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void onChannel(link);
        }}
      >
        <label htmlFor="audit-link" className="sr-only">
          Public channel link
        </label>
        <input
          id="audit-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Paste a public channel link, like t.me/channelname"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="url"
          className="min-h-12 flex-1 rounded-md border border-[var(--border-strong)] bg-transparent px-4 text-[16px] text-[var(--foreground)] placeholder:text-[var(--text-secondary)]"
        />
        <button
          type="submit"
          disabled={busy || !link.trim()}
          className="min-h-12 rounded-md bg-[var(--foreground)] px-6 text-[15px] font-semibold text-[var(--background)] disabled:opacity-50"
        >
          Audit this channel
        </button>
      </form>
      <p className="mb-6 max-w-prose text-[13px] leading-relaxed text-[var(--text-secondary)]">
        Works on a phone. We read the channel&apos;s newest posts from its public Telegram page. For a private channel, or
        older posts, use an export below.
      </p>
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void onFile(f);
        }}
        className={`rounded-[var(--radius-card)] border border-dashed p-8 transition-colors ${
          drag ? 'border-[var(--brand)] bg-[var(--bg-card)]' : 'border-[var(--border-strong)]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="min-h-11 rounded-md bg-[var(--foreground)] px-5 text-[15px] font-semibold text-[var(--background)] disabled:opacity-50"
          >
            Choose result.json or a CSV
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDemo()}
            className="min-h-11 rounded-md border border-[var(--border-strong)] px-5 text-[15px] text-[var(--foreground)] disabled:opacity-50"
          >
            Try a synthetic demo
          </button>
          <span className="text-[14px] text-[var(--text-secondary)]">or drop the file here</span>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.csv,.txt,application/json,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-4 max-w-prose text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Your file is read in this browser and never uploaded. Only each call&apos;s market and time window are sent to
          tradeclaw.win, to fetch prices from Binance (crypto) and Yahoo Finance (forex, gold, indices, stocks).
        </p>
        <details className="mt-4 text-[14px] text-[var(--text-secondary)]">
          <summary className="cursor-pointer">How to export a Telegram channel, and options</summary>
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li>Open the channel in Telegram Desktop (the phone app can&apos;t export).</li>
            <li>Menu (⋮) → Export chat history.</li>
            <li>Untick photos and videos, set Format to Machine-readable JSON, and export.</li>
            <li>Choose the result.json it saves.</li>
          </ol>
          <p className="mt-3">
            A CSV needs columns time, symbol, side, and any of entry, sl, tp, tp2. Times without an offset are read in the
            time zone below.
          </p>
          <div className="mt-4 flex flex-wrap gap-4">
            <label className="flex flex-col gap-1">
              <span>Follower delay (seconds)</span>
              <input id="audit-delay" inputMode="numeric" value={delay} onChange={(e) => setDelay(e.target.value)} className="min-h-11 w-32 rounded-md border border-[var(--border-strong)] bg-transparent px-3 text-[16px] text-[var(--foreground)]" />
            </label>
            <label className="flex flex-col gap-1">
              <span>Round-trip cost, % (blank = typical)</span>
              <input id="audit-cost" inputMode="decimal" value={cost} placeholder="e.g. 0.03" onChange={(e) => setCost(e.target.value)} className="min-h-11 w-40 rounded-md border border-[var(--border-strong)] bg-transparent px-3 text-[16px] text-[var(--foreground)]" />
            </label>
            <label className="flex flex-col gap-1">
              <span>Trade management</span>
              <select id="audit-manage" value={manage} onChange={(e) => setManage(e.target.value === 'ladder' ? 'ladder' : 'tp1')} className="min-h-11 rounded-md border border-[var(--border-strong)] bg-transparent px-3 text-[16px] text-[var(--foreground)]">
                <option value="tp1">Exit at the first target</option>
                <option value="ladder">Split across all targets, stop to entry after the first</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span>CSV time zone (hours from UTC)</span>
              <input id="audit-tz" inputMode="decimal" value={tz} onChange={(e) => setTz(e.target.value)} className="min-h-11 w-32 rounded-md border border-[var(--border-strong)] bg-transparent px-3 text-[16px] text-[var(--foreground)]" />
            </label>
          </div>
        </details>
      </section>

      {stage === 'reading' && (
        <p className="mt-6 font-mono text-[14px] tabular-nums text-[var(--text-secondary)]" aria-live="polite">
          Reading the channel: {readCount} posts
          {waiting ? '. Waiting for the request limit to reset.' : ''}
        </p>
      )}
      {stage === 'fetching' && (
        <p className="mt-6 font-mono text-[14px] tabular-nums text-[var(--text-secondary)]" aria-live="polite">
          Downloading prices: {progress.done} of {progress.total} calls
          {waiting ? '. Waiting for the request limit to reset. This can take a few minutes, and no call is skipped.' : ''}
        </p>
      )}
      {stage === 'error' && (
        <p className="mt-6 text-[15px] text-[var(--down,#fb7185)]" role="alert">
          {error}
        </p>
      )}

      {audit && s && (
        <section className="mt-10" aria-live="polite">
          {isDemo && (
            <p className="mb-4 rounded-md border border-dashed border-[var(--border-strong)] px-4 py-2 text-[14px] text-[var(--text-secondary)]">
              Synthetic demo: invented calls on generated prices. It shows what a report looks like, not any real channel.
            </p>
          )}
          <h2 className="text-[clamp(1.4rem,3vw,2rem)] font-bold leading-tight text-[var(--foreground)]">{verdict(audit)}</h2>
          {s.follower.withR > 0 && s.follower.withR < 30 && (
            <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
              Only {s.follower.withR} scored call{s.follower.withR === 1 ? '' : 's'}, so treat this as a first look, not a
              settled result.
            </p>
          )}
          <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
            {title} · {s.calls} calls
            {parsed?.calls && parsed.calls.length > MAX_CALLS ? ` (newest ${MAX_CALLS} of ${parsed.calls.length})` : ''}
          </p>
          {source && (
            <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
              {source.complete
                ? `Every post on t.me/${source.name}'s public page (${source.posts} posts).`
                : `The newest ${source.posts} posts on t.me/${source.name}'s public page. Older calls are not in this score.`}{' '}
              This measures those posts under the assumptions in the report below, as of today. It says nothing about the
              people who run the channel.{' '}
              <button
                type="button"
                className="underline underline-offset-4"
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
          {audit.feedErrors.length > 0 && (
            <p className="mt-4 text-[15px] font-semibold text-[var(--foreground)]">
              Incomplete: there was no price data for {audit.feedErrors.length} of {s.calls} calls, so they are not in this
              score. For example {audit.feedErrors[0].symbol}: {audit.feedErrors[0].error}
            </p>
          )}
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse font-mono text-[14px] tabular-nums">
              <thead>
                <tr className="text-left text-[var(--text-secondary)]">
                  <th className="py-2 font-normal" />
                  <th className="py-2 text-right font-normal">As posted</th>
                  <th className="py-2 text-right font-normal">As a follower</th>
                </tr>
              </thead>
              <tbody className="text-[var(--foreground)]">
                {[
                  ['Win rate (target before stop)', pct(s.posted.winRate), pct(s.follower.winRate)],
                  ['Average result before costs', r2(s.posted.avgGrossR), r2(s.follower.avgGrossR)],
                  ['Average result after costs', r2(s.posted.avgNetR), r2(s.follower.avgNetR)],
                  ['Account risking 1% per call', sgnPct(s.posted.equityEnd - 1), sgnPct(s.follower.equityEnd - 1)],
                  ['Worst drawdown', sgnPct(-s.posted.maxDrawdown), sgnPct(-s.follower.maxDrawdown)],
                  ['Calls scored', String(s.posted.withR), String(s.follower.withR)],
                ].map(([label, a, b]) => (
                  <tr key={label} className="border-t border-[var(--border)]">
                    <td className="py-2 font-sans">{label}</td>
                    <td className="py-2 text-right">{a}</td>
                    <td className="py-2 text-right">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {flags.length > 0 && (
            <>
              <h3 className="mt-8 text-[17px] font-semibold text-[var(--foreground)]">Red flags</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-[var(--text-secondary)]">
                {flags.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" onClick={() => download('report.html', html, 'text/html')} className="min-h-11 rounded-md bg-[var(--foreground)] px-5 text-[15px] font-semibold text-[var(--background)]">
              Download full report
            </button>
            <button type="button" onClick={() => download('audit.json', JSON.stringify({ title, channel: meta.channel, ...audit }, null, 2), 'application/json')} className="min-h-11 rounded-md border border-[var(--border-strong)] px-5 text-[15px] text-[var(--foreground)]">
              audit.json
            </button>
            <button type="button" onClick={() => download('badge.svg', renderBadge(audit), 'image/svg+xml')} className="min-h-11 rounded-md border border-[var(--border-strong)] px-5 text-[15px] text-[var(--foreground)]">
              badge.svg
            </button>
          </div>
          <iframe
            title="Full audit report"
            sandbox=""
            srcDoc={html}
            className="mt-8 h-[70vh] w-full rounded-[var(--radius-card)] border border-[var(--border)]"
          />
          <p className="mt-4 text-[13px] text-[var(--text-secondary)]">
            Same engine as the open-source command line tool. How it measures and its limits:{' '}
            <a className="underline underline-offset-4" href="https://github.com/naimkatiman/tradeclaw/tree/main/packages/signal-audit">
              packages/signal-audit
            </a>
            . Not financial advice.
          </p>
        </section>
      )}
    </div>
  );
}
