import type { Metadata } from 'next';
import { Navbar } from '../components/navbar';
import { EXPERIMENT_SHELF } from '../../lib/strategy-study-catalog';

/**
 * /open-data — the developer front door.
 *
 * The public signal-study numbers are fetched from these endpoints, and the
 * research verdicts on /research are backed by committed JSON in
 * docs/research/experiments/. This page documents both so a developer,
 * researcher, or skeptic can call the data directly, reproduce it, or fork it.
 *
 * Server component, zero client JS. Display headline, mono for all
 * code, hairline rows over card grids. See
 * PRODUCT.md ("give the data away") and DESIGN.md.
 */

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Open Data | TradeClaw',
  description:
    'Free, machine-readable research data: a pinned 61-candidate systematic catalog, completed evidence overlays, OHLCV-resolved outcomes, modeled costs, and committed backtests.',
  openGraph: {
    title: 'Open Data | TradeClaw',
    description:
      'Public research JSON APIs, the complete committed artifact shelf, and copy-paste recipes — MIT licensed, no API key required, with public fair-use limits.',
    url: 'https://tradeclaw.win/open-data',
    siteName: 'TradeClaw',
    type: 'website',
    images: [{ url: '/api/og', width: 1200, height: 630, alt: 'TradeClaw open data' }],
  },
  alternates: { canonical: 'https://tradeclaw.win/open-data' },
};

const BASE = 'https://tradeclaw.win';
const REPO_BLOB = 'https://github.com/naimkatiman/tradeclaw/blob/main/docs/research/experiments';
const REPO_ROOT_BLOB = 'https://github.com/naimkatiman/tradeclaw/blob/main';
const GITHUB_URL = 'https://github.com/naimkatiman/tradeclaw';

interface Param {
  name: string;
  values?: string;
  note: string;
}

interface Endpoint {
  method: string;
  path: string;
  desc: string;
  params: Param[];
  shape: string;
  curl: string;
  /** Second copyable example, e.g. the CSV variant of the same route. */
  altCurl?: { label: string; command: string };
  /** A page on this site that renders this endpoint, linked for context. */
  rendered?: { href: string; label: string };
  headline?: boolean;
}

