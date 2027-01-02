import { DEFAULT_ROUND_TRIP_COST_PCT } from './costs.mjs';
import { edgeSentence } from './edge.mjs';
import { randomSentence } from './random.mjs';

/** Said wherever the luck test is, until it also compares the calls with random entries. */
export const VS_ZERO = 'This compares the calls with zero, not with simply holding the market.';

/**
 * Render an audit: terminal text, a self-contained HTML report, an SVG badge.
 * Plain words, signs on every number, and the unfavourable reading shown
 * next to the favourable one.
 */

const pct = (x, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`);
const sign = (x, shown) => (Number(shown) === 0 ? '' : x >= 0 ? '+' : '−');
const sgnPct = (x, d = 0) => {
  if (x == null) return '–';
  const shown = Math.abs(x * 100).toFixed(d);
  return `${sign(x, shown)}${shown}%`;
};
const r2 = (x) => {
  if (x == null) return '–';
  const shown = Math.abs(x).toFixed(2);
  return `${sign(x, shown)}${shown}R`;
};
const day = (t) => (t == null ? '–' : new Date(t).toISOString().slice(0, 10));
const when = (t) => (t == null ? '–' : new Date(t).toISOString().slice(0, 16).replace('T', ' '));
const DAY = 86_400_000;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @typedef {{ name?: string | null, messages?: number, missingIds?: number, claimedWins?: number, claimedLosses?: number, noLossClaims?: { ref: string, time: number }[], unparsed?: number, [k: string]: unknown }} ChannelInfo
 * @typedef {{ title?: string, channel?: ChannelInfo, skipped?: Array<{ ref: string, reason: string }>, demo?: boolean, files?: string[] }} RenderMeta
 */

/** An HTML export cannot show edits, so say so rather than let "no edits" pass for a clean record. */
export const EDITS_UNMARKED = "This was Telegram's HTML export, which does not mark edited posts, so edits are not checked. Export the chat as JSON to see which calls were edited after posting.";

/**
 * The follower's average if every missing post had been a losing call: the worst
 * case for deleted posts, which leave no result to count.
 * @param {any} audit
 * @param {number} missing
 */
export function ifMissingWereLosses(audit, missing) {
  const f = audit.scorecard.follower;
  if (!missing || !f.withR || f.avgNetR == null) return null;
  const lossR = -1 - (f.avgCostR ?? 0);
  return (f.avgNetR * f.withR + lossR * missing) / (f.withR + missing);
}

/**
 * Red flags, most damaging first.
 * @param {any} audit
 * @param {ChannelInfo} [channel]
 * @returns {string[]}
 */
export function redFlags(audit, channel = {}) {
  const s = audit.scorecard;
  const flags = [];
  if (s.calls && s.withStopPct < 0.95) {
    const n = s.noStop;
    const times = n?.medianStopPct ? n.worstPct / n.medianStopPct : null;
    const worst = n && n.worstPct >= 0.01
      ? `; the furthest one went ${n.worstPct.toFixed(n.worstPct < 1 ? 2 : 1)}% against a follower while open (${n.worstSymbol}, ${day(n.worstTime)})${times != null && times >= 1.5 ? `, ${times.toFixed(1)} times the channel's usual stop distance` : ''}`
      : '';
    flags.push(`${pct(1 - s.withStopPct)} of calls had no stop loss${worst}`);
  }
  if (s.late.measured && s.late.over025Pct > 0.1) {
    flags.push(`a follower's entry was more than 0.25R worse than the posted entry on ${pct(s.late.over025Pct)} of calls (median ${r2(s.late.medianR)})`);
  }
  if (s.edited) flags.push(`${s.edited} call${s.edited === 1 ? ' was' : 's were'} edited after posting (Telegram keeps only the edited text)`);
  if (channel.missingIds) {
    const where = channel.source === 'web' ? "the channel's public page" : 'the export';
    // Missing ids are any posts, not only calls, so assume calls among them at the channel's own rate.
    const rate = channel.messages ? Math.min(1, s.calls / channel.messages) : 0;
    const asCalls = Math.round(channel.missingIds * rate);
    const worst = channel.filtered ? null : ifMissingWereLosses(audit, asCalls);
    const ifLost = worst != null && asCalls ? `; if ${asCalls === 1 ? 'one was a call' : `${asCalls} were calls`}, as often as in the rest of the channel, and ${asCalls === 1 ? 'it' : 'all'} lost, a follower's average would be ${r2(worst)} per call` : '';
    flags.push(`${channel.missingIds} message id${channel.missingIds === 1 ? ' is' : 's are'} missing from ${where}, which usually means deleted posts${ifLost}`);
  }
  if (channel.claimedWins != null && (channel.claimedWins || channel.claimedLosses)) {
    flags.push(`the channel posted ${channel.claimedWins} "target hit" update${channel.claimedWins === 1 ? '' : 's'} and ${channel.claimedLosses} "stop hit" update${channel.claimedLosses === 1 ? '' : 's'}, against ${s.posted.losses} measured losses`);
  }
  // A recap covers the week or so before it, so claims posted from a week before the first
  // call to a week after the last one are about the calls audited.
  const near = Array.isArray(channel.noLossClaims) && audit.period
    ? channel.noLossClaims.filter((c) => c.time >= audit.period.from - 7 * DAY && c.time <= audit.period.to + 7 * DAY)
    : [];
  if (near.length && s.posted.losses) {
    const refs = near.slice(0, 3).map((c) => c.ref).join(', ');
    flags.push(`${near.length} post${near.length === 1 ? '' : 's'} (${refs}${near.length > 3 ? ', ...' : ''}) list zero losses ("Total loss: 0"), while the calls in the same weeks, as posted, include ${s.posted.losses} loss${s.posted.losses === 1 ? '' : 'es'}`);
  }
  // Results posted as replies to a call: wins claimed on calls that hit the stop first, and
  // losing calls that got no result post at all. Only when the channel does reply to its
  // calls, because one that posts results without replying would make every loss look unmentioned.
  const cc = s.claimCheck;
  if (cc && cc.claimedWinButLost) {
    const n = cc.claimedWinButLost;
    flags.push(`${n} call${n === 1 ? '' : 's'} got a "target hit" reply after, as posted, ${n === 1 ? 'it' : 'they'} had already hit the stop`);
  }
  const rn = s.resultNotes;
  if (cc && cc.calls >= 5 && rn && rn.losses >= 5 && rn.wins >= 5) {
    const lossShare = rn.lossesSilent / rn.losses;
    const winShare = rn.winsSilent / rn.wins;
    if (lossShare - winShare >= 0.15) {
      flags.push(`${rn.lossesSilent} of ${rn.losses} losing calls (as posted) got no result reply or note, against ${rn.winsSilent} of ${rn.wins} winning calls`);
    }
  }
  const gap = (s.posted.avgNetR ?? 0) - (s.follower.avgNetR ?? 0);
  if (s.posted.withR && s.follower.withR && gap > 0.1) flags.push(`as posted the calls look ${r2(gap)} per call better than a follower could get`);
  const amb = s.follower.ambiguous;
  if (s.follower.scored && amb / s.follower.scored > 0.1) flags.push(`${amb} trades had stop and target inside one bar; counted as losses (finer candles would settle them)`);
  return flags;
}

