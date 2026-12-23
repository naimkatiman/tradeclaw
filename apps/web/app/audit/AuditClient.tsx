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
import { createAuditFetcher, type AuditCandle as Candle } from '../../lib/audit-candles';

type Audit = Awaited<ReturnType<typeof runAuditCore>>;
type Parsed = { calls: Parameters<typeof runAuditCore>[0]; skipped: { ref: string; reason: string }[]; channel: Record<string, unknown> };
type FetchCandles = NonNullable<Parameters<typeof runAuditCore>[1]>['fetchCandles'];

const MAX_CALLS = 500;

const r2 = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`);
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const sgnPct = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}%`);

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
  const [stage, setStage] = useState<'idle' | 'parsing' | 'fetching' | 'done' | 'error'>('idle');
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
      {stage === 'fetching' && (
        <p className="mb-6 text-base tabular-nums" aria-live="polite">
          Downloading prices: {progress.done} of {progress.total} calls
          {waiting ? '. Waiting for the request limit to reset. This can take a few minutes, and no call is skipped.' : ''}
        </p>
      )}
      {stage === 'error' && (
        <p className="mb-6 max-w-[70ch] border-s-2 border-[var(--color-down)] ps-4 text-base" role="alert">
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
          <h2 className="max-w-[32ch] text-[clamp(1.5rem,3vw,2.25rem)] font-semibold leading-tight tracking-tight">{verdict(audit)}</h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {title} · {s.calls} calls
            {parsed?.calls && parsed.calls.length > MAX_CALLS ? ` (newest ${MAX_CALLS} of ${parsed.calls.length})` : ''}
          </p>
          {audit.feedErrors.length > 0 && (
            <p className="note mt-4 font-semibold">
              Incomplete: there was no price data for {audit.feedErrors.length} of {s.calls} calls, so they are not in this
              score. For example {audit.feedErrors[0].symbol}: {audit.feedErrors[0].error}
            </p>
          )}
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
                  ['Average result before costs', r2(s.posted.avgGrossR), r2(s.follower.avgGrossR)],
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
          </div>
          </div>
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
          <iframe
            title="Full audit report"
            sandbox=""
            srcDoc={html}
            className="mt-8 h-[70vh] w-full border border-[var(--border)]"
          />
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
          const f = e.dataTransfer.files?.[0];
          if (f) void onFile(f);
        }}
        className={`lab-plate p-5 transition-colors sm:p-8 ${drag ? '!border-[var(--brand)]' : ''}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="premium-button-primary"
          >
            Choose result.json or a CSV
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
            accept=".json,.csv,.txt,application/json,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = '';
            }}
          />
        </div>
        <p className="mt-4 max-w-[70ch] text-[var(--text-secondary)]">
          Your file is read in this browser and never uploaded. Only each call&apos;s market and time window are sent to
          tradeclaw.win, to fetch prices from Binance (crypto) and Yahoo Finance (forex, gold, indices, stocks).
        </p>
        <details className="mt-2 border-t border-[var(--lab-line)] text-sm text-[var(--text-secondary)]">
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--foreground)]">How to export a Telegram channel, and options</summary>
          <ol className="mt-1 list-decimal space-y-1 ps-5">
            <li>Open the channel in Telegram Desktop (the phone app can&apos;t export).</li>
            <li>Menu (⋮) → Export chat history.</li>
            <li>Untick photos and videos, set Format to Machine-readable JSON, and export.</li>
            <li>Choose the result.json it saves.</li>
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
