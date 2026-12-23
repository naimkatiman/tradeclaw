'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { InfoHint } from '@/components/InfoHint';
import type { CategoryFilter } from '@/app/lib/symbol-config';
import { useTheme } from 'next-themes';
import { useWidth } from '@/lib/hooks/use-width';
import { axisTicks } from '@/components/landing/cost-field/cost-series';
import { signRuns, winRateTone } from './equity-curve-tone';
import { useLocale } from './locale-provider';
import { formatMessage } from '@/lib/product-i18n/format';
import { getTrackRecordWidgetTranslations } from '@/lib/product-i18n/track-record-widgets';
import { getHtmlLanguage } from '@/lib/translations';

interface EquityPoint {
  timestamp: number;
  pnlPct: number;
  cumulativePnl: number;
  symbol: string;
  direction: 'BUY' | 'SELL';
}

interface EquitySummary {
  totalReturn: number;
  maxDrawdown: number;
  winRate: number;
  totalSignals: number;
  sizedTrades?: number;
  sharpeRatio: number | null;
  avgRWin: number | null;
  avgRLoss: number | null;
  expectancyR: number | null;
  netExpectancyR?: number | null;
  breakEvenWinRate: number | null;
  riskPerTradePct?: number;
  roundTripCostPct?: number;
  avgCostR?: number | null;
  hardRCap?: number;
}

const HYPOTHETICAL_START = 10_000;