/**
 * Do calls with no stop change the win rate? They are left out of the headline,
 * because a call with no stop never "hits" one, so it shows only when they move it.
 * @param {any} s scorecard
 */
export function noStopNote(s) {
  const moved = (l) => l.winRateAll != null && (l.winRate == null || Math.round(l.winRateAll * 100) !== Math.round(l.winRate * 100));
  return moved(s.posted) || moved(s.follower);
}

/**
 * Why nothing could be scored, in words, or null when something was. A channel that never
 * gives a stop may not be a signal channel at all, and a table of dashes would not say so.
 */
export function unscoredNote(audit) {
  const s = audit.scorecard;
  if (s.posted.withR > 0 || s.follower.withR > 0) return null;
  // One reason per call, in this order, so no call is counted twice.
  let noStop = 0;
  let noPrices = 0;
  let unfilled = 0;
  for (const r of audit.rows ?? []) {
    if (r.call.sl == null) noStop++;
    else if (r.feed?.name === 'none' || r.result.follower.status === 'no-data') noPrices++;
    else if (['not-filled', 'stale', 'open'].includes(r.result.follower.status)) unfilled++;
  }
  const n = s.calls;
  const all = (k) => k === n && n > 1;
  const parts = [
    all(noStop) ? 'none had a stop loss' : noStop ? `${noStop} had no stop loss` : '',
    all(noPrices) ? 'there was no price data for any of them' : noPrices ? `${noPrices} had no price data` : '',
    all(unfilled) ? 'none was filled in time, or all are still open' : unfilled ? `${unfilled} ${unfilled === 1 ? 'was' : 'were'} never filled or ${unfilled === 1 ? 'is' : 'are'} still open` : '',
  ].filter(Boolean);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';
  const why = list ? `: ${list}` : '';
  const hint = noStop * 4 >= n * 3
    ? ' A call is measured against its stop, so posts without one cannot be scored, and a channel that rarely gives a stop may not be a signal channel at all.'
    : '';
  const head = n === 1 ? 'The one call could not be scored' : `None of the ${n} calls could be scored`;
  return `${head}${n === 1 ? (parts.length ? ` because it ${parts[0].replace(/^1 (had|was)/, '$1')}` : '') : why}.${hint}`;
}

