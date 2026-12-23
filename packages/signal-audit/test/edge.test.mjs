import { test } from 'node:test'
import assert from 'node:assert/strict'
import { edgeTest, edgeSentence, judge, pile } from '../src/edge.mjs'
import { renderBadge, resolveCall, scorecard, verdict } from '../src/index.mjs'

const apart = results => results.map((net, i) => ({ net, from: 2 * i, to: 2 * i + 1 }))
const repeat = (pattern, times) => Array.from({ length: times }, () => pattern).flat()

test('thirty wins in a row with no loss is not proof', () => {
  const perfect = edgeTest(apart(Array(30).fill(0.05)))
  assert.equal(perfect.status, 'unproven')
  assert.ok(perfect.luck > 0.05)
  assert.match(edgeSentence(perfect), /^Could be luck: 30 signals are not enough to tell/)
})

test('a strong steady edge is proven and a losing record never is', () => {
  const good = edgeTest(apart(repeat([2, -1, 1.5, -1, 2], 30)))
  assert.equal(good.status, 'proven')
  assert.ok(good.luck <= 0.05)
  assert.equal(edgeTest(apart(repeat([1, -1.1], 200))).status, 'losing')
  assert.equal(edgeTest([]).status, 'none')
  assert.equal(edgeTest([{ net: null }]).status, 'none')
})

test('trying more versions needs more evidence', () => {
  const rows = apart(repeat([2, -1, 1, -1], 80))
  const one = edgeTest(rows), many = edgeTest(rows, { trials: 100000 })
  assert.equal(one.status, 'proven')
  assert.equal(many.status, 'unproven')
  assert.ok(many.more > 0)
  assert.throws(() => edgeTest(rows, { trials: 0 }), /whole number/)
  assert.throws(() => edgeTest(rows, { trials: 1.5 }), /whole number/)
})

test('signals published together share one stake, in any order', () => {
  const copies = [1, 1, 1].map(net => ({ net, from: 0, to: 5 }))
  assert.ok(Math.abs(pile(copies) - pile([copies[0]])) < 1e-12, 'copying a row adds no evidence')
  const split = [{ net: 0.25, from: 0, to: 1 }, { net: -1, from: 0, to: 9 }, { net: 1, from: 4, to: 6 }]
  assert.ok(Math.abs(pile(split) - pile([split[1], split[2], split[0]])) < 1e-12)
})

test('a stake stays locked until its signal closes', () => {
  // Two +1R wins. One after the other, the second bets with the first one's profit; together it cannot.
  const inTurn = pile([{ net: 1, from: 0, to: 5 }, { net: 1, from: 5, to: 9 }])
  const together = pile([{ net: 1, from: 0, to: 6 }, { net: 1, from: 5, to: 9 }])
  assert.ok(inTurn > together && together > 1)
})

test('a trade with no known result counts as a loss, and one never entered does not', () => {
  const rows = apart(repeat([1, -1, 1], 20))
  const open = edgeTest([...rows, { net: null, unknown: true, from: 1000, to: null }])
  const unfilled = edgeTest([...rows, { net: null, from: 1000, to: 1001 }])
  assert.ok(open.pile < edgeTest(rows).pile)
  assert.equal(open.unknown, 1)
  assert.match(edgeSentence({ ...open, status: 'proven' }), /over 60 signals, with 1 edited or unfinished counted as losses/)
  assert.ok(Math.abs(unfilled.pile - edgeTest(rows).pile) < 1e-9)
})

test('evidence is a fair game: with no edge the average pile stays at 1', () => {
  // Every sequence of 8 coin flips, equally likely, so this is exact rather than sampled.
  let total = 0
  for (let bits = 0; bits < 256; bits++) total += pile(apart(Array.from({ length: 8 }, (_, i) => bits >> i & 1 ? 1 : -1)))
  assert.ok(Math.abs(total / 256 - 1) < 1e-12)
})

