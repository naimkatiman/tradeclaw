import { resolveSymbol } from './symbols.mjs';

/**
 * @typedef {object} Call
 * @property {string} id
 * @property {number} time            epoch ms when the call was posted
 * @property {string} rawSymbol
 * @property {import('./symbols.mjs').SymbolInfo} market
 * @property {'BUY' | 'SELL'} side
 * @property {number | null} entry     stated entry (midpoint when a range was given)
 * @property {[number, number] | null} entryRange
 * @property {'market' | 'limit' | 'stop'} orderType  pending types wait for price to reach entry
 * @property {number | null} sl
 * @property {number[]} tps
 * @property {{ kind: 'csv' | 'telegram', ref: string, edited?: boolean, text?: string }} source
 * @property {string[]} warnings
 */

/**
 * Build a Call, normalising side and checking that the levels make sense.
 * Returns { call } or { error } so parsers can report skipped rows.
 */
export function buildCall({ id, time, rawSymbol, side, entry = null, entryRange = null, orderType = 'market', sl = null, tps = [], source }) {
  const market = resolveSymbol(rawSymbol);
  if (!market) return { error: `unknown market "${rawSymbol}"` };
  if (!Number.isFinite(time)) return { error: 'missing or unreadable time' };
  const s = normaliseSide(side);
  if (!s) return { error: `unknown side "${side}"` };

  const warnings = [];
  if (entryRange) {
    const [a, b] = entryRange[0] <= entryRange[1] ? entryRange : [entryRange[1], entryRange[0]];
    entryRange = [a, b];
    entry = (a + b) / 2;
  }
  let cleanTps = tps.filter((x) => Number.isFinite(x) && x > 0);
  let cleanSl = Number.isFinite(sl) && sl > 0 ? sl : null;

  if (entry != null) {
    const dir = s === 'BUY' ? 1 : -1;
    if (cleanSl != null && (cleanSl - entry) * dir >= 0) {
      warnings.push(`stop ${cleanSl} is on the wrong side of entry ${entry}; stop ignored`);
      cleanSl = null;
    }
    const wrongTps = cleanTps.filter((tp) => (tp - entry) * dir <= 0);
    if (wrongTps.length) {
      warnings.push(`target(s) ${wrongTps.join(', ')} on the wrong side of entry; ignored`);
      cleanTps = cleanTps.filter((tp) => (tp - entry) * dir > 0);
    }
    // Order targets nearest-first.
    cleanTps.sort((x, y) => (x - y) * dir);
  }
  if (cleanSl == null) warnings.push('no stop loss');

  return {
    call: {
      id: String(id),
      time,
      rawSymbol,
      market,
      side: s,
      entry,
      entryRange,
      orderType,
      sl: cleanSl,
      tps: cleanTps,
      source,
      warnings,
    },
  };
}

export function normaliseSide(side) {
  const t = String(side ?? '').trim().toUpperCase();
  if (['BUY', 'LONG', 'B', 'BELI', 'CALL'].includes(t)) return 'BUY';
  if (['SELL', 'SHORT', 'S', 'JUAL', 'PUT'].includes(t)) return 'SELL';
  return null;
}

/** A post with the same market, side and levels this soon after a call repeats it. */
export const REPEAT_WINDOW_MS = 2 * 3_600_000;

/**
 * Channels often post the same call several times ("again", "entry still valid", a re-post
 * with a chart). Scoring each copy would count one trade as several, so a call with the same
 * market, side, order type and levels as one posted at most two hours before it is a repeat,
 * counted once, from its first post.
 * @param {Call[]} calls
 * @returns {{ unique: Call[], repeats: { id: string, of: string }[] }}
 */
export function countRepeatsOnce(calls) {
  const sorted = [...calls].sort((a, b) => a.time - b.time);
  const firstByKey = new Map();
  const unique = [];
  const repeats = [];
  for (const c of sorted) {
    const key = JSON.stringify([c.market.symbol, c.side, c.orderType, c.entry, c.entryRange, c.sl, c.tps]);
    const first = firstByKey.get(key);
    if (first && c.time - first.time <= REPEAT_WINDOW_MS) {
      repeats.push({ id: c.id, of: first.id });
      continue;
    }
    firstByKey.set(key, c);
    unique.push(c);
  }
  return { unique, repeats };
}
