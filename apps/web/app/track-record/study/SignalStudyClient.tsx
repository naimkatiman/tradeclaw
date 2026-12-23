'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { EquityCurve } from '@/app/components/equity-curve';
import { TrailingWeekBandCallout } from '@/app/components/trailing-week-band-callout';
import { PageNavBar } from '@/components/PageNavBar';
import { useLocale } from '@/app/components/locale-provider';
import { symbolsForCategory, type CategoryFilter } from '@/app/lib/symbol-config';
import { getHtmlLanguage } from '@/lib/translations';
import { getTrackRecordTranslations } from '@/lib/product-i18n/track-record';
import { getTrackRecordWidgetTranslations } from '@/lib/product-i18n/track-record-widgets';
import { formatMessage } from '@/lib/product-i18n/format';
import {
  DEFAULT_STRATEGY_STUDY_ID,
  EXPERIMENT_SHELF,
  FEATURED_STRATEGY_STUDIES,
  STRATEGY_STUDY_SELECTION_POLICY,
  getStrategyStudy,
  strategyArtifactUrl,
  type StrategyStudyMetric,
  type StrategyStudyRecord,
  type StrategyStudyStatus,
} from '@/lib/strategy-study-catalog';
import {
  EvidenceFilters,
  EvidenceSurfaceNav,
  type EvidencePeriod,
  type EvidenceScope,
} from '../evidence-controls';

type EquityBand = 'all' | 'premium' | 'standard';

interface StudySummary {
  totalReturn: number;
  maxDrawdown: number;
  winRate: number;
  totalSignals: number;
  sizedTrades: number;
  expectancyR: number | null;
  netExpectancyR: number | null;
  breakEvenWinRate: number | null;
  avgCostR: number | null;
}

function parseEquityBand(raw: string | null): EquityBand {
  if (raw === 'premium' || raw === 'standard') return raw;
  return 'all';
}