test('it stays fair when losers are held longer than winners, at every look', () => {
  // 80% win +0.25R and close at once; 20% lose 1R and stay open across the next four signals.
  // The average of all 2^10 outcomes, weighted by their chance, may never exceed 1.
  const N = 10
  for (const looks of [N, 6, 3]) {
    let total = 0, shown = 0
    for (let bits = 0; bits < 2 ** N; bits++) {
      let chance = 1
      const now = 2 * looks
      const rows = Array.from({ length: looks }, (_, i) => {
        const win = bits >> i & 1, from = 2 * i, to = from + (win ? 1 : 9)
        return to <= now ? { net: win ? 0.25 : -1, from, to } : { net: null, unknown: true, from, to: null }
      })
      for (let i = 0; i < N; i++) chance *= bits >> i & 1 ? 0.8 : 0.2
      total += chance * pile(rows)
      shown += chance
    }
    assert.ok(Math.abs(shown - 1) < 1e-12)
    assert.ok(total <= 1 + 1e-12, `looking after ${looks} signals gives ${total}`)
  }
})

test('a bet is measured by what the trade really risked at its fill', () => {
  // Filled 4R from its stop, a coin flip wins or loses 4R. Counted per planned R it would look wild.
  const late = apart(repeat([4, -4], 20)).map(r => ({ ...r, unit: 4 })), even = apart(repeat([1, -1], 20))
  assert.ok(Math.abs(edgeTest(late).pile - edgeTest(even).pile) < 1e-9)
  const open = { net: null, unknown: true, unit: 4, from: 1000, to: null }
  assert.ok(Math.abs(edgeTest([...late, open]).pile - edgeTest([...even, { ...open, unit: 1 }]).pile) < 1e-9)
  assert.equal(edgeTest(late).avg, 0, 'the average stays in planned R')
})

test('a loss worse than assumed makes every bet small enough to survive it', () => {
  const before = repeat([2, -1, 1.5], 30), e = edgeTest(apart([...before, -10]))
  assert.equal(e.maxLoss, 10)
  assert.ok(e.pile < edgeTest(apart(before)).pile / 100)
  assert.deepEqual(judge(e, { trials: 7 }), edgeTest(apart([...before, -10]), { trials: 7 }), 'the verdict can be rebuilt')
})

test('no choice of edits, made after seeing the results, can raise the evidence', () => {
  let seed = 7
  const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647
  for (let run = 0; run < 300; run++) {
    const rows = Array.from({ length: 7 }, () => {
      const from = Math.floor(rnd() * 8), to = from + Math.floor(rnd() * 6)
      return { net: rnd() < 0.5 ? -1 : 2 * rnd() - 0.8, from, to, latest: to + Math.floor(rnd() * 6) }
    })
    const honest = pile(rows)
    for (let set = 1; set < 2 ** 7; set++) {
      const changed = rows.map((r, i) => set >> i & 1 ? { net: null, edited: true, from: r.from, to: r.latest } : r)
      assert.ok(pile(changed) <= honest * (1 + 1e-12))
    }
  }
})

test('a loss that swamps everything leaves no evidence', () => {
  assert.ok(pile(apart([-1e9])) < 1)
  assert.equal(edgeTest(apart([-1e9, 2e9])).luck, 1)
})

test('a very long winning record does not overflow', () => {
  const e = edgeTest(apart(Array(5000).fill(10)))
  assert.deepEqual([e.status, Number.isFinite(e.pile), e.luck < 1e-100], ['proven', true, true])
})

const audit = (results) => {
  const leg = (netR, i) => ({ status: netR > 0 ? 'win' : 'loss', netR, grossR: netR, costR: 0, entryTime: 2 * i, exitTime: 2 * i + 1 })
  const rows = results.map((netR, i) => ({
    call: { time: 2 * i, sl: 1, tps: [2], market: { symbol: 'XAUUSD' }, source: { kind: 'csv', edited: false }, claim: null },
    result: { posted: leg(netR, i), follower: leg(netR, i), lateR: 0 },
  }))
  return { scorecard: scorecard(rows), inputHash: '0'.repeat(64) }
}

test('a channel with 20 straight wins is told that could be luck', () => {
  const a = audit(Array(20).fill(0.1))
  assert.equal(a.scorecard.follower.winRate, 1)
  assert.match(verdict(a), /made 0\.10R per call after costs.*win rate 100%\)\. Could be luck: 20 signals/)
  assert.match(renderBadge(a), /could be luck/)
  assert.match(renderBadge(a), /#b45309/)
})

