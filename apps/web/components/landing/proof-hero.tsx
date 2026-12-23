/**
 * Evidence-first homepage hero.
 *
 * The finding leads and the picture is the finding: the cost equation on top of
 * the running total it comes from. Every figure is read from the live
 * cost-adjusted equity summary or the per-trade cost field.
 */

import { ArrowRight } from 'lucide-react';
import { NextRequest } from 'next/server';
import { EvidenceChart } from './cost-field/EvidenceChart';
import { getProofHeadline, type ProofLedgerState } from './proof-hero-copy';
import {
  GET as getEquitySummaryResponse,
  type EquitySummary,
} from '../../app/api/signals/equity/route';

async function fetchEquitySummary(): Promise<EquitySummary | null> {
  try {
    // Invoke the shared route in-process. A server component fetching its own
    // public URL can fail behind proxies or when the runtime port differs,
    // even while the underlying evidence store is healthy.
    const request = new NextRequest(
      'http://tradeclaw.internal/api/signals/equity?summaryOnly=1&scope=pro',
    );
    const res = await getEquitySummaryResponse(request);
    if (!res.ok) return null;
    const data = (await res.json()) as { summary?: EquitySummary };
    return (data?.summary ?? null) as EquitySummary | null;
  } catch {
    return null;
  }
}

function fractionDigits(value: number): number {
  const decimals = String(value).split('.')[1];
  return Math.min(decimals?.length ?? 0, 4);
}

function formatMetric(
  value: number,
  { decimals = 2, signed = false, suffix = '' }: {
    decimals?: number;
    signed?: boolean;
    suffix?: string;
  } = {},
): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  const sign = normalized < 0 ? '−' : signed && normalized > 0 ? '+' : '';
  return `${sign}${Math.abs(normalized).toFixed(decimals)}${suffix}`;
}

/**
 * One term of the equation. The operator is drawn large beside the figure and
 * is also part of the label, so the sum reads aloud and without colour.
 */
function EquationTerm({
  operator,
  label,
  value,
  detail,
  tone = 'plain',
}: {
  operator?: '−' | '=';
  label: string;
  value: string;
  detail?: string;
  tone?: 'plain' | 'down' | 'up';
}) {
  const color =
    tone === 'down'
      ? 'text-[var(--color-down)]'
      : tone === 'up'
        ? 'text-[var(--color-up)]'
        : 'text-[var(--foreground)]';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 sm:row-span-3 sm:grid-cols-1 sm:grid-rows-subgrid sm:gap-0">
      <dt className="text-xs text-[var(--text-secondary)] sm:self-end">
        {operator ? `${operator} ` : ''}
        {label}
      </dt>
      <dd
        className={`flex shrink-0 items-baseline gap-2 whitespace-nowrap text-2xl font-medium leading-tight tracking-[-0.03em] sm:mt-1 sm:text-[2rem] xl:text-[2.375rem] ${color}`}
      >
        {operator && (
          <span aria-hidden="true" className="text-[var(--text-secondary)]">
            {operator}
          </span>
        )}
        {value}
      </dd>
      {detail && (
        <dd className="col-span-2 text-end text-xs text-[var(--text-secondary)] sm:col-span-1 sm:text-start">{detail}</dd>
      )}
    </div>
  );
}

