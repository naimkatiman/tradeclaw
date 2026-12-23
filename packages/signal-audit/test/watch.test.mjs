import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTelegramExport, newLedger, readLedger, updateLedger, describeLevels, verdict, VS_ZERO } from '../src/index.mjs';

const t0 = Date.parse('2026-12-01T08:00:00Z');
const msg = (id, text, minutes = id * 60) => ({ id, type: 'message', date_unixtime: String((t0 + minutes * 60_000) / 1000), text });
const read = (messages) => {
  const parsed = parseTelegramExport({ name: 'Gold Room', messages });
  return { calls: parsed.calls, ids: messages.map((m) => m.id) };
};

test('a channel that deletes a loser and edits a stop is caught on the next visit', () => {
  const ledger = newLedger('t.me/goldroom', 'Gold Room');
  const first = read([
    msg(10, 'XAUUSD SELL 3770\nTP 3767\nSL 3782'),
    msg(11, 'XAUUSD BUY 3700\nTP 3706\nSL 3690'),
    msg(12, 'XAUUSD BUY 3720\nTP 3725\nSL 3712'),
    msg(13, 'Good morning traders'),
  ]);
  const v1 = updateLedger(ledger, first.calls, first.ids, t0 + 86_400_000, { coveredFrom: 0 });
  assert.equal(v1.firstVisit, true);
  assert.equal(Object.keys(ledger.calls).length, 3);
  assert.deepEqual([v1.newCalls.length, v1.deleted.length, v1.edited.length], [0, 0, 0]);

  const stored = readLedger(JSON.stringify(ledger), 't.me/goldroom');
  assert.ok(stored);
  assert.equal(readLedger(JSON.stringify(ledger), 't.me/other'), null);
  assert.equal(readLedger('not json', 't.me/goldroom'), null);

  const second = read([
    // 10 deleted
    msg(11, 'XAUUSD BUY 3700\nTP 3706\nSL 3680'), // stop moved after the fact
    msg(12, 'Market update: patience today'), // call edited into a non-call
    msg(13, 'Good morning traders'),
    msg(14, 'XAUUSD SELL 3740\nTP 3735\nSL 3748'),
  ]);
  const v2 = updateLedger(stored, second.calls, second.ids, t0 + 2 * 86_400_000, { coveredFrom: 0 });
  assert.equal(v2.firstVisit, false);
  assert.equal(v2.since, t0 + 86_400_000);
  assert.deepEqual(v2.newCalls.map((c) => c.id), ['msg14']);
  assert.deepEqual(v2.deleted.map((d) => d.id), [10]);
  assert.equal(describeLevels(v2.deleted[0].first), 'SELL XAUUSD 3770, stop 3782, target 3767');
  assert.deepEqual(v2.edited.map((e) => [e.id, e.first.sl, e.now.sl]), [[11, 3690, 3680]]);
  assert.deepEqual(v2.notCalls.map((e) => e.id), [12]);

  // What gets scored: what followers saw when each call was posted.
  const scored = Object.fromEntries(v2.auditCalls.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(scored).sort(), ['msg10', 'msg11', 'msg12', 'msg14']);
  assert.equal(scored.msg11.sl, 3690);
  assert.equal(scored.msg10.source.edited, false);
  assert.match(scored.msg10.warnings.join(), /deleted from the channel/);
  assert.match(scored.msg11.warnings.join(), /levels first seen/);
  assert.equal(stored.calls[10].deletedAt, t0 + 2 * 86_400_000);

  // A deleted call stays in the ledger and keeps being reported.
  const third = read([msg(11, 'XAUUSD BUY 3700\nTP 3706\nSL 3680'), msg(14, 'XAUUSD SELL 3740\nTP 3735\nSL 3748')]);
  const v3 = updateLedger(stored, third.calls, [11, 13, 14], t0 + 3 * 86_400_000, { coveredFrom: 0 });
  assert.deepEqual(v3.deleted.map((d) => d.id), [10, 12]);
  assert.equal(v3.newCalls.length, 0);
});

test('calls older than this read are not counted as deleted', () => {
  const ledger = newLedger('k', 'n');
  const a = read([msg(1, 'BTCUSDT BUY 60000\nTP 61000\nSL 59000'), msg(50, 'BTCUSDT SELL 62000\nTP 61000\nSL 63000')]);
  updateLedger(ledger, a.calls, a.ids, 1);
  const b = read([msg(50, 'BTCUSDT SELL 62000\nTP 61000\nSL 63000')]);
  const v = updateLedger(ledger, b.calls, b.ids, 2);
  assert.equal(v.deleted.length, 0);
  assert.equal(v.olderThanRead, 1);
});

test('a winning verdict that passes the luck test says it only compares with zero', () => {
  const f = { withR: 200, winRate: 0.6, avgNetR: 0.3, evidence: { status: 'proven', signals: 200, luck: 0.0001, unknown: 0 } };
  assert.ok(verdict({ scorecard: { follower: f } }).endsWith(VS_ZERO));
  const losing = { ...f, avgNetR: -0.3, evidence: { ...f.evidence, status: 'losing' } };
  assert.ok(!verdict({ scorecard: { follower: losing } }).includes(VS_ZERO));
});
