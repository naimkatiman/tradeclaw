import type { Metadata } from 'next';
import { CodeBlock } from '../components/code-block';
import { PageNav } from '../components/page-nav';
import { getPrevNext } from '../nav-config';

export const metadata: Metadata = {
  title: 'Configuration',
  description: 'All environment variables, Telegram bot config, and database options.',
};


export default function ConfigurationPage() {
  const { prev, next } = getPrevNext('/docs/configuration');

  return (
    <article>
      <div className="mb-10">
        <p className="mb-1 text-[var(--text-secondary)]">Getting Started</p>
        <h1 className="text-4xl font-semibold text-[var(--foreground)] tracking-tight mb-4">Configuration</h1>
        <p className="max-w-[70ch] text-base text-[var(--text-secondary)]">
          TradeClaw is configured entirely through environment variables.
          Copy <code className="text-[var(--foreground)] text-base">.env.example</code> to <code className="text-[var(--foreground)] text-base">.env.local</code> and
          fill in the values relevant to your deployment.
        </p>
      </div>

      <section className="mb-10">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">Full .env.example</h2>
        <CodeBlock
          language="bash"
          filename="apps/web/.env.example"
          code={`# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
NEXT_PUBLIC_BASE_URL=https://tradeclaw.win

# ---------------------------------------------------------------------------
# Telegram (optional — needed for bot alerts)
# ---------------------------------------------------------------------------
TELEGRAM_BOT_TOKEN=...
NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=YourBotUsername

TELEGRAM_FREE_CHANNEL_ID=-100...

# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------
DATABASE_URL=postgresql://user:password@host:5432/tradeclaw

# ---------------------------------------------------------------------------
# Redis (optional — for API rate limiting)
# ---------------------------------------------------------------------------
UPSTASH_REDIS_REST_URL=https://...
UPSTASH_REDIS_REST_TOKEN=...`}
        />
      </section>

      {/* App section */}
      <section className="mb-10">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">App</h2>
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Variable</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Description</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Example</th>
              </tr>
            </thead>
            <tbody className="px-4 divide-y divide-[var(--border)]">
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3 align-top">
                  <code className="text-xs text-[var(--foreground)] font-mono">NEXT_PUBLIC_BASE_URL</code>
                  <span className="ml-2 text-xs text-[var(--color-down)] font-medium ">required</span>
                </td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">Your public app URL. Used for SSE endpoints, OG images, and webhook callbacks.</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">https://tradeclaw.win</code></td>
              </tr>
              <tr className="border-b border-[var(--border)] last:border-0">
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--foreground)] font-mono">APP_PORT</code></td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">Docker host port binding. Defaults to 3000.</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">3000</code></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Database */}
      <section className="mb-10">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">Database</h2>
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Variable</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Description</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Example</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3 align-top">
                  <code className="text-xs text-[var(--foreground)] font-mono">DATABASE_URL</code>
                  <span className="ml-2 text-xs text-[var(--color-down)] font-medium ">required</span>
                </td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">PostgreSQL connection string. Docker Compose injects this automatically.</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">postgresql://user:pass@host:5432/db</code></td>
              </tr>
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--foreground)] font-mono">DB_NAME</code></td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">Database name (Docker Compose only). Defaults to tradeclaw.</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">tradeclaw</code></td>
              </tr>
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--foreground)] font-mono">DB_USER</code></td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">Database username (Docker Compose only).</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">tradeclaw</code></td>
              </tr>
              <tr>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--foreground)] font-mono">DB_PASSWORD</code></td>
                <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">Database password. Change from default in production.</td>
                <td className="px-4 py-3 align-top"><code className="text-xs text-[var(--text-secondary)] font-mono">changeme</code></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Redis */}
      <section className="mb-10">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">Redis</h2>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          Redis is optional. It is used for API rate limiting. If not configured,
          rate limiting falls back to in-memory (not suitable for multi-instance deployments).
        </p>
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Variable</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Description</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3"><code className="text-xs text-[var(--foreground)] font-mono">UPSTASH_REDIS_REST_URL</code></td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">Upstash Redis REST endpoint. Use local Redis URL for self-hosted.</td>
              </tr>
              <tr>
                <td className="px-4 py-3"><code className="text-xs text-[var(--foreground)] font-mono">UPSTASH_REDIS_REST_TOKEN</code></td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">Auth token for Upstash. Not needed for local Redis.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Telegram */}
      <section className="mb-10">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">Telegram</h2>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          Create a bot via <a href="https://t.me/BotFather" className="text-link text-[var(--foreground)]" target="_blank" rel="noopener noreferrer">@BotFather</a> on Telegram to get your token.
          See the <a href="/docs/telegram" className="text-link text-[var(--foreground)]">Telegram guide</a> for step-by-step setup.
        </p>
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Variable</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Description</th>
              </tr>
            </thead>
            <tbody>
              {[
                { name: 'TELEGRAM_BOT_TOKEN', desc: 'Bot API token from @BotFather. Format: 123456789:ABC...' },
                { name: 'NEXT_PUBLIC_TELEGRAM_BOT_USERNAME', desc: 'Your bot\'s @username (without @). Used for deep-link generation.' },
                { name: 'TELEGRAM_FREE_CHANNEL_ID', desc: 'Channel ID for public signal broadcasts. Use a negative number for channels/groups.' },
                { name: 'WEB_PUSH_VAPID_PUBLIC_KEY', desc: 'VAPID public key for browser push. Generate with: npx web-push generate-vapid-keys' },
                { name: 'WEB_PUSH_VAPID_PRIVATE_KEY', desc: 'VAPID private key. Server-only — never expose to the browser.' },
                { name: 'WEB_PUSH_VAPID_SUBJECT', desc: 'Contact URL or mailto: for push providers (e.g. mailto:ops@example.com).' },
                { name: 'NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY', desc: 'Same value as WEB_PUSH_VAPID_PUBLIC_KEY, exposed to the client for pushManager.subscribe.' },
              ].map(row => (
                <tr key={row.name} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-4 py-3 align-top whitespace-nowrap"><code className="text-xs text-[var(--foreground)] font-mono">{row.name}</code></td>
                  <td className="px-4 py-3 align-top text-sm text-[var(--text-secondary)]">{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Scanner */}
      <section className="mb-12">
        <h2 className="text-2xl font-semibold text-[var(--foreground)] mb-4">Scanner Service</h2>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          These variables control the background signal scanner process.
        </p>
        <div className="rounded-xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Variable</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Default</th>
                <th className="px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] ">Description</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-[var(--border)]">
                <td className="px-4 py-3"><code className="text-xs text-[var(--foreground)] font-mono">SCAN_INTERVAL</code></td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">60</td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">Seconds between full scans across all instruments and timeframes.</td>
              </tr>
              <tr>
                <td className="px-4 py-3"><code className="text-xs text-[var(--foreground)] font-mono">SCAN_INSTRUMENTS</code></td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">all</td>
                <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">Comma-separated list of symbols, or &quot;all&quot; to scan every instrument.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <PageNav prev={prev} next={next} githubPath="apps/web/app/docs/configuration/page.tsx" />
    </article>
  );
}