function HeroDescription({
  ledgerState,
  trades,
}: {
  ledgerState: ProofLedgerState;
  trades: number;
}) {
  if (ledgerState === 'negative') {
    return (
      <>
        TradeClaw is an open trading research lab. Across{' '}
        {trades.toLocaleString('en-US')} eligible sized candidates, average modeled net
        expectancy was negative after stated fee and slippage assumptions. Inspect every
        result, test your own idea, or self-host the complete evidence trail.
      </>
    );
  }
  if (ledgerState === 'nonnegative') {
    return (
      <>
        TradeClaw is an open trading research lab. This environment&apos;s{' '}
        {trades.toLocaleString('en-US')} eligible sized candidates remain at or above zero
        after modeled fees and slippage. The rows, cost assumptions, and code are public;
        no broker fills or customer returns are claimed.
      </>
    );
  }
  if (ledgerState === 'indeterminate') {
    return (
      <>
        TradeClaw is an open trading research lab. This environment has{' '}
        {trades.toLocaleString('en-US')} eligible candidates, but not enough risk data to
        measure the result after costs. No placeholder result is substituted.
      </>
    );
  }
  if (ledgerState === 'empty') {
    return (
      <>
        TradeClaw is an open trading research lab. This environment does not yet have the
        OHLCV-resolved sized candidates needed to repeat the public test. No placeholder
        result is substituted; the code and method remain public.
      </>
    );
  }
  return (
    <>
      TradeClaw is an open trading research lab. Its public study found that modeled fees
      and slippage erased the observed gross expectancy. The dataset is temporarily
      unavailable, so no replacement numbers are shown.
    </>
  );
}

