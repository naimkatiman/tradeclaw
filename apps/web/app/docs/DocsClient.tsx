import Link from 'next/link';
import { PageNav } from './components/page-nav';
import { CodeBlock } from './components/code-block';
import { getPrevNext, NAV_SECTIONS } from './nav-config';

const QUICK_START = `# 1. Clone the repository
git clone https://github.com/naimkatiman/tradeclaw
cd tradeclaw

# 2. Configure environment
cp apps/web/.env.example apps/web/.env.local

# 3. Start all services
docker compose up -d

# App runs at localhost:3000`;

export function DocsClient() {
  const { prev, next } = getPrevNext('/docs');

  return (
    <article>
      {/* Header */}
      <div className="mb-10">
        <h1 className="text-4xl font-semibold tracking-tight">
          TradeClaw Documentation
        </h1>
        <p className="mt-1 text-lg">Open Source · Self-Hostable</p>
        <p className="mt-4 max-w-[70ch] text-base text-[var(--text-secondary)]">
          TradeClaw is MIT-licensed, self-hostable trading-signal software with a rule-based
          analysis engine, modeled paper trading, optional Telegram delivery, and a plugin system.
          Follow the documented Docker Compose and environment setup for your infrastructure.
        </p>
      </div>

      {/* Quick start */}
      <section className="mb-12">
        <h2 className="text-2xl font-semibold tracking-tight">Quick Start</h2>
        <p className="mt-2 text-base text-[var(--text-secondary)]">
          The fastest way to run TradeClaw is Docker Compose. From the repo root:
        </p>
        <CodeBlock language="bash" code={QUICK_START} />
        <p className="text-[var(--text-secondary)]">
          See the{' '}
          <Link href="/docs/installation" className="text-link text-[var(--foreground)]">
            Installation guide
          </Link>{' '}
          for Railway, Vercel, and bare-metal deployment options.
        </p>
      </section>

      {/* Project facts */}
      <dl className="mb-12 grid grid-cols-2 gap-x-8 border-t border-[var(--border)] sm:grid-cols-4">
        {[
          { label: 'Source License', value: 'MIT' },
          { label: 'Self-Hosting', value: 'Docker' },
          { label: 'Auto Execution', value: 'Off' },
          { label: 'Outcome Labels', value: 'Explicit' },
        ].map(stat => (
          <div key={stat.label} className="border-b border-[var(--border)] py-3">
            <dt className="text-[var(--text-secondary)]">{stat.label}</dt>
            <dd className="text-lg font-semibold">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {/* What is TradeClaw */}
      <section className="mb-12">
        <h2 className="mb-3 text-2xl font-semibold tracking-tight">What is TradeClaw?</h2>
        <p className="mb-3 max-w-[70ch] text-base text-[var(--text-secondary)]">
          TradeClaw generates candidate signal records with a multi-indicator rule engine for
          assets and timeframes supported by the configured data source. Its confluence score
          describes weighted indicator agreement; it is not a calibrated probability of profit.
        </p>
        <p className="max-w-[70ch] text-base text-[var(--text-secondary)]">
          The entire TA engine is pure TypeScript — no external indicator libraries, no black boxes.
          You can read every formula, fork it, and extend it with the plugin system.
        </p>
      </section>

      {/* Architecture overview */}
      <section className="mb-12">
        <h2 className="mb-3 text-2xl font-semibold tracking-tight">Architecture</h2>
        <dl className="border-t border-[var(--border)]">
            {[
              {
                layer: 'Next.js App (apps/web)',
                desc: 'All routes, API endpoints, dashboard UI, and React components.',
              },
              {
                layer: 'TA Engine (apps/web/app/lib/ta-engine.ts)',
                desc: 'Pure-math RSI, MACD, EMA, Bollinger Bands, Stochastic. Zero dependencies.',
              },
              {
                layer: 'Plugin System (apps/web/lib/plugin-system.ts)',
                desc: 'Sandboxed JS execution for custom indicators (VWAP, ATR, OBV, Ichimoku).',
              },
              {
                layer: 'Signal Scanner (Dockerfile.scanner)',
                desc: 'Background worker that polls prices, runs TA, and emits signals on a configurable interval.',
              },
              {
                layer: 'TimescaleDB + Redis',
                desc: 'PostgreSQL with time-series extensions for signal history; Redis for rate limiting.',
              },
            ].map(item => (
              <div key={item.layer} className="grid gap-x-6 gap-y-1 border-b border-[var(--border)] py-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
                <dt className="break-words font-medium">{item.layer}</dt>
                <dd className="text-[var(--text-secondary)]">{item.desc}</dd>
              </div>
            ))}
        </dl>
      </section>

      {/* All doc sections */}
      <section className="mb-12">
        <h2 className="mb-4 text-2xl font-semibold tracking-tight">Documentation</h2>
        <div className="space-y-8">
          {NAV_SECTIONS.map(section => (
            <div key={section.title}>
              <h3 className="mb-1 text-lg font-semibold">
                {section.title}
              </h3>
              <div className="border-t border-[var(--border)]">
                {section.items.filter(i => i.href !== '/docs').map(item => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group grid min-h-11 gap-x-6 border-b border-[var(--border)] py-2.5 hover:bg-[var(--surface-inset)] sm:grid-cols-[12rem_minmax(0,1fr)]"
                  >
                    <span className="font-medium underline decoration-[var(--border-strong)] underline-offset-4 group-hover:text-[var(--brand)]">{item.label}</span>
                    {item.description && (
                      <span className="text-[var(--text-secondary)]">{item.description}</span>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <PageNav prev={prev} next={next} githubPath="apps/web/app/docs/page.tsx" />
    </article>
  );
}
