import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrice, parseTime, resolveSymbol, parseCallsCsv, parseSignalText, parseTelegramExport, redFlags } from '../src/index.mjs';

test('parsePrice handles thousands and decimal commas', () => {
  assert.equal(parsePrice('2,345.50'), 2345.5);
  assert.equal(parsePrice('64,200'), 64200);
  assert.equal(parsePrice('1,234,567'), 1234567);
  assert.equal(parsePrice('1,0850'), 1.085);
  assert.equal(parsePrice('1.0850'), 1.085);
  assert.equal(parsePrice('abc'), null);
  assert.equal(parsePrice('-5'), null);
  assert.equal(parsePrice(''), null);
});

test('parseTime reads ISO, MT5 and epoch, with a default offset', () => {
  assert.equal(parseTime('2026-03-10T14:05:00Z'), Date.UTC(2026, 2, 10, 14, 5));
  assert.equal(parseTime('2026-03-10 14:05'), Date.UTC(2026, 2, 10, 14, 5));
  assert.equal(parseTime('2026.03.10 22:05', 480), Date.UTC(2026, 2, 10, 14, 5));
  assert.equal(parseTime('2026-03-10T22:05:00+08:00'), Date.UTC(2026, 2, 10, 14, 5));
  assert.equal(parseTime('1773151500'), 1773151500000);
  assert.equal(parseTime(1773151500000), 1773151500000);
});

test('resolveSymbol maps channel spellings to one market', () => {
  for (const s of ['GOLD', '#XAUUSD', 'XAU/USD', 'XAUUSDm', 'xauusd']) assert.equal(resolveSymbol(s).symbol, 'XAUUSD');
  for (const s of ['BTC', 'BTCUSDT', 'btcusdt.p', 'BTCUSDT-PERP', 'BTC/USDT', 'BTCUSD']) assert.equal(resolveSymbol(s).symbol, 'BTCUSDT');
  assert.equal(resolveSymbol('EUR/USD').assetClass, 'fx');
  assert.equal(resolveSymbol('GBPJPY+').yahoo, 'GBPJPY=X');
  assert.equal(resolveSymbol('US30').assetClass, 'index');
  assert.equal(resolveSymbol('XAUUSD').yahooIsProxy, true);
  assert.equal(resolveSymbol('???'), null);
});

test('CSV: flexible headers, ranges, pending orders, bad levels', () => {
  const csv = [
    'Date;Pair;Direction;Entry;Entry_high;Stop Loss;TP1;TP2',
    '2026-03-10 14:05;XAUUSD;BUY;2345;;2338;2350;2355',
    '2026-03-10 15:00;EURUSD;SELL LIMIT;1.0900;;1.0930;1.0850;',
    '2026-03-11 09:00;BTC;LONG;64200;63800;62900;65000;66000',
    '2026-03-11 10:00;GOLD;BUY;2345;;2350;2340;',
    '2026-03-11 11:00;???;BUY;1;;;;',
  ].join('\n');
  const { calls, skipped } = parseCallsCsv(csv);
  assert.equal(calls.length, 4);
  assert.equal(skipped.length, 1);
  assert.equal(calls[0].side, 'BUY');
  assert.deepEqual(calls[0].tps, [2350, 2355]);
  assert.equal(calls[1].orderType, 'limit');
  assert.deepEqual(calls[2].entryRange, [63800, 64200]);
  assert.equal(calls[2].entry, 64000);
  // Stop above entry on a BUY and a target below: both dropped with a warning.
  assert.equal(calls[3].sl, null);
  assert.deepEqual(calls[3].tps, []);
  assert.ok(calls[3].warnings.some((w) => /wrong side/.test(w)));
});

test('CSV: reports missing columns', () => {
  const { calls, skipped } = parseCallsCsv('foo,bar\n1,2');
  assert.equal(calls.length, 0);
  assert.match(skipped[0].reason, /missing column/);
});

