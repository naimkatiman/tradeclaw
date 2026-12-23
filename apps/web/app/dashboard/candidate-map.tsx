'use client';

/**
 * CandidateMap — every current candidate as one mark on the rule-score axis.
 * Up cases stack above the line, down cases below it, so the balance and the
 * score spread are read from position; colour only repeats it.
 */

import type { TradingSignal } from '@tradeclaw/signals';
import { useWidth } from '../../lib/hooks/use-width';

const MIN_SCORE = 50;
const MAX_SCORE = 100;
const HEIGHT = 176;
const BASE = 78;
const TICKS = [50, 60, 70, 80, 90, 100];

interface CandidateMapProps {
  signals: Pick<TradingSignal, 'id' | 'symbol' | 'direction' | 'confidence' | 'timeframe'>[];
  upLabel: string;
  downLabel: string;
  axisLabel: string;
  /** Still loading: the counts are not known yet, so none is shown. */
  pending?: boolean;
}

export function CandidateMap({ signals, upLabel, downLabel, axisLabel, pending = false }: CandidateMapProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const pad = 14;
  const plotW = Math.max(1, width - pad * 2);
  const x = (score: number) =>
    pad + ((Math.max(MIN_SCORE, Math.min(MAX_SCORE, score)) - MIN_SCORE) / (MAX_SCORE - MIN_SCORE)) * plotW;

  // Marks that would overlap stack away from the axis.
  const columns = Math.max(1, Math.floor(plotW / 13));
  const stacks = new Map<string, number>();
  const marks = [...signals]
    .sort((a, b) => a.confidence - b.confidence)
    .map((signal) => {
      const column = Math.round(((x(signal.confidence) - pad) / plotW) * columns);
      const key = `${signal.direction}:${column}`;
      const level = stacks.get(key) ?? 0;
      stacks.set(key, level + 1);
      return { signal, cx: pad + (column / columns) * plotW, level };
    });
  const deepest = Math.max(1, ...stacks.values());
  const step = Math.min(13, (BASE - 26) / deepest);
  const upCount = signals.filter((s) => s.direction === 'BUY').length;
  const up = pending ? '…' : upCount;
  const down = pending ? '…' : signals.length - upCount;

  return (
    <div ref={ref} dir="ltr" className="relative" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${axisLabel}: ${upLabel} ${up}, ${downLabel} ${down}`}
        >
          {TICKS.map((tick) => (
            <g key={tick}>
              <line x1={x(tick)} x2={x(tick)} y1={24} y2={BASE * 2 - 8} stroke="var(--lab-grid)" />
              <text
                x={x(tick)}
                y={HEIGHT - 6}
                fontSize={12.5}
                textAnchor={tick === 50 ? 'start' : tick === 100 ? 'end' : 'middle'}
                fill="var(--text-secondary)"
              >
                {tick}
              </text>
            </g>
          ))}
          <line x1={pad} x2={pad + plotW} y1={BASE} y2={BASE} stroke="var(--brand)" strokeWidth={1.5} />
          {marks.map(({ signal, cx, level }) => {
            const isUp = signal.direction === 'BUY';
            const cy = BASE + (isUp ? -1 : 1) * (9 + level * step);
            return (
              <circle
                key={signal.id}
                cx={cx}
                cy={cy}
                r={Math.max(2.5, Math.min(5, step / 2 - 0.75))}
                fill={isUp ? 'var(--color-up)' : 'var(--color-down)'}
              >
                <title>{`${signal.symbol} ${signal.timeframe}, ${signal.confidence}/100`}</title>
              </circle>
            );
          })}
          <g fontSize={13} fill="var(--foreground)">
            <text x={pad} y={14}>
              ▲ {upLabel} <tspan fontWeight={600}>{up}</tspan>
            </text>
            <text x={pad} y={BASE * 2 - 10} stroke="var(--lab-plate)" strokeWidth={5} style={{ paintOrder: 'stroke' }}>
              ▼ {downLabel} <tspan fontWeight={600}>{down}</tspan>
            </text>
          </g>
        </svg>
      )}
    </div>
  );
}
