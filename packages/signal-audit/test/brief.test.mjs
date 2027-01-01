import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { briefAudit, briefStatus, MIN_SCORED, networkCandles, resolveSymbol } from '../src/index.mjs';

const bin = fileURLToPath(new URL('../bin/audit.mjs', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'tc-brief-'));

/** Run the command line; with `offline`, every fetch fails as it does with no connection. */
function run(args, { offline = false } = {}) {
  const pre = offline ? ['--import', 'data:text/javascript,globalThis.fetch=async()=>{throw new TypeError("fetch failed",{cause:{code:"ENOTFOUND"}})}'] : [];
  try {
    return { code: 0, out: execFileSync(process.execPath, [...pre, bin, ...args], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), err: '' };
  } catch (e) {
    return { code: e.status, out: String(e.stdout), err: String(e.stderr) };
  }
}

test('--brief gives the short answer as JSON, under 4 KB, marked synthetic for the demo', () => {
  const r = run(['--demo', '--brief']);
  assert.equal(r.code, 0, r.err);
  assert.ok(Buffer.byteLength(r.out) < 4096, `${Buffer.byteLength(r.out)} bytes`);
  const b = JSON.parse(r.out);
  assert.equal(b.ok, true);
  assert.equal(b.synthetic, true);
  assert.equal(b.status, 'break_even');
  assert.match(b.summary, /^Following these calls roughly broke even after costs/);
  assert.deepEqual(b.period, { from: '2026-01-05', to: '2026-03-19' });
  assert.equal(b.calls.found, 153);
  assert.equal(b.calls.scored, 124);
  assert.equal(b.calls.no_stop, 27);
  assert.equal(b.calls.missing_posts, 19);
  assert.equal(b.follower.avg_r_after_costs, 0);
  assert.equal(b.as_posted.avg_r_after_costs, 0.38);
  // 19 missing ids, calls in 153 of 284 posts: about 10 of them would have been calls.
  assert.ok(b.red_flags.some((f) => /if 10 were calls, as often as in the rest of the channel, and all lost, a follower's average would be −0\.07R per call/.test(f)));
  assert.deepEqual(b.prices_from, ['synthetic']);
  assert.equal(b.follower.risk_per_call_pct, 1);
  assert.ok(b.warnings.some((w) => /27 of 153 calls had no stop loss/.test(w)));
  // What the stopless calls risked, and what the channel's own result replies left out.
  assert.ok(b.red_flags.some((f) => /^18% of calls had no stop loss; the furthest one went 6\.8% against a follower while open \(XAUUSD, 2026-03-13\), 25\.1 times the channel's usual stop distance$/.test(f)));
  assert.ok(b.red_flags.includes('7 calls got a "target hit" reply after, as posted, they had already hit the stop'));
  assert.ok(b.red_flags.includes('28 of 45 losing calls (as posted) got no result reply or note, against 43 of 106 winning calls'));
  assert.equal(b.follower.avg_r_after_costs_rough_range.length, 2);
  assert.ok(b.follower.avg_r_after_costs_rough_range[0] < b.follower.avg_r_after_costs && b.follower.avg_r_after_costs < b.follower.avg_r_after_costs_rough_range[1]);
  assert.deepEqual(b.costs, { round_trip_pct_by_asset: { metals: 0.01 } });
  assert.ok(!('rows' in b) && !('curve' in b.follower));
});

test('a channel with many markets still gets a short answer', async () => {
  const { demoCandles, demoTelegramExport, parseTelegramExport, runAuditCore } = await import('../src/index.mjs');
  const candles = demoCandles();
  const p = parseTelegramExport(demoTelegramExport(candles));
  const audit = await runAuditCore(p.calls, { randomEntries: false, fetchCandles: async (_m, a, z) => ({ candles: candles.filter((k) => k.t >= a && k.t <= z), feed: 'synthetic', resolution: '1m', proxy: false }) });
  audit.rows.forEach((r, i) => { r.feed = { ...r.feed, name: `Binance COIN${i}USDT` }; });
  audit.feedErrors = [{ symbol: 'X', error: 'e'.repeat(300) }];
  const b = briefAudit(audit, { title: 'T'.repeat(500), input: '/'.repeat(500), channel: { ...p.channel, editsMarked: false, source: 'web', complete: false } });
  assert.deepEqual(b.prices_from, ['Binance']);
  assert.ok(b.channel.length <= 120 && b.input.length <= 120);
  assert.ok(Buffer.byteLength(JSON.stringify(b, null, 1)) < 4096, `${Buffer.byteLength(JSON.stringify(b, null, 1))} bytes`);
});

test('a failure says why, with its exit code, and in JSON when asked for JSON', () => {
  const missing = run(['nope.json', '--brief']);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /No file or folder at nope\.json/);
  assert.deepEqual(Object.keys(JSON.parse(missing.out)), ['ok', 'exit_code', 'error']);

  writeFileSync(join(work, 'empty.csv'), '');
  const empty = run(['empty.csv', '--brief']);
  assert.equal(empty.code, 1);
  assert.match(JSON.parse(empty.out).error, /^No trading calls found\. .*A call needs a side/);

  writeFileSync(join(work, 'calls.csv'), 'time,symbol,side,entry,sl,tp\n2026-01-05 10:00,XAUUSD,BUY,2650,2640,2670\n');
  const offline = run(['calls.csv', '--brief', '--no-cache'], { offline: true });
  assert.equal(offline.code, 2, offline.err);
  const e = JSON.parse(offline.out);
  assert.equal(e.ok, false);
  assert.equal(e.exit_code, 2);
  assert.match(e.error, /Prices could not be fetched for any of the 1 calls \(e\.g\. XAUUSD: could not connect to Yahoo or Binance \(ENOTFOUND\)\)\. .*--candles DIR/);
  // Without JSON, the sentence goes to stderr only and nothing half-scored is printed.
  const plain = run(['calls.csv', '--no-cache'], { offline: true });
  assert.equal(plain.code, 2);
  assert.equal(plain.out, '');
});

test('no connection reads as one plain sentence and stays a TypeError for the web route', async () => {
  const fetchImpl = async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); };
  await assert.rejects(networkCandles(resolveSymbol('XAUUSD'), 0, 3_600_000, { fetchImpl, cacheDir: null }), (err) => err instanceof TypeError && /^could not connect to Yahoo or Binance \(ECONNREFUSED\)$/.test(err.message));
});

test('the status word follows the evidence, and few calls are never judged', () => {
  const card = (f) => ({ scorecard: { follower: { withR: 100, avgNetR: 0.2, evidence: { status: 'proven' }, random: { status: 'beats' }, ...f } } });
  assert.equal(briefStatus(card({ withR: 0 })), 'not_enough_data');
  assert.equal(briefStatus(card({ withR: MIN_SCORED - 1 })), 'too_few_calls');
  assert.equal(briefStatus(card({ avgNetR: -0.3 })), 'lost_after_costs');
  assert.equal(briefStatus(card({ withR: 12, avgNetR: -0.8 })), 'lost_after_costs', 'a clear loss is a loss, even on few calls');
  assert.equal(briefStatus(card({ withR: 12, avgNetR: 0.8 })), 'too_few_calls', 'a gain needs enough calls');
  for (const random of [undefined, { status: 'none' }, { status: 'losing' }]) {
    assert.equal(briefStatus(card({ random })), 'made_money_not_compared_with_random', JSON.stringify(random));
  }
  assert.equal(briefStatus(card({ avgNetR: 0.01 })), 'break_even');
  assert.equal(briefStatus(card({ evidence: { status: 'unproven' } })), 'made_money_could_be_luck');
  assert.equal(briefStatus(card({ random: { status: 'matches' } })), 'made_money_random_entries_did_as_well');
  assert.equal(briefStatus(card({ random: { status: 'borderline' } })), 'made_money_too_close_to_random_to_tell');
  assert.equal(briefStatus(card({})), 'made_money_beyond_luck');
  assert.equal(typeof briefAudit, 'function');
});
