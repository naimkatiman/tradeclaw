'use client';

/**
 * Average price move per resolved signal, one bar per symbol, ordered from the
 * weakest to the strongest around a shared zero line. Every bar is named under
 * the plot, as far as the width allows, and by pointer, tap or arrow key. The
 * full figures stay in the table below it.
 */

import { useMemo, useState } from 'react';
import { axisTicks } from '@/components/landing/cost-field/cost-series';
import { useWidth } from '@/lib/hooks/use-width';

export interface SymbolOutcome {
  pair: string;
  avgPnl: number;
  resolved24h: number;
}

const HEIGHT = 310;
const PAD = { top: 14, right: 4, bottom: 72, left: 56 };
/** Space one upright name needs along the axis. */
const NAME_STEP = 15;

function pct(value: number, decimals = 2): string {
  const rounded = +value.toFixed(decimals);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded).toFixed(decimals)}%`;
}

export function SymbolOutcomesChart({
  assets,
  title,
  countLabel,
}: {
  assets: SymbolOutcome[];
  title: string;
  /** Noun for the sample size, e.g. "resolved signals". */
  countLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const rows = useMemo(
    () => assets.filter((a) => a.resolved24h > 0).sort((a, b) => a.avgPnl - b.avgPnl),
    [assets],
  );
  if (rows.length === 0) return null;

  const last = rows.length - 1;
  const lo = Math.min(0, rows[0].avgPnl);
  const hi = Math.max(0, rows[last].avgPnl);
  const plotW = Math.max(1, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo || 1)) * plotH;
  const slot = plotW / rows.length;
  const barW = Math.max(1.5, Math.min(18, slot - Math.max(1, slot * 0.25)));
  const every = Math.max(1, Math.ceil(NAME_STEP / slot));
  const ticks = axisTicks(lo, hi, 4);
  const decimals = ticks.some((v) => !Number.isInteger(v * 10)) ? 2 : ticks.some((v) => !Number.isInteger(v)) ? 1 : 0;
  const describe = (row: SymbolOutcome) =>
    `${row.pair} ${pct(row.avgPnl)}, ${row.resolved24h.toLocaleString('en-US')} ${countLabel}`;
  const select = (index: number) => setActive(Math.max(0, Math.min(last, index)));
  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    select(Math.floor((event.clientX - box.left - PAD.left) / slot));
  };

  return (
    <div dir="ltr">
      <div
        ref={ref}
        className="relative touch-pan-y select-none"
        style={{ height: HEIGHT }}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={rows.length}
        aria-valuenow={(active ?? 0) + 1}
        aria-valuetext={describe(rows[active ?? 0])}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setActive(null);
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            select(event.key === 'Home' ? 0 : last);
          }
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          select((active ?? (event.key === 'ArrowLeft' ? 1 : -1)) + (event.key === 'ArrowLeft' ? -1 : 1));
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="absolute inset-0" aria-hidden="true">
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? 'var(--brand)' : 'var(--lab-grid)'}
                  strokeWidth={tick === 0 ? 1.5 : 1}
                />
                <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize={12.5} fill="var(--text-secondary)">
                  {tick === 0 ? '0%' : pct(tick, decimals)}
                </text>
              </g>
            ))}
            {rows.map((row, i) => (
              <rect
                key={row.pair}
                x={PAD.left + slot * i + (slot - barW) / 2}
                width={barW}
                y={Math.min(y(0), y(row.avgPnl))}
                height={Math.max(1, Math.abs(y(row.avgPnl) - y(0)))}
                fill={row.avgPnl < 0 ? 'var(--color-down)' : 'var(--color-up)'}
                fillOpacity={active === null || active === i ? 1 : 0.4}
              />
            ))}
            {rows.map((row, i) => {
              // On narrow screens every second or third bar is named; the
              // chosen bar always is, and its neighbours make room for it.
              const chosen = active === i;
              const crowded = active !== null && !chosen && Math.abs(active - i) < every;
              if (!chosen && (i % every !== 0 || crowded)) return null;
              const cx = PAD.left + slot * (i + 0.5);
              return (
                <text
                  key={row.pair}
                  transform={`translate(${cx + 4.5} ${HEIGHT - PAD.bottom + 8}) rotate(-90)`}
                  textAnchor="end"
                  fontSize={12.5}
                  fontWeight={chosen ? 600 : 400}
                  fill={chosen ? 'var(--foreground)' : 'var(--text-secondary)'}
                >
                  {row.pair}
                </text>
              );
            })}
          </svg>
        )}
      </div>
      <p className="mt-1 flex min-h-10 flex-wrap items-start justify-between gap-x-4 text-xs sm:min-h-5">
        {active === null ? (
          <>
            <span>{describe(rows[0])}</span>
            {last > 0 && <span className="text-end">{describe(rows[last])}</span>}
          </>
        ) : (
          <span className="text-sm font-semibold">{describe(rows[active])}</span>
        )}
      </p>
    </div>
  );
}
