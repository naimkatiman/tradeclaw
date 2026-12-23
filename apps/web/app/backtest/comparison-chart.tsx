'use client';

import { useMemo, useState } from 'react';
import type { BacktestResult } from '@tradeclaw/strategies';
import { axisTicks } from '@/components/landing/cost-field/cost-series';
import { drawDates, formatBarDate, useCanvas } from './charts';

interface ComparisonChartProps {
  results: BacktestResult[];
  presetNames: Record<string, string>;
  /** Time of each bar; the modeled equity has one value per bar. */
  times: number[];
}

const HEIGHT = 340;
const PAD = { top: 16, right: 14, bottom: 30, left: 66 };
/** A dash pattern goes with each colour, so lines differ without it. */
const DASHES = [[], [7, 4], [2, 3], [12, 4, 2, 4], [4, 2]];

const signed = (value: number, digits = 2) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}%`;

/** Modeled equity after costs, as change from the start balance, per preset. */
export function ComparisonChart({ results, presetNames, times }: ComparisonChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const curves = useMemo(
    () => results
      .filter((r) => r.equityCurve.length > 1)
      .map((r) => ({
        id: r.strategyId,
        name: presetNames[r.strategyId] ?? r.strategyId,
        change: r.equityCurve.map((v) => (v / r.startBalance - 1) * 100),
      })),
    [results, presetNames],
  );
  const single = curves.length === 1;
  const last = Math.max(0, ...curves.map((c) => c.change.length - 1));
  const shown = Math.min(active ?? last, last);

  const canvasRef = useCanvas((ctx, W, H, ink) => {
    if (curves.length === 0) return;
    let lo = 0;
    let hi = 0;
    for (const { change } of curves) {
      for (const v of change) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
    const margin = (hi - lo || 1) * 0.06;
    lo -= margin;
    hi += margin;
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const toX = (i: number) => PAD.left + (i / Math.max(1, last)) * plotW;
    const toY = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * plotH;

    ctx.textBaseline = 'middle';
    for (const tick of axisTicks(lo, hi, 5)) {
      ctx.strokeStyle = tick === 0 ? ink.zero : ink.grid;
      ctx.lineWidth = tick === 0 ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(PAD.left, toY(tick)); ctx.lineTo(W - PAD.right, toY(tick)); ctx.stroke();
      ctx.fillStyle = tick === 0 ? ink.text : ink.muted;
      ctx.textAlign = 'right';
      ctx.fillText(tick === 0 ? '0%' : signed(tick, Number.isInteger(tick) ? 0 : 1), PAD.left - 8, toY(tick));
    }

    curves.forEach(({ change }, k) => {
      const color = single ? (change[change.length - 1] < 0 ? ink.down : ink.up) : ink.series[k % ink.series.length];
      if (single) {
        // Drawdown: the gap between the highest balance so far and the curve.
        let peak = -Infinity;
        ctx.beginPath();
        change.forEach((v, i) => {
          peak = Math.max(peak, v);
          if (i === 0) ctx.moveTo(toX(i), toY(peak));
          else ctx.lineTo(toX(i), toY(peak));
        });
        for (let i = change.length - 1; i >= 0; i--) ctx.lineTo(toX(i), toY(change[i]));
        ctx.closePath();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = ink.down;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash(DASHES[k % DASHES.length]);
      ctx.beginPath();
      change.forEach((v, i) => {
        if (i === 0) ctx.moveTo(toX(i), toY(v));
        else ctx.lineTo(toX(i), toY(v));
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(toX(change.length - 1), toY(change[change.length - 1]), 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });

    if (active !== null) {
      ctx.strokeStyle = ink.text;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(toX(shown), PAD.top); ctx.lineTo(toX(shown), PAD.top + plotH); ctx.stroke();
    }
    drawDates(ctx, times.slice(0, last + 1), toX, H - 10, ink.muted);
  }, [curves, single, last, active, shown, times]);

  if (curves.length === 0) return null;
  const at = times[shown] !== undefined ? formatBarDate(times[shown]) : `bar ${shown + 1}`;
  const valueOf = (change: number[]) => change[Math.min(shown, change.length - 1)];

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left - PAD.left) / (box.width - PAD.left - PAD.right);
    setActive(Math.max(0, Math.min(last, Math.round(share * last))));
  };

  return (
    <div>
      <div
        className="cursor-crosshair touch-pan-y select-none"
        style={{ height: HEIGHT }}
        role="slider"
        tabIndex={0}
        aria-label="Modeled equity after costs, change from the start balance. Use the arrow keys to read a bar."
        aria-valuemin={1}
        aria-valuemax={last + 1}
        aria-valuenow={shown + 1}
        aria-valuetext={`${at}: ${curves.map((c) => `${c.name} ${signed(valueOf(c.change))}`).join(', ')}`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null);
        }}
        onKeyDown={(event) => {
          const step = Math.max(1, Math.round(last / 50));
          const next: Record<string, number> = {
            ArrowLeft: shown - step,
            ArrowDown: shown - step,
            ArrowRight: shown + step,
            ArrowUp: shown + step,
            Home: 0,
            End: last,
          };
          if (event.key === 'Escape') setActive(null);
          if (!(event.key in next)) return;
          event.preventDefault();
          setActive(Math.max(0, Math.min(last, next[event.key])));
        }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        <li className="text-[var(--text-secondary)]">{at}</li>
        {curves.map((c, k) => (
          <li key={c.id} className="flex items-center gap-2">
            {!single && (
              <svg width="24" height="8" aria-hidden="true">
                <line x1="0" x2="24" y1="4" y2="4" strokeWidth="2.5" stroke={`var(--series-${(k % 5) + 1})`} strokeDasharray={DASHES[k % DASHES.length].join(' ')} />
              </svg>
            )}
            {c.name} <strong className="font-semibold tabular-nums">{signed(valueOf(c.change))}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
