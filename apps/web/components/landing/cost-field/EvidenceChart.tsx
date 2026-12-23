'use client';

/**
 * EvidenceChart — client shell around the home page evidence. Owns the fetch,
 * the loading / empty / error states and the choice of view. The flat running
 * total opens first because it answers fastest; the 3D plot is one step away
 * and three.js only loads when somebody asks for it.
 */

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useReducedMotion } from '../../motion/use-reduced-motion';
import type { CostFieldData } from './cost-series';
import type { CostFieldMode } from './CostFieldScene';
import { PerTradeChart } from './PerTradeChart';
import { RunningTotalChart } from './RunningTotalChart';

const CostFieldScene = dynamic(
  () => import('./CostFieldScene').then((m) => m.CostFieldScene),
  { ssr: false },
);

const DATA_URL = '/api/research/cost-field';
const HEIGHT = 340;

type View = 'total' | 'trades' | 'field';

const VIEWS: { id: View; label: string }[] = [
  { id: 'total', label: 'Running total' },
  { id: 'trades', label: 'Per trade' },
  { id: 'field', label: '3D view' },
];

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function EvidenceChart() {
  const [data, setData] = useState<CostFieldData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [view, setView] = useState<View>('total');
  const [mode, setMode] = useState<CostFieldMode>('net');
  // A fixed client capability: probe once, guarded for the server render.
  const [canWebgl] = useState(() => typeof document !== 'undefined' && webglAvailable());
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    fetch(DATA_URL, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: CostFieldData) => {
        if (cancelled) return;
        if (!Array.isArray(body.t) || body.t.length === 0) {
          setStatus('empty');
          return;
        }
        setData(body);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, []);

  if (status === 'empty' || status === 'error') {
    return (
      <div className="flex min-h-56 items-center border-t border-[var(--lab-line)] px-4 py-6 text-sm sm:px-6">
        <p className="max-w-lg">
          {status === 'empty'
            ? 'No resolved, position-sized trades are available in this environment yet. '
            : 'The trade field could not load. '}
          Inspect the dataset at{' '}
          <a href={DATA_URL} className="text-link">
            {DATA_URL}
          </a>{' '}
          and on the{' '}
          <a href="/track-record" className="text-link">
            track record
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <figure data-testid="cost-field" className="border-t border-[var(--lab-line)] px-4 pb-4 pt-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="segmented" role="group" aria-label="Evidence view">
          {VIEWS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={view === item.id}
              onClick={() => setView(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {view === 'field' && data && canWebgl && (
          <div className="segmented" role="group" aria-label="Costs in the 3D view">
            <button type="button" aria-pressed={mode === 'gross'} onClick={() => setMode('gross')}>
              Before costs
            </button>
            <button type="button" aria-pressed={mode === 'net'} onClick={() => setMode('net')}>
              After costs
            </button>
          </div>
        )}
      </div>

      <div className="mt-2" style={{ minHeight: HEIGHT + 24 }}>
        {!data ? (
          <div role="status" aria-live="polite" className="flex flex-col" style={{ height: HEIGHT }}>
            <p className="text-sm">Loading modeled signal field</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Fetching resolved trades and modeled execution costs. No placeholder results are shown.
            </p>
            <span className="mt-6 block border-t border-[var(--brand)]" aria-hidden="true" />
          </div>
        ) : view === 'total' ? (
          <RunningTotalChart data={data} height={HEIGHT} />
        ) : view === 'trades' ? (
          <PerTradeChart data={data} height={HEIGHT} />
        ) : canWebgl ? (
          <>
            <div className="relative" style={{ height: HEIGHT }}>
              <CostFieldScene data={data} mode={mode} reducedMotion={reducedMotion} />
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              One dot per trade: above the plane gained, below it lost. Drag or use the arrow keys to turn.
              Results beyond 4R sit at the edge.
            </p>
          </>
        ) : (
          <p className="py-6 text-sm">
            This browser cannot draw the 3D view. Running total and Per trade show the same trades.
          </p>
        )}
      </div>

      <figcaption className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-xs text-[var(--text-secondary)]">
        <span>
          {view === 'total'
            ? 'Results added up in R, trade by trade. This is not an account balance.'
            : 'One result per resolved, sized trade.'}
        </span>
        <a href={DATA_URL} className="text-link inline-flex min-h-11 items-center pointer-fine:min-h-6">
          Raw JSON
        </a>
      </figcaption>
    </figure>
  );
}
