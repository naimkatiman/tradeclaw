import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ShieldCheck,
  Megaphone,
  Database,
  Users,
  Activity,
  ExternalLink,
  Gauge,
  Brain,
  Library,
} from 'lucide-react';
import { requireAdmin } from '../../lib/admin-gate';
import { query, queryOne } from '../../lib/db-pool';

export const metadata: Metadata = {
  title: 'Admin | TradeClaw',
  description: 'TradeClaw admin dashboard.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

interface Counts {
  users: number;
  signals24h: number;
  premiumSignals: number;
}

async function loadCounts(): Promise<Counts> {
  const fallback: Counts = { users: 0, signals24h: 0, premiumSignals: 0 };
  try {
    const [users, signals24h, premiumSignals] = await Promise.all([
      queryOne<{ c: string }>(`SELECT COUNT(*)::text AS c FROM users`),
      queryOne<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM signal_history
         WHERE created_at > NOW() - INTERVAL '24 hours'`,
      ),
      queryOne<{ c: string }>(`SELECT COUNT(*)::text AS c FROM premium_signals`).catch(
        () => ({ c: '0' }),
      ),
    ]);
    return {
      users: Number(users?.c ?? '0'),
      signals24h: Number(signals24h?.c ?? '0'),
      premiumSignals: Number(premiumSignals?.c ?? '0'),
    };
  } catch {
    return fallback;
  }
}

interface RecentUser {
  id: string;
  email: string;
  created_at: string;
}

async function loadRecentUsers(): Promise<RecentUser[]> {
  try {
    return await query<RecentUser>(
      `SELECT id, email, created_at::text
       FROM users
       ORDER BY created_at DESC
       LIMIT 10`,
    );
  } catch {
    return [];
  }
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-[var(--text-secondary)]">{label}</p>
        <Icon size={16} className="text-[var(--text-secondary)]" />
      </div>
      <p className="mt-2 text-2xl font-semibold text-[var(--foreground)]">{value}</p>
    </div>
  );
}

function Tile({
  href,
  title,
  body,
  icon: Icon,
  external,
}: {
  href: string;
  title: string;
  body: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  external?: boolean;
}) {
  const Outer = external ? 'a' : Link;
  const props = external
    ? { href, target: '_blank', rel: 'noopener noreferrer' }
    : { href };
  return (
    <Outer
      {...props}
      className="group block rounded-xl border border-[var(--border)] p-5 transition-all hover:border-emerald-500/30 hover:bg-[var(--surface-raised)]"
    >
      <div className="flex items-center gap-2">
        <Icon size={16} className="text-[var(--color-up)]" />
        <p className="font-semibold text-[var(--foreground)]">{title}</p>
        {external && <ExternalLink size={12} className="text-[var(--text-secondary)]" />}
      </div>
      <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{body}</p>
    </Outer>
  );
}

export default async function AdminIndexPage() {
  const grant = await requireAdmin();
  const [counts, recentUsers] = await Promise.all([loadCounts(), loadRecentUsers()]);

  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck size={20} className="text-[var(--color-up)]" />
              <h1 className="text-2xl font-semibold text-[var(--foreground)]">Admin Dashboard</h1>
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Signed in as{' '}
              <span className="font-mono text-[var(--color-up)]">
                {grant.email ?? 'tc_admin (secret)'}
              </span>
              .
            </p>
          </div>
          <Link
            href="/dashboard"
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-raised)]"
          >
            Go to user dashboard
          </Link>
        </div>

        {/* Stats */}
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3">
          <StatCard label="Users" value={counts.users} icon={Users} />
          <StatCard label="Signals (24h)" value={counts.signals24h} icon={Activity} />
          <StatCard label="Premium Signals" value={counts.premiumSignals} icon={Database} />
        </div>

        {/* Tiles */}
        <h2 className="mt-10 mb-3 text-sm font-semibold text-[var(--text-secondary)]">
          Tools
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          <Tile
            href="/admin/operator"
            title="AI Operator"
            body="Memory, tools registry, and connector health for the AI operator."
            icon={Brain}
          />
          <Tile
            href="/admin/ops"
            title="Ops Dashboard"
            body="Signal engine health: 24h counts, gate-blocked signals, last cron run."
            icon={Gauge}
          />
          <Tile
            href="/admin/strategy-library"
            title="Strategy Library"
            body="Versioned strategy library, edge-decay tracking, and Satellite Strike allocation cards."
            icon={Library}
          />
          <Tile
            href="/admin/social-queue"
            title="Social Queue"
            body="Approve, reject, or post queued social media content."
            icon={Megaphone}
          />
          <Tile
            href="/track-record"
            title="Public Track Record"
            body="Open the public verifiable signal history page."
            icon={Activity}
          />
          <Tile
            href="/admin/executions"
            title="Pilot Executions"
            body="Open positions, recent fills, errors, and today's symbol universe."
            icon={Activity}
          />
          <Tile
            href="https://railway.app/dashboard"
            title="Railway"
            body="Deploys, logs, and DB for the production app."
            icon={ExternalLink}
            external
          />
        </div>

        {/* Recent users */}
        <h2 className="mt-10 mb-3 text-sm font-semibold text-[var(--text-secondary)]">
          Recent signups
        </h2>
        <div className="overflow-hidden rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {recentUsers.length === 0 && (
                <tr>
                  <td className="px-4 py-6 text-center text-[var(--text-secondary)]" colSpan={2}>
                    No users yet.
                  </td>
                </tr>
              )}
              {recentUsers.map((u) => (
                <tr key={u.id} className="border-t border-[var(--border)]">
                  <td className="px-4 py-2.5 font-mono text-xs text-[var(--foreground)]">{u.email}</td>
                  <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                    {new Date(u.created_at).toISOString().slice(0, 19).replace('T', ' ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