function formatDate(ts: number, language: string): string {
  return new Date(ts).toLocaleDateString(language, {
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(ts: number, language: string): string {
  return new Date(ts).toLocaleDateString(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function TemplateMessage({
  template,
  values,
  plainKeys = [],
}: {
  template: string;
  values: Record<string, string>;
  plainKeys?: string[];
}) {
  const plain = new Set(plainKeys);
  return (
    <>
      {template.split(/(\{[A-Za-z0-9_]+\})/g).map((part, index) => {
        const match = /^\{([A-Za-z0-9_]+)\}$/.exec(part);
        if (!match || !(match[1] in values)) return part;
        const key = match[1];
        return plain.has(key)
          ? <span key={`${key}-${index}`}>{values[key]}</span>
          : <bdi key={`${key}-${index}`} dir="ltr">{values[key]}</bdi>;
      })}
    </>
  );
}

function number(
  language: string,
  value: number,
  options: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(language, options).format(value);
}

function percent(
  language: string,
  value: number,
  maximumFractionDigits = 2,
  signDisplay: Intl.NumberFormatOptions['signDisplay'] = 'auto',
): string {
  return new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits,
    signDisplay,
  }).format(value / 100);
}

function rMultiple(
  language: string,
  value: number,
  signDisplay: Intl.NumberFormatOptions['signDisplay'] = 'auto',
): string {
  return `${number(language, value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay,
  })}R`;
}

function rCap(language: string, value: number): string {
  return `±${number(language, value, { maximumFractionDigits: 2 })}R`;
}

/** Chart geometry, shared by the canvas and the pointer/keyboard readout. */
interface CurveView {
  pad: { top: number; right: number; bottom: number; left: number };
  plotW: number;
  plotH: number;
  x: (timestamp: number) => number;
  y: (value: number) => number;
  ticks: number[];
  indexAt: (px: number) => number;
}

const CHART_HEIGHT = 340;

function curveView(points: EquityPoint[], width: number): CurveView {
  let lo = 0;
  let hi = 0;
  for (const point of points) {
    lo = Math.min(lo, point.cumulativePnl);
    hi = Math.max(hi, point.cumulativePnl);
  }
  const margin = (hi - lo || 1) * 0.06;
  const min = lo < 0 ? lo - margin : 0;
  const max = hi + margin;
  const pad = { top: 28, right: 14, bottom: 30, left: 64 };
  const plotW = Math.max(1, width - pad.left - pad.right);
  const plotH = CHART_HEIGHT - pad.top - pad.bottom;
  const start = points[0]?.timestamp ?? 0;
  const span = (points[points.length - 1]?.timestamp ?? 0) - start || 1;
  return {
    pad,
    plotW,
    plotH,
    x: (timestamp) => pad.left + ((timestamp - start) / span) * plotW,
    y: (value) => pad.top + ((max - value) / (max - min)) * plotH,
    ticks: axisTicks(min, max, 5),
    indexAt: (px) => {
      const time = start + ((px - pad.left) / plotW) * span;
      let a = 0;
      let b = points.length - 1;
      while (a < b) {
        const mid = (a + b) >> 1;
        if (points[mid].timestamp < time) a = mid + 1;
        else b = mid;
      }
      if (a > 0 && time - points[a - 1].timestamp < points[a].timestamp - time) return a - 1;
      return a;
    },
  };
}

function drawChart(
  canvas: HTMLCanvasElement,
  points: EquityPoint[],
  view: CurveView,
  width: number,
  language: string,
  emptyState: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(CHART_HEIGHT * dpr);
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, CHART_HEIGHT);

  const style = getComputedStyle(canvas);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const ink = token('--foreground');
  const muted = token('--text-secondary');
  const { pad, plotW, x, y } = view;
  ctx.font = `13px ${style.fontFamily}`;

  if (points.length === 0) {
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(emptyState, width / 2, CHART_HEIGHT / 2, Math.max(0, width - 32));
    return;
  }

  // Horizontal scale, with the zero line stronger than the rest.
  ctx.textBaseline = 'middle';
  for (const tick of view.ticks) {
    ctx.strokeStyle = tick === 0 ? token('--brand') : token('--lab-grid');
    ctx.lineWidth = tick === 0 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y(tick));
    ctx.lineTo(pad.left + plotW, y(tick));
    ctx.stroke();
    ctx.fillStyle = tick === 0 ? ink : muted;
    ctx.textAlign = 'right';
    ctx.fillText(percent(language, tick, 1, 'exceptZero'), pad.left - 8, y(tick));
  }

  // Date scale.
  const first = points[0].timestamp;
  const last = points[points.length - 1];
  const dateCount = points.length > 1 ? 4 : 1;
  for (let i = 0; i < dateCount; i++) {
    const at = dateCount === 1 ? first : first + ((last.timestamp - first) * i) / (dateCount - 1);
    ctx.fillStyle = muted;
    ctx.textAlign = i === 0 ? 'left' : i === dateCount - 1 ? 'right' : 'center';
    ctx.fillText(formatDate(at, language), x(at), CHART_HEIGHT - 12);
  }

  // Drawdown: the distance from the highest point so far down to the curve.
  let peak = 0;
  ctx.beginPath();
  points.forEach((point, i) => {
    peak = Math.max(peak, point.cumulativePnl);
    if (i === 0) ctx.moveTo(x(point.timestamp), y(peak));
    else ctx.lineTo(x(point.timestamp), y(peak));
  });
  for (let i = points.length - 1; i >= 0; i--) {
    ctx.lineTo(x(points[i].timestamp), y(points[i].cumulativePnl));
  }
  ctx.closePath();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = token('--color-down');
  ctx.fill();
  ctx.globalAlpha = 1;

  const outcome = last.cumulativePnl < 0 ? token('--color-down') : token('--color-up');
  // Below zero the line takes the loss colour, whatever the final result is.
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  for (const run of signRuns(points)) {
    ctx.beginPath();
    run.path.forEach(([at, value], i) => {
      if (i === 0) ctx.moveTo(x(at), y(value));
      else ctx.lineTo(x(at), y(value));
    });
    ctx.strokeStyle = token(run.below ? '--color-down' : '--color-up');
    ctx.stroke();
  }

  // The result, written at the end of the line.
  const endX = x(last.timestamp);
  const endY = y(last.cumulativePnl);
  ctx.beginPath();
  ctx.arc(endX, endY, 5, 0, Math.PI * 2);
  ctx.fillStyle = outcome;
  ctx.fill();
  const label = percent(language, last.cumulativePnl, 2, 'always');
  ctx.font = `600 15px ${style.fontFamily}`;
  ctx.textAlign = 'right';
  const labelY = endY > CHART_HEIGHT / 2 ? endY - 18 : endY + 20;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = token('--lab-plate');
  ctx.strokeText(label, endX + 4, labelY);
  ctx.fillStyle = ink;
  ctx.fillText(label, endX + 4, labelY);
}

/** One figure with its unit, explanation and context; every figure is one size. */
function Figure({
  label,
  hint,
  hintLabel,
  value,
  detail,
  tone = 'neutral',
}: {
  label: string;
  hint: string;
  hintLabel: string;
  value: string;
  detail?: React.ReactNode;
  tone?: 'up' | 'down' | 'neutral';
}) {
  const color = tone === 'up'
    ? 'text-[var(--color-up)]'
    : tone === 'down' ? 'text-[var(--color-down)]' : '';
  return (
    <div className="border-t border-[var(--border)] py-3">
      <dt className="flex items-center gap-1 text-[var(--text-secondary)]">
        {label}
        <InfoHint text={hint} label={hintLabel} />
      </dt>
      <dd>
        <bdi dir="ltr" className={`block text-xl font-semibold tabular-nums ${color}`}>{value}</bdi>
        {detail && <span className="block text-xs text-[var(--text-secondary)]">{detail}</span>}
      </dd>
    </div>
  );
}

type EquityScope = 'pro' | 'broadcast';
type EquityBand = 'all' | 'premium' | 'standard';

interface EquityCurveProps {
  period?: '7d' | '30d' | '90d' | '180d' | '1y' | '5y' | 'all';
  scope?: EquityScope;
  category?: CategoryFilter;
  band?: EquityBand;
  onBandChange?: (band: EquityBand) => void;
}

interface SmoothMeta {
  mode: string;
  capR: number | null;
}

export function EquityCurve({ period = 'all', scope = 'pro', category = 'all', band = 'all', onBandChange }: EquityCurveProps) {
  const { locale } = useLocale();
  const t = getTrackRecordWidgetTranslations(locale).equity;
  const language = getHtmlLanguage(locale);
  const { resolvedTheme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [plotRef, width] = useWidth<HTMLDivElement>();
  const [points, setPoints] = useState<EquityPoint[]>([]);
  const [summary, setSummary] = useState<EquitySummary | null>(null);
  const [smoothMeta, setSmoothMeta] = useState<SmoothMeta | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  // Smooth mode is off by default: the raw curve is the truth. The toggle shows
  // the same path with outliers clipped in both directions.
  const [smooth, setSmooth] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({ period, scope });
        if (category !== 'all') params.set('category', category);
        if (band !== 'all') params.set('band', band);
        if (smooth) params.set('smooth', 'median2x');
        const res = await fetch(`/api/signals/equity?${params.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        setActive(null);
        setPoints(data.points ?? []);
        setSummary(data.summary ?? null);
        setSmoothMeta(data.smooth ?? null);
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [period, scope, category, band, smooth]);

  const view = useMemo(() => curveView(points, width), [points, width]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || loading || width === 0) return;
    // One frame later, so the theme class has already changed the tokens.
    const frame = requestAnimationFrame(() => {
      drawChart(canvas, points, view, width, language, t.chartEmpty);
    });
    return () => cancelAnimationFrame(frame);
  }, [points, view, width, loading, language, t.chartEmpty, resolvedTheme]);

  const currentValue = summary
    ? +(HYPOTHETICAL_START * (1 + summary.totalReturn / 100)).toFixed(0)
    : HYPOTHETICAL_START;

  // Distinct UTC calendar days the Sharpe is computed over. Each point is one
  // sized trade; Sharpe buckets these by day, so the honest N for a daily-
  // bucketed annualized Sharpe is the day count, not the trade count. A 5-day
  // Sharpe must not read like a 500-day one.
  const sharpeDays = points.length
    ? new Set(points.map(p => new Date(p.timestamp).toISOString().slice(0, 10))).size
    : 0;

  // Date range the window actually covers — first→last sized trade.
  const rangeLabel = points.length
    ? `${formatDate(points[0].timestamp, language)} – ${formatDate(points[points.length - 1].timestamp, language)}`
    : null;

  // Headline expectancy prefers NET (gross − modeled cost) so it agrees in sign with
  // the equity curve — a green +0.01R gross beside a -100% curve reads as broken.
  // Falls back to gross only when cost wasn't available.
  const expectancyShown = summary ? (summary.netExpectancyR ?? summary.expectancyR) : null;

  const isBroadcast = scope === 'broadcast';
  const sizedTradeCount = summary?.sizedTrades ?? points.length;
  const hasSizedEvidence = sizedTradeCount > 0;
  const broadcastSince = new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, 5, 10)));
  const summaryTemplate = isBroadcast
    ? summary
      ? summary.hardRCap !== undefined
        ? t.broadcastWithCap
        : t.broadcastWithoutCap
      : t.broadcastNoSummary
    : summary
      ? summary.hardRCap !== undefined
        ? t.eligibleWithCap
        : t.eligibleWithoutCap
      : t.eligibleNoSummary;
  const summaryValues: Record<string, string> = summary
    ? {
        date: broadcastSince,
        risk: summary.riskPerTradePct === undefined
          ? '—'
          : percent(language, summary.riskPerTradePct),
        cap: summary.hardRCap === undefined
          ? '—'
          : `${number(language, summary.hardRCap, { maximumFractionDigits: 2 })}R`,
        cost: summary.roundTripCostPct === undefined
          ? '—'
          : percent(language, summary.roundTripCostPct),
        costR: summary.avgCostR == null ? '—' : rMultiple(language, summary.avgCostR),
      }
    : { date: broadcastSince, risk: '—', cap: '—', cost: '—', costR: '—' };
  const usd = new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });

  const lastIndex = points.length - 1;
  const shown = points[Math.min(active ?? lastIndex, lastIndex)] ?? null;
  const shownNumber = shown ? Math.min(active ?? lastIndex, lastIndex) + 1 : 0;
  const readout = shown
    ? [
        formatDateTime(shown.timestamp, language),
        formatMessage(t.tooltipSignal, { count: number(language, shownNumber) }),
        shown.symbol,
        shown.direction,
      ]
    : [];
  const signTone = (value: number | null | undefined) =>
    value == null || value === 0 ? 'neutral' as const : value > 0 ? 'up' as const : 'down' as const;
  const movePointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (points.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    setActive(view.indexAt(event.clientX - box.left));
  };

  return (
    <section className="mb-10">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">
            {isBroadcast ? t.broadcastSubset : t.eligibleStream}
          </h3>
          {smooth && smoothMeta?.capR !== null && smoothMeta?.capR !== undefined && (
            <p className="text-[var(--warn)]">
              <TemplateMessage
                template={t.smoothedSummary}
                values={{ cap: rCap(language, smoothMeta.capR) }}
              />
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Confidence band: all eligible signals, or confidence 85 and above. */}
          {onBandChange && (
            <div className="segmented">
              {(['all', 'premium'] as const).map(value => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onBandChange(value)}
                  aria-pressed={band === value}
                  title={value === 'premium' ? t.bandPremiumTitle : t.bandAllTitle}
                >
                  {value === 'all' ? t.bandAll : t.bandPremium}
                </button>
              ))}
            </div>
          )}
          {/* Off by default, so the figures match the raw modeled path. */}
          {hasSizedEvidence && (
            <div className="segmented">
              <button
                type="button"
                onClick={() => setSmooth(s => !s)}
                aria-pressed={smooth}
                title={t.smoothTitle}
              >
                {smooth ? t.smoothActive : t.smoothInactive}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* What the simulation assumes, before the curve it produces. */}
      <div className="mb-3 max-w-[90ch] space-y-1 text-[var(--text-secondary)]">
        <p>
          <TemplateMessage template={summaryTemplate} values={summaryValues} plainKeys={['date']} />
        </p>
        {summary && summary.sizedTrades !== undefined && summary.sizedTrades > 0 && (
          <p>
            <TemplateMessage
              template={summary.sizedTrades === 1 ? t.sizedSignalsOne : t.sizedSignalsMany}
              values={{ count: number(language, summary.sizedTrades) }}
            />
          </p>
        )}
        {/* R figures cover only trades with a recorded stop, which can be fewer
           than the resolved signals; show that count. */}
        {summary && !loading && hasSizedEvidence && summary.sizedTrades !== undefined && (
          <p>
            <TemplateMessage
              template={summary.sizedTrades !== summary.totalSignals
                ? summary.sizedTrades === 1 ? t.rStatsExcludedOne : t.rStatsExcludedMany
                : summary.sizedTrades === 1 ? t.rStatsAllOne : t.rStatsAllMany}
              values={{
                sized: number(language, summary.sizedTrades),
                resolved: number(language, summary.totalSignals),
              }}
            />
            {rangeLabel && (
              <>
                {' '}
                <bdi dir="ltr">{formatMessage(t.dateRange, { range: rangeLabel })}</bdi>
              </>
            )}
          </p>
        )}
      </div>

      {/* A clipped curve is not the raw path; say so next to the picture, so a
         shared screenshot carries the warning too. */}
      {smooth && hasSizedEvidence && (
        <p className="note mb-3">
          <TemplateMessage
            template={smoothMeta?.capR != null ? t.smoothBannerWithCap : t.smoothBannerWithoutCap}
            values={smoothMeta?.capR != null ? { cap: rCap(language, smoothMeta.capR) } : {}}
          />
        </p>
      )}

      {summary && !loading && !hasSizedEvidence && (
        <p className="lab-plate px-4 py-10 text-center text-base">{t.noEvidence}</p>
      )}

      {(loading || hasSizedEvidence) && (
        <div className="lab-plate p-3 sm:p-4">
          <div
            ref={plotRef}
            className="relative cursor-crosshair touch-pan-y select-none"
            style={{ height: CHART_HEIGHT }}
            dir="ltr"
            {...(loading || !shown ? {} : {
              role: 'slider',
              tabIndex: 0,
              'aria-label': t.chartLabel,
              'aria-valuemin': 1,
              'aria-valuemax': points.length,
              'aria-valuenow': shownNumber,
              'aria-valuetext': `${readout.join(', ')}: ${formatMessage(t.tooltipCumulative, {
                value: percent(language, shown.cumulativePnl, 2, 'always'),
              })}`,
            })}
            onPointerMove={movePointer}
            onPointerDown={movePointer}
            onPointerLeave={(event) => {
              if (event.pointerType === 'mouse') setActive(null);
            }}
            onKeyDown={(event) => {
              const at = active ?? lastIndex;
              const step = Math.max(1, Math.round(points.length / 50));
              const next: Record<string, number> = {
                ArrowLeft: at - step,
                ArrowDown: at - step,
                ArrowRight: at + step,
                ArrowUp: at + step,
                PageDown: at - step * 5,
                PageUp: at + step * 5,
                Home: 0,
                End: lastIndex,
              };
              if (event.key === 'Escape') setActive(null);
              if (!(event.key in next) || lastIndex < 0) return;
              event.preventDefault();
              setActive(Math.max(0, Math.min(lastIndex, next[event.key])));
            }}
          >
            {loading && (
              <p className="absolute inset-0 flex items-center justify-center text-[var(--text-secondary)]" role="status">
                {t.loading}
              </p>
            )}
            <canvas
              ref={canvasRef}
              className="h-full w-full"
              style={{ display: loading ? 'none' : 'block' }}
              aria-hidden="true"
            />
            {active !== null && shown && !loading && (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute w-px bg-[var(--foreground)]"
                  style={{ left: view.x(shown.timestamp), top: view.pad.top, height: view.plotH }}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--foreground)]"
                  style={{ left: view.x(shown.timestamp), top: view.y(shown.cumulativePnl) }}
                />
              </>
            )}
          </div>
          {shown && !loading && (
            <p className="mt-1 flex min-h-10 flex-wrap content-start gap-x-4 text-xs sm:min-h-5">
              {readout.map((part) => (
                <bdi key={part} dir="ltr" className="text-[var(--text-secondary)]">{part}</bdi>
              ))}
              <strong className="font-semibold">
                <TemplateMessage
                  template={t.tooltipCumulative}
                  values={{ value: percent(language, shown.cumulativePnl, 2, 'always') }}
                />
              </strong>
            </p>
          )}
        </div>
      )}

      {summary && !loading && hasSizedEvidence && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 border-b border-[var(--border)] sm:grid-cols-4">
          <Figure
            label={t.sequentialResult}
            hint={t.sequentialHint}
            hintLabel={t.sequentialHintLabel}
            value={percent(language, summary.totalReturn, 2, 'always')}
            tone={signTone(summary.totalReturn)}
            detail={
              <TemplateMessage
                template={t.hypotheticalPath}
                values={{ start: usd.format(HYPOTHETICAL_START), end: usd.format(currentValue) }}
              />
            }
          />
          <Figure
            label={t.simulatedMaxDrawdown}
            hint={t.maxDrawdownHint}
            hintLabel={t.maxDrawdownHintLabel}
            value={percent(language, -Math.abs(summary.maxDrawdown))}
            tone="down"
            detail={t.deepestDrop}
          />
          <Figure
            label={t.expectancyNet}
            hint={t.expectancyHint}
            hintLabel={t.expectancyHintLabel}
            value={expectancyShown != null ? rMultiple(language, expectancyShown, 'always') : '—'}
            tone={signTone(expectancyShown)}
            detail={summary.netExpectancyR != null && summary.expectancyR !== null && summary.avgCostR != null && (
              <TemplateMessage
                template={t.grossMinusCost}
                values={{
                  gross: rMultiple(language, summary.expectancyR, 'always'),
                  cost: rMultiple(language, summary.avgCostR),
                }}
              />
            )}
          />
          {/* The win rate sits beside its break-even line: 50% means nothing
             for rules whose average win and average loss differ. */}
          <Figure
            label={t.winRate}
            hint={t.winRateHint}
            hintLabel={t.winRateHintLabel}
            value={percent(language, summary.winRate)}
            tone={winRateTone(summary.winRate, summary.breakEvenWinRate)}
            detail={summary.breakEvenWinRate !== null && (
              <TemplateMessage
                template={t.breakEven}
                values={{ value: percent(language, summary.breakEvenWinRate) }}
              />
            )}
          />
          <Figure
            label={t.avgRWin}
            hint={t.avgRWinHint}
            hintLabel={t.avgRWinHintLabel}
            value={summary.avgRWin !== null ? rMultiple(language, summary.avgRWin, 'always') : '—'}
            tone={signTone(summary.avgRWin)}
          />
          <Figure
            label={t.avgRLoss}
            hint={t.avgRLossHint}
            hintLabel={t.avgRLossHintLabel}
            value={summary.avgRLoss !== null ? rMultiple(language, summary.avgRLoss, 'always') : '—'}
            tone={signTone(summary.avgRLoss)}
          />
          <Figure
            label={t.sharpeAnnualized}
            hint={t.sharpeHint}
            hintLabel={t.sharpeHintLabel}
            value={summary.sharpeRatio !== null
              ? number(language, summary.sharpeRatio, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : '—'}
            detail={
              <TemplateMessage
                template={summary.sharpeRatio !== null
                  ? sharpeDays === 1 ? t.sharpeDaysOne : t.sharpeDaysMany
                  : t.sharpeNeedsDays}
                values={{ count: number(language, sharpeDays) }}
              />
            }
          />
          <Figure
            label={t.resolvedSignals}
            hint={t.resolvedHint}
            hintLabel={t.resolvedHintLabel}
            value={number(language, summary.totalSignals)}
          />
        </dl>
      )}
    </section>
  );
}
