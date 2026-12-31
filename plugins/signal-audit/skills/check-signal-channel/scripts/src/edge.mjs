// Is this result an edge, or luck?
//
// A positive total proves little: a strategy with no edge at all ends above zero about half the
// time. This test asks a harder question. Imagine starting with 1 unit and betting a fixed share
// of the free cash on every signal. If the signals have no edge after costs, that money cannot be
// expected to grow, and the chance of it ever reaching 20 units is at most 1 in 20 (Ville's
// inequality). So the size of the pile is the evidence. We average over 20 bet sizes instead of
// picking the one that looks best afterwards.
//
// Why this and not a t-test or a bootstrap:
// - It stays valid when you look again after every new signal, which is what a CI gate does.
// - It is not fooled by a 100% win rate. Thirty small wins in a row say nothing about the one
//   large loss that has not happened yet; the bets here are sized to survive that loss.
//
// The proof needs one thing: a bet may only use what was known when it was placed. So:
// - The stake is set when the signal is published and stays locked until the signal closes.
//   Overlapping signals share the same cash. (Averaging signals that overlap looks harmless but
//   is not: losers often stay open longer than winners, so the average hides them.)
// - Signals published at the same moment split one stake evenly, whichever closes first.
// - A bet is measured in what the trade would lose at its stop from the price it was really
//   filled at, after costs. A late fill can risk several times the planned R.
// - A trade that was entered but has no known result counts as that full loss.
// - A signal that was edited after it was published counts as a full loss too, with its stake
//   back at the worst moment. Whatever the original said, and whichever posts someone chose to
//   edit after seeing the results, the pile cannot end higher than without the edits.
//
// Assumption: a loss is normally no worse than MAX_LOSS times the loss at the stop. If the record
// holds a worse one, every bet is made small enough to have survived it.

export const MAX_LOSS = 2
export const ALPHA = 0.05
const SIZES = 20
const CAP = 1e200 // counting stops here, so a very strong record cannot overflow

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0

const unitOf = r => r.unit > 0 && Number.isFinite(r.unit) ? r.unit : 1
const worstLoss = (rows, maxLoss) => rows.reduce((max, r) => Number.isFinite(r.net) ? Math.max(max, -r.net / unitOf(r)) : max, maxLoss)

/** Bets in order, the moments they were published, and the moment each one's stake is free again. */
function moments(rows) {
  const timed = rows.every(r => Number.isFinite(r.from))
  const bets = rows.map((r, i) => {
    const from = timed ? r.from : 2 * i
    return { from, to: timed ? Math.max(from, r.to ?? Infinity) : 2 * i + 1, edited: Boolean(r.edited),
      net: r.edited ? -1 : Number.isFinite(r.net) ? r.net / unitOf(r) : r.unknown ? -1 : 0 }
  }).sort((a, b) => order(a.from, b.from))
  const starts = []
  bets.forEach((b, i) => { if (!i || b.from !== bets[i - 1].from) starts.push(i) })
  const free = Int32Array.from(bets, b => { // the first later moment at or after `to`
    let lo = 0, hi = starts.length
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (bets[starts[mid]].from < b.to) lo = mid + 1; else hi = mid }
    return lo < starts.length && bets[starts[lo]].from === b.from ? lo + 1 : lo
  })
  return { bets, starts, free }
}

/**
 * The average pile across bet sizes once every signal has closed, from a start of 1.
 * Uses only + - * / so every browser and Node version gets exactly the same number.
 *
 * It works backwards. `later[s]` is what one free unit at moment s has become by the end. A stake
 * grows with its own result and then with everything after it is freed. For an edited signal the
 * real closing time cannot be trusted either, so its stake comes back at the worst moment.
 */
