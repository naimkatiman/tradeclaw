import { test } from 'node:test'
import assert from 'node:assert/strict'
import { edgeTest, edgeSentence, independentBets, logEvidence } from '../src/edge.mjs'
import { renderBadge, scorecard, verdict } from '../src/index.mjs'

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

test('signals open together count as one bet', () => {
  const together = Array.from({ length: 5 }, (_, i) => ({ net: 1, from: i, to: 10 }))
  assert.deepEqual(independentBets(together), [1])
  assert.deepEqual(independentBets([{ net: 1, from: 0, to: 5 }, { net: -1, from: 5, to: 9 }]), [1, -1])
  assert.equal(independentBets([{ net: 1 }, { net: 2 }]).length, 2, 'without times every result counts')
})

test('evidence is a fair game: with no edge the average pile stays at 1', () => {
  // Every sequence of 8 coin flips, equally likely, so this is exact rather than sampled.
  let total = 0
  for (let bits = 0; bits < 256; bits++) total += Math.exp(logEvidence(Array.from({ length: 8 }, (_, i) => bits >> i & 1 ? 1 : -1)))
  assert.ok(Math.abs(total / 256 - 1) < 1e-12)
})

test('a loss too large to survive destroys the evidence instead of being ignored', () => {
  const before = repeat([2, -1, 1.5], 30)
  assert.ok(logEvidence([...before, -10]) < logEvidence(before) - 5)
  assert.equal(logEvidence([-1e9]), -Infinity)
  assert.equal(edgeTest(apart([-1e9, 2e9])).luck, 1)
})

const audit = (results) => {
  const leg = (netR, i) => ({ status: netR > 0 ? 'win' : 'loss', netR, grossR: netR, costR: 0, entryTime: 2 * i, exitTime: 2 * i + 1 })
  const rows = results.map((netR, i) => ({
    call: { sl: 1, tps: [2], market: { symbol: 'XAUUSD' }, source: { kind: 'csv', edited: false }, claim: null },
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