/** The rough range for a follower's average, in words, or null when none was worked out. */
export function rangeLine(audit) {
  const f = audit.scorecard.follower;
  if (!f.netRRange) return null;
  const [lo, hi] = f.netRRange;
  const luck = lo > 0 && f.evidence?.status !== 'proven' ? ' Even so, the luck test says it could still be luck.' : '';
  return `Rough 95% range for a follower's average after costs: ${r2(lo)} to ${r2(hi)} per call, from these ${f.withR} calls, with each day's calls taken together. A few outsized results can make the real range wider; the luck test is the stricter check.${luck}`;
}

/**
 * Plain-words lines under the table: what R is, how sure the average is, the costs charged.
 * `costHint` says where to change the costs: the CLI flag by default.
 */
export function explainLines(audit, { costHint } = {}) {
  const out = ['R is a result divided by the distance from entry to stop: −1R is a full stop-out, +2R is twice what the stop risked.'];
  const range = rangeLine(audit);
  if (range) out.push(range);
  // What was actually charged, read from the scored calls, so an override shows as set.
  const charged = new Map();
  for (const r of audit.rows ?? []) {
    if (r.result?.follower?.netR == null || !Number.isFinite(r.result.costPct)) continue;
    const c = r.call.market.assetClass;
    charged.set(`${c} ${r.result.costPct}`, { c, pct: r.result.costPct });
  }
  const list = [...charged.values()].sort((a, b) => a.c.localeCompare(b.c));
  const one = new Set(list.map((x) => x.pct)).size === 1;
  if (!list.length) return out;
  const set = audit.options.costPct != null;
  const cost = set && one ? `${list[0].pct}% of the position on every call` : `${list.map((x) => `${CLASS_NAME[x.c] ?? x.c} ${x.pct}%`).join(', ')} of the position`;
  const hint = costHint ?? ' Set one cost for every call with --cost.';
  out.push(`Costs charged per round trip: ${cost}${set ? '' : ', typical retail spread and fees'}.${hint}`);
  return out;
}

const CLASS_NAME = { metals: 'metals', fx: 'forex', crypto: 'crypto', index: 'indices', stock: 'stocks' };

/** @param {any} audit */
export function verdict(audit) {
  const f = audit.scorecard.follower;
  if (!f.withR) return 'Not enough calls with a stop loss and price data to score.';
  const tail = `over ${f.withR} scored calls (win rate ${pct(f.winRate)})`;
  if (Math.abs(f.avgNetR) < 0.02) return `Following these calls roughly broke even after costs (${r2(f.avgNetR)} per call), ${tail}.`;
  const word = f.avgNetR >= 0 ? 'made' : 'lost';
  const result = `Following these calls ${word} ${Math.abs(f.avgNetR).toFixed(2)}R per call after costs, ${tail}.`;
  // A winning record is the claim a channel sells, so say whether it could be luck.
  if (!(f.avgNetR > 0)) return result;
  // The luck test asks whether the calls beat zero. In a rising market, random buys can too,
  // so a passing result is also held against random entries in the same market.
  const vsRandom = f.random && f.random.status !== 'none' ? ` ${randomSentence(f.random, { proven: f.evidence.status === 'proven' })}` : f.evidence.status === 'proven' ? ` ${VS_ZERO}` : '';
  return `${result} ${edgeSentence(f.evidence)}${vsRandom}`;
}