function signedPercent(language: string, value: number): string {
  return new Intl.NumberFormat(language, {
    style: 'percent',
    signDisplay: 'always',
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function percent(language: string, value: number): string {
  return new Intl.NumberFormat(language, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value / 100);
}

function rMultiple(language: string, value: number): string {
  return `${new Intl.NumberFormat(language, {
    signDisplay: 'always',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)}R`;
}

function formatStudyMetric(language: string, metric: StrategyStudyMetric): string {
  if (metric.format === 'text') return String(metric.value);

  const value = Number(metric.value);
  const digits = metric.digits ?? 2;
  let formatted: string;

  switch (metric.format) {
    case 'signed-ratio-percent':
      formatted = new Intl.NumberFormat(language, {
        style: 'percent',
        signDisplay: 'always',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
      break;
    case 'ratio-percent':
      formatted = new Intl.NumberFormat(language, {
        style: 'percent',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
      break;
    case 'signed-percent-points':
      formatted = new Intl.NumberFormat(language, {
        style: 'percent',
        signDisplay: 'always',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value / 100);
      break;
    case 'percent-points':
      formatted = new Intl.NumberFormat(language, {
        style: 'percent',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value / 100);
      break;
    case 'integer':
      formatted = new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(value);
      break;
    case 'decimal':
    default:
      formatted = new Intl.NumberFormat(language, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
      break;
  }

  return `${formatted}${metric.suffix ?? ''}`;
}

function metricToneClass(tone: StrategyStudyMetric['tone']): string {
  if (tone === 'positive') return 'text-[var(--color-up)]';
  if (tone === 'negative') return 'text-[var(--color-down)]';
  return 'text-[var(--foreground)]';
}

/** The verdict is a word first; colour and a filled or open mark repeat it. */
function VerdictMark({ status, label }: { status: StrategyStudyStatus; label: string }) {
  const color = status === 'paper-pass'
    ? 'text-[var(--color-up)]'
    : status === 'inconclusive' ? 'text-[var(--warn)]' : 'text-[var(--color-down)]';
  return (
    <span className={`inline-flex items-center gap-2 font-medium ${color}`}>
      <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75">
        {status === 'paper-pass' && <path d="M1.5 6.5 4.5 9.5 10.5 2.5" />}
        {status === 'inconclusive' && <path d="M1.5 6h9" />}
        {status !== 'paper-pass' && status !== 'inconclusive' && <path d="m2 2 8 8M10 2 2 10" />}
      </svg>
      {label}
    </span>
  );
}

export function SignalStudyClient() {
  const { locale } = useLocale();
  const t = getTrackRecordTranslations(locale);
  const studyT = getTrackRecordWidgetTranslations(locale).equity;
  const language = getHtmlLanguage(locale);
  const numberFormatter = new Intl.NumberFormat(language);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [period, setPeriod] = useState<EvidencePeriod>('all');
  const [scope, setScope] = useState<EvidenceScope>('pro');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [summary, setSummary] = useState<StudySummary | null>(null);
  const [earliestTimestamp, setEarliestTimestamp] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const requestedBand = parseEquityBand(searchParams.get('band'));
  const band = scope === 'pro' ? requestedBand : 'all';
  const selectedStudy = getStrategyStudy(searchParams.get('strategy'));

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          period,
          scope,
          band,
          summaryOnly: '1',
        });
        if (category !== 'all') params.set('category', category);
        const response = await fetch(`/api/signals/equity?${params.toString()}`);
        if (!response.ok) {
          if (!cancelled) {
            setSummary(null);
            setEarliestTimestamp(null);
          }
          return;
        }
        const data = await response.json();
        if (cancelled) return;
        setSummary(data.summary ?? null);
        setEarliestTimestamp(
          typeof data.earliestTimestamp === 'number' ? data.earliestTimestamp : null,
        );
      } catch {
        if (!cancelled) {
          setSummary(null);
          setEarliestTimestamp(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [band, category, period, scope]);

  const categoryCaption = useMemo(() => {
    if (category === 'majors') {
      return formatMessage(t.categoryCaption.majors, {
        count: symbolsForCategory('majors').length,
      });
    }
    if (category === 'thematic') {
      return formatMessage(t.categoryCaption.thematic, {
        count: symbolsForCategory('thematic').length,
      });
    }
    if (scope === 'broadcast') return t.categoryCaption.broadcast;
    return t.categoryCaption.eligible;
  }, [category, scope, t]);

  const replaceQuery = useCallback((mutate: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    mutate(params);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  const handleBandChange = useCallback((nextBand: EquityBand) => {
    replaceQuery((params) => {
      if (nextBand === 'all') params.delete('band');
      else params.set('band', nextBand);
    });
  }, [replaceQuery]);

  const handleStudyChange = useCallback((study: StrategyStudyRecord) => {
    replaceQuery((params) => {
      if (study.id === DEFAULT_STRATEGY_STUDY_ID) params.delete('strategy');
      else params.set('strategy', study.id);
    });
  }, [replaceQuery]);

  const expectancy = summary?.netExpectancyR ?? summary?.expectancyR ?? null;
  const hasSizedStudy = Boolean(summary && summary.sizedTrades > 0);
  const sizedTradeNote = summary
    ? formatMessage(
        summary.sizedTrades !== summary.totalSignals
          ? summary.sizedTrades === 1 ? studyT.rStatsExcludedOne : studyT.rStatsExcludedMany
          : summary.sizedTrades === 1 ? studyT.rStatsAllOne : studyT.rStatsAllMany,
        {
          sized: numberFormatter.format(summary.sizedTrades),
          resolved: numberFormatter.format(summary.totalSignals),
        },
      )
    : null;

  return (
    <div className="premium-product-shell min-h-[100dvh] text-[var(--foreground)]">
      <PageNavBar />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6">
        <EvidenceSurfaceNav active="study" />

        <header className="mb-8 space-y-4">
          <div>
            <p className="mb-1 text-[var(--text-secondary)]">
              Modeled strategy studies / retrospective catalog
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Strategy Study Catalog
            </h1>
            <p className="mt-3 max-w-[70ch] text-base text-[var(--text-secondary)]">
              Seven fixed, artifact-backed strategy records are shown together. The default is the
              highest-evidence paper-pass, not the highest return found after testing. Failed, thin,
              superseded, and diagnostic runs remain in the experiment shelf below.
            </p>
          </div>
          <p className="note max-w-[90ch]" data-testid="selection-rule">
            <strong className="font-semibold text-[var(--warn)]">Selection rule:</strong>{' '}
            {STRATEGY_STUDY_SELECTION_POLICY} This catalog was assembled after the historical
            outcomes were known, so it is explicitly retrospective.
          </p>
          <dl className="flex flex-wrap gap-x-8 gap-y-3" data-testid="catalog-counts">
            <CatalogCount label="Featured records" value={FEATURED_STRATEGY_STUDIES.length} />
            <CatalogCount
              label="Frozen-gate paper-passes"
              value={FEATURED_STRATEGY_STUDIES.filter((study) => study.status === 'paper-pass').length}
            />
            <CatalogCount label="Committed JSON artifacts" value={EXPERIMENT_SHELF.length} />
          </dl>
        </header>

        <StrategyCatalog
          language={language}
          selectedStudy={selectedStudy}
          onSelect={handleStudyChange}
        />

        <ExperimentShelf />

        <section
          id="aggregate-signal-stream"
          className="mt-14 border-t border-[var(--border-strong)] pt-8"
          aria-labelledby="aggregate-study-title"
        >
          <div className="mb-5">
            <h2 id="aggregate-study-title" className="text-2xl font-semibold tracking-tight">
              {studyT.title}
            </h2>
            <p className="mt-2 font-medium text-[var(--color-down)]">Adverse result retained</p>
            <p className="mt-1 max-w-[75ch] text-[var(--text-secondary)]">
              This is the existing aggregate eligible-signal simulation, not the selected strategy
              above. It stays on the page so changing the default cannot erase the losing record.
              {` ${studyT.sequentialHint}`}
            </p>
          </div>

          <dl className="mb-8 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
            <StudyMetric
              label={studyT.sequentialResult}
              value={hasSizedStudy && summary ? signedPercent(language, summary.totalReturn) : '—'}
              tone={hasSizedStudy && summary && summary.totalReturn > 0 ? 'positive' : hasSizedStudy && summary && summary.totalReturn < 0 ? 'negative' : 'neutral'}
              loading={loading}
            />
            <StudyMetric
              label={studyT.simulatedMaxDrawdown}
              value={hasSizedStudy && summary ? `−${percent(language, summary.maxDrawdown)}` : '—'}
              tone={hasSizedStudy && summary && summary.maxDrawdown > 0 ? 'negative' : 'neutral'}
              loading={loading}
            />
            <StudyMetric
              label={studyT.expectancyNet}
              value={expectancy !== null ? rMultiple(language, expectancy) : '—'}
              tone={expectancy !== null && expectancy > 0 ? 'positive' : expectancy !== null && expectancy < 0 ? 'negative' : 'neutral'}
              loading={loading}
            />
            <StudyMetric
              label={studyT.resolvedSignals}
              value={summary ? numberFormatter.format(summary.totalSignals) : '—'}
              tone="neutral"
              loading={loading}
              detail={sizedTradeNote ?? undefined}
            />
          </dl>

          <EvidenceFilters
            period={period}
            onPeriodChange={setPeriod}
            earliestTimestamp={earliestTimestamp}
            scope={scope}
            onScopeChange={setScope}
            category={category}
            onCategoryChange={setCategory}
            t={t}
          />
          <p className="mb-6 text-[var(--text-secondary)]">{categoryCaption}</p>

          {scope === 'pro' && <TrailingWeekBandCallout category={category} />}

          <EquityCurve
            period={period}
            scope={scope}
            category={category}
            band={band}
            onBandChange={scope === 'pro' ? handleBandChange : undefined}
          />
        </section>

        <section className="border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-semibold">Evidence boundaries</h2>
          <p className="mt-1 max-w-[75ch] text-[var(--text-secondary)]">
            Strategy cards are historical modeled studies. The observed record remains the complete,
            source-backed signal population; the research ledger holds full specifications and verdicts.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/track-record" className="premium-button-secondary">
              {t.surfaces.recordLabel}
            </Link>
            <Link href="/research" className="premium-button-secondary">
              {t.surfaces.researchLabel}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}

function CatalogCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function StrategyCatalog({
  language,
  selectedStudy,
  onSelect,
}: {
  language: string;
  selectedStudy: StrategyStudyRecord;
  onSelect: (study: StrategyStudyRecord) => void;
}) {
  return (
    <section aria-labelledby="featured-strategy-studies">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="featured-strategy-studies" className="text-xl font-semibold">
          Compare the study records
        </h2>
        <p className="text-[var(--text-secondary)]">
          Fixed featured set / 7 of 7 visible, <span className="lowercase">DEFAULT: EVIDENCE RANK</span>
        </p>
      </div>

      <div className="grid border-y border-[var(--border-strong)] lg:grid-cols-[23rem_minmax(0,1fr)]">
        <div className="divide-y divide-[var(--border)] lg:border-e lg:border-[var(--border)]">
          {FEATURED_STRATEGY_STUDIES.map((study) => {
            const selected = study.id === selectedStudy.id;
            return (
              <button
                key={study.id}
                type="button"
                aria-pressed={selected}
                data-study-id={study.id}
                onClick={() => onSelect(study)}
                className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 border-s-[3px] py-3 pe-4 ps-3 text-start transition-colors focus-visible:outline-offset-[-2px] ${
                  selected
                    ? 'border-s-[var(--brand)] bg-[var(--surface-inset)]'
                    : 'border-s-transparent hover:bg-[var(--surface-inset)]'
                }`}
              >
                <span>
                  <span className="block font-semibold">{study.shortName}</span>
                  <span className="mt-0.5 block text-xs">
                    <VerdictMark status={study.status} label={study.statusLabel} />
                  </span>
                </span>
                <span className="max-w-36 text-end">
                  <span className={`block text-lg font-semibold tabular-nums ${metricToneClass(study.headline.tone)}`}>
                    <bdi dir="ltr">{formatStudyMetric(language, study.headline)}</bdi>
                  </span>
                  <span className="block text-xs text-[var(--text-secondary)]">{study.headline.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        <article
          className="border-t border-[var(--border-strong)] py-5 lg:border-t-0 lg:ps-8"
          data-testid="selected-strategy-study"
          aria-live="polite"
        >
          <VerdictMark status={selectedStudy.status} label={selectedStudy.statusLabel} />
          <h3 className="mt-1 text-2xl font-semibold tracking-tight">{selectedStudy.name}</h3>
          <p className="text-[var(--text-secondary)]">{selectedStudy.evidence}</p>

          <p className="mt-5">
            <span className={`block text-5xl font-semibold tabular-nums tracking-tight ${metricToneClass(selectedStudy.headline.tone)}`}>
              <bdi dir="ltr">{formatStudyMetric(language, selectedStudy.headline)}</bdi>
            </span>
            <span className="mt-1 block text-[var(--text-secondary)]">{selectedStudy.headline.label}</span>
          </p>

          <dl className="mt-5 grid grid-cols-2 gap-x-6 sm:grid-cols-4">
            {selectedStudy.metrics.map((metric) => (
              <div key={metric.label} className="flex flex-col border-t border-[var(--border)] py-3">
                <dt className="grow text-xs text-[var(--text-secondary)]">{metric.label}</dt>
                <dd className={`text-lg font-semibold tabular-nums ${metricToneClass(metric.tone)}`}>
                  <bdi dir="ltr">{formatStudyMetric(language, metric)}</bdi>
                </dd>
              </div>
            ))}
          </dl>

          <div className="note mt-3">
            <h4 className="font-semibold text-[var(--warn)]">Claim boundary</h4>
            <p>{selectedStudy.caveat}</p>
          </div>

          <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <StudyDefinition label="Universe" value={selectedStudy.universe} />
            <StudyDefinition label="Window" value={selectedStudy.window} />
            <StudyDefinition label="Rule" value={selectedStudy.rule} />
            <StudyDefinition label="Modeled costs" value={selectedStudy.costs} />
            <div className="sm:col-span-2">
              <StudyDefinition label="Frozen decision" value={selectedStudy.decision} />
            </div>
          </dl>

          <div className="mt-5 flex flex-wrap gap-2">
            <a
              href={strategyArtifactUrl(selectedStudy.artifactFile)}
              target="_blank"
              rel="noopener noreferrer"
              className="premium-button-secondary"
            >
              Inspect source JSON
            </a>
            <Link href="/research" className="premium-button-secondary">
              Read the full verdict
            </Link>
          </div>
        </article>
      </div>

    </section>
  );
}

function StudyDefinition({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

function ExperimentShelf() {
  return (
    <details className="group mt-8 border-y border-[var(--border)]" data-testid="experiment-shelf">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 marker:hidden">
        <span>
          <span className="block font-semibold">
            Experiment shelf - all {EXPERIMENT_SHELF.length} committed JSON artifacts
          </span>
          <span className="block text-[var(--text-secondary)]">
            Failures, diagnostics, duplicate predecessors, and zero-cost references stay one click away.
          </span>
        </span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--text-secondary)] group-open:rotate-180" />
      </summary>

      <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {EXPERIMENT_SHELF.map((entry) => (
          <li key={entry.file} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto]">
            <span className="tabular-nums text-[var(--text-secondary)]">{entry.runDate}</span>
            <div>
              <span className="font-medium">{entry.label}</span>
              <span className="text-[var(--text-secondary)]">
                {' · '}
                {entry.disposition === 'featured-source' ? 'featured source' : 'shelved'}
              </span>
              <p className="max-w-[75ch] text-[var(--text-secondary)]">{entry.reason}</p>
            </div>
            <a
              href={strategyArtifactUrl(entry.file)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`JSON: ${entry.label}`}
              className="text-link inline-flex min-h-11 items-center self-start pointer-fine:min-h-0"
            >
              JSON
            </a>
          </li>
        ))}
      </ul>
      <p className="max-w-[90ch] border-t border-[var(--border)] py-4 text-[var(--text-secondary)]">
        Shelf order is reverse chronological, not return-ranked. Individual variants that share one
        artifact remain inspectable inside that JSON. The append-only ledger is on the{' '}
        <a
          href="https://github.com/naimkatiman/tradeclaw/blob/main/docs/research/experiments/REGISTRY.md"
          target="_blank"
          rel="noopener noreferrer"
          className="text-link"
        >
          experiment registry
        </a>
        .
      </p>
    </details>
  );
}

function StudyMetric({
  label,
  value,
  tone,
  loading,
  detail,
}: {
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'neutral';
  loading: boolean;
  detail?: string;
}) {
  const toneClass = tone === 'positive'
    ? 'text-[var(--color-up)]'
    : tone === 'negative'
      ? 'text-[var(--color-down)]'
      : 'text-[var(--foreground)]';

  return (
    <div className="flex flex-col border-t border-[var(--border)] pt-3">
      <dt className="text-[var(--text-secondary)]">{label}</dt>
      <dd>
        <bdi dir="ltr" className={`block text-3xl font-semibold tabular-nums ${loading ? 'opacity-40' : toneClass}`}>
          {loading ? '…' : value}
        </bdi>
        {detail && <span className="block text-xs text-[var(--text-secondary)]">{detail}</span>}
      </dd>
    </div>
  );
}