const ENDPOINTS: Endpoint[] = [
  {
    method: 'GET',
    path: '/api/research/intake',
    headline: true,
    desc: 'All 61 pinned awesome-systematic-trading discovery candidates in original source order, plus complete TradeClaw source-audit and replication evidence where it exists. Upstream figures stay labeled gross discovery metadata. The response excludes admin timing, next actions, and marketing workflow, and grants no publication or trading authority.',
    params: [
      { name: '(none)', note: 'returns the whole deterministic catalog; no API key or pagination required' },
    ],
    shape: '{ schemaVersion, access, source, selectionPolicy, workflow[], claimBoundary, catalogSummary, records[61] }',
    curl: `curl ${BASE}/api/research/intake`,
    altCurl: {
      label: '25-column spreadsheet index; canonical JSON retains complete nested evidence',
      command: `curl ${BASE}/api/research/intake.csv -o tradeclaw-systematic-research-intake-2026-08-29.csv`,
    },
    rendered: { href: '/research', label: '/research' },
  },
  {
    method: 'GET',
    path: '/api/research/cost-field',
    desc: 'One entry per counted 24h outcome with a valid stop: gross R from its OHLCV-resolved outcome, the stored modeled round-trip cost in R, and asset class. Net modeled R is grossR[i] minus costR[i]. costR uses fee/slippage assumptions, not broker fills. The response reports its source-read limit and potential window truncation.',
    params: [
      { name: 'scope', values: 'pro | broadcast', note: 'eligible engine stream (default) or gate-approved rows recorded since 2026-06-10' },
      { name: 'period', note: 'optional window filter, same grammar as the history route' },
      { name: 'include', values: 'provenance', note: 'include per-row outcome, risk, modeled-cost source, and broadcast-decision fields' },
    ],
    shape: '{ classes: ["crypto","metals","fx_or_fallback"], count, resolvedTotal, ids[], t[], grossR[], costR[], cls[], methodology, window, provenance?[] }',
    curl: `curl ${BASE}/api/research/cost-field`,
  },
  {
    method: 'GET',
    path: '/api/signals/equity',
    desc: 'Hypothetical sequential equity simulation plus a summary block. It orders eligible sized signals by timestamp, risks 1% of current equity on every signal, caps extreme R outcomes, and deducts modeled per-asset fee/slippage assumptions. It does not model broker fills, overlapping exposure, margin, leverage, latency, funding, or subscriber selection; it is not an actual portfolio return.',
    params: [
      { name: 'summaryOnly', values: '1 | true', note: 'drop the point array, return summary and rolling win rates only' },
      { name: 'scope', values: 'pro | broadcast', note: 'eligible engine stream (default) or gate-approved rows recorded since 2026-06-10' },
      { name: 'band', values: 'premium | standard | all', note: 'filter by confidence band' },
      { name: 'category', note: 'asset-category filter (e.g. crypto, fx)' },
      { name: 'period', note: 'optional window filter' },
      { name: 'smooth', values: 'median2x | median3x', note: 'opt-in R-cap on the curve; off by default' },
    ],
    shape: '{ points[], summary: { totalReturn, maxDrawdown, winRate, sizedTrades, expectancyR, netExpectancyR, avgCostR, roundTripCostPct, breakEvenWinRate, sharpeRatio, hardRCap, ... }, rollingWinRates: { "7d","30d","90d" }, band, scope, category, smooth }',
    curl: `curl '${BASE}/api/signals/equity?summaryOnly=1&scope=pro'`,
  },
  {
    method: 'GET',
    path: '/api/signals/history',
    desc: 'Recorded signal history, paginated, with OHLCV-resolved outcome fields and the same counted-row definition used by the other signal-study surfaces. Add format=csv to stream the currently stored rows matching the filters. This is a signal ledger, not an order or broker-fill ledger.',
    params: [
      { name: 'format', values: 'json | csv', note: 'JSON page (default) or a downloadable CSV of currently stored rows matching the filters' },
      { name: 'pair', note: 'single symbol, e.g. BTCUSD' },
      { name: 'direction', values: 'BUY | SELL', note: 'filter by trade side' },
      { name: 'outcome', values: 'win | loss | pending', note: 'filter by resolved outcome' },
      { name: 'limit', values: 'max 200', note: 'page size, default 50' },
      { name: 'offset', note: 'pagination offset' },
      { name: 'scope / category / period / sort', note: 'record scope, asset category, time window, ordering (sort=resolved-first)' },
    ],
    shape: '{ records[], total, offset, limit, scope, category, earliestTimestamp, latestTimestamp, stats: { totalSignals, resolved, wins, losses, winRate, avgConfidence, streak, bestSignal, ... } }',
    curl: `curl '${BASE}/api/signals/history?limit=50&outcome=win'`,
    altCurl: {
      label: 'CSV export (16 columns, opens in any spreadsheet)',
      command: `curl '${BASE}/api/signals/history?format=csv' -o tradeclaw-history.csv`,
    },
  },
  {
    method: 'GET',
    path: '/api/calibration',
    desc: 'The reliability data behind the /calibration page. Signals are bucketed into five confidence bands and each band reports its observed OHLCV-resolved win rate. Includes Brier score and expected calibration error over the counted resolved population. Cached 5 minutes (revalidate 300).',
    params: [
      { name: '(none)', note: 'no query params; measures counted resolved rows in the current archive' },
    ],
    shape: '{ buckets: [5 confidence bands], overallAccuracy, totalSignals, brier, ece, calibration, windowStart, windowEnd, insufficientData, minStableSignals, updatedAt }',
    curl: `curl ${BASE}/api/calibration`,
    rendered: { href: '/calibration', label: '/calibration' },
  },
  {
    method: 'GET',
    path: '/feed.json',
    desc: 'The 50 most recent signals as a subscribable feed. Also served as RSS 2.0 at /feed.xml and Atom 1.0 at /atom.xml for any reader.',
    params: [
      { name: '(none)', note: 'point a JSON Feed, RSS, or Atom reader at the URL' },
    ],
    shape: 'JSON Feed 1.1: { version, title, feed_url, items: [ { id, url, title, content_html, summary, date_published, tags } ] }',
    curl: `curl ${BASE}/feed.json`,
  },
];

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2
      id={id}
      className="scroll-mt-24 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl"
    >
      {children}
    </h2>
  );
}

