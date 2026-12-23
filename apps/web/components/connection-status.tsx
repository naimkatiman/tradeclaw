'use client';

import { useLocale } from '../app/components/locale-provider';
import type { ConnectionState } from '../lib/hooks/use-price-stream';
import { getDashboardLiveTranslations } from '../lib/product-i18n/dashboard-live';

interface ConnectionStatusProps {
  state: ConnectionState;
}

export function ConnectionStatus({ state }: ConnectionStatusProps) {
  const { locale } = useLocale();
  const t = getDashboardLiveTranslations(locale);

  if (state === 'connected') {
    return (
      <div
        className="flex items-center gap-2 text-sm"
        title={t.connection.connectedTooltip}
        aria-label={t.connection.connectedTooltip}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
        <span className="">{t.common.live}</span>
      </div>
    );
  }

  if (state === 'connecting') {
    return (
      <div
        className="flex items-center gap-2 text-sm"
        title={t.connection.connectingTooltip}
        aria-label={t.connection.connectingTooltip}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="h-2 w-2 rounded-full bg-zinc-400 animate-pulse shrink-0" />
        <span className="text-[var(--text-secondary)]">···</span>
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-2 text-sm"
      title={t.connection.disconnectedTooltip}
      aria-label={t.connection.disconnectedTooltip}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0" />
      <span className="text-[var(--color-down)]">{t.common.off}</span>
    </div>
  );
}
