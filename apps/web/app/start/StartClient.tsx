'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Settings,
  BarChart2,
  CheckCircle,
  Copy,
  Check,
  ChevronRight,
  ChevronLeft,
  Star,
  ExternalLink,
  Terminal,
  Rocket,
} from 'lucide-react';

const STORAGE_KEY = 'tc-start-progress';

interface StepProgress {
  currentStep: number;
  completedSteps: number[];
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button
      onClick={handleCopy}
      className="inline-flex min-h-11 items-center gap-1.5 px-3 text-[var(--text-secondary)] hover:text-[var(--foreground)]"
    >
      {copied ? <Check className="w-3 h-3 text-[var(--color-up)]" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied!' : (label ?? 'Copy')}
    </button>
  );
}

function CodeBlock({ code, language = 'bash' }: { code: string; language?: string }) {
  return (
    <div className="lab-plate relative mt-3 overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--lab-line)] ps-4">
        <span className="text-[var(--text-secondary)] font-mono">{language}</span>
        <CopyButton text={code} />
      </div>
      <pre className="p-4 text-sm font-mono overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
        {code}
      </pre>
    </div>
  );
}

function TabCodeBlock({ tabs }: { tabs: { label: string; code: string; language?: string }[] }) {
  const [active, setActive] = useState(0);
  return (
    <div className="lab-plate mt-3 overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--lab-line)]">
        <div className="flex">
          {tabs.map((tab, i) => (
            <button
              key={tab.label}
              onClick={() => setActive(i)}
              className={`min-h-11 px-4 text-start font-medium ${
                active === i
                  ? 'border-b-2 border-[var(--brand)] text-[var(--foreground)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--foreground)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="pr-3">
          <CopyButton text={tabs[active].code} />
        </div>
      </div>
      <pre className="p-4 text-sm font-mono overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
        {tabs[active].code}
      </pre>
    </div>
  );
}

function Step1() {
  return (
    <div className="space-y-4">
      <p className="text-base text-[var(--text-secondary)]">
        Clone the TradeClaw repository from GitHub to get started. No npm install needed yet — just clone and enter the
        directory.
      </p>
      <CodeBlock code={`git clone https://github.com/naimkatiman/tradeclaw\ncd tradeclaw`} />
      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4">
        <CheckCircle className="w-5 h-5 text-[var(--text-secondary)] flex-shrink-0 mt-0.5" />
        <div>
          <p className="font-medium">You should see:</p>
          <p className="text-[var(--text-secondary)] mt-1">
            A <code className="text-[var(--foreground)]">tradeclaw/</code> folder with{' '}
            <code className="text-[var(--foreground)]">apps/</code>, <code className="text-[var(--foreground)]">packages/</code>, and{' '}
            <code className="text-[var(--foreground)]">docker-compose.yml</code>
          </p>
        </div>
      </div>
      <a
        href="https://github.com/naimkatiman/tradeclaw"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 text-[var(--text-secondary)] min-h-11 hover:text-[var(--foreground)]"
      >
        <ExternalLink className="w-4 h-4" />
        View on GitHub
      </a>
    </div>
  );
}

function Step2() {
  return (
    <div className="space-y-4">
      <p className="text-base text-[var(--text-secondary)]">
        Docker Compose reads the root environment file. Copy the template, then set the required database and signing
        secrets before starting the stack.
      </p>
      <CodeBlock
        code={`cp .env.example .env

# Required in .env:
# DB_PASSWORD
# USER_SESSION_SECRET
# AUTH_SECRET`}
      />
      <div className="mt-4 border-t border-[var(--border)] pt-4">
        <p className="font-medium mb-3">Optional: Add Telegram notifications</p>
        <CodeBlock
          code={`# In .env
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_FREE_CHANNEL_ID=your_channel_id
TELEGRAM_WEBHOOK_SECRET=your_random_secret
CRON_SECRET=your_cron_secret`}
        />
        <p className="text-[var(--text-secondary)] mt-2">
          Get a bot token from{' '}
          <a
            href="https://t.me/BotFather"
            target="_blank"
            rel="noopener noreferrer"
            className="text-link text-[var(--foreground)]"
          >
            @BotFather
          </a>{' '}
          on Telegram. The Node server starts an internal sync timer, but cron routes fail closed unless CRON_SECRET is
          configured. Telegram fan-out runs only in its configured UTC slots and still depends on valid bot and channel
          values. Skip these values to run without Telegram delivery.
        </p>
      </div>
      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4">
        <Settings className="w-5 h-5 text-[var(--text-secondary)] flex-shrink-0 mt-0.5" />
        <p className="text-[var(--text-secondary)]">
          No API keys are required for the default public-data paths. The market-data hub is used when configured, with
          Binance for crypto and Stooq for forex/metals as fallbacks. Synthetic candles are labeled and excluded from
          the public signal list.
        </p>
      </div>
    </div>
  );
}

function Step3() {
  return (
    <div className="space-y-4">
      <p className="text-base text-[var(--text-secondary)]">
        Choose how to run TradeClaw locally. Docker Compose is the repository&apos;s documented self-host path and
        builds the application plus its PostgreSQL, Redis, migration, and WebSocket services.
      </p>
      <TabCodeBlock
        tabs={[
          {
            label: 'Docker Compose (recommended)',
            code: `docker compose up -d --build

# Inspect container state
docker compose ps

# Verify the web process responds
curl http://localhost:3000/api/health`,
          },
          {
            label: 'Developer mode',
            code: `npm install

# Export an accessible PostgreSQL DATABASE_URL in your shell and set
# USER_SESSION_SECRET in apps/web/.env.local before starting the app.
npm run migrate --workspace=apps/web
npm run dev --workspace=apps/web

# App runs at http://localhost:3000`,
          },
        ]}
      />
      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4">
        <Terminal className="w-5 h-5 text-[var(--text-secondary)] flex-shrink-0 mt-0.5" />
        <div>
          <p className="font-medium">Health check:</p>
          <p className="text-[var(--text-secondary)] mt-1">
            Confirm that the JSON response contains{' '}
            <code className="text-[var(--foreground)]">&quot;status&quot;: &quot;ok&quot;</code>. Version, uptime, timestamp,
            Node version, and build values are runtime-specific.
          </p>
        </div>
      </div>
      <p className="text-[var(--text-secondary)]">
        Docker mode requires Docker Engine with the Compose plugin. Developer mode requires Node.js 20+, npm, and
        PostgreSQL. The default app port is 3000 and can be changed with APP_PORT in Docker mode.
      </p>
    </div>
  );
}

function Step4() {
  return (
    <div className="space-y-4">
      <p className="text-base text-[var(--text-secondary)]">
        Once the health check passes, inspect what data is actually available before relying on any analytical output.
      </p>
      <div className="border-t border-[var(--border)]">
        {[
          {
            href: '/dashboard',
            label: 'Signal Dashboard',
            desc: 'Observed-data analytical signals when upstream OHLCV is available',
          },
          {
            href: '/api/signals',
            label: 'REST API',
            desc: 'Inspect signals together with their source and data-quality fields',
          },
          {
            href: '/backtest',
            label: 'Backtest',
            desc: 'Modeled historical simulations with configurable cost and exit assumptions',
          },
          {
            href: '/screener',
            label: 'Screener',
            desc: 'Review indicator states for assets with available market data',
          },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group flex flex-col border-b border-[var(--border)] py-3 hover:bg-[var(--surface-inset)]"
          >
            <span className="font-medium underline decoration-[var(--border-strong)] underline-offset-4 group-hover:text-[var(--brand)]">
              {item.label}
            </span>
            <span className="text-[var(--text-secondary)]">{item.desc}</span>
          </Link>
        ))}
      </div>
      <CodeBlock
        code={`# Fetch currently available analytical signals
curl "http://localhost:3000/api/signals?symbol=BTCUSD&timeframe=H1"`}
      />
      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4">
        <BarChart2 className="w-5 h-5 text-[var(--text-secondary)] flex-shrink-0 mt-0.5" />
        <p className="text-[var(--text-secondary)]">
          The Node runtime attempts its sync route on a nominal five-minute interval. Signal freshness is not
          guaranteed: cron authentication, process uptime, upstream data, and route failures can delay or empty the
          result. Modeled backtest results are not live trading performance.
        </p>
      </div>
    </div>
  );
}

function Step5({ stars }: { stars: number | null }) {
  const [copiedTweet, setCopiedTweet] = useState(false);

  const tweet = `I set up TradeClaw, an MIT-licensed self-hostable market-analysis app. It derives analytical signals from observed OHLCV when available and includes modeled historical backtests with explicit assumptions.\n\nhttps://github.com/naimkatiman/tradeclaw`;
  const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(tweet)}`;

  const redditPost = `I set up TradeClaw, an MIT-licensed self-hostable market-analysis application. It computes technical analytical signals from observed OHLCV when available. Its historical backtests are modeled simulations whose costs and exits depend on configuration, not live portfolio results. https://github.com/naimkatiman/tradeclaw`;
  const redditUrl = `https://www.reddit.com/r/algotrading/submit?title=TradeClaw%20-%20Self-Hostable%20Market%20Analysis&text=${encodeURIComponent(redditPost)}`;

  return (
    <div className="space-y-4">
      <p className="text-base text-[var(--text-secondary)]">
        If your health check and data-source fields look correct, you can share the repository using the factual draft
        below.
      </p>

      {/* GitHub Star CTA */}
      <div className="border-y border-[var(--border)] py-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="font-medium">Star on GitHub</p>
            <p className="text-[var(--text-secondary)] mt-0.5">
              {stars === null ? 'Current star count unavailable' : `${stars} stars reported by the GitHub API`}
            </p>
          </div>
          <a
            href="https://github.com/naimkatiman/tradeclaw"
            target="_blank"
            rel="noopener noreferrer"
            className="premium-button-secondary"
          >
            <Star className="w-4 h-4" />
            Star on GitHub
          </a>
        </div>
      </div>

      {/* Share kit */}
      <div className="space-y-2">
        <p className="font-medium">Share your setup</p>
        <div className="lab-plate p-4">
          <p className="whitespace-pre-wrap">{tweet}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={tweetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="premium-button-secondary"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Tweet this
            </a>
            <button
              onClick={() => {
                navigator.clipboard.writeText(tweet);
                setCopiedTweet(true);
                setTimeout(() => setCopiedTweet(false), 2000);
              }}
              className="premium-button-secondary"
            >
              {copiedTweet ? <Check className="w-3.5 h-3.5 text-[var(--color-up)]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedTweet ? 'Copied!' : 'Copy'}
            </button>
            <a
              href={redditUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="premium-button-secondary"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Reddit
            </a>
          </div>
        </div>
      </div>

      <div className="flex items-start gap-3 border-t border-[var(--border)] pt-4">
        <Rocket className="w-5 h-5 text-[var(--text-secondary)] flex-shrink-0 mt-0.5" />
        <p className="text-[var(--text-secondary)]">
          Explore the full feature set:{' '}
          <Link href="/dashboard" className="text-link text-[var(--foreground)]">
            dashboard
          </Link>
          ,{' '}
          <Link href="/plugins" className="text-link text-[var(--foreground)]">
            plugins
          </Link>
          ,{' '}
          <Link href="/backtest" className="text-link text-[var(--foreground)]">
            backtest
          </Link>
          ,{' '}
          <Link href="/api-docs" className="text-link text-[var(--foreground)]">
            API docs
          </Link>
          , and{' '}
          <Link href="/docs" className="text-link text-[var(--foreground)]">
            full documentation
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

const STEPS_META = [
  { title: 'Clone Repository', subtitle: 'Get the code from GitHub' },
  { title: 'Configure', subtitle: 'Set required environment values' },
  { title: 'Run', subtitle: 'Build and start TradeClaw locally' },
  { title: 'Inspect Data', subtitle: 'Check source quality and modeled outputs' },
  { title: 'Share', subtitle: 'Use factual public copy' },
];

export default function StartClient() {
  const [currentStep, setCurrentStep] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [stars, setStars] = useState<number | null>(null);
  const [isResuming, setIsResuming] = useState(false);

  // Load progress from localStorage
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const progress: StepProgress = JSON.parse(saved);
        if (progress.currentStep > 0 || progress.completedSteps.length > 0) {
          timer = setTimeout(() => setIsResuming(true), 0);
        }
      }
    } catch {
      /* ignore */
    }
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    // Fetch stars
    fetch('/api/github-stars')
      .then((r) => r.json())
      .then((d: { stars?: unknown }) => {
        if (typeof d.stars === 'number' && Number.isSafeInteger(d.stars) && d.stars >= 0) setStars(d.stars);
      })
      .catch(() => {});
  }, []);

  const saveProgress = useCallback((step: number, completed: number[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ currentStep: step, completedSteps: completed }));
    } catch {
      /* ignore */
    }
  }, []);

  const handleResume = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const progress: StepProgress = JSON.parse(saved);
        setCurrentStep(progress.currentStep);
        setCompletedSteps(progress.completedSteps);
      }
    } catch {
      /* ignore */
    }
    setIsResuming(false);
  };

  const handleStartFresh = () => {
    localStorage.removeItem(STORAGE_KEY);
    setCurrentStep(0);
    setCompletedSteps([]);
    setIsResuming(false);
  };

  const goToStep = (step: number) => {
    // Mark current step as completed when moving forward
    if (step > currentStep) {
      const newCompleted = [...completedSteps];
      for (let i = currentStep; i < step; i++) {
        if (!newCompleted.includes(i)) newCompleted.push(i);
      }
      setCompletedSteps(newCompleted);
      saveProgress(step, newCompleted);
    } else {
      saveProgress(step, completedSteps);
    }
    setCurrentStep(step);
  };

  const stepComponents = [
    <Step1 key="s1" />,
    <Step2 key="s2" />,
    <Step3 key="s3" />,
    <Step4 key="s4" />,
    <Step5 key="s5" stars={stars} />,
  ];

  const current = STEPS_META[currentStep];
  const isLast = currentStep === STEPS_META.length - 1;

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-24 sm:px-6">
        {/* Header */}
        <div className="mb-10">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Get Started with TradeClaw</h1>
          <p className="mt-3 text-lg text-[var(--text-secondary)]">
            Build a self-hosted market-analysis instance and verify its data sources
          </p>
        </div>

        {/* Resume banner */}
        {isResuming && (
          <div className="note mb-8 flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
            <div>
              <p className="text-sm font-medium text-[var(--foreground)]">You were in the middle of setup</p>
              <p className="text-[var(--text-secondary)]">Continue where you left off?</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleResume}
                className="premium-button-primary"
              >
                Resume
              </button>
              <button
                onClick={handleStartFresh}
                className="premium-button-secondary"
              >
                Start fresh
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-x-14 gap-y-8 md:grid-cols-[14rem_minmax(0,1fr)]">
          {/* Steps: a list on desktop, five numbered tabs on phones */}
          <nav aria-label="Steps" className="md:sticky md:top-24 md:self-start">
            <p className="mb-2 text-[var(--text-secondary)]">
              Step {currentStep + 1} of {STEPS_META.length}
              <span className="md:hidden">. Verify before continuing</span>
            </p>
            <ol className="grid grid-cols-5 gap-1 md:block md:border-t md:border-[var(--border-strong)]">
              {STEPS_META.map((step, i) => {
                const isCompleted = completedSteps.includes(i);
                const isCurrent = currentStep === i;
                return (
                  <li key={step.title} className="md:border-b md:border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => setCurrentStep(i)}
                      aria-current={isCurrent ? 'step' : undefined}
                      aria-label={`Step ${i + 1}: ${step.title}${isCompleted ? ', done' : ''}`}
                      className={`flex min-h-11 w-full items-center justify-center gap-3 border-t-2 md:justify-start md:border-s-2 md:border-t-0 md:ps-3 ${
                        isCurrent
                          ? 'border-[var(--brand)] font-semibold'
                          : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--foreground)] md:border-transparent'
                      }`}
                    >
                      <span className="tabular-nums">{i + 1}</span>
                      <span className="hidden md:inline">{step.title}</span>
                      {isCompleted && <Check className="h-4 w-4 md:ms-auto" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{current.title}</h2>
            <p className="mb-5 text-lg text-[var(--text-secondary)]">{current.subtitle}</p>

            {stepComponents[currentStep]}

            <div className="mt-8 flex items-center justify-between gap-4 border-t border-[var(--border)] pt-5">
              <button
                type="button"
                onClick={() => goToStep(currentStep - 1)}
                disabled={currentStep === 0}
                className="premium-button-secondary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              {isLast ? (
                <Link href="/dashboard" className="premium-button-primary">
                  Open Dashboard
                  <ChevronRight className="h-4 w-4" />
                </Link>
              ) : (
                <button type="button" onClick={() => goToStep(currentStep + 1)} className="premium-button-primary">
                  Next Step
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Bottom links */}
            <div className="mt-6 flex flex-wrap gap-x-6">
              <Link href="/docs" className="text-link inline-flex min-h-11 items-center">
                Full documentation
              </Link>
              <Link href="/api-docs" className="text-link inline-flex min-h-11 items-center">
                API reference
              </Link>
              <a
                href="https://github.com/naimkatiman/tradeclaw/discussions"
                target="_blank"
                rel="noopener noreferrer"
                className="text-link inline-flex min-h-11 items-center"
              >
                GitHub Discussions
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