test('parseSignalText reads common channel formats', () => {
  const cases = [
    ['XAUUSD BUY NOW @ 2345\nSL 2338\nTP1 2350\nTP2 2355\nTP3 2365', { side: 'BUY', entry: 2345, sl: 2338, tps: [2350, 2355, 2365] }],
    ['🔥GOLD SELL 2361-2364🔥\n✅TP 2358\n✅TP 2355\n❌SL 2368', { side: 'SELL', entryRange: [2361, 2364], sl: 2368, tps: [2358, 2355] }],
    ['BUY EURUSD 1.0850\nStop loss: 1.0820\nTake profit: 1.0900', { entry: 1.085, sl: 1.082, tps: [1.09] }],
    ['#BTC Long Entry: 64200 - 63800 Targets: 65000, 66000 Stoploss: 62900', { entryRange: [64200, 63800], sl: 62900, tps: [65000, 66000] }],
    ['GBPJPY SELL LIMIT 191.20 SL 191.80 TP 190.40', { orderType: 'limit', entry: 191.2 }],
    ['Gold beli sekarang 2340 SL 2333 TP 2348', { side: 'beli', entry: 2340 }],
    ['BTCUSDT.P SHORT\nEntry 67,250\nTP1: 66,500\nTP2: 65,800\nSL: 68,000', { entry: 67250, sl: 68000, tps: [66500, 65800] }],
    ['XAUUSD SELL @ 2,401.50 SL 2,406.00 TP 2,395.00', { entry: 2401.5, sl: 2406, tps: [2395] }],
  ];
  for (const [text, want] of cases) {
    const got = parseSignalText(text);
    assert.ok(got, `parsed: ${text}`);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${k} in ${JSON.stringify(text)}`);
  }
});

test('parseSignalText ignores chatter and result claims', () => {
  for (const t of ['Good morning traders!', 'XAUUSD BUY TP1 HIT ✅ +50 pips', 'SL hit on gold, next one will be better', 'Join VIP, 90% win rate', 'We are long term bullish on BTC']) {
    assert.equal(parseSignalText(t), null, t);
  }
});

test('parseSignalText reads short calls with no stop or target, and skips longer chatter', () => {
  for (const [t, entry] of [
    ['Gold buy now 2340', 2340],
    ['XAUUSD BUY NOW @ 2345', 2345],
    ['BTC long 64200', 64200],
    ['#EURUSD SELL 1.0850 now', 1.085],
    ['Entry: 2340 gold buy now, small lot please', 2340],
    ['XAUUSD BUY 2345\n\nNot financial advice. Trade at your own risk and never risk more than you can afford to lose.', 2345],
    ['BTC long 64200 #crypto #bitcoin #btc #trading #signals #binance #futures #altcoins #bullrun #hodl #moon #gains', 64200],
    ['SELL EURUSD 1.0850\nSL to follow\nTP to follow\n#forex #eurusd', 1.085],
    ['Beli XAUUSD sekarang 2340, SL dan TP akan dihantar sebentar lagi. Pastikan anda guna lot kecil sahaja.', 2340],
    ['🚀 GOLD SELL 2361-2364 🚀\nWait for the next post for targets, they come in a few minutes.', 2361],
    ['Beli emas sekarang 2340', 2340],
    ['BUY XAUUSD 2345\r\nGood luck', 2345],
    ['Gold signal today\nXAUUSD SELL 2361', 2361],
    ['GOLD UPDATE 📢\n\nXAUUSD BUY NOW 2345', 2345],
    ['BUY GOLD. 2345', 2345],
    ['GBPJPY+ BUY 191.20', 191.2],
    ['GOLD,BUY,2345', 2345],
    ['#XAUUSD\nSELL\n2361', 2361],
    ['XAUUSD buy now 2345 💰 TP and SL coming', 2345],
    ['XAUUSD BUY 2345 good luck', 2345],
    ['GER40 short 18500 risky', 18500],
    ['EURUSD SELL LIMIT AT PRICE 1.0850', 1.085],
    ['BUY XAUUSD at current price 2345', 2345],
    ['GBPJPY SELL 188.50 now, stop and target in VIP group only. Join VIP for full signals.', 188.5],
    ['#BTC/USDT\nLONG\nLeverage: Cross 20x\nEntry Zone: 63800 - 64200\nStop and targets will be posted shortly', 63800],
  ]) {
    const got = parseSignalText(t);
    assert.ok(got, t);
    assert.equal(got.entry ?? got.entryRange?.[0], entry, t);
  }
  for (const t of [
    'Over 50 million people can now buy TON directly in Telegram Wallet, with no fees for the first month and no extra steps.',
    'We are long term bullish on BTC here. If it closes the week above 64200 we could see a lot more upside into the new year.',
    'Quick update: many of you asked whether to buy GOLD after the 2400 break. Our plan stays the same, wait for the retest and keep risk small.',
    'You can now buy TON in 50 countries with Telegram Wallet, no fees for the first month and no extra steps needed.',
    'you can now buy TON in 50 countries',
    'BTC is trading at 64200 right now. We are long term bullish and expect a lot more upside into the new year.',
    'Should I buy gold at 2400?',
    'Do not buy BTC at 64200!',
    'Buy BTC at 64200? Not yet.',
  ]) assert.equal(parseSignalText(t), null, t);
  // A long post still counts when it gives a stop or a target.
  const long = parseSignalText('Many of you asked about gold today, so here is our plan for the session. XAUUSD BUY 2345, SL 2338, TP 2360. Keep risk small, as always, and do not chase the move.');
  assert.ok(long);
  assert.equal(long.sl, 2338);
});

test('parseSignalText flags stops given in pips', () => {
  const got = parseSignalText('XAUUSD BUY 2345 SL 30 pips TP 2360');
  assert.equal(got.sl, null);
  assert.equal(got.slInPips, true);
});

test('Telegram export: edits, missing ids, claims linked by reply', () => {
  const json = {
    name: 'Test Channel',
    messages: [
      { id: 10, type: 'message', date: '2026-03-10T14:05:00', date_unixtime: '1773151500', text: 'XAUUSD BUY @ 2345 SL 2338 TP 2350' },
      { id: 11, type: 'message', date_unixtime: '1773155100', text: [{ type: 'bold', text: 'TP hit ' }, '✅'], reply_to_message_id: 10 },
      { id: 14, type: 'message', date_unixtime: '1773158700', edited_unixtime: '1773162300', text: 'EURUSD SELL 1.0900 SL 1.0930 TP 1.0850' },
      { id: 15, type: 'service', date_unixtime: '1773158800', action: 'pin_message' },
      { id: 16, type: 'message', date_unixtime: '1773158900', text: 'Have a great weekend' },
    ],
  };
  const { calls, channel } = parseTelegramExport(json);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].time, 1773151500000);
  assert.equal(calls[0].claim, 'win');
  assert.equal(calls[1].source.edited, true);
  assert.equal(channel.missingIds, 2);
  assert.equal(channel.editedCalls, 1);
  assert.equal(channel.claimedWins, 1);
  assert.equal(channel.name, 'Test Channel');
});

test('Telegram export: several result replies read as mixed, the latest time is kept, and a result in the call itself counts', () => {
  const json = {
    messages: [
      { id: 10, type: 'message', date_unixtime: '1773151500', text: 'XAUUSD BUY @ 2345 SL 2338 TP 2350' },
      { id: 11, type: 'message', date_unixtime: '1773155100', text: 'TP1 hit ✅', reply_to_message_id: 10 },
      { id: 12, type: 'message', date_unixtime: '1773156100', text: 'SL hit', reply_to_message_id: 10 },
      { id: 13, type: 'message', date_unixtime: '1773158700', edited_unixtime: '1773162300', text: 'EURUSD SELL 1.0900 SL 1.0930 TP 1.0850 ✅ TP hit' },
    ],
  };
  const { calls } = parseTelegramExport(json);
  assert.equal(calls[0].claim, 'mixed');
  assert.equal(calls[0].claimTime, 1773156100000);
  assert.equal(calls[1].claim, 'win');
  assert.equal(calls[1].claimTime, null);
});

test('Telegram export: rejects non-export JSON', () => {
  const { calls, skipped } = parseTelegramExport({ hello: 'world' });
  assert.equal(calls.length, 0);
  assert.match(skipped[0].reason, /Telegram export/);
});

test('parseSignalText reads Cornix-style and numbered lists', () => {
  const cornix = `⚡⚡ #BTC/USDT ⚡⚡
Exchange: Binance Futures
Signal Type: Regular (Long)
Leverage: Cross (20X)

Entry Targets:
1) 64200
2) 63800

Take-Profit Targets:
1) 65000
2) 66000
3) 67500