function CodeBlock({ children }: { children: string }) {
  return (
    <div className="lab-plate overflow-x-auto" tabIndex={0} role="region" aria-label="Code example">
      <pre className="p-4 font-mono text-sm">
        <code>{children}</code>
      </pre>
    </div>
  );
}

function EndpointRow({ ep }: { ep: Endpoint }) {
  return (
    <article id={endpointId(ep.path)} className="scroll-mt-20 border-t border-[var(--border)] py-8">
      <h3 className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-sm font-medium text-[var(--text-secondary)]">{ep.method}</span>
        <code className="break-all font-mono text-lg font-semibold">{ep.path}</code>
        {ep.headline && <span className="text-sm font-medium text-[var(--brand)]">new</span>}
      </h3>
      <p className="mt-2 max-w-[75ch] text-base text-[var(--text-secondary)]">{ep.desc}</p>

      <div className="mt-5 grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <dl>
          {ep.params.map((p) => (
            <div key={p.name} className="border-t border-[var(--border)] py-2 first:border-t-0 first:pt-0">
              <dt className="font-mono text-sm">
                {p.name}
                {p.values ? <span className="text-[var(--text-secondary)]"> = {p.values}</span> : null}
              </dt>
              <dd className="text-[var(--text-secondary)]">{p.note}</dd>
            </div>
          ))}
        </dl>
        <div className="min-w-0 space-y-4">
          <CodeBlock>{ep.curl}</CodeBlock>
          {ep.altCurl && (
            <div>
              <p className="mb-1.5 text-[var(--text-secondary)]">{ep.altCurl.label}</p>
              <CodeBlock>{ep.altCurl.command}</CodeBlock>
            </div>
          )}
          <div>
            <p className="text-[var(--text-secondary)]">Response shape</p>
            <p className="mt-1 break-words font-mono text-xs text-[var(--text-secondary)]">{ep.shape}</p>
          </div>
          {ep.rendered && (
            <p className="text-[var(--text-secondary)]">
              Rendered on{' '}
              <a href={ep.rendered.href} className="text-link font-mono text-[var(--foreground)]">
                {ep.rendered.label}
              </a>
              .
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function endpointId(path: string): string {
  return path.replace(/[^a-z]+/gi, '-').replace(/^-|-$/g, '');
}

const RECIPE_CURL = `# Count net-positive trades in the cost field (net R = grossR - costR)
curl -s ${BASE}/api/research/cost-field \\
  | jq '[.grossR as $g | .costR as $c
         | range(0; .count)
         | select($g[.] - $c[.] > 0)] | length'`;

const RECIPE_JS = `// Load the cost-adjusted equity summary and print the net edge per trade
const res = await fetch(
  '${BASE}/api/signals/equity?summaryOnly=1&scope=pro'
);
const { summary } = await res.json();

console.log('net expectancy  R/trade:', summary.netExpectancyR);
console.log('gross expectancy R/trade:', summary.expectancyR);
console.log('avg round-trip cost R:', summary.avgCostR);`;

const RECIPE_PY = `# Load the cost field into a DataFrame and compute mean net R
import requests, pandas as pd

d = requests.get('${BASE}/api/research/cost-field').json()
df = pd.DataFrame({
    't': d['t'],
    'grossR': d['grossR'],
    'costR': d['costR'],
    'cls': d['cls'],
})
df['netR'] = df['grossR'] - df['costR']
df['asset'] = df['cls'].map(dict(enumerate(d['classes'])))

print('mean net R/trade:', df['netR'].mean())
print(df.groupby('asset')['netR'].mean())`;

export default function OpenDataPage() {
  return (
    <>
      <Navbar />
      <main className="pb-24 pt-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {/* Intro */}
          <header className="grid gap-x-14 gap-y-6 lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_26rem]">
            <div>
              <h1 className="text-[clamp(2.25rem,5vw,3.75rem)] font-semibold leading-none tracking-tight">
                Every number here
                <br />
                is an endpoint
                <br />
                you can call.
              </h1>
              <p className="mt-3 text-lg">Public evidence archive</p>
            </div>
            <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <nav className="lab-plate p-4 sm:p-5" aria-label="Endpoints on this page">
              <p className="mb-2 font-semibold">{ENDPOINTS.length} public endpoints, no key</p>
              <ul>
                {ENDPOINTS.map((ep) => (
                  <li key={ep.path} className="border-t border-[var(--lab-line)]">
                    <a href={`#${endpointId(ep.path)}`} className="flex min-h-11 items-center gap-3 font-mono text-sm hover:text-[var(--brand)]">
                      <span className="text-[var(--text-secondary)]">{ep.method}</span>
                      <span className="min-w-0 break-all">{ep.path}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            </div>
            <div>
              <p className="max-w-[65ch] text-base text-[var(--text-secondary)]">
                TradeClaw publishes its pinned systematic-research intake, completed
                evidence overlays, recorded signal rows, OHLCV-resolved outcomes,
                modeled per-trade costs, and the sequential equity simulation used by
                the public research charts. Every committed backtest artifact is linked
                below. These datasets are public and untiered; call them, cache them,
                fork them, and audit the assumptions.
              </p>
              <p className="mt-3 max-w-[65ch] text-base text-[var(--text-secondary)]">
                The full reference lives at{' '}
                <a href="/api-docs" className="text-link font-mono text-[var(--foreground)]">
                  /api-docs
                </a>
                . Everything below runs against{' '}
                <code className="font-mono text-[var(--foreground)]">https://tradeclaw.win</code>.
              </p>
            </div>
          </header>

          {/* Endpoints */}
          <section className="reveal mt-14">
            <SectionHeading id="endpoints">Live endpoints</SectionHeading>
            <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
              Read-only GET routes. Responses carry public cache headers with a cadence
              suited to the underlying data, so a reverse proxy or your own cache can
              absorb repeat calls.
            </p>
            <div className="mt-6 border-b border-[var(--border)]">
              {ENDPOINTS.map((ep) => (
                <EndpointRow key={ep.path} ep={ep} />
              ))}
            </div>
          </section>

          {/* Committed artifacts */}
          <section className="reveal mt-14">
            <SectionHeading id="artifacts">Committed research artifacts</SectionHeading>
            <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
              The 2026 signal archive is committed to{' '}
              <code className="font-mono text-[var(--foreground)]">data/</code> at the
              repo root, and every verdict on{' '}
              <a href="/research" className="text-link">
                /research
              </a>{' '}
              is backed by a deterministic backtest JSON in{' '}
              <code className="font-mono text-[var(--foreground)]">docs/research/experiments/</code>.
              The list below renders all {EXPERIMENT_SHELF.length} committed JSON artifacts
              from the canonical catalog, including superseded, failed, QA-only, and
              featured sources. Each row explains why it remains on the shelf.
            </p>

            <div className="mt-6 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              <a
                href={`${REPO_ROOT_BLOB}/data/signal-log.json`}
                data-evidence-event="artifact_downloaded"
                data-evidence-target="data/signal-log.json"
                target="_blank"
                rel="noopener noreferrer"
                className="group block py-4"
              >
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code className="text-link min-w-0 break-all font-mono text-sm">
                    data/signal-log.json
                  </code>
                  <span className="text-[var(--text-secondary)]">
                    timestamped log
                  </span>
                </div>
                <p className="max-w-[75ch] text-[var(--text-secondary)]">
                  The historical git-committed signal log, frozen 2026-05-02 when
                  in-repo logging was retired. Each record carries entry, tp1, sl,
                  confidence, strategy, and 4h/24h outcomes, and for that window
                  git history is the look-ahead proof: each commit timestamps a
                  signal before its outcome was known. Newer runs are recorded in
                  the signal_run_log database table with a SHA-256 audit trail.
                </p>
              </a>

              <a
                href={`${REPO_ROOT_BLOB}/data/SIGNAL-LOG.md`}
                data-evidence-event="artifact_downloaded"
                data-evidence-target="data/SIGNAL-LOG.md"
                target="_blank"
                rel="noopener noreferrer"
                className="group block py-4"
              >
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code className="text-link min-w-0 break-all font-mono text-sm">
                    data/SIGNAL-LOG.md
                  </code>
                  <span className="text-[var(--text-secondary)]">
                    human-readable
                  </span>
                </div>
                <p className="max-w-[75ch] text-[var(--text-secondary)]">
                  The same historical log in a readable table, covering the same
                  frozen window. Verify provenance yourself with{' '}
                  <code className="font-mono text-[var(--foreground)]">git log --oneline data/signal-log.json</code>.
                </p>
              </a>

              <a
                href={`${REPO_BLOB}/REGISTRY.md`}
                data-evidence-event="artifact_downloaded"
                data-evidence-target="docs/research/experiments/REGISTRY.md"
                target="_blank"
                rel="noopener noreferrer"
                className="group block py-4"
              >
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <code className="text-link font-mono text-sm">
                    REGISTRY.md
                  </code>
                  <span className="text-[var(--text-secondary)]">
                    run ledger
                  </span>
                </div>
                <p className="max-w-[75ch] text-[var(--text-secondary)]">
                  Append-only ledger of every backtest. One line per run with its
                  spec and headline result. Read it before re-testing a hypothesis;
                  if the spec ran before, the answer is here.
                </p>
              </a>

              {EXPERIMENT_SHELF.map((a) => (
                <a
                  key={a.file}
                  href={`${REPO_BLOB}/${a.file}`}
                  data-evidence-event="artifact_downloaded"
                  data-evidence-target={a.file}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group block py-4"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <code className="text-link min-w-0 break-all font-mono text-sm">
                      {a.file}
                    </code>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {a.runDate}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {a.disposition === 'featured-source' ? 'featured source' : 'shelved'}
                    </span>
                  </div>
                  <p className="mt-1 max-w-[75ch] font-medium">
                    {a.label}
                  </p>
                  <p className="max-w-[75ch] text-[var(--text-secondary)]">
                    {a.reason}
                  </p>
                </a>
              ))}
            </div>
          </section>

          {/* Use it */}
          <section className="reveal mt-14">
            <SectionHeading id="use-it">Use it</SectionHeading>
            <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
              Three recipes against the live routes. Each references only fields
              that actually appear in the responses above.
            </p>

            <div className="mt-6 space-y-8">
              <div>
                <h3 className="mb-2 font-semibold">
                  1. Shell: count net-positive trades
                </h3>
                <CodeBlock>{RECIPE_CURL}</CodeBlock>
              </div>

              <div>
                <h3 className="mb-2 font-semibold">
                  2. JavaScript: read the net edge per trade
                </h3>
                <CodeBlock>{RECIPE_JS}</CodeBlock>
              </div>

              <div>
                <h3 className="mb-2 font-semibold">
                  3. Python: mean net R by asset class
                </h3>
                <CodeBlock>{RECIPE_PY}</CodeBlock>
              </div>
            </div>
          </section>

          {/* License and disclosure */}
          <section className="reveal mt-14">
            <SectionHeading id="license">License and terms</SectionHeading>
            <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
              The code is MIT licensed. Use, modify, and redistribute it freely,
              including the API routes and the research pipeline. The datasets
              carry the same spirit: take them, cite them, build on them. Source
              is at{' '}
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-link"
              >
                github.com/naimkatiman/tradeclaw
              </a>
              .
            </p>
            <p className="mt-3 max-w-[75ch] text-base text-[var(--text-secondary)]">
              No API key is required. Public routes use fair-use rate limits to
              protect shared availability. Cache responses on your side rather
              than polling in a tight loop; the s-maxage headers make that cheap.
            </p>

            <div className="note mt-6">
              <p className="font-semibold">
                Informational only, not advice.
              </p>
              <p className="mt-1 max-w-[80ch]">
                This data combines recorded signal rows, OHLCV-resolved outcomes,
                and modeled fee/slippage assumptions. It contains no broker-fill or
                customer-account ledger. Under the published assumptions, the
                counted signal study has negative net expectancy; that is not a
                claim about realized subscriber losses. Treat every number as a
                research result to audit, not a recommendation to trade.
              </p>
            </div>
          </section>

          {/* Read next */}
          <section className="reveal mt-14">
            <SectionHeading id="read-next">Read next</SectionHeading>
            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href="/methodology"
                data-evidence-event="methodology_viewed"
                className="premium-button-secondary"
              >
                Methodology
              </a>
              <a
                href="/research"
                className="premium-button-secondary"
              >
                What we tested and killed
              </a>
              <a
                href="/track-record"
                data-evidence-event="record_inspected"
                className="premium-button-secondary"
              >
                Signal study
              </a>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
