import type { Metadata } from 'next';
import Link from 'next/link';
import { PageNavBar } from '@/components/PageNavBar';
import {
  readD1AlphaReport,
  unavailableD1AlphaReport,
  type D1AlphaLedgerSnapshot,
  type D1AlphaReport,
} from '@/lib/d1-alpha-ledger';
import { EvidenceSurfaceNav } from '../evidence-controls';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Prospective D1 Alpha Ledger | TradeClaw',
  description:
    'Append-only prospective evidence for the frozen BTCUSD and ETHUSD D1 slow-gate candidate, shown against a same-cost benchmark before any promotion decision.',
  alternates: { canonical: 'https://tradeclaw.win/track-record/alpha' },
  openGraph: {
    title: 'Prospective D1 Alpha Ledger | TradeClaw',
    description:
      'A frozen-rule, append-only modeled-cost evidence ledger. Collecting evidence; not a current strategy or broker account.',
    url: 'https://tradeclaw.win/track-record/alpha',
    siteName: 'TradeClaw',
    type: 'website',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: 'TradeClaw prospective evidence ledger' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Prospective D1 Alpha Ledger | TradeClaw',
    description: 'Collecting evidence under a predeclared 365-day / 365-snapshot / 12-trade gate.',
    images: ['/api/og'],
  },
};

const EMPTY = '\u2014';

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: 'always',
  }).format(value);
}

function formatUnsignedPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatInteger(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

function statusTone(report: D1AlphaReport): string {
  if (report.status === 'eligible-for-review') return 'text-[var(--color-up)]';
  if (report.status === 'failed-gate') return 'text-[var(--color-down)]';
  return 'text-[var(--warn)]';
}

function Definition({ label, value, code = false }: { label: string; value: string; code?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
      <dd className={code ? 'break-all font-mono text-xs' : 'tabular-nums'}>{value}</dd>
    </div>
  );
}

/** One predeclared condition: how much has been observed of what is needed. */
function GateRow({
  label,
  current,
  minimum,
  passed,
  isLimit = false,
}: {
  label: string;
  current: number;
  minimum: number;
  passed: boolean;
  /** A limit is met by staying at or under it, so it has no progress bar. */
  isLimit?: boolean;
}) {
  const share = minimum > 0 ? Math.min(1, current / minimum) : 0;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-x-4 sm:gap-x-5 gap-y-2 border-t border-[var(--lab-line)] py-3 sm:grid-cols-[13rem_minmax(0,1fr)_9rem_3rem]">
      <span>{label}</span>
      <span className="order-last col-span-3 h-2 border border-[var(--lab-line)] sm:order-none sm:col-span-1" aria-hidden="true">
        {!isLimit && <span className="block h-full bg-[var(--brand)]" style={{ width: `${share * 100}%` }} />}
      </span>
      <span className="text-end text-lg font-semibold tabular-nums">
        {formatInteger(current)}{' '}
        <span className="text-sm font-normal text-[var(--text-secondary)]">/ {formatInteger(minimum)}</span>
      </span>
      <span className={`text-end font-medium ${passed ? 'text-[var(--color-up)]' : 'text-[var(--warn)]'}`}>
        {passed ? 'Pass' : 'Open'}
      </span>
    </li>
  );
}

const HOW_MEASURED = {
  netReturn:
    'Liquidation-adjusted modeled NAV from the prospective epoch. The benchmark is 50/50 BTC/ETH, same entry, exit, and funding assumptions.',
  activeReturn: 'Strategy return minus benchmark return.',
  maxDrawdown: 'Peak-to-trough prospective modeled drawdown, same window.',
  calmar: 'Annualized return divided by maximum drawdown.',
} as const;

/** The measure, with how it is measured under it where that column has no room. */
function MeasureName({ name, how }: { name: string; how: string }) {
  return (
    <th scope="row" className="border-b border-[var(--border)] !align-middle !text-[var(--foreground)]">
      {name}
      <span className="mt-0.5 block font-normal text-[var(--text-secondary)] md:hidden">{how}</span>
    </th>
  );
}

function SignedCell({ value }: { value: number | null }) {
  const tone = value === null || value === 0
    ? ''
    : value > 0 ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]';
  return (
    <td className={`text-end text-lg font-semibold tabular-nums ${tone}`}>
      <bdi dir="ltr">{formatPercent(value)}</bdi>
    </td>
  );
}

function transitionLabel(snapshot: D1AlphaLedgerSnapshot, symbol: 'btc' | 'eth'): string {
  return snapshot.payload[symbol].transition?.action ?? EMPTY;
}

async function getReport(): Promise<D1AlphaReport> {
  try {
    return await readD1AlphaReport();
  } catch {
    console.error('[track-record/alpha page] ledger unavailable; page failed closed');
    return unavailableD1AlphaReport();
  }
}

