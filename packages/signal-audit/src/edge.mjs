// Is this result an edge, or luck?
//
// A positive total proves little: a strategy with no edge at all ends above zero about half the
// time. This test asks a harder question. Imagine starting with 1 unit and betting a fixed share
// of it on every signal. If the signals have no edge after costs, that money cannot be expected
// to grow, and the chance of it ever reaching 20 units is at most 1 in 20 (Ville's inequality).
// So the size of the pile is the evidence. We average over 20 bet sizes instead of picking the
// one that looks best afterwards.
//
// Why this and not a t-test or a bootstrap:
// - It stays valid when you look again after every new signal, which is what a CI gate does.
// - It is not fooled by a 100% win rate. Thirty small wins in a row say nothing about the one
//   large loss that has not happened yet; the bets here are sized to survive that loss.
//
// Assumption: a loss is normally no worse than MAX_LOSS R. A larger one wipes out every bet size
// that could not have survived it.

export const MAX_LOSS = 2
export const ALPHA = 0.05
const SIZES = 20

/**
 * Signals open at the same time are one bet, not several: five gold longs win or lose together.
 * Each run of overlapping signals becomes one bet with their average result.
 * Rows need `net` and, for overlap, `from` and `to` in milliseconds.
 */
export function independentBets(rows) {
  const scored = rows.filter(r => Number.isFinite(r.net))
  if (!scored.every(r => Number.isFinite(r.from) && Number.isFinite(r.to))) return scored.map(r => r.net)
  const bets = []
  let end = -Infinity, sum = 0, count = 0
  for (const r of [...scored].sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (count && r.from >= end) { bets.push(sum / count); sum = 0; count = 0; end = -Infinity }
    sum += r.net
    count++
    end = Math.max(end, r.to)
  }
  if (count) bets.push(sum / count)
  return bets
}

/** log of the average pile across bet sizes, after betting on every result in turn. */
export function logEvidence(results, maxLoss = MAX_LOSS) {
  const logs = []
  for (let k = 1; k <= SIZES; k++) {
    const size = k / SIZES / maxLoss
    let log = 0
    for (const r of results) log += Math.log(Math.max(0, 1 + size * r))
    logs.push(log)
  }
  const top = Math.max(...logs)
  if (top === -Infinity) return -Infinity
  return top + Math.log(logs.reduce((s, l) => s + Math.exp(l - top), 0) / SIZES)
}

/**
 * @param {Array<{net:number, from?:number, to?:number}>} rows results in R after costs
 * @param {{trials?:number, alpha?:number, maxLoss?:number}} [options] `trials` is how many
 *   versions of the strategy you tried before keeping this one. Trying 20 and showing the best
 *   needs 20 times the evidence.
 */
export function edgeTest(rows, { trials = 1, alpha = ALPHA, maxLoss = MAX_LOSS } = {}) {
  if (!Number.isInteger(trials) || trials < 1 || trials > 1e6) throw Error('Trials must be a whole number from 1 to 1000000.')
  if (!(alpha > 0 && alpha < 1)) throw Error('Alpha must be between 0 and 1.')
  if (!(maxLoss > 0 && Number.isFinite(maxLoss))) throw Error('The largest expected loss must be above zero.')
  const bets = independentBets(rows)
  const signals = rows.filter(r => Number.isFinite(r.net)).length
  const n = bets.length
  const avg = signals ? rows.reduce((s, r) => s + (Number.isFinite(r.net) ? r.net : 0), 0) / signals : null
  const log = n ? logEvidence(bets, maxLoss) : 0
  const goal = Math.log(trials / alpha)
  // The chance that luck alone gives evidence this strong, allowing for every version tried.
  const luck = Math.min(1, trials * Math.exp(-log))
  const status = !n ? 'none' : avg <= 0 ? 'losing' : log >= goal ? 'proven' : 'unproven'
  // At the pace so far, how many more independent signals until the evidence is strong enough.
  const more = status === 'unproven' && log > 0 ? Math.ceil(n * (goal - log) / log) : null
  return { status, signals, bets: n, avg, luck, trials, alpha, maxLoss, more }
}

/** One plain sentence for a person. */
export function edgeSentence(e) {
  const bets = e.bets === e.signals ? `${e.signals} signals` : `${e.signals} signals (${e.bets} independent bets)`
  if (e.status === 'none') return 'No scored signals, so there is nothing to test.'
  if (e.status === 'losing') return `Loses after costs over ${bets}.`
  const chance = e.luck < 0.001 ? 'less than 0.1%' : `${(e.luck * 100).toFixed(e.luck < 0.1 ? 1 : 0)}%`
  if (e.status === 'proven') return `Unlikely to be luck: no-edge signals look this good at most ${chance} of the time, over ${bets}.`
  const wait = e.more == null ? 'There is no sign of an edge beyond luck yet.'
    : `At this pace it needs about ${e.more.toLocaleString('en-US')} more independent signals.`
  return `Could be luck: ${bets} are not enough to tell. ${wait}`
}