/** " (12 repeated posts counted once)", or nothing. */
export function repeatsNote(audit) {
  const n = audit.repeats?.length ?? 0;
  return n ? ` (${n} repeated post${n === 1 ? '' : 's'} of a call counted once)` : '';
}

/**
 * @param {any} audit
 * @param {RenderMeta} [meta]
 */
export function renderText(audit, { title = 'Signal audit', channel = {}, skipped = [], files = [] } = {}) {
  const s = audit.scorecard;
  const L = [];
  L.push(`TradeClaw signal audit: ${title}`);
  const period = audit.period ? `${day(audit.period.from)} to ${day(audit.period.to)}` : '';
  L.push(`${s.calls} calls${repeatsNote(audit)}${channel.messages ? ` found in ${channel.messages} messages` : ''}${period ? `, ${period}` : ''}${skipped.length ? ` (${skipped.length} skipped)` : ''}`);
  L.push('');
  const row = (label, a, b) => `  ${label.padEnd(26)}${String(a).padStart(12)}${String(b).padStart(16)}`;
  const unscored = unscoredNote(audit);
  if (unscored) {
    L.push(unscored);
  } else {
    L.push(row('', 'As posted', 'As a follower'));
    L.push(row('Win rate (target first)', pct(s.posted.winRate), pct(s.follower.winRate)));
    if (noStopNote(s)) L.push(row('  incl. calls with no stop', pct(s.posted.winRateAll), pct(s.follower.winRateAll)));
    L.push(row('Avg result, before costs', r2(s.posted.avgGrossR), r2(s.follower.avgGrossR)));
    L.push(row('Avg cost', r2(s.posted.avgCostR == null ? null : -s.posted.avgCostR), r2(s.follower.avgCostR == null ? null : -s.follower.avgCostR)));
    L.push(row('Avg result, after costs', r2(s.posted.avgNetR), r2(s.follower.avgNetR)));
    L.push(row(`${audit.options.riskPerTradePct}%-risk account`, sgnPct(s.posted.equityEnd - 1), sgnPct(s.follower.equityEnd - 1)));
    L.push(row('Worst drawdown', sgnPct(-s.posted.maxDrawdown), sgnPct(-s.follower.maxDrawdown)));
    L.push(row('Scored calls', s.posted.withR, s.follower.withR));
    L.push('');
    L.push(...explainLines(audit));
  }
  const flags = redFlags(audit, channel);
  if (flags.length) {
    L.push('');
    L.push('Red flags');
    for (const f of flags) L.push(`  - ${f}`);
  }
  L.push('');
  L.push(verdict(audit));
  if (channel.editsMarked === false) {
    L.push('');
    L.push(EDITS_UNMARKED);
  }
  if (channel.unparsed) {
    L.push('');
    L.push(`${channel.unparsed} message(s) mention BUY/SELL and a number but were not read as calls. See them with --show-unparsed.`);
  }
  if (audit.feedErrors.length) {
    L.push('');
    L.push(`No price data for ${audit.feedErrors.length} call(s), e.g. ${audit.feedErrors[0].symbol}: ${audit.feedErrors[0].error}`);
  }
  if (files.length) {
    L.push('');
    L.push(`Saved: ${files.join('  ')}`);
  }
  return L.join('\n');
}

/**
 * Shields-style SVG badge for a README or channel bio.
 * @param {any} audit
 */
export function renderBadge(audit) {
  const f = audit.scorecard.follower;
  const left = 'audited after costs';
  const luck = f.withR > 0 && f.avgNetR > 0 && f.evidence.status !== 'proven';
  const right = f.withR ? `${r2(f.avgNetR)}/call · ${f.withR} calls${luck ? ' · could be luck' : ''}` : 'not enough data';
  const color = !f.withR || f.avgNetR === 0 ? '#6b7280' : luck ? '#b45309' : f.avgNetR > 0 ? '#059669' : '#dc2626';
  const w = (t) => Math.round(t.length * 6.6 + 14);
  const lw = w(left);
  const rw = w(right);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + rw}" height="20" role="img" aria-label="${esc(left)}: ${esc(right)}">