export async function ProofHero() {
  const eq = await fetchEquitySummary();
  const trades = eq?.sizedTrades ?? eq?.totalSignals ?? 0;
  const hasMeasuredTrades = trades > 0;
  const ledgerState: ProofLedgerState = !eq
    ? 'unavailable'
    : !hasMeasuredTrades
      ? 'empty'
      : eq.netExpectancyR == null
        ? 'indeterminate'
        : eq.netExpectancyR < 0
          ? 'negative'
          : 'nonnegative';
  const displayedCostR = eq?.avgCostR != null ? +eq.avgCostR.toFixed(2) : null;
  const headline = getProofHeadline(ledgerState);
  const outcomeColor =
    headline.direction === 'down'
      ? 'text-[var(--color-down)]'
      : headline.direction === 'up'
        ? 'text-[var(--color-up)]'
        : 'text-[var(--foreground)]';

  const net = eq?.netExpectancyR ?? null;

  return (
    <section
      data-testid="proof-hero"
      className="mx-auto grid max-w-[1360px] items-start gap-x-12 gap-y-4 px-4 pb-16 pt-3 sm:gap-y-8 sm:px-6 sm:pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr] lg:px-10"
    >
      <div className="lg:pt-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Open trading research lab
          {hasMeasuredTrades ? ` · ${trades.toLocaleString('en-US')} eligible sized candidates` : ''}
        </p>

        <h1 className="mt-1.5 max-w-[16ch] sm:mt-3 text-[2.125rem] font-semibold leading-[1.06] tracking-[-0.035em] sm:text-[3rem] xl:text-[3.5rem]">
          <span className="block">Test trading ideas.</span>{' '}
          <span className="block text-[var(--text-secondary)]">See where they fail after costs.</span>
        </h1>

        <p className="mt-3 max-w-md border-s-2 border-[var(--brand)] ps-4 text-base font-medium leading-6 sm:mt-7 sm:text-lg">
          Current finding: {headline.outcome}
          {net != null && (
            <span className={`block sm:mt-1 ${outcomeColor}`}>
              <span className="text-xl sm:text-2xl">{formatMetric(net, { signed: true, suffix: 'R' })}</span>{' '}
              per trade
            </span>
          )}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2 max-sm:[&>a]:px-3 max-sm:[&>a]:text-sm sm:mt-7 sm:gap-3">
          <a href="/today" className="premium-button-primary">
            Open today&apos;s check
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
          <a href="/start" className="premium-button-secondary">
            Self-host TradeClaw
          </a>
        </div>
      </div>

      {/* Before the figures on phones, beside them on wide screens. */}
      <div>
        <p className="max-w-[56ch] text-base text-[var(--text-secondary)]">
          <HeroDescription ledgerState={ledgerState} trades={trades} />
        </p>
        <p className="mt-2 text-sm sm:mt-4 text-[var(--text-secondary)]">
          Self-hosted, MIT licensed, open data.
        </p>
      </div>

      <div className="lab-plate -mx-4 border-x-0 sm:mx-0 sm:border-x lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 className="px-4 pt-3 text-base font-semibold sm:px-6 sm:pt-5">What costs did to the record</h2>

        {eq && hasMeasuredTrades ? (
          <>
            <p className="px-4 text-sm sm:px-6">R = the amount planned to risk on one trade.</p>
            <dl
              aria-label="Before modeled costs minus modeled fees and slippage equals after modeled costs"
              className="mt-1 px-4 pb-2 sm:mt-3 sm:pb-4 sm:grid sm:grid-cols-[1fr_1.25fr_1fr] sm:gap-x-4 sm:px-6"
            >
              <EquationTerm
                label="Before modeled costs, per trade"
                value={eq.expectancyR != null ? formatMetric(eq.expectancyR, { signed: true, suffix: 'R' }) : '—'}
              />
              <EquationTerm
                operator="−"
                label="Modeled fees + slippage, per trade"
                value={displayedCostR != null ? formatMetric(displayedCostR, { suffix: 'R' }) : '—'}
                detail={eq.roundTripCostPct != null ? `≈ ${eq.roundTripCostPct}% of trade size` : undefined}
              />
              <EquationTerm
                operator="="
                label="After modeled costs, per trade"
                value={net != null ? formatMetric(net, { signed: true, suffix: 'R' }) : '—'}
                tone={net == null ? 'plain' : net < 0 ? 'down' : 'up'}
              />
            </dl>
            <EvidenceChart />
            <div className="border-t border-[var(--lab-line)] px-4 py-3 text-sm sm:px-6">
              <dl>
                <div className="flex items-baseline justify-between gap-4">
                  <dt>Separate simulation: compounded result (1% risk per trade)</dt>
                  <dd
                    className={`shrink-0 text-base font-medium ${
                      eq.totalReturn < 0 ? 'text-[var(--color-down)]' : 'text-[var(--color-up)]'
                    }`}
                  >
                    {formatMetric(eq.totalReturn, {
                      decimals: fractionDigits(eq.totalReturn),
                      signed: true,
                      suffix: '%',
                    })}
                  </dd>
                </div>
              </dl>
              <p className="mt-1 max-w-[72ch] text-xs text-[var(--text-secondary)]">
                Takes every eligible signal in time order and risks 1% of current modeled equity on
                each, so results compound. A hypothetical model output, not an account.
              </p>
            </div>
            <div className="border-t border-[var(--lab-line)] px-4 py-3 text-sm sm:px-6">
              <p className="flex flex-wrap items-center gap-x-5 text-xs text-[var(--text-secondary)]">
                <a href="/methodology" className="text-link inline-flex min-h-11 items-center pointer-fine:min-h-6">
                  Calculation methodology
                </a>
                <span className="inline-flex items-center gap-x-3">
                  Raw JSON:
                  <a
                    href="/api/signals/equity?summaryOnly=1&scope=pro"
                    aria-label="Raw JSON: summary"
                    className="text-link inline-flex min-h-11 items-center pointer-fine:min-h-6"
                  >
                    summary
                  </a>
                  <a
                    href="/api/research/cost-field"
                    aria-label="Raw JSON: every trade"
                    className="text-link inline-flex min-h-11 items-center pointer-fine:min-h-6"
                  >
                    every trade
                  </a>
                </span>
              </p>
            </div>
          </>
        ) : (
          <p className="max-w-xl px-4 pb-6 pt-3 text-base sm:px-6" data-testid="proof-ledger-empty">
            {eq
              ? 'No resolved, position-sized trades are available in this environment yet. '
              : 'The public modeled-cost dataset is temporarily unavailable. '}
            Inspect the{' '}
            <a href="/track-record" className="text-link">
              eligible signal record
            </a>{' '}
            or the{' '}
            <a href="/api/signals/equity?summaryOnly=1&scope=pro" className="text-link">
              raw summary
            </a>{' '}
            instead of placeholder results.
          </p>
        )}
      </div>
    </section>
  );
}
