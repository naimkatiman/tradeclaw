'use client';

/**
 * Where single trades landed: the same axis twice, before and after modeled
 * costs, so the shift to the left is a distance the reader can measure.
 */

import { useMemo, useState } from 'react';
import {
  BIN_LIMIT_R,
  BIN_WIDTH_R,
  formatR,
  histogram,
  type CostFieldData,
} from './cost-series';
import { useWidth } from '../../../lib/hooks/use-width';

const PAD = { x: 8, bottom: 26 };
const HEAD = 44;

export function PerTradeChart({ data, height }: { data: CostFieldData; height: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const rows = useMemo(() => {
    const summarize = (label: string, values: number[]) => ({
      label,
      bins: histogram(values),
      above: values.filter((v) => v > 0).length,
      mean: values.reduce((a, b) => a + b, 0) / (values.length || 1),
    });
    return [
      summarize('Before modeled costs', data.grossR),
      summarize('After modeled costs', data.grossR.map((g, i) => g - data.costR[i])),
    ];
  }, [data]);

  const n = data.t.length;
  const plotW = Math.max(1, width - PAD.x * 2);
  const rowH = (height - PAD.bottom) / 2;
  const count = rows[0].bins.length;
  const zeroBin = count / 2;
  const max = Math.max(1, ...rows[0].bins, ...rows[1].bins);
  const barW = plotW / count;
  const x = (r: number) => PAD.x + ((r + BIN_LIMIT_R) / (2 * BIN_LIMIT_R)) * plotW;
  const ticks = width < 520 ? [-4, -2, 0, 2, 4] : [-4, -3, -2, -1, 0, 1, 2, 3, 4];

  const rangeLabel = (bin: number) => {
    const from = -BIN_LIMIT_R + bin * BIN_WIDTH_R;
    if (bin === 0) return `${formatR(from + BIN_WIDTH_R, 2)} or lower`;
    if (bin === count - 1) return `${formatR(from, 2)} or higher`;
    return `${formatR(from, 2)} to ${formatR(from + BIN_WIDTH_R, 2)}`;
  };
  const clampBin = (bin: number) => Math.max(0, Math.min(count - 1, bin));

  return (
    <div>
      <div
        ref={ref}
        className="relative touch-pan-y select-none"
        style={{ height }}
        role="slider"
        tabIndex={0}
        aria-label="Trades counted by result, before and after modeled costs. Use the arrow keys to read a step."
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={active ?? zeroBin}
        aria-valuetext={
          active === null
            ? `${rows[0].above} of ${n} trades above zero before modeled costs, ${rows[1].above} after`
            : `${rangeLabel(active)}: ${rows[0].bins[active]} trades before, ${rows[1].bins[active]} after`
        }
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setActive(clampBin(Math.floor((event.clientX - box.left - PAD.x) / barW)));
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setActive(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setActive(null);
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setActive(clampBin((active ?? zeroBin) + (event.key === 'ArrowLeft' ? -1 : 1)));
        }}
      >
        {width > 0 && (
          <svg width={width} height={height} className="absolute inset-0" aria-hidden="true">
            {rows.map((row, r) => {
              const base = (r + 1) * rowH;
              return (
                <g key={row.label}>
                  {row.bins.map((value, bin) => {
                    const h = (value / max) * (rowH - HEAD);
                    return (
                      <rect
                        key={bin}
                        x={PAD.x + bin * barW + 0.75}
                        width={Math.max(1, barW - 1.5)}
                        y={base - h}
                        height={h}
                        fill={bin < zeroBin ? 'var(--color-down)' : 'var(--color-up)'}
                        fillOpacity={active === null || active === bin ? 0.9 : 0.4}
                      />
                    );
                  })}
                  <line x1={PAD.x} x2={PAD.x + plotW} y1={base} y2={base} stroke="var(--chart-axis)" />
                  <text x={PAD.x} y={base - rowH + 18} fontSize={13} fontWeight={600} fill="var(--foreground)">
                    {row.label}
                  </text>
                  <text x={PAD.x} y={base - rowH + 36} fontSize={12.5} fill="var(--text-secondary)">
                    average {formatR(row.mean, 2)}
                  </text>
                  <text
                    x={PAD.x + plotW}
                    y={base - rowH + 18}
                    textAnchor="end"
                    fontSize={12.5}
                    fill="var(--text-secondary)"
                  >
                    {row.above.toLocaleString('en-US')} above zero
                  </text>
                </g>
              );
            })}
            <line x1={x(0)} x2={x(0)} y1={26} y2={height - PAD.bottom} stroke="var(--foreground)" strokeWidth={1.25} />
            {ticks.map((tick) => (
              <text
                key={tick}
                x={x(tick)}
                y={height - 8}
                fontSize={12.5}
                textAnchor={tick === -4 ? 'start' : tick === 4 ? 'end' : 'middle'}
                fill={tick === 0 ? 'var(--foreground)' : 'var(--text-secondary)'}
              >
                {formatR(tick, 0)}
              </text>
            ))}
          </svg>
        )}
      </div>
      <p className="mt-1 min-h-10 text-xs text-[var(--text-secondary)] sm:min-h-5">
        {active === null ? (
          'Trades counted in steps of 0.25R. The end bars hold everything beyond 4R.'
        ) : (
          <span className="text-[var(--foreground)]">
            {rangeLabel(active)}: {rows[0].bins[active].toLocaleString('en-US')} trades before,{' '}
            {rows[1].bins[active].toLocaleString('en-US')} after
          </span>
        )}
      </p>
    </div>
  );
}
