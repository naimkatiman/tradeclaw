'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import type { Locale, Translations } from '../../lib/translations';
import { LocaleSwitcher } from './locale-switcher';

const STEP_CODES = [
  '/track-record → /methodology',
  '/screener → /backtest',
  'docker compose up -d',
];

const DEPLOY_COMMANDS = [
  'git clone https://github.com/naimkatiman/tradeclaw.git',
  'cd tradeclaw',
  'cp .env.example .env',
  'docker compose up -d',
];

export function LocalizedLanding({ t, locale }: { t: Translations; locale: Locale }) {
  const [faqOpen, setFaqOpen] = useState<number | null>(0);
  const handleFaqToggle = useCallback((index: number) => {
    setFaqOpen((current) => current === index ? null : index);
  }, []);

  return (
    <>
      <section className="px-4 pb-16 pt-24 sm:px-6 sm:pt-28 lg:px-10">
        <div className="mx-auto grid w-full max-w-[1360px] items-end gap-x-12 gap-y-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div>
            <LocaleSwitcher current={locale} />
            <p className="mt-8 text-sm text-[var(--text-secondary)]">{t.hero.badge}</p>
            <h1 className="mt-4 max-w-4xl text-[2.5rem] font-semibold leading-[1.06] tracking-[-0.035em] sm:text-[3.5rem] lg:text-[4.25rem] rtl:leading-[1.25] rtl:tracking-normal">
              {t.hero.headline}{' '}
              <span className="text-[var(--brand)]">{t.hero.headlineAccent}</span>{' '}
              {t.hero.headlineSuffix}
            </h1>
            <p className="mt-6 max-w-2xl text-base text-[var(--text-secondary)] sm:text-lg sm:leading-8">
              {t.hero.subheadline}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/track-record" className="premium-button-primary">
                {t.hero.ctaPrimary}
                <span aria-hidden="true">{locale === 'ar' ? '←' : '→'}</span>
              </Link>
              <Link href="/dashboard" className="premium-button-secondary">
                {t.hero.ctaSecondary}
              </Link>
            </div>
          </div>

          <aside className="lab-plate p-6 text-start sm:p-8">
            <p className="text-xl font-semibold text-[var(--color-down)]">{t.hero.signalFeed}</p>
            <p className="mt-3 text-base">{t.socialProof.stats[0]?.description}</p>
          </aside>
        </div>
      </section>

      <section id="how-it-works" className="px-4 py-16 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-[1360px] border-t border-[var(--border-strong)] pt-8">
          <p className="text-sm text-[var(--text-secondary)]">{t.howItWorks.badge}</p>
          <div className="mt-2 grid gap-4 lg:grid-cols-[1fr_1fr] lg:items-end">
            <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em] sm:text-4xl rtl:tracking-normal">
              {t.howItWorks.title}
              {t.howItWorks.titleAccent}
            </h2>
            <p className="max-w-xl text-base text-[var(--text-secondary)] lg:justify-self-end">
              {t.howItWorks.subtitle}
            </p>
          </div>

          <ol className="mt-10 grid gap-x-10 md:grid-cols-3">
            {t.howItWorks.steps.map((step, index) => (
              <li key={step.title} className="flex flex-col border-t border-[var(--border)] py-6">
                <h3 className="text-xl font-semibold">
                  <span className="me-3 font-mono font-medium text-[var(--brand)]">{index + 1}</span>
                  {step.title}
                </h3>
                <p className="mt-3 text-base text-[var(--text-secondary)]">{step.description}</p>
                <code dir="ltr" className="mt-4 block break-words text-start font-mono text-sm">
                  {STEP_CODES[index]}
                </code>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6 lg:px-10">
        <div className="mx-auto grid max-w-[1360px] gap-x-12 gap-y-8 border-t border-[var(--border-strong)] pt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <p className="text-sm text-[var(--text-secondary)]">{t.faq.badge}</p>
            <h2 className="mt-2 text-3xl font-semibold leading-tight tracking-[-0.025em] sm:text-4xl rtl:tracking-normal">
              {t.faq.title}
              {t.faq.titleAccent}
            </h2>
          </div>
          <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {t.faq.items.map((faq, index) => {
              const isOpen = faqOpen === index;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    className="flex min-h-16 w-full items-center justify-between gap-4 py-4 text-start text-base font-semibold"
                    onClick={() => handleFaqToggle(index)}
                    aria-expanded={isOpen}
                  >
                    {faq.question}
                    <span aria-hidden="true" className="font-mono text-xl font-normal text-[var(--text-secondary)]">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen ? (
                    <p className="max-w-[68ch] pb-5 text-base text-[var(--text-secondary)]">{faq.answer}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="deploy" className="px-4 pb-24 pt-16 sm:px-6 lg:px-10">
        <div className="mx-auto grid max-w-[1360px] grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 border-t border-[var(--border-strong)] pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <p className="text-sm text-[var(--text-secondary)]">{t.deploy.badge}</p>
            <h2 className="mt-2 text-3xl font-semibold leading-tight tracking-[-0.025em] sm:text-4xl rtl:tracking-normal">
              {t.deploy.title} {t.deploy.titleAccent}
            </h2>
            <p className="mt-4 max-w-xl text-base text-[var(--text-secondary)]">{t.deploy.subtitle}</p>
            <p className="mt-3 max-w-xl text-sm text-[var(--text-secondary)]">{t.deploy.requirement}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/start" className="premium-button-primary">
                Docker Compose
              </Link>
              <a
                href="https://github.com/naimkatiman/tradeclaw"
                target="_blank"
                rel="noopener noreferrer"
                className="premium-button-secondary"
              >
                GitHub ↗
              </a>
            </div>
          </div>
          <div dir="ltr" className="lab-plate self-start text-start font-mono text-sm">
            <div className="border-b border-[var(--lab-line)] px-5 py-3 text-[var(--text-secondary)]">
              docker-compose.yml
            </div>
            <ol className="space-y-2 overflow-x-auto p-5">
              {DEPLOY_COMMANDS.map((command) => (
                <li key={command} className="break-words">
                  <span className="text-[var(--brand)]">$</span> {command}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
