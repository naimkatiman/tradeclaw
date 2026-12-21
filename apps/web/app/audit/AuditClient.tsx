'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  demoCandles,
  demoTelegramExport,
  parseCallsCsv,
  parseTelegramExport,
  redFlags,
  renderBadge,
  renderHtml,
  runAuditCore,
  verdict,
} from 'tradeclaw-signal-audit/browser';

type Audit = Awaited<ReturnType<typeof runAuditCore>>;
type Parsed = { calls: Parameters<typeof runAuditCore>[0]; skipped: { ref: string; reason: string }[]; channel: Record<string, unknown> };
type Candle = { t: number; d: number; o: number; h: number; l: number; c: number };
type FetchCandles = NonNullable<Parameters<typeof runAuditCore>[1]>['fetchCandles'];

const MAX_CALLS = 500;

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

async function fetchFromApi(market: { symbol: string }, start: number, end: number) {
  const url = `/api/audit/candles?symbol=${encodeURIComponent(market.symbol)}&start=${Math.floor(start)}&end=${Math.ceil(end)}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    const json = await res.json();
    if (!res.ok) throw new Error(json?.detail || json?.error || `HTTP ${res.status}`);
    const candles: Candle[] = (json.candles as number[][]).map(([t, d, o, h, l, c]) => ({ t, d, o, h, l, c }));
    return { candles, feed: String(json.feed), resolution: String(json.resolution), proxy: Boolean(json.proxy) };
  }
  throw new Error('price service is busy, try again in a minute');
}

export default function AuditClient() {
  const [stage, setStage] = useState<'idle' | 'parsing' | 'fetching' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [title, setTitle] = useState('');
  const [isDemo, setIsDemo] = useState(false);
  const [delay, setDelay] = useState('60');
  const [cost, setCost] = useState('');
  const [tz, setTz] = useState('0');
  const [manage, setManage] = useState<'tp1' | 'ladder'>('tp1');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = useCallback(
    async (p: Parsed, name: string, demo: boolean, fetchCandles: FetchCandles) => {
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
      setAudit(result);
      setStage('done');
    },
    [cost, delay, manage],
  );

  const onFile = useCallback(
    async (file: File) => {
      setError('');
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
        await run(p, name, false, fetchFromApi);
      } catch (err) {
        setStage('error');
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [run, tz],
  );

  const onDemo = useCallback(async () => {
    setError('');
    const candles = demoCandles() as Candle[];
    const p = parseTelegramExport(demoTelegramExport(candles)) as Parsed;
    await run(p, 'Demo Gold Signals (synthetic)', true, async (_m: unknown, s: number, e: number) => ({
      candles: candles.filter((k) => k.t >= s && k.t <= e),
      feed: 'synthetic',
      resolution: '1m',
      proxy: false,
    }));
  }, [run]);

  const meta = useMemo(
    () => ({ title, channel: parsed?.channel ?? {}, skipped: parsed?.skipped ?? [], demo: isDemo }),
    [title, parsed, isDemo],
  );
  const html = useMemo(() => (audit ? renderHtml(audit, meta) : ''), [audit, meta]);
  const flags = useMemo(() => (audit ? (redFlags(audit, meta.channel) as string[]) : []), [audit, meta]);
  const s = audit?.scorecard;
  const busy = stage === 'parsing' || stage === 'fetching';

  return (
    <div className="mt-10">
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

      {stage === 'fetching' && (
        <p className="mt-6 font-mono text-[14px] tabular-nums text-[var(--text-secondary)]" aria-live="polite">
          Downloading prices: {progress.done} of {progress.total} calls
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
          <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
            {title} · {s.calls} calls
            {parsed?.calls && parsed.calls.length > MAX_CALLS ? ` (newest ${MAX_CALLS} of ${parsed.calls.length})` : ''}
          </p>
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
          {audit.feedErrors.length > 0 && (
            <p className="mt-4 text-[14px] text-[var(--text-secondary)]">
              No price data for {audit.feedErrors.length} call(s), for example {audit.feedErrors[0].symbol}: {audit.feedErrors[0].error}
            </p>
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
