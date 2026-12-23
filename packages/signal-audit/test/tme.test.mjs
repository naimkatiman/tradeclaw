import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { channelFromInput, parseTmePage, mergeTmePages, readPublicChannel, parseTelegramExport, redFlags } from '../src/index.mjs';

const page = readFileSync(new URL('./fixtures/tme-page.html', import.meta.url), 'utf8');

test('channel links in every common form', () => {
  for (const s of ['t.me/goldfxsig', 'https://t.me/goldfxsig', 'https://t.me/s/goldfxsig', 'https://t.me/goldfxsig/102', '@goldfxsig', 'goldfxsig', ' telegram.me/goldfxsig?x=1 ']) {
    assert.deepEqual(channelFromInput(s), { name: 'goldfxsig' }, s);
  }
  assert.match(channelFromInput('https://t.me/+AbCdEf123').error, /private/);
  assert.match(channelFromInput('https://t.me/joinchat/AbCdEf').error, /private/);
  assert.ok(channelFromInput('').error);
  assert.ok(channelFromInput('t.me/ab').error);
  assert.ok(channelFromInput('https://example.com/<script>').error);
});

test('one web page: title, posts, edits, replies, albums, older-posts link', () => {
  const p = parseTmePage(page);
  assert.equal(p.title, 'Gold & FX Signals');
  assert.equal(p.before, 101);
  assert.deepEqual(p.messages.map((m) => m.id), [101, 102, 103, 107]);
  assert.equal(p.messages[0].type, 'service');
  const call = p.messages[1];
  assert.equal(call.edited, true);
  assert.equal(call.date_unixtime, String(Date.parse('2026-12-07T07:03:10Z') / 1000));
  assert.match(call.text, /^🔥 XAUUSD SELL 3770\n\nTP1 3767\nTP2 3765\nSL 3782$/);
  assert.equal(p.messages[3].reply_to_message_id, 102);
  assert.equal(p.messages[3].text, 'TP1 HIT ✅ +30 pips');
  assert.equal(p.messages[3].edited, false);
  assert.deepEqual(p.albumIds, [104, 105]);
});

test('web pages audit like an export: album photos are not deleted posts, claims link to calls', () => {
  const data = mergeTmePages([parseTmePage(page)], 'goldfxsig');
  assert.equal(data.source, 'web');
  const parsed = parseTelegramExport(data);
  assert.equal(parsed.calls.length, 1);
  const c = parsed.calls[0];
  assert.equal(c.side, 'SELL');
  assert.equal(c.entry, 3770);
  assert.equal(c.sl, 3782);
  assert.deepEqual(c.tps, [3767, 3765]);
  assert.equal(c.source.edited, true);
  assert.equal(c.claim, 'win');
  assert.equal(parsed.channel.source, 'web');
  assert.equal(parsed.channel.name, 'Gold & FX Signals');
  assert.equal(parsed.channel.missingIds, 1); // 106: no post, no album photo
  assert.equal(parsed.channel.messages, 4);
  const audit = { scorecard: { calls: 1, withStopPct: 1, late: {}, edited: 1, posted: { losses: 0 }, follower: {} } };
  assert.ok(redFlags(audit, parsed.channel).some((f) => /missing from the channel's public page/.test(f)));
});

test('reads older pages until there are none, or until the date asked for', async () => {
  const asked = [];
  const older = page.replace(/data-before="101"/, '').replace(/goldfxsig\/1(0[1-7])/g, 'goldfxsig/$1').replace(/2026-12-0[67]/g, '2026-12-01');
  const fetchPage = async (name, before) => {
    asked.push(before);
    return before == null ? page : older.replace(/data-post="goldfxsig\/1(\d+)"/g, (_, d) => `data-post="goldfxsig/${Number(d) - 50}"`);
  };
  const seen = [];
  const res = await readPublicChannel('goldfxsig', { fetchPage, onPage: (n, m) => seen.push([n, m]) });
  assert.deepEqual(asked, [null, 101]);
  assert.equal(res.complete, true);
  assert.equal(res.pages, 2);
  assert.deepEqual(seen, [[1, 4], [2, 8]]);

  asked.length = 0;
  const since = Date.parse('2026-12-07T00:00:00Z');
  const res2 = await readPublicChannel('goldfxsig', { fetchPage, since });
  assert.deepEqual(asked, [null]);
  assert.equal(res2.complete, false);
});