export function pile(rows, maxLoss = MAX_LOSS) {
  const { bets, starts, free } = moments(rows), worst = worstLoss(rows, maxLoss)
  const growth = Float64Array.from(bets, b => 1 + b.net / worst), later = new Float64Array(starts.length + 1)
  let total = 0
  for (let k = 1; k <= SIZES; k++) {
    const share = k / SIZES
    later[starts.length] = 1
    for (let s = starts.length - 1; s >= 0; s--) {
      const start = starts[s], end = starts[s + 1] ?? bets.length
      let back = 0
      for (let i = start; i < end; i++) {
        let value = later[free[i]]
        if (bets[i].edited) for (let j = s + 1; j < free[i]; j++) value = Math.min(value, later[j])
        back += growth[i] * value
      }
      later[s] = Math.min(CAP, (1 - share) * later[s + 1] + share * back / (end - start))
    }
    total += later[0]
  }
  return total / SIZES
}

/** Turns the pile into a verdict. `trials` can be changed later without the rows. */
export function judge({ signals, unknown, avg, pile, maxLoss = MAX_LOSS }, { trials = 1, alpha = ALPHA } = {}) {
  if (!Number.isInteger(trials) || trials < 1 || trials > 1e6) throw Error('Trials must be a whole number from 1 to 1000000.')
  if (!(alpha > 0 && alpha < 1)) throw Error('Alpha must be between 0 and 1.')
  const goal = trials / alpha
  const status = !signals ? 'none' : avg <= 0 ? 'losing' : pile >= goal ? 'proven' : 'unproven'
  // The chance that luck alone gives evidence this strong, allowing for every version tried.
  const luck = Math.min(1, trials / pile)
  // At the pace so far, how many more signals until the evidence is strong enough.
  const more = status === 'unproven' && pile > 1 ? Math.ceil(signals * (Math.log(goal) / Math.log(pile) - 1)) : null
  return { status, signals, unknown, avg, pile, luck, trials, alpha, maxLoss, more }
}

/**
 * @param {Array<{net:number|null, unit?:number|null, unknown?:boolean, edited?:boolean, from?:number, to?:number|null}>} rows
 *   `net` is the result in R after costs, or null when there is none. `unit` is what the trade
 *   would lose at its stop, in R after costs, as known when it was entered (default 1). Set
 *   `unknown` when the trade was entered but its result is not known, and `edited` when the signal
 *   was changed after publication (`to` is then the latest it could have closed). `from` is when the signal was published and
 *   `to` when its result was known, in milliseconds. Without times, rows are taken in order.
 * @param {{trials?:number, alpha?:number, maxLoss?:number}} [options] `trials` is how many
 *   versions of the strategy you tried before keeping this one. Trying 20 and showing the best
 *   needs 20 times the evidence.
 */
export function edgeTest(rows, options = {}) {
  const maxLoss = options.maxLoss ?? MAX_LOSS
  if (!(maxLoss > 0 && Number.isFinite(maxLoss))) throw Error('The largest expected loss must be above zero.')
  const scored = rows.filter(r => Number.isFinite(r.net) && !r.edited)
  return judge({
    signals: scored.length,
    unknown: rows.filter(r => r.edited || !Number.isFinite(r.net) && r.unknown).length,
    avg: scored.length ? scored.reduce((sum, r) => sum + r.net, 0) / scored.length : null,
    pile: pile(rows, maxLoss),
    maxLoss: worstLoss(rows, maxLoss)
  }, options)
}

/** One plain sentence for a person. */
export function edgeSentence(e) {
  const signals = `${e.signals} signal${e.signals === 1 ? '' : 's'}`
  const over = e.unknown ? `${signals}, with ${e.unknown} edited or unfinished counted as losses` : signals
  if (e.status === 'none') return 'No scored signals, so there is nothing to test.'
  if (e.status === 'losing') return `No profit after costs over ${signals}.`
  const chance = e.luck < 0.001 ? 'less than 0.1%' : `${(e.luck * 100).toFixed(e.luck < 0.1 ? 1 : 0)}%`
  if (e.status === 'proven') return `Unlikely to be luck: no-edge signals look this good at most ${chance} of the time, over ${over}.`
  const wait = e.more == null ? 'There is no sign of an edge beyond luck yet.'
    : `At this pace it needs about ${e.more.toLocaleString('en-US')} more signals.`
  return `Could be luck: ${over}${e.unknown ? ',' : ''} ${e.signals === 1 ? 'is' : 'are'} not enough to tell. ${wait}`
}