test('a strong record gets a green badge and a losing one keeps its plain verdict', () => {
  const good = audit(repeat([2, -1, 1.5, -1, 2], 30))
  assert.match(verdict(good), /Unlikely to be luck/)
  assert.match(renderBadge(good), /#059669/)
  const bad = audit(repeat([1, -1.2], 50))
  assert.doesNotMatch(verdict(bad), /luck/)
  assert.match(renderBadge(bad), /#dc2626/)
})

test('posting every trade three times adds no evidence', () => {
  // Hourly candles that reach the target or the stop inside the entry candle, 60% winners.
  const H = 3_600_000
  const candles = [], calls = []
  for (let i = 0; i < 110; i++) {
    const t = i * 3 * H, win = i % 5 < 3
    for (let j = 0; j < 3; j++) candles.push({ t: t + j * H, d: H, o: 100, h: j === 1 && win ? 101.5 : 100.2, l: j === 1 && !win ? 98.5 : 99.8, c: 100 })
    calls.push({ time: t + H - 60_000, side: 'BUY', orderType: 'market', entry: 100, sl: 99, tps: [101], market: { symbol: 'XAUUSD', assetClass: 'metals' }, source: { kind: 'csv', edited: false }, claim: null })
  }
  const card = (copies) => scorecard(calls.flatMap((call) => Array(copies).fill({ call, result: resolveCall(call, candles, { costPct: 0 }) }))).follower.evidence
  const once = card(1), thrice = card(3)
  assert.deepEqual([once.signals, thrice.signals], [110, 330])
  assert.ok(once.pile > 1)
  assert.ok(Math.abs(thrice.pile / once.pile - 1) < 1e-9)
  assert.equal(thrice.status, once.status)
})

test('a call that is still open counts as a loss, and one that never filled does not', () => {
  const base = { sl: 1, tps: [2], market: { symbol: 'XAUUSD' }, source: { kind: 'csv', edited: false }, claim: null }
  const row = (time, leg) => ({ call: { ...base, time }, result: { posted: leg, follower: leg, lateR: 0 } })
  const wins = Array.from({ length: 30 }, (_, i) => row(2 * i, { status: 'win', netR: 0.5, grossR: 0.5, costR: 0, entryTime: 2 * i, exitTime: 2 * i, closedBy: 2 * i + 1 }))
  const none = { netR: null, grossR: null, costR: null, entryTime: null, exitTime: null }
  const pileOf = (...more) => scorecard([...wins, ...more]).follower.evidence.pile
  assert.ok(pileOf(row(100, { ...none, status: 'open', entryTime: 100 })) < pileOf())
  assert.ok(Math.abs(pileOf(row(100, { ...none, status: 'not-filled', closedBy: 200 })) - pileOf()) < 1e-6)
  assert.equal(pileOf(row(100, { ...none, status: 'no-data' })), pileOf())
})

test('an edited call counts as a loss, and only the follower result is tested', () => {
  const base = { sl: 1, tps: [2], market: { symbol: 'XAUUSD' }, claim: null }
  const win = (i, edited) => ({ call: { ...base, time: 2 * i, source: { kind: 'telegram', edited } }, result: { lateR: 0, ...Object.fromEntries(['posted', 'follower'].map((k) => [k, { status: 'win', netR: 0.9, grossR: 1, costR: 0.1, entryTime: 2 * i, exitTime: 2 * i, closedBy: 2 * i + 1 }])) } })
  const clean = scorecard(Array.from({ length: 40 }, (_, i) => win(i, false)))
  const half = scorecard(Array.from({ length: 40 }, (_, i) => win(i, i % 2 === 0)))
  assert.equal(clean.follower.evidence.status, 'proven')
  assert.deepEqual([half.follower.evidence.status, half.follower.evidence.unknown], ['unproven', 20])
  assert.equal(clean.posted.evidence, undefined)
  // Removing the stop, or naming a market without prices, does not hide an edited call.
  const cut = (call, status) => ({ call: { ...base, time: 1, source: { kind: 'telegram', edited: true }, ...call }, result: { lateR: 0, posted: { status, netR: null }, follower: { status, netR: null } } })
  assert.equal(scorecard([win(0, false), cut({ sl: null }, 'loss'), cut({}, 'no-data')]).follower.evidence.unknown, 2)
})

test('the badge is not green at exactly zero', () => {
  const zero = { withR: 10, avgNetR: 0, winRate: 0.5, evidence: { status: 'losing', signals: 10 } }
  assert.doesNotMatch(renderBadge({ inputHash: 'a'.repeat(64), scorecard: { follower: zero } }), /#059669/)
})
