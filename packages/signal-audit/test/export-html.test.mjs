import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTelegramHtmlExport, isTelegramHtmlExport, sortExportPages, parseTelegramExport, renderText, EDITS_UNMARKED } from '../src/index.mjs';

const dir = fileURLToPath(new URL('./fixtures/export-html/', import.meta.url));
const page1 = readFileSync(join(dir, 'messages.html'), 'utf8');
const page2 = readFileSync(join(dir, 'messages2.html'), 'utf8');
const bin = fileURLToPath(new URL('../bin/audit.mjs', import.meta.url));

test('an HTML export page is recognised, and a random web page is not', () => {
  assert.ok(isTelegramHtmlExport(page1));
  assert.ok(isTelegramHtmlExport(page2));
  assert.ok(!isTelegramHtmlExport('<!DOCTYPE html><html><body><p>BUY XAUUSD 2650</p></body></html>'));
  assert.ok(!isTelegramHtmlExport('time,symbol,side\n'));
});

test('pages are read in Telegram order, not text order', () => {
  assert.deepEqual(sortExportPages(['messages10.html', 'messages2.html', 'messages.html', 'messages3.html']), ['messages.html', 'messages2.html', 'messages3.html', 'messages10.html']);
});

test('two pages become one export: ids, times with their zone, text, replies, forwarded posts', () => {
  const data = parseTelegramHtmlExport([page2, page1]);
  assert.equal(data.name, 'Gold & FX Signals');
  assert.equal(data.source, 'html-export');
  assert.equal(data.editsMarked, false);
  assert.equal(data.timesWithoutZone, 0);
  assert.equal(data.pages, 2);
  assert.equal(data.missingPages, 0);
  // Date separators (negative ids) are dropped; the channel-created notice stays a service message.
  assert.deepEqual(data.messages.map((m) => m.id), [1, 2, 3, 5, 6, 7]);
  assert.equal(data.messages[0].type, 'service');
  assert.equal(data.messages[0].placeholder, true);
  const call = data.messages[1];
  assert.equal(call.date_unixtime, String(Date.parse('2026-01-05T02:00:00Z') / 1000));
  assert.equal(call.text, '🔥 XAUUSD BUY NOW 2650\nSL 2640\nTP1 2660\nTP2 2670');
  assert.equal(data.messages[2].reply_to_message_id, 2);
  assert.equal(data.messages[5].reply_to_message_id, 5, 'a reply to a post on the previous page');
  assert.match(data.messages[3].text, /^EURUSD SELL 1\.0850\nStop loss: 1\.0880\nTake profit: 1\.0800 & 1\.0780\nJoin VIP$/);
  assert.equal(data.messages[4].text, 'Good morning traders, gold is moving today');
  assert.ok(!('edited' in call));
});

test('an HTML export audits like the JSON one: calls, claims, deleted posts, and an honest note on edits', () => {
  const parsed = parseTelegramExport(parseTelegramHtmlExport([page1, page2]));
  assert.deepEqual(parsed.calls.map((c) => [c.market.symbol, c.side, c.entry, c.sl, c.tps]), [
    ['XAUUSD', 'BUY', 2650, 2640, [2660, 2670]],
    ['EURUSD', 'SELL', 1.085, 1.088, [1.08, 1.078]],
  ]);
  assert.deepEqual(parsed.calls.map((c) => c.claim), ['win', 'loss']);
  assert.equal(parsed.channel.source, 'html-export');
  assert.equal(parsed.channel.missingIds, 1, 'message 4 is gone');
  assert.equal(parsed.channel.editsMarked, false);
  assert.equal(parseTelegramExport({ name: 'x', messages: [] }).channel.editsMarked, true);
});

test('a page left out is counted, so its ids never read as deleted posts', () => {
  assert.equal(parseTelegramHtmlExport([page1]).missingPages, 1);
  assert.equal(parseTelegramHtmlExport([page2]).missingPages, 0, 'the last page alone links only backwards');
  const three = page2.replace('href="messages.html">', 'href="messages.html">').replace('    </div>\n   </div>\n  </div>\n </body>', '     <a class="pagination block_link" href="messages3.html">Next messages</a>\n    </div>\n   </div>\n  </div>\n </body>');
  assert.equal(parseTelegramHtmlExport([page1, three]).missingPages, 1);
  assert.equal(parseTelegramHtmlExport(page1.replace('UTC+08:00', 'UTC+8')).messages[1].date_unixtime, String(Date.parse('2026-01-05T02:00:00Z') / 1000));
});

test('old exports without a time zone are read in the zone given', () => {
  const old = page1.replace(/ UTC\+08:00/g, '');
  const data = parseTelegramHtmlExport(old, { tzOffsetMinutes: 8 * 60 });
  assert.equal(data.timesWithoutZone, 3);
  assert.equal(data.messages[1].date_unixtime, String(Date.parse('2026-01-05T02:00:00Z') / 1000));
  assert.equal(parseTelegramHtmlExport(old).messages[1].date_unixtime, String(Date.parse('2026-01-05T10:00:00Z') / 1000));
});

test('the text report says when edits could not be checked', () => {
  const audit = { scorecard: { calls: 0, withStopPct: 1, late: {}, posted: { losses: 0 }, follower: {}, edited: 0 }, options: { riskPerTradePct: 1 }, feedErrors: [], period: null };
  const s = (o) => ({ ...o, winRate: null, avgGrossR: null, avgNetR: null, equityEnd: 1, maxDrawdown: 0, withR: 0 });
  audit.scorecard.posted = s(audit.scorecard.posted);
  audit.scorecard.follower = s(audit.scorecard.follower);
  assert.ok(renderText(audit, { channel: { editsMarked: false } }).includes(EDITS_UNMARKED));
  assert.ok(!renderText(audit, { channel: { editsMarked: true } }).includes(EDITS_UNMARKED));
});

test('the command line reads a folder, or messages.html with its sibling pages, and explains a wrong path', () => {
  const work = mkdtempSync(join(tmpdir(), 'tc-html-'));
  cpSync(dir, join(work, 'ChatExport'), { recursive: true });
  const run = (...args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [bin, ...args, '--show-unparsed'], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
    } catch (e) {
      return { code: e.status, out: String(e.stdout) + String(e.stderr) };
    }
  };
  for (const arg of ['ChatExport', 'ChatExport/messages.html', 'ChatExport/messages2.html']) {
    const r = run(arg);
    assert.equal(r.code, 0, `${arg}: ${r.out}`);
  }
  cpSync(join(dir, 'messages.html'), join(work, 'Half', 'messages.html'), { recursive: true });
  assert.match(run('Half').out, /1 page is missing from this export \(read 1, it links to 2\)/);
  const missing = run('nope/result.json');
  assert.notEqual(missing.code, 0);
  assert.match(missing.out, /No file or folder at nope\/result\.json\. Give a Telegram Desktop export/);
  writeFileSync(join(work, 'page.html'), '<!DOCTYPE html><html><body>hello</body></html>');
  assert.match(run('page.html').out, /page\.html is not a Telegram Desktop export page/);
  writeFileSync(join(work, 'cut.json'), '{"name":"x","messages":[');
  assert.match(run('cut.json').out, /cut\.json is not valid JSON .* export it again/);
});
