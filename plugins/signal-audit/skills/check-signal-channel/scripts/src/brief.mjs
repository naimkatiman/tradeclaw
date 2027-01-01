/**
 * The short answer, for AI assistants and scripts: what a follower got, how sure
 * we can be, and what to look at next, in a few kilobytes. The full audit (every
 * call, the equity curve) stays in audit.json and report.html.
 */
import { redFlags, verdict, ifMissingWereLosses, EDITS_UNMARKED } from './report.mjs';
import { roundTripCostPct } from './costs.mjs';

export { ifMissingWereLosses };

/** Below this many scored calls a result says little either way. */
export const MIN_SCORED = 30;

const round = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)) : null);
const cut = (v) => (typeof v === 'string' && v.length > 120 ? `${v.slice(0, 119)}…` : v);
const day = (t) => (t == null ? null : new Date(t).toISOString().slice(0, 10));

/**
 * One word for the answer.
 * @param {any} audit
 */
export function briefStatus(audit) {
  const f = audit.scorecard.follower;
  if (!f.withR) return 'not_enough_data';
  // A small sample can still show a clear loss; only a gain needs enough calls to mean anything.
  if (f.avgNetR <= -0.02) return 'lost_after_costs';
  if (f.withR < MIN_SCORED) return 'too_few_calls';
  if (f.avgNetR < 0.02) return 'break_even';
  if (f.evidence?.status !== 'proven') return 'made_money_could_be_luck';
  // Beyond luck means beating random entries in the same market too, not just beating zero.
  if (f.random?.status === 'beats') return 'made_money_beyond_luck';
  if (f.random?.status === 'matches') return 'made_money_random_entries_did_as_well';
  if (f.random?.status === 'borderline') return 'made_money_too_close_to_random_to_tell';
  return 'made_money_not_compared_with_random';
}

/**
 * @param {any} audit  from runAudit / runAuditCore
 * @param {{ title?: string, channel?: any, skipped?: any[], demo?: boolean, input?: string }} [meta]
 */
export function briefAudit(audit, { title = null, channel = {}, demo = false, input = null } = {}) {
  const s = audit.scorecard;
  const f = s.follower;
  const p = s.posted;
  const status = briefStatus(audit);
  const noStop = Math.round(s.calls * (1 - s.withStopPct));
  const priced = audit.rows.filter((r) => r.result.follower.status !== 'no-data').length;
  // Source names only ("Binance", "Yahoo"), not one entry per market, so the answer stays small.
  const feeds = [...new Set(audit.rows.filter((r) => r.feed.name !== 'none').map((r) => (r.feed.name === 'your candles' ? 'your candles' : r.feed.name.split(' ')[0])))];
  const classes = [...new Set(audit.rows.map((r) => r.call.market.assetClass))];
  const missing = channel.missingIds ?? 0;

  const warnings = [];
  if (demo) warnings.push('Synthetic demo: invented calls on generated prices, not a real channel.');
  if (f.withR && f.withR < MIN_SCORED && status !== 'too_few_calls') warnings.push(`Only ${f.withR} calls could be scored; under ${MIN_SCORED} is a small sample.`);
  if (status === 'too_few_calls') warnings.push(`Only ${f.withR} calls could be scored; under ${MIN_SCORED} is too few to judge either way.`);
  if (noStop) warnings.push(`${noStop} of ${s.calls} calls had no stop loss. They are left out of the averages, but copying them risks more than any figure here shows.`);
  if (audit.feedErrors.length) warnings.push(`No prices for ${audit.feedErrors.length} call(s), e.g. ${audit.feedErrors[0].symbol}: ${audit.feedErrors[0].error}`);
  if (channel.editsMarked === false) warnings.push(EDITS_UNMARKED);
  if (channel.source === 'web' && channel.complete === false) warnings.push("Only the channel's newest posts were read from its public page; older calls are not in this audit.");

  return {
    tool: 'tradeclaw-signal-audit',
    status,
    summary: verdict(audit),
    ...(demo ? { synthetic: true } : {}),
    channel: cut(title),
    input: cut(input),
    period: audit.period ? { from: day(audit.period.from), to: day(audit.period.to) } : null,
    calls: {
      found: s.calls,
      priced,
      scored: f.withR,
      no_stop: noStop,
      edited: s.edited,
      missing_posts: missing,
      repeats_counted_once: audit.repeats?.length ?? 0,
    },
    follower: {
      avg_r_after_costs: round(f.avgNetR),
      // Rough 95% range for the average, each day's calls taken together; null with under 20
      // scored calls, 10 days or no losing call. Not a guarantee: the status above is the check.
      avg_r_after_costs_rough_range: f.netRRange ? f.netRRange.map((x) => round(x)) : null,
      win_rate: round(f.winRate),
      win_rate_counting_no_stop_calls: round(f.winRateAll),
      account_change: round(f.equityEnd - 1),
      risk_per_call_pct: audit.options.riskPerTradePct,
      worst_drawdown: round(f.maxDrawdown),
      fill_delay_seconds: audit.options.fillDelaySec,
    },
    as_posted: { avg_r_after_costs: round(p.avgNetR), win_rate: round(p.winRate) },
    luck_test: f.evidence ? { status: f.evidence.status, chance_if_no_edge: round(f.evidence.luck, 4), signals: f.evidence.signals } : null,
    random_entries: f.random && f.random.status !== 'none'
      ? { status: f.random.status, random_avg_r: round(f.random.random), share_as_good: round(f.random.share), rounds: f.random.rounds }
      : null,
    red_flags: redFlags(audit, channel),
    warnings,
    costs: audit.options.costPct != null
      ? { round_trip_pct: audit.options.costPct }
      : { round_trip_pct_by_asset: Object.fromEntries(classes.map((c) => [c, roundTripCostPct(c)])) },
    prices_from: feeds,
    units: 'R = the result divided by the distance from entry to stop: +0.14R means 14% of the amount risked on a call.',
    next_step: status === 'not_enough_data'
      ? 'Give an export or CSV with stop losses, or candles with --candles DIR if prices could not be fetched.'
      : 'Run again without --brief to write report.html with every call, or open tradeclaw.win/audit in a browser.',
  };
}
