import type { Metadata } from 'next';

import { readSessionFromCookies } from '../../lib/user-session';
import { listOperatorMemory } from '../../lib/operator-memory';
import { listTools } from '../../lib/tools-registry';
import { getConnectorStatuses } from '../../lib/connector-health';
import { getAccuracyTrends, getRecommendations } from '../../lib/signal-metrics';

export const metadata: Metadata = {
  title: 'Operator | TradeClaw',
  description: 'Unified operator dashboard for memory, tools, connectors, and signal insights.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-US').format(value);
}

function summarizeValue(value: unknown) {
  if (typeof value === 'string') {
    return value.length > 120 ? `${value.slice(0, 117)}…` : value;
  }
  try {
    const json = JSON.stringify(value);
    if (!json) return '—';
    return json.length > 120 ? `${json.slice(0, 117)}…` : json;
  } catch {
    return '—';
  }
}

function statusColor(status: 'healthy' | 'degraded' | 'down') {
  switch (status) {
    case 'healthy':
      return 'bg-emerald-500/10 text-[var(--color-up)] border-emerald-400/20';
    case 'degraded':
      return 'bg-amber-500/10 text-[var(--warn)] border-amber-400/20';
    case 'down':
      return 'bg-rose-500/10 text-[var(--color-down)] border-rose-400/20';
  }
}

function recommendationColor(type: 'warning' | 'info' | 'success') {
  switch (type) {
    case 'warning':
      return 'border-amber-400/20 bg-amber-500/10 text-[var(--warn)]';
    case 'success':
      return 'border-emerald-400/20 bg-emerald-500/10 text-[var(--color-up)]';
    case 'info':
    default:
      return 'border-[var(--border-strong)] bg-[var(--surface-raised)] text-[var(--foreground)]';
  }
}

