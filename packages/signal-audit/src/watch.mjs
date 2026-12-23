import { buildCall } from './calls.mjs';

/**
 * Watching a channel: remember every call the first time it is seen.
 *
 * Telegram keeps only the latest text of a post, and a deleted post leaves
 * nothing but a gap in the ids. So an audit run once can say that a call was
 * edited, but not what it said before, and can't score a call that is gone.
 * A ledger kept between runs can: each call is stored with the levels it had
 * when it was first seen, and stays in the ledger after the channel deletes it.
 *
 * The ledger is plain JSON. The web page keeps it in the visitor's own browser,
 * and the command line in a file; nothing is stored on a server.
 */

export const LEDGER_VERSION = 1;
const MAX_CALLS = 5000;
const TEXT_CHARS = 280;

/** @param {any} call */
function levelsOf(call) {
  return {
    rawSymbol: call.rawSymbol,
    side: call.side,
    entry: call.entry,
    entryRange: call.entryRange,
    orderType: call.orderType,
    sl: call.sl,
    tps: [...call.tps],
  };
}

/** @param {ReturnType<typeof levelsOf>} a @param {ReturnType<typeof levelsOf>} b */
function sameLevels(a, b) {
  return (
    a.rawSymbol === b.rawSymbol &&
    a.side === b.side &&
    a.entry === b.entry &&
    a.orderType === b.orderType &&
    a.sl === b.sl &&
    a.tps.length === b.tps.length &&
    a.tps.every((x, i) => x === b.tps[i])
  );
}

/** A message id from a call id like "msg123", or null for CSV rows. */
export function messageIdOf(call) {
  const m = /^msg(\d+)$/.exec(String(call?.id ?? ''));
  return m ? Number(m[1]) : null;
}

/**
 * An empty ledger for one channel.
 * @param {string} key   e.g. "t.me/goldcalls"
 * @param {string} name  shown to the reader
 */
export function newLedger(key, name) {
  return { v: LEDGER_VERSION, key, name, startedAt: null, lastSeenAt: null, calls: {} };
}

/** Parse a stored ledger, or null when it is missing, foreign or from another version. */
export function readLedger(json, key) {
  try {
    const l = typeof json === 'string' ? JSON.parse(json) : json;
    if (!l || l.v !== LEDGER_VERSION || l.key !== key || typeof l.calls !== 'object') return null;
    return l;
  } catch {
    return null;
  }
}

/**
 * Compare this read of a channel with its ledger, and update the ledger.
 *
 * @param {ReturnType<typeof newLedger>} ledger   updated in place
 * @param {any[]} calls        calls parsed from this read
 * @param {number[]} messageIds every message id in this read, calls or not
 * @param {number} now         epoch ms of this read
 * @param {{ coveredFrom?: number }} [options]  the oldest message id this read is known to cover
 *   without gaps: 0 for a full export, or for a channel page read back to its first post.
 *   Defaults to the oldest id read, so older saved calls are not called deleted.
 * @returns {{
 *   firstVisit: boolean,
 *   since: number | null,
 *   newCalls: any[],
 *   deleted: { id: number, time: number, first: any }[],
 *   edited: { id: number, time: number, first: any, now: any }[],
 *   notCalls: { id: number, time: number, first: any }[],
 *   olderThanRead: number,
 *   auditCalls: any[],
 * }}
 *   `deleted`: posts gone from the channel. `edited`: levels changed since first seen.
 *   `notCalls`: the post is still there but no longer reads as a call.
 *   `olderThanRead`: saved calls older than the oldest post in this read, so not checked.
 *   `auditCalls`: this read's calls with edited ones put back to their first levels,
 *   plus the deleted ones, to score what followers actually saw.
 */
export function updateLedger(ledger, calls, messageIds, now, { coveredFrom } = {}) {
  const firstVisit = !ledger.lastSeenAt;
  const since = ledger.lastSeenAt;
  const present = new Set(messageIds);
  const oldestRead = coveredFrom ?? (messageIds.length ? messageIds.reduce((a, b) => Math.min(a, b)) : Infinity);
  const byId = new Map();
  for (const c of calls) {
    const id = messageIdOf(c);
    if (id != null) byId.set(id, c);
  }

  const newCalls = [];
  const edited = [];
  for (const [id, c] of byId) {
    const saved = ledger.calls[id];
    if (!saved) {
      ledger.calls[id] = { time: c.time, first: levelsOf(c), text: (c.source?.text ?? '').slice(0, TEXT_CHARS), firstSeenAt: now, deletedAt: null, last: null };
      if (!firstVisit) newCalls.push(c);
      continue;
    }
    saved.deletedAt = null;
    const lv = levelsOf(c);
    saved.last = sameLevels(saved.first, lv) ? null : lv;
    if (saved.last) edited.push({ id, time: saved.time, first: saved.first, now: lv });
  }

  const deleted = [];
  const notCalls = [];
  let olderThanRead = 0;
  for (const [key, saved] of Object.entries(ledger.calls)) {
    const id = Number(key);
    if (byId.has(id)) continue;
    if (id < oldestRead) {
      olderThanRead++;
      continue;
    }
    if (present.has(id)) {
      notCalls.push({ id, time: saved.time, first: saved.first });
    } else {
      saved.deletedAt ??= now;
      deleted.push({ id, time: saved.time, first: saved.first });
    }
  }

  // Keep the newest calls if the ledger grows past its limit.
  const ids = Object.keys(ledger.calls).map(Number).sort((a, b) => b - a);
  for (const id of ids.slice(MAX_CALLS)) delete ledger.calls[id];

  ledger.startedAt ??= now;
  ledger.lastSeenAt = now;

  const restore = (id, why, wasEdited = true) => {
    const saved = ledger.calls[id];
    if (!saved) return null;
    const res = buildCall({ id: `msg${id}`, time: saved.time, ...saved.first, source: { kind: 'telegram', ref: `message ${id}`, edited: wasEdited, text: saved.text } });
    if (!res.call) return null;
    res.call.warnings.push(why);
    return res.call;
  };
  const editedIds = new Set([...edited.map((e) => e.id), ...notCalls.map((e) => e.id)]);
  const auditCalls = [
    ...calls.filter((c) => !editedIds.has(messageIdOf(c))),
    ...edited.map((e) => restore(e.id, 'scored with the levels first seen; the channel changed them later')),
    ...notCalls.map((e) => restore(e.id, 'scored as first seen; the channel later edited it into a post that is not a call')),
    ...deleted.map((e) => restore(e.id, 'deleted from the channel after it was first seen', false)),
  ].filter(Boolean);

  return {
    firstVisit,
    since,
    newCalls,
    deleted: deleted.sort((a, b) => a.id - b.id),
    edited: edited.sort((a, b) => a.id - b.id),
    notCalls: notCalls.sort((a, b) => a.id - b.id),
    olderThanRead,
    auditCalls,
  };
}

/** "SELL XAUUSD 3770, stop 3782, targets 3767 / 3765" */
export function describeLevels(l) {
  const parts = [`${l.side} ${l.rawSymbol}${l.entry != null ? ` ${l.entry}` : ''}`];
  if (l.sl != null) parts.push(`stop ${l.sl}`);
  if (l.tps?.length) parts.push(`target${l.tps.length === 1 ? '' : 's'} ${l.tps.join(' / ')}`);
  return parts.join(', ');
}