export default async function D1AlphaTrackRecordPage() {
  const report = await getReport();
  const metrics = report.metrics;
  const latest = report.recentSnapshots[0] ?? null;
  const strategyReturn = metrics?.strategyNetReturn ?? null;
  const activeReturn = metrics?.activeReturn ?? null;

  const observed = metrics?.calendarDays ?? 0;
  const needed = report.gate.minimums.calendarDays;

  return (
    <div className="premium-product-shell min-h-[100dvh] text-[var(--foreground)]">
      <PageNavBar />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
        <EvidenceSurfaceNav active="alpha" />

        <header className="mb-8">
          <p className="mb-1 text-[var(--text-secondary)]">
            Prospective modeled-cost evidence / frozen D1 rule
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Prospective D1 Alpha Ledger
          </h1>
          <p className="mt-2 text-xl">
            <span className={`font-semibold ${statusTone(report)}`}>{report.label}</span>
            <span className="text-[var(--text-secondary)]">
              {`, ${formatInteger(observed)} of ${formatInteger(needed)} calendar days`}
            </span>
          </p>
          <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
            This append-only ledger measures the frozen BTCUSD + ETHUSD D1 slow-gate candidate
            only from its first post-deployment snapshot. It starts flat, never backfills a
            historical position, and compares liquidation-adjusted modeled NAV with a same-cost
            50/50 buy-and-hold benchmark.
          </p>
        </header>

        <section aria-labelledby="observation-gate" className="lab-plate mb-6 p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id="observation-gate" className="text-xl font-semibold">Observation gate</h2>
            <p className="text-[var(--text-secondary)]">
              Predeclared minimum / return-independent. Promotion: {report.promotion}
            </p>
          </div>
          <ul>
            <GateRow
              label="Calendar days"
              current={observed}
              minimum={needed}
              passed={report.gate.observationChecks.calendarDays}
            />
            <GateRow
              label="Consecutive snapshots"
              current={metrics?.snapshots ?? 0}
              minimum={report.gate.minimums.snapshots}
              passed={report.gate.observationChecks.snapshots}
            />
            <GateRow
              label="Closed sleeve trades"
              current={metrics?.closedTrades ?? 0}
              minimum={report.gate.minimums.closedTrades}
              passed={report.gate.observationChecks.closedTrades}
            />
            <GateRow
              label="Unresolved cadence gaps"
              current={report.integrity.unresolvedCadenceGaps}
              minimum={0}
              passed={report.gate.observationChecks.cadence}
              isLimit
            />
          </ul>
          <p className="mt-2 max-w-[90ch] border-t border-[var(--lab-line)] pt-3 text-[var(--text-secondary)]">
            All four observation checks plus fingerprint and hash-chain integrity must pass before
            returns are judged. The later performance gate requires positive strategy return,
            positive active return, no worse drawdown, and Calmar at least equal to the benchmark.
          </p>
        </section>

        <p className="note mb-10 max-w-[90ch]">
          <strong className="text-[var(--warn)]">Not the current strategy.</strong>{' '}
          The rule is frozen and cannot be optimized after prospective outcomes arrive. Even a
          cleared gate produces only “eligible for review”; promotion requires a separate owner
          decision and cannot delete or relabel the losing historical archive.
        </p>

        <section aria-labelledby="prospective-metrics" className="mb-10">
          <h2 id="prospective-metrics" className="text-xl font-semibold">Prospective evidence</h2>
          <p className="mb-3 text-[var(--text-secondary)]">
            Preliminary / not a promotion claim. Empty evidence is shown as {EMPTY}, never +0%.
          </p>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" className="!text-end">Strategy</th>
                  <th scope="col" className="!text-end">Benchmark</th>
                  <th scope="col" className="hidden md:table-cell">How it is measured</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <MeasureName name="Net return" how={HOW_MEASURED.netReturn} />
                  <SignedCell value={strategyReturn} />
                  <SignedCell value={metrics?.benchmarkNetReturn ?? null} />
                  <td className="hidden text-[var(--text-secondary)] md:table-cell">{HOW_MEASURED.netReturn}</td>
                </tr>
                <tr>
                  <MeasureName name="Active return" how={HOW_MEASURED.activeReturn} />
                  <SignedCell value={activeReturn} />
                  <td className="text-end text-[var(--text-secondary)]">reference</td>
                  <td className="hidden text-[var(--text-secondary)] md:table-cell">{HOW_MEASURED.activeReturn}</td>
                </tr>
                <tr>
                  <MeasureName name="Max drawdown" how={HOW_MEASURED.maxDrawdown} />
                  <td className={`text-end text-lg font-semibold tabular-nums ${metrics && metrics.strategyMaxDrawdown > 0 ? 'text-[var(--color-down)]' : ''}`}>
                    {formatUnsignedPercent(metrics?.strategyMaxDrawdown)}
                  </td>
                  <td className="text-end text-lg font-semibold tabular-nums">
                    {formatUnsignedPercent(metrics?.benchmarkMaxDrawdown)}
                  </td>
                  <td className="hidden text-[var(--text-secondary)] md:table-cell">{HOW_MEASURED.maxDrawdown}</td>
                </tr>
                <tr>
                  <MeasureName name="Calmar" how={HOW_MEASURED.calmar} />
                  <td className="text-end text-lg font-semibold tabular-nums">
                    {metrics ? formatNumber(metrics.strategyCalmar, 2) : EMPTY}
                  </td>
                  <td className="text-end text-lg font-semibold tabular-nums">
                    {metrics ? formatNumber(metrics.benchmarkCalmar, 2) : EMPTY}
                  </td>
                  <td className="hidden text-[var(--text-secondary)] md:table-cell">{HOW_MEASURED.calmar}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="mb-10 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          <div>
            <h2 className="mb-3 border-b border-[var(--border)] pb-2 text-lg font-semibold">Current prospective state</h2>
            <dl className="grid grid-cols-2 gap-4">
              <Definition label="BTCUSD" value={report.positions.BTCUSD ?? EMPTY} />
              <Definition label="ETHUSD" value={report.positions.ETHUSD ?? EMPTY} />
              <Definition
                label="Strategy NAV"
                value={latest ? formatNumber(latest.payload.strategyLiquidationNav) : EMPTY}
              />
              <Definition
                label="Benchmark NAV"
                value={latest ? formatNumber(latest.payload.benchmarkLiquidationNav) : EMPTY}
              />
            </dl>
          </div>
          <div>
            <h2 className="mb-3 border-b border-[var(--border)] pb-2 text-lg font-semibold">Ledger integrity</h2>
            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">Status</dt>
                <dd className={`font-medium ${report.integrity.status === 'pass' ? 'text-[var(--color-up)]' : report.integrity.status === 'not-started' ? 'text-[var(--warn)]' : 'text-[var(--color-down)]'}`}>
                  {report.integrity.status}
                </dd>
              </div>
              <Definition label="Verified rows" value={formatInteger(report.integrity.verifiedRows)} />
              <Definition label="Latest commit" value={report.observation.latestCommittedAt ?? EMPTY} />
            </dl>
            {report.integrity.errors.length > 0 && (
              <p className="note mt-3">
                Evidence is fail-closed: {report.integrity.errors[0]}
              </p>
            )}
          </div>
        </section>

        <section aria-labelledby="recent-alpha-rows" className="mb-10">
          <h2 id="recent-alpha-rows" className="text-lg font-semibold">Recent append-only snapshots</h2>
          <p className="mb-3 text-[var(--text-secondary)]">
            Newest first. Each row commits both symbols as one hash-chained portfolio observation.
          </p>
          {report.recentSnapshots.length === 0 ? (
            <p className="border-y border-[var(--border)] py-6">
              {EMPTY} No post-deployment snapshot has been committed.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">UTC bar</th>
                    <th scope="col">BTC / ETH close</th>
                    <th scope="col">Transitions</th>
                    <th scope="col">Positions</th>
                    <th scope="col">Strategy / benchmark NAV</th>
                    <th scope="col">Row hash</th>
                  </tr>
                </thead>
                <tbody>
                  {report.recentSnapshots.map((snapshot) => (
                    <tr key={snapshot.rowHash}>
                      <td className="whitespace-nowrap tabular-nums">
                        {new Date(snapshot.payload.barTimestamp).toISOString().slice(0, 10)}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {formatNumber(snapshot.payload.btc.close, 2)} / {formatNumber(snapshot.payload.eth.close, 2)}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {transitionLabel(snapshot, 'btc')} / {transitionLabel(snapshot, 'eth')}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {snapshot.payload.btc.prospectivePosition} / {snapshot.payload.eth.prospectivePosition}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {formatNumber(snapshot.payload.strategyLiquidationNav)} / {formatNumber(snapshot.payload.benchmarkLiquidationNav)}
                      </td>
                      <td className="font-mono text-xs text-[var(--text-secondary)]" title={snapshot.rowHash}>
                        {snapshot.rowHash.slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-semibold">Frozen protocol and evidence boundaries</h2>
          <dl className="mt-3 grid gap-x-12 gap-y-4 sm:grid-cols-2">
            <Definition label="Version" value={report.strategyVersion} code />
            <Definition label="OHLCV source" value={report.protocol.dataSource} code />
            <div className="sm:col-span-2">
              <Definition label="Rule" value={report.protocol.rule} />
            </div>
            <Definition label="Rule SHA-256" value={report.fingerprints.ruleSha256} code />
            <Definition label="Artifact SHA-256" value={report.fingerprints.artifactSha256} code />
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/track-record" className="premium-button-secondary">
              Losing observed archive
            </Link>
            <Link href="/track-record/study" className="premium-button-secondary">
              Retrospective studies
            </Link>
            <a href="/api/track-record/alpha" className="premium-button-secondary">
              Raw ledger JSON
            </a>
            <a
              href="https://github.com/naimkatiman/tradeclaw/blob/main/docs/plans/2026-08-10-d1-alpha-ledger.md"
              target="_blank"
              rel="noopener noreferrer"
              className="premium-button-secondary"
            >
              Predeclared protocol
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
