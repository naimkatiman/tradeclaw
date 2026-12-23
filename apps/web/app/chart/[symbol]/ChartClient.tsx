'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { TradeClawLogo } from '../../../components/tradeclaw-logo';
import { FullChart } from '../../components/charts';
import { generateBars } from '../../lib/chart-utils';
import { SYMBOLS } from '../../lib/symbol-config';

interface ChartClientProps {
  symbol: string;
}

export default function ChartClient({ symbol }: ChartClientProps) {
  const [selectedSymbol, setSelectedSymbol] = useState(symbol);
  const symbolConfig = SYMBOLS.find((s) => s.symbol === selectedSymbol) ?? SYMBOLS[0];

  // Generate bars with a stable timestamp per symbol change
  const [ts, setTs] = useState(0);
  useEffect(() => {
    setTimeout(() => setTs(Date.now()), 0);
  }, [symbolConfig.basePrice]);

  const bars = useMemo(
    () => generateBars(symbolConfig.basePrice, 'BUY', ts, 120),
    [symbolConfig.basePrice, ts],
  );

  // Avoid hydration mismatch — start with fallback, update after mount
  const [chartHeight, setChartHeight] = useState(600);
  useEffect(() => {
    setTimeout(() => setChartHeight(window.innerHeight - 136), 0);
  }, []);

  return (
    <div className="min-h-[100dvh] bg-[var(--background)] text-[var(--foreground)] flex flex-col">
      {/* Nav */}
      <nav className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--background)]">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/" className="flex min-h-11 shrink-0 items-center gap-1.5">
              <TradeClawLogo className="h-4 w-4 shrink-0" id="chart" />
              <span className="text-sm font-semibold">Trade<span className="text-[var(--brand)]">Claw</span></span>
            </Link>

            {/* Symbol selector */}
            <select
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              aria-label="Symbol"
              className="field min-h-11 min-w-0 flex-1 text-ellipsis"
            >
              {SYMBOLS.map((s) => (
                <option key={s.symbol} value={s.symbol} className="bg-[var(--bg-card)]">
                  {s.symbol} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-[var(--text-secondary)] sm:inline">
              {symbolConfig.name}
            </span>
            <Link href="/dashboard" className="text-link inline-flex min-h-11 items-center">
              Signals →
            </Link>
          </div>
        </div>
      </nav>

      {/* These bars come from generateBars, not from a market feed: say so first. */}
      <p role="note" className="mx-auto w-full max-w-7xl px-4 pt-3">
        <strong className="text-[var(--warn)]">Simulated prices.</strong>{' '}
        These bars are generated for layout, not market data.
      </p>

      {/* Chart */}
      <div className="flex-1 px-2 py-2">
        <FullChart
          symbol={selectedSymbol}
          bars={bars}
          height={chartHeight}
          pip={symbolConfig.pip}
        />
      </div>
    </div>
  );
}