Stop Targets:
1) 62900`;
  const got = parseSignalText(cornix);
  assert.equal(got.side, 'Long');
  assert.deepEqual(got.entryRange, [64200, 63800]);
  assert.deepEqual(got.tps, [65000, 66000, 67500]);
  assert.equal(got.sl, 62900);

  const keycaps = 'XAUUSD SELL 2650\nTP 1️⃣ 2645\nTP 2️⃣ 2640\nSL 2656';
  const k = parseSignalText(keycaps);
  assert.deepEqual(k.tps, [2645, 2640]);
  assert.equal(k.sl, 2656);
  assert.equal(k.entry, 2650);
});

test('parseSignalText skips percentages, leverage and times', () => {
  const got = parseSignalText('ETHUSDT LONG 10x at 14:05\nEntry 3150\nTP 3200 (+1.6%)\nSL 3110');
  assert.equal(got.entry, 3150);
  assert.deepEqual(got.tps, [3200]);
  assert.equal(got.sl, 3110);
});

test('parseSignalText: ladder-of-targets gold format seen on public channels', () => {
  const call = parseSignalText('XAUUSD SELL NOW 4182\n\nTP 4179\nTP 4176\nTP 4173\nTP 4170\nTP 4167\nTP 4164\nTP 4161\n\nSL 4194');
  assert.equal(call.entry, 4182);
  assert.equal(call.sl, 4194);
  assert.equal(call.tps.length, 7);
  // Result posts are claims, never calls.
  for (const t of ['#XAUUSD BUY\n\nTP1 HIT 30+ PIPS PROFIT DONE', '#XAUUSD BUY\n\nAll TARGET COMPLETE 210+ PIPS DONE']) {
    assert.equal(parseSignalText(t), null, t);
  }
});

test('posts that list zero losses are counted, and nothing that merely mentions losses', () => {
  const claims = [
    'GOLD FREE CHANNEL PERFORMANCE:\nXAUUSD BUY: +33 pips\nTotal Gain: +223 PIPS\nTotal loss: -0 PIPS',
    'Loss: 0 | Win: 15',
    '0 losses this week, again!',
  ];
  const not = [
    'Total loss: -45 PIPS',
    'How to never lose again? Join our webinar',
    'Nobody has a 100% win rate. Be careful of scammers',
    'Move SL to entry, no loss trade now (break even)',
    'There is no loss in learning',
    'I never lose hope in this market',
    'Zero loss tolerance policy for our risk team',
    '0 loss streak broken today, 1 SL hit',
    'Total loss: 0? Not possible, every trader loses',
    'SL: 0 TP: 0 (levels coming)',
    'XAUUSD BUY 3602.49 SL 3592.49 TP 3622.49',
  ];
  const texts = [...claims, ...not];
  const messages = texts.map((text, i) => ({ id: i + 1, type: 'message', date_unixtime: String(1798000000 + i * 3600), text }));
  const { channel } = parseTelegramExport({ name: 't', messages });
  assert.deepEqual(channel.noLossClaims.map((c) => c.ref), ['message 1', 'message 2', 'message 3']);
  const t0 = 1798000000 * 1000;
  const audit = { period: { from: t0, to: t0 + 86_400_000 }, scorecard: { calls: 0, late: {}, posted: { losses: 5 }, follower: {} } };
  assert.ok(redFlags(audit, channel).some((f) => f.startsWith('3 posts (message 1, message 2, message 3) list zero losses') && f.endsWith('include 5 losses')));
  // No measured losses, or claims from another time: no flag.
  assert.ok(!redFlags({ ...audit, scorecard: { ...audit.scorecard, posted: { losses: 0 } } }, channel).some((f) => /zero losses/.test(f)));
  const later = { ...audit, period: { from: t0 + 60 * 86_400_000, to: t0 + 61 * 86_400_000 } };
  assert.ok(!redFlags(later, channel).some((f) => /zero losses/.test(f)));
});

test('formats from a real public gold channel: calls, result updates and weekly recaps', () => {
  // Posts as seen on a public channel page on 30 Dec 2026, links and promo text trimmed.
  const call = parseSignalText('XAUUSD BUY 3602.49\nSL: 3592.49\nTP: 3622.49\n--Trade by Liam');
  assert.deepEqual([call.side, call.market, call.entry, call.sl, call.tps], ['BUY', 'XAUUSD', 3602.49, 3592.49, [3622.49]]);
  for (const t of [
    // A weekly recap: dates and pips, not a call. It used to read as "XAUUSD BUY 21" with no stop.
    '🥇GOLD FREE CHANNEL PERFORMANCE:\n➡️21st - 24th December\n\n✅XAUUSD BUY: +33 pips\n✅XAUUSD SELL: +109 pips\n✅XAUUSD BUY: +63 pips\n\nTotal Gain: +223 PIPS\nTotal loss: -0 PIPS\nNet Profit: +223 PIPS\n👑Upgrade to VIP today:',
    'XAUUSD CLOSE HALF 54+ PIPS PROFIT ✅✅ MOVE SL TO ENTRY',
    'XAUUSD RUNNING 157+ PIPS PROFIT ✅ SMALL LOT HOLDER CAN FULL CLOSE WITH PROFIT 🔥💯',
    'GOLD SMASHED FULL TP! 💯💯 +200 PIPS SECURED! 💰💰',
  ]) assert.equal(parseSignalText(t), null, t);
});