function SignedOutPreview() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)] sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <section className="rounded-3xl border border-[var(--border)] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-8 ">
          <p className="text-xs font-semibold text-[var(--color-up)]">
            Operator preview
          </p>
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-4">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                One command center for memory, tools, connectors, and live insights.
              </h1>
              <p className="text-sm leading-6 text-[var(--text-secondary)] sm:text-base">
                Sign in to see the live memory sidebar, the tool registry summary, connector
                health, and the latest signal recommendations in one place. Free for everyone.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="/signin?next=/operator"
                className="rounded-lg border border-[var(--border)] px-5 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-raised)]"
              >
                Sign in
              </a>
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            ['Memory sidebar', 'Saved notes, watchlists, and operator preferences.'],
            ['Tools summary', 'Indicator registry with enable/disable state.'],
            ['Connector strip', 'Market data hub and database health at a glance.'],
            ['Insights feed', 'Accuracy trends and rule-based recommendations.'],
          ].map(([title, body]) => (
            <div key={title} className="rounded-2xl border border-[var(--border)] p-5">
              <div className="text-sm font-medium text-[var(--foreground)]">{title}</div>
              <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{body}</p>
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}

export default async function OperatorPage() {
  const session = await readSessionFromCookies();

  if (!session?.userId) {
    return <SignedOutPreview />;
  }

  const userId = session.userId;
  const [memoryEntries, tools, connectors, trends, recommendations] = await Promise.all([
    listOperatorMemory(userId),
    listTools(),
    getConnectorStatuses(),
    getAccuracyTrends(7),
    getRecommendations(),
  ]);

  const enabledTools = tools.filter((tool) => tool.enabled);
  const healthyConnectors = connectors.filter((connector) => connector.status === 'healthy').length;
  const trendSummary = trends[0];
  const latestTrend = trendSummary
    ? `${trendSummary.winRate4h}% 4h win rate, ${trendSummary.winRate24h}% 24h win rate`
    : 'No recent trend data yet.';
  const latestRefresh = new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const toolsByCategory = tools.reduce<Record<string, { total: number; enabled: number }>>((acc, tool) => {
    const bucket = acc[tool.category] ?? { total: 0, enabled: 0 };
    bucket.total += 1;
    if (tool.enabled) bucket.enabled += 1;
    acc[tool.category] = bucket;
    return acc;
  }, {});

  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-8 text-[var(--foreground)] sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <section className="rounded-3xl border border-[var(--border)] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-6 sm:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-4">
              <p className="text-xs font-semibold text-[var(--color-up)]">
                Operator dashboard
              </p>
              <div className="max-w-3xl space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                  Unified command center for TradeClaw operators.
                </h1>
                <p className="text-sm leading-6 text-[var(--text-secondary)] sm:text-base">
                  Keep memory, tools, connectors, and signal intelligence in one live surface so
                  you can move from observation to action without jumping between admin screens.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[420px] lg:grid-cols-1 xl:grid-cols-2">
              <div className="rounded-2xl border border-[var(--border)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Connectors</div>
                <div className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                  {healthyConnectors}/{connectors.length} healthy
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border)] p-4">
                <div className="text-xs text-[var(--text-secondary)]">Tools</div>
                <div className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                  {enabledTools.length}/{tools.length} enabled
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="space-y-6">
            <div className="rounded-3xl border border-[var(--border)] p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[var(--color-up)]">
                    Memory sidebar
                  </p>
                  <h2 className="mt-2 text-lg font-semibold">Recent operator memory</h2>
                </div>
                <span className="rounded border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-[var(--color-up)]">
                  {formatNumber(memoryEntries.length)} entries
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {memoryEntries.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-inset)] p-4 text-sm text-[var(--text-secondary)]">
                    No saved memory yet. Use the operator memory editor to pin preferences,
                    watchlists, or runbook notes.
                  </div>
                ) : (
                  memoryEntries.slice(0, 5).map((entry) => (
                    <div key={entry.key} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-inset)] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium text-[var(--foreground)]">{entry.key}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {new Date(entry.updatedAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </div>
                      </div>
                      <p className="mt-2 break-words text-sm leading-6 text-[var(--text-secondary)]">
                        {summarizeValue(entry.value)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-3xl border border-[var(--border)] p-5">
              <p className="text-xs font-semibold text-[var(--color-up)]">
                Tools summary
              </p>
              <div className="mt-4 space-y-3">
                {Object.keys(toolsByCategory).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-inset)] p-4 text-sm text-[var(--text-secondary)]">
                    No tools are registered yet.
                  </div>
                ) : (
                  Object.entries(toolsByCategory).map(([category, counts]) => (
                    <div key={category} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-inset)] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium text-[var(--foreground)]">{category}</div>
                        <div className="text-sm text-[var(--text-secondary)]">
                          {counts.enabled}/{counts.total}
                        </div>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-[var(--surface-raised)]">
                        <div
                          className="h-2 rounded-full bg-emerald-500"
                          style={{ width: `${Math.round((counts.enabled / counts.total) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>

          <section className="space-y-6">
            <div className="rounded-3xl border border-[var(--border)] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-semibold text-[var(--color-up)]">
                    Connector status strip
                  </p>
                  <h2 className="mt-2 text-lg font-semibold">Live connector health</h2>
                </div>
                <div className="text-sm text-[var(--text-secondary)]">Last refreshed {latestRefresh}</div>
              </div>

              <div className="mt-4 grid gap-3 lg:grid-cols-2">
                {connectors.map((connector) => (
                  <div
                    key={connector.id}
                    className={`rounded-2xl border p-4 ${statusColor(connector.status)}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-[var(--foreground)]">{connector.name}</div>
                        <div className="mt-1 text-xs text-current/70">
                          {connector.id}
                        </div>
                      </div>
                      <span className="rounded border border-current/10 bg-[var(--surface-inset)] px-2.5 py-1 text-xs font-medium text-current">
                        {connector.status}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm text-current/80">
                      <span>Latency</span>
                      <span>{connector.latencyMs} ms</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-sm text-current/80">
                      <span>Checked</span>
                      <span>{new Date(connector.lastCheck).toLocaleTimeString('en-US')}</span>
                    </div>
                    {connector.error ? (
                      <p className="mt-3 rounded-xl border border-black/10 bg-[var(--surface-inset)] px-3 py-2 text-sm text-current/90">
                        {connector.error}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
              <div className="rounded-3xl border border-[var(--border)] p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold text-[var(--color-up)]">
                      Insights feed
                    </p>
                    <h2 className="mt-2 text-lg font-semibold">Accuracy trends and recommendations</h2>
                  </div>
                  <div className="text-sm text-[var(--text-secondary)]">{latestTrend}</div>
                </div>

                <div className="mt-4 space-y-3">
                  {recommendations.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-inset)] p-4 text-sm text-[var(--text-secondary)]">
                      No recommendations yet. Once signal history accumulates, this feed will surface
                      drift, low-confidence clusters, and strong-performing windows.
                    </div>
                  ) : (
                    recommendations.map((recommendation, index) => (
                      <div
                        key={`${recommendation.type}-${index}-${recommendation.message}`}
                        className={`rounded-2xl border p-4 ${recommendationColor(recommendation.type)}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm leading-6 text-current">{recommendation.message}</p>
                          <span className="rounded border border-current/10 bg-[var(--surface-inset)] px-2 py-1 text-xs font-semibold text-current">
                            {recommendation.type}
                          </span>
                        </div>
                        {recommendation.symbol ? (
                          <div className="mt-2 text-xs text-current/70">
                            {recommendation.symbol}
                          </div>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-3xl border border-[var(--border)] p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[var(--color-up)]">
                      Signal summary
                    </p>
                    <h2 className="mt-2 text-lg font-semibold">Last 7 days</h2>
                  </div>
                  <span className="rounded border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
                    {formatNumber(trends.length)} days
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  {trends.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-inset)] p-4 text-sm text-[var(--text-secondary)]">
                      No trend rows yet.
                    </div>
                  ) : (
                    trends.slice(0, 4).map((trend) => (
                      <div key={trend.date} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-inset)] p-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-sm font-medium text-[var(--foreground)]">{trend.date}</div>
                          <div className="text-sm text-[var(--text-secondary)]">{trend.totalSignals} signals</div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-[var(--text-secondary)]">
                          <div>
                            <div className="text-xs text-[var(--text-secondary)]">4h win rate</div>
                            <div className="mt-1 text-base font-semibold text-[var(--foreground)]">{trend.winRate4h}%</div>
                          </div>
                          <div>
                            <div className="text-xs text-[var(--text-secondary)]">24h win rate</div>
                            <div className="mt-1 text-base font-semibold text-[var(--foreground)]">{trend.winRate24h}%</div>
                          </div>
                          <div>
                            <div className="text-xs text-[var(--text-secondary)]">Avg confidence</div>
                            <div className="mt-1 text-base font-semibold text-[var(--foreground)]">{trend.avgConfidence}%</div>
                          </div>
                          <div>
                            <div className="text-xs text-[var(--text-secondary)]">Volume</div>
                            <div className="mt-1 text-base font-semibold text-[var(--foreground)]">
                              {formatNumber(trend.totalSignals)}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>
        </section>
      </div>
    </main>
  );
}
