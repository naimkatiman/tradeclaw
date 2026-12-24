'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, CircleCheck, CircleAlert, CircleX } from 'lucide-react';

interface ConnectorStatus {
  id: string;
  name: string;
  status: 'healthy' | 'degraded' | 'down';
  latencyMs: number;
  lastCheck: string;
  error?: string;
}

const STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  healthy: { bg: 'bg-emerald-500/10', text: 'text-[var(--color-up)]', label: 'Healthy' },
  degraded: { bg: 'bg-yellow-500/10', text: 'text-[var(--warn)]', label: 'Degraded' },
  down: { bg: 'bg-rose-500/10', text: 'text-[var(--color-down)]', label: 'Down' },
};

const STATUS_ICONS: Record<string, typeof CircleCheck> = {
  healthy: CircleCheck,
  degraded: CircleAlert,
  down: CircleX,
};

export function ConnectorsClient() {
  const [connectors, setConnectors] = useState<ConnectorStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/operator/connectors');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setConnectors(data.connectors ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const healthyCount = connectors.filter((c) => c.status === 'healthy').length;
  const degradedCount = connectors.filter((c) => c.status === 'degraded').length;
  const downCount = connectors.filter((c) => c.status === 'down').length;

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-sm text-[var(--color-down)]">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
          <span className="rounded border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-[var(--color-up)]">
            {healthyCount} healthy
          </span>
          <span className="rounded border border-yellow-500/20 bg-yellow-500/10 px-2.5 py-1 text-[var(--warn)]">
            {degradedCount} degraded
          </span>
          <span className="rounded border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-[var(--color-down)]">
            {downCount} down
          </span>
        </div>

        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--foreground)] disabled:opacity-40"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          Re-check now
        </button>
      </div>

      {loading && connectors.length === 0 ? (
        <div className="py-10 text-center text-sm text-[var(--text-secondary)]">Checking connectors...</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {connectors.map((c) => {
            const style = STATUS_STYLES[c.status] ?? STATUS_STYLES.down;
            const Icon = STATUS_ICONS[c.status] ?? CircleX;
            return (
              <div
                key={c.id}
                className="rounded-xl border border-[var(--border)] p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-[var(--foreground)]">{c.name}</p>
                  <div
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold ${style.bg} ${style.text}`}
                  >
                    <Icon size={12} />
                    {style.label}
                  </div>
                </div>
                <div className="mt-3 space-y-1.5 text-xs text-[var(--text-secondary)]">
                  <p>
                    Latency:{' '}
                    <span className="font-mono text-[var(--text-secondary)]">{c.latencyMs}ms</span>
                  </p>
                  <p>
                    Last check:{' '}
                    <span className="text-[var(--text-secondary)]">
                      {new Date(c.lastCheck).toISOString().slice(0, 19).replace('T', ' ')}
                    </span>
                  </p>
                  {c.error && (
                    <details className="rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 py-2 text-[var(--color-down)]">
                      <summary className="cursor-pointer select-none text-xs font-medium text-[var(--color-down)]">
                        Error log
                      </summary>
                      <p className="mt-2 font-mono text-xs leading-5 text-[var(--color-down)]">{c.error}</p>
                    </details>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