<title>${esc(left)}: ${esc(right)} (TradeClaw signal audit ${audit.inputHash.slice(0, 12)})</title>
<rect width="${lw}" height="20" fill="#111827"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/>
<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">
<text x="${lw / 2}" y="14">${esc(left)}</text><text x="${lw + rw / 2}" y="14">${esc(right)}</text></g></svg>`;
}

function curveSvg(curves) {
  const W = 720, H = 220, P = 32;
  const pts = curves.flatMap((c) => c.points).filter((p) => p.t != null);
  const ts = pts.map((p) => p.t);
  if (ts.length < 2 || Math.min(...ts) === Math.max(...ts)) return '';
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  const ys = pts.map((p) => p.equity);
  const y0 = Math.min(1, ...ys), y1 = Math.max(1, ...ys);
  const x = (t) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (v) => H - P - ((v - y0) / Math.max(1e-9, y1 - y0)) * (H - 2 * P);
  const path = (c) => c.points.filter((p) => p.t != null).map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.equity).toFixed(1)}`).join('');
  const base = y(1).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Account value over time, risking a fixed share per call">
<line x1="${P}" x2="${W - P}" y1="${base}" y2="${base}" class="zero"/>
<text x="${P}" y="${Number(base) - 6}" class="axis">start</text>
${curves.map((c) => `<path d="${path(c)}" class="${c.cls}"/>`).join('')}
<text x="${P}" y="${H - 8}" class="axis">${day(t0)}</text><text x="${W - P}" y="${H - 8}" class="axis" text-anchor="end">${day(t1)}</text>
<text x="${W - P}" y="${y(y1) + 4}" class="axis" text-anchor="end">${sgnPct(y1 - 1)}</text><text x="${W - P}" y="${y(y0) - 4}" class="axis" text-anchor="end">${sgnPct(y0 - 1)}</text>
</svg>`;
}

/**
 * @param {any} audit
 * @param {RenderMeta} [meta]
 */
export function renderHtml(audit, { title = 'Signal audit', channel = {}, skipped = [], demo = false } = {}) {
  const s = audit.scorecard;
  const flags = redFlags(audit, channel);
  const followerBad = (s.follower.avgNetR ?? 0) < 0;
  const mayBeLuck = !followerBad && s.follower.withR > 0 && s.follower.evidence.status !== 'proven';
  const rows = audit.rows.map(({ call, result, feed }) => {
    const p = result.posted, f = result.follower;
    const lvl = [call.entryRange ? `${call.entryRange[0]}–${call.entryRange[1]}` : call.entry ?? 'market', call.sl ?? '<span class="bad">none</span>', call.tps.join(' / ') || '–'];
    const flagsCell = [
      call.source.edited ? 'edited' : null,
      result.lateR != null && result.lateR > 0.25 ? `late ${r2(result.lateR)}` : null,
      f.ambiguous ? 'same-bar' : null,
      feed.proxy ? 'proxy feed' : null,
      ...call.warnings.filter((w) => w !== 'no stop loss'),
    ].filter(Boolean).map(esc).join('<br>');
    return `<tr><td>${when(call.time)}</td><td>${esc(call.market.symbol)}</td><td>${call.side}${call.orderType !== 'market' ? ` ${call.orderType}` : ''}</td><td>${lvl.map((v) => (typeof v === 'string' && v.startsWith('<') ? v : esc(v))).join('</td><td>')}</td><td class="${p.status}">${p.status} ${p.netR != null ? r2(p.netR) : ''}</td><td class="${f.status}">${f.status} ${f.netR != null ? r2(f.netR) : ''}</td><td class="small">${flagsCell}</td></tr>`;
  }).join('\n');
  const sym = Object.entries(s.bySymbol).sort((a, b) => b[1].calls - a[1].calls)
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.calls}</td><td>${v.wins}/${v.losses}</td><td>${v.withR ? r2(v.netR / v.withR) : '–'}</td></tr>`).join('');
  const feeds = [...new Set(audit.rows.map((r) => `${r.feed.name} (${r.feed.resolution}${r.feed.proxy ? ', basis-adjusted proxy' : ''})`))];

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}: signal audit</title>
<style>
:root{color-scheme:dark light;--bg:#0b0f14;--fg:#e5e7eb;--mut:#9ca3af;--line:#1f2937;--pos:#34d399;--neg:#f87171;--card:#111827}
@media (prefers-color-scheme:light){:root{--bg:#fafafa;--fg:#111827;--mut:#4b5563;--line:#e5e7eb;--pos:#047857;--neg:#b91c1c;--card:#fff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:980px;margin:0 auto;padding:32px 20px 64px}h1{font-size:26px;margin:0 0 4px}h2{font-size:17px;margin:36px 0 10px}
.mut{color:var(--mut)}.small{font-size:12px}.demo{border:1px dashed var(--neg);color:var(--neg);padding:8px 12px;border-radius:8px;margin:12px 0}
.verdict{font-size:20px;margin:20px 0;padding:16px 18px;border-left:4px solid ${followerBad ? 'var(--neg)' : mayBeLuck ? 'var(--mut)' : 'var(--pos)'};background:var(--card);border-radius:6px}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--mut);font-weight:500}
.big td{font-size:15px}.big td:not(:first-child),.big th:not(:first-child){text-align:right}
.win{color:var(--pos)}.loss,.bad{color:var(--neg)}.timeout,.stale,.open,.no-data,.not-filled{color:var(--mut)}
svg{width:100%;height:auto}path{fill:none;stroke-width:2}.p{stroke:var(--mut);stroke-dasharray:5 4}.f{stroke:${followerBad ? 'var(--neg)' : 'var(--pos)'}}.zero{stroke:var(--line)}.axis{fill:var(--mut);font-size:11px}
ul{padding-left:20px}code{font-size:12px}.scroll{overflow-x:auto}
</style></head><body><main>
<p class="mut small">TradeClaw signal audit · ${esc(day(Date.parse(audit.generatedAt)))}</p>
<h1>${esc(title)}</h1>
<p class="mut">${s.calls} calls${esc(repeatsNote(audit))}${channel.messages ? ` in ${channel.messages} messages` : ''}${audit.period ? `, ${day(audit.period.from)} to ${day(audit.period.to)}` : ''}${skipped.length ? `, ${skipped.length} messages or rows skipped` : ''}</p>
${demo ? '<p class="demo">Synthetic demo: invented calls on generated prices. It shows what a report looks like, not any real channel.</p>' : ''}
<p class="verdict">${esc(verdict(audit))}</p>
<table class="big"><tr><th></th><th>As posted</th><th>As a follower</th></tr>
<tr><td>Win rate (target before stop)</td><td>${pct(s.posted.winRate)}</td><td>${pct(s.follower.winRate)}</td></tr>${noStopNote(s) ? `<tr><td>Win rate counting calls with no stop</td><td>${pct(s.posted.winRateAll)}</td><td>${pct(s.follower.winRateAll)}</td></tr>` : ''}
<tr><td>Average result before costs</td><td>${r2(s.posted.avgGrossR)}</td><td>${r2(s.follower.avgGrossR)}</td></tr>
<tr><td>Average cost</td><td>${r2(s.posted.avgCostR == null ? null : -s.posted.avgCostR)}</td><td>${r2(s.follower.avgCostR == null ? null : -s.follower.avgCostR)}</td></tr>
<tr><td><b>Average result after costs</b></td><td><b>${r2(s.posted.avgNetR)}</b></td><td><b>${r2(s.follower.avgNetR)}</b></td></tr>
<tr><td>Account risking ${audit.options.riskPerTradePct}% per call</td><td>${sgnPct(s.posted.equityEnd - 1)}</td><td>${sgnPct(s.follower.equityEnd - 1)}</td></tr>
<tr><td>Worst drawdown</td><td>${sgnPct(-s.posted.maxDrawdown)}</td><td>${sgnPct(-s.follower.maxDrawdown)}</td></tr>
<tr><td>Calls scored (with a stop and price data)</td><td>${s.posted.withR}</td><td>${s.follower.withR}</td></tr></table>
<p class="mut small">${audit.options.manage === 'ladder' ? 'Managed as a ladder: split across all targets, stop to entry after the first. ' : ''}"As posted" fills every call at its stated entry at the moment it was posted: the result the channel implies. "As a follower" fills at the market price ${audit.options.fillDelaySec}s after the post, the price you could actually get. R is the result divided by the distance from entry to stop.</p>
${rangeLine(audit) ? `<p class="mut small">${esc(rangeLine(audit))}</p>` : ''}${unscoredNote(audit) ? `<p>${esc(unscoredNote(audit))}</p>` : ''}
${curveSvg([{ points: s.posted.curve, cls: 'p' }, { points: s.follower.curve, cls: 'f' }])}
<p class="mut small">Dashed: as posted. Solid: as a follower. Calls are taken in order, one at a time; overlapping trades and leverage are not modelled.</p>
${flags.length ? `<h2>Red flags</h2><ul>${flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}${channel.editsMarked === false ? `<p class="small mut">${esc(EDITS_UNMARKED)}</p>` : ''}
<h2>By market</h2><table><tr><th>Market</th><th>Calls</th><th>Wins / losses (follower)</th><th>Avg after costs</th></tr>${sym}</table>
<h2>Every call</h2><div class="scroll"><table><tr><th>Posted (UTC)</th><th>Market</th><th>Side</th><th>Entry</th><th>Stop</th><th>Targets</th><th>As posted</th><th>As follower</th><th>Notes</th></tr>
${rows}</table></div>
<h2>How this was measured</h2><ul class="small mut">
<li>${audit.options.manage === 'ladder' ? 'Ladder management: the position is split equally across every target; after the first target fills, the stop moves to the entry price. The stop, or the next target, whichever price touches first.' : 'Exit at the stop or the first target, whichever price touched first.'} If both fall inside one candle the stop is assumed first and the trade is marked "same-bar". Gaps through a stop exit at the worse open; gaps through a target are not credited. In the candle where a limit order fills, a target counts only if the candle also closes beyond it.</li>
<li>Trades still open after ${audit.options.maxHoldDays} days are closed at the last price. Pending limit/stop calls expire after ${audit.options.pendingExpiryHours}h.</li>
<li>Costs: ${audit.options.costPct != null ? `${audit.options.costPct}% round trip on every call` : `typical retail round trip as a share of the position: ${Object.entries(DEFAULT_ROUND_TRIP_COST_PCT).map(([k, v]) => `${k} ${v}%`).join(', ')}`}. Swap and funding are not charged.</li>
<li>Prices: ${feeds.map(esc).join('; ')}. Futures proxies (e.g. COMEX gold for XAUUSD) are shifted by the median gap between the channel's entries and the feed, which can hide part of any lateness.</li>
<li>Calls without a stop loss have no R and are left out of the averages and the win rate, but counted above.</li>
<li>Luck test: bet a fixed share on every call in turn. If the calls have no edge after costs, the chance of that money ever growing 20 times over is at most 5%, however often you check and whatever the win rate. Calls that overlap share the same money, and a call that is still open, or was edited after posting, counts as a loss. It assumes a loss is normally no worse than twice the loss at the stop. On its own it compares the calls with zero, not with simply holding the market, so:</li>
<li>Random entries: each scored call is replayed ${audit.scorecard.follower.random?.rounds ? audit.scorecard.follower.random.rounds.toLocaleString('en-US') : 'many'} times at random moments in the same market, with its side, stop and target distances as a share of price, the same hold limit and costs. Free candles only exist around each call, so the random moments come from the days around the channel's own calls, back to ${audit.options.maxHoldDays + 1} days before each one where other calls leave a gap. For this test the calls are scored again on the same bar size as the random entries, so neither side gains from the rule that a stop and a target inside one bar count as a stop. Pending orders are replayed as market orders.${audit.scorecard.follower.random && audit.scorecard.follower.random.status !== 'none' ? ` ${esc(randomSentence(audit.scorecard.follower.random, { proven: audit.scorecard.follower.evidence?.status === 'proven' }))}` : ''}</li>
<li>Input fingerprint (SHA-256 of the parsed calls): <code>${audit.inputHash}</code>. Re-run the audit on the same export and you get the same fingerprint.</li>
</ul>
<p class="mut small">Made with <a href="https://github.com/naimkatiman/tradeclaw">TradeClaw</a>, open source (MIT). Not financial advice. Past calls say nothing certain about future ones.</p>
</main></body></html>`;
}
