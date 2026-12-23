'use client';

/**
 * The finding as one picture. The upper line is the running total of R before
 * modeled costs, the lower line is the same trades after them, and the tinted
 * gap between the two is the cost charged so far. At the right edge the three
 * lengths are the equation: before - costs = after.
 *
 * Flat SVG on purpose: exact, readable without motion, and usable by keyboard.
 */

import { useMemo, useState } from 'react';
import {
  axisTicks,
  formatDay,
  formatR,
  runningTotals,
  type CostFieldData,
} from './cost-series';
import { useWidth } from '../../../lib/hooks/use-width';

/** Room kept clear above and below the lines, so the end labels never sit on them. */
const LABEL_ROOM = 24;
const LABEL_WIDTH = 225;

export function RunningTotalChart({ data, height }: { data: CostFieldData; height: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const totals = useMemo(() => runningTotals(data), [data]);

  const n = data.t.length;
  const last = n - 1;
  const narrow = width < 520;
  const pad = { top: 4, right: 10, bottom: 28, left: narrow ? 58 : 60 };
  const plotW = Math.max(1, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const endX = pad.left + plotW;

  const view = useMemo(() => {
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, totals.net[i], totals.gross[i]);
      hi = Math.max(hi, totals.net[i], totals.gross[i]);
    }
    const margin = (hi - lo || 1) * 0.02;
    const t0 = data.t[0];
    return {
      lo: lo - (lo < 0 ? margin : 0),
      hi: hi + (hi > 0 ? margin : 0),
      t0,
      span: data.t[last] - t0 || 1,
    };
  }, [data, totals, n, last]);

  const x = (i: number) =>
    last === 0 ? endX : pad.left + ((data.t[i] - view.t0) / view.span) * plotW;
  const y = (r: number) =>
    pad.top + LABEL_ROOM + ((view.hi - r) / (view.hi - view.lo || 1)) * (plotH - LABEL_ROOM * 2);

  /** Last trade at or before a horizontal position. */
  const indexAt = (px: number) => {
    const time = view.t0 + ((px - pad.left) / plotW) * view.span;
    let a = 0;
    let b = last;
    while (a < b) {
      const mid = (a + b + 1) >> 1;
      if (data.t[mid] <= time) a = mid;
      else b = mid - 1;
    }
    return a;
  };

  const outcome = totals.net[last] < 0 ? 'var(--color-down)' : 'var(--color-up)';
  const shown = active ?? last;

  let grossPath = '';
  let netPath = '';
  let gap = '';
  let labelAbove = 0;
  let labelBelow = 0;
  if (width > 0) {
    // One vertex per pixel column: the exact running total at that moment.
    let previous = -1;
    for (let px = pad.left; px <= endX; px += 1) {
      const i = indexAt(px);
      if (i === previous) continue;
      previous = i;
      const command = grossPath ? 'L' : 'M';
      grossPath += `${command}${x(i).toFixed(1)} ${y(totals.gross[i]).toFixed(1)}`;
      netPath += `${command}${x(i).toFixed(1)} ${y(totals.net[i]).toFixed(1)}`;
    }
    grossPath += `L${x(last)} ${y(totals.gross[last])}`;
    netPath += `L${x(last)} ${y(totals.net[last])}`;
    // The gap as one closed shape: out along the upper line, back along the lower.
    gap = `${grossPath}L${netPath.slice(1).split('L').reverse().join('L')}Z`;
    // The end labels clear whatever the lines do over the labels' own width.
    let top = Math.min(y(0), y(totals.gross[last]));
    let bottom = y(totals.net[last]);
    for (let px = Math.max(pad.left, endX - LABEL_WIDTH); px <= endX; px += 2) {
      const i = indexAt(px);
      top = Math.min(top, y(totals.gross[i]));
      bottom = Math.max(bottom, y(totals.net[i]));
    }
    labelAbove = top - 9;
    labelBelow = bottom + 20;
  }

  const ticks = axisTicks(view.lo, view.hi, narrow ? 4 : 5);
  const gapPx = Math.abs(y(totals.net[last]) - y(totals.gross[last]));
  const day = formatDay(data.t[shown], true);
  const before = formatR(totals.gross[shown]);
  const cost = formatR(totals.cost[shown], 1, false);
  const after = formatR(totals.net[shown]);

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(indexAt(Math.max(pad.left, Math.min(endX, event.clientX - box.left))));
  };

  return (
    <div>
      <div
        ref={ref}
        className="relative cursor-crosshair touch-pan-y select-none"
        style={{ height }}
        role="slider"
        tabIndex={0}
        aria-label="Running total of R, before and after modeled costs. Use the arrow keys to read a trade."
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={shown + 1}
        aria-valuetext={`${day}, trade ${shown + 1} of ${n}: before modeled costs ${before}, modeled costs ${cost}, after modeled costs ${after}`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null);
        }}
        onKeyDown={(event) => {
          const step = Math.max(1, Math.round(n / 50));
          const next: Record<string, number> = {
            ArrowLeft: shown - step,
            ArrowDown: shown - step,
            ArrowRight: shown + step,
            ArrowUp: shown + step,
            PageDown: shown - step * 5,
            PageUp: shown + step * 5,
            Home: 0,
            End: last,
          };
          if (event.key === 'Escape') setActive(null);
          if (!(event.key in next)) return;
          event.preventDefault();
          setActive(Math.max(0, Math.min(last, next[event.key])));
        }}
      >
        {width > 0 && (
          <svg width={width} height={height} className="absolute inset-0" aria-hidden="true">
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={pad.left}
                  x2={endX}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? 'var(--brand)' : 'var(--lab-grid)'}
                  strokeWidth={tick === 0 ? 1.5 : 1}
                />
                <text
                  x={pad.left - 8}
                  y={y(tick) + 4}
                  textAnchor="end"
                  fontSize={12.5}
                  fill={tick === 0 ? 'var(--foreground)' : 'var(--text-secondary)'}
                >
                  {tick === 0 ? '0R' : formatR(tick, Number.isInteger(tick) ? 0 : 1)}
                </text>
              </g>
            ))}
            {last > 0 &&
              [0, 1, 2, 3].map((k) => (
                <text
                  key={k}
                  x={pad.left + (plotW * k) / 3}
                  y={height - 8}
                  textAnchor={k === 0 ? 'start' : k === 3 ? 'end' : 'middle'}
                  fontSize={12.5}
                  fill="var(--text-secondary)"
                >
                  {formatDay(view.t0 + (view.span * k) / 3, k === 0 && !narrow)}
                </text>
              ))}

            <path d={gap} fill={outcome} fillOpacity={0.14} />
            <path d={grossPath} stroke="var(--foreground)" strokeWidth={1.75} fill="none" strokeLinejoin="round" />
            <path d={netPath} stroke={outcome} strokeWidth={2.5} fill="none" strokeLinejoin="round" />

            {/* The equation, measured at the last trade. */}
            <line
              x1={endX}
              x2={endX}
              y1={y(totals.gross[last])}
              y2={y(totals.net[last])}
              stroke="var(--foreground)"
              strokeWidth={1.5}
            />
            <circle cx={endX} cy={y(totals.gross[last])} r={4} fill="var(--foreground)" />
            <circle cx={endX} cy={y(totals.net[last])} r={5} fill={outcome} stroke="var(--lab-plate)" strokeWidth={2} />
            <g fontSize={13} textAnchor="end" fill="var(--foreground)">
              <text x={endX} y={labelAbove}>
                Before modeled costs <tspan fontWeight={600}>{formatR(totals.gross[last])}</tspan>
              </text>
              {gapPx > 90 && (
                /* Higher up on phones, where the gap is wide enough for the words. */
                <text x={endX - 12} y={y(totals.gross[last] + (totals.net[last] - totals.gross[last]) * (narrow ? 0.3 : 0.5)) + 4}>
                  − modeled costs <tspan fontWeight={600}>{formatR(totals.cost[last], 1, false)}</tspan>
                </text>
              )}
              <text x={endX} y={labelBelow}>
                = after modeled costs <tspan fontWeight={600}>{formatR(totals.net[last])}</tspan>
              </text>
            </g>

            {active !== null && (
              <g>
                <line
                  x1={x(active)}
                  x2={x(active)}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="var(--foreground)"
                />
                <circle cx={x(active)} cy={y(totals.gross[active])} r={4} fill="var(--foreground)" />
                <circle cx={x(active)} cy={y(totals.net[active])} r={5} fill={outcome} stroke="var(--lab-plate)" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
      </div>
      <p
        className="mt-1 flex min-h-10 flex-wrap content-start gap-x-4 text-xs sm:min-h-5"
        data-testid="running-total-readout"
      >
        <span className="text-[var(--text-secondary)]">
          {day}, trade {(shown + 1).toLocaleString('en-US')}
        </span>
        <span>
          {before} before − {cost} modeled costs = <strong className="font-semibold">{after} after</strong>
        </span>
      </p>
    </div>
  );
}
