import { buildCall } from './calls.mjs';
import { parsePrice, parseTime } from './numbers.mjs';
import { looksLikeMarket } from './symbols.mjs';

/**
 * Telegram Desktop "Export chat history" (JSON) -> calls.
 *
 * Telegram keeps only the latest text of an edited message, under the
 * original post time. So an edited call is scored with its edited levels at
 * its original time: exactly the move a channel would make to look better.
 * We flag every edited call, and count message ids missing from the export
 * (in a channel, ids are sequential, so a gap usually means a deleted post).
 */

const NUM = String.raw`(\d[\d.,]*\d|\d)`;
const SEP = String.raw`\s*[:=@\-–]?\s*`;

const RE_SIDE = /\b(BUY|SELL|LONG|SHORT|BELI|JUAL)\b(?:\s+(LIMIT|STOP))?/i;
const RE_SL = new RegExp(String.raw`\b(?:SL|S\/L|STOP\s*LOSS|STOPLOSS|STOP)\b${SEP}${NUM}(\s*pips?)?`, 'i');
const RE_TP = new RegExp(String.raw`\b(?:TP|T\/P|TAKE\s*PROFIT|TARGET|TGT)(?:\s*\d(?!\d))?\b${SEP}${NUM}(\s*pips?)?`, 'gi');
const RE_TP_LIST = new RegExp(String.raw`\b(?:TARGETS|TPS)\b${SEP}((?:${NUM}[\s,/|&]*(?:and\s*)?)+)`, 'i');
const RE_ENTRY = new RegExp(String.raw`(?:\b(?:ENTRY|ENTER|PRICE|ZONE|OPEN|NOW|AT|MASUK)\b|@)${SEP}${NUM}(?:\s*(?:-|–|\/|to|~)\s*${NUM})?`, 'i');
const RE_RANGE = new RegExp(String.raw`${NUM}\s*(?:-|–|\/|~)\s*${NUM}`);
const RE_CLAIM_WIN = /\b(?:TP\s*\d?|TARGET\s*\d?|TAKE\s*PROFIT)\s*(?:\d\s*)?(?:hit|reached|smashed|done|secured|achieved)\b|\bprofit\s+(?:secured|booked)\b/i;
const RE_CLAIM_LOSS = /\b(?:SL|STOP\s*LOSS)\s*(?:hit|reached|triggered)\b|\bstopped\s+out\b/i;

/** Flatten Telegram's text field (string or array of strings / entity objects). */
export function flattenText(text) {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.map((p) => (typeof p === 'string' ? p : (p?.text ?? ''))).join('');
  return '';
}

function stripEmoji(s) {
  return s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ');
}

/**
 * Parse one message's text. Returns null when it is not a call.
 * @param {string} rawText
 */
export function parseSignalText(rawText) {
  const text = stripEmoji(rawText).replace(/\u00A0/g, ' ');
  const side = text.match(RE_SIDE);
  if (!side) return null;

  const market = text
    .split(/[\s,;|()[\]!?*]+/)
    .map((w) => w.replace(/^[^A-Za-z#$]+|[^A-Za-z0-9.+]+$/g, ''))
    .find((w) => w && !/^(BUY|SELL|LONG|SHORT|BELI|JUAL|LIMIT|STOP|NOW|TP\d?|SL)$/i.test(w) && looksLikeMarket(w));
  if (!market) return null;

  let rest = text;
  let sl = null;
  let slInPips = false;
  const slm = text.match(RE_SL);
  if (slm) {
    if (slm[2]) slInPips = true;
    else sl = parsePrice(slm[1]);
    rest = rest.replace(slm[0], ' ');
  }

  const tps = [];
  let tpInPips = false;
  for (const m of text.matchAll(RE_TP)) {
    if (m[2]) { tpInPips = true; continue; }
    const v = parsePrice(m[1]);
    if (v != null) tps.push(v);
    rest = rest.replace(m[0], ' ');
  }
  const list = rest.match(RE_TP_LIST);
  if (list) {
    for (const n of list[1].match(/\d[\d.,]*\d|\d/g) ?? []) {
      const v = parsePrice(n);
      if (v != null) tps.push(v);
    }
    rest = rest.replace(list[0], ' ');
  }

  // Claims of results ("TP1 hit", "SL hit") are not new calls.
  const isClaim = RE_CLAIM_WIN.test(text) || RE_CLAIM_LOSS.test(text);
  if (isClaim && sl == null && tps.length === 0) return null;

  let entry = null;
  let entryRange = null;
  const em = rest.match(RE_ENTRY);
  if (em) {
    const a = parsePrice(em[1]);
    const b = em[2] ? parsePrice(em[2]) : null;
    if (a != null && b != null && plausiblePair(a, b)) entryRange = [a, b];
    else entry = a;
  } else {
    // First number after the side or market word, ignoring small integers
    // that are really list indices or timeframes.
    const anchor = Math.max(rest.search(RE_SIDE), 0);
    const tail = rest.slice(anchor);
    const range = tail.match(RE_RANGE);
    const ref = sl ?? tps[0] ?? null;
    if (range) {
      const a = parsePrice(range[1]);
      const b = parsePrice(range[2]);
      if (a != null && b != null && plausiblePair(a, b) && (ref == null || near(a, ref))) entryRange = [a, b];
    }
    if (!entryRange) {
      for (const n of tail.match(/\d[\d.,]*\d|\d/g) ?? []) {
        const v = parsePrice(n);
        if (v == null) continue;
        if (ref != null ? near(v, ref) : v >= 0.0001) { entry = v; break; }
      }
    }
  }
  if (entry == null && entryRange == null && sl == null && tps.length === 0) return null;

  const pending = side[2] ? side[2].toLowerCase() : null;
  return {
    side: side[1],
    market,
    entry,
    entryRange,
    orderType: pending === 'limit' ? 'limit' : pending === 'stop' ? 'stop' : 'market',
    sl,
    tps,
    slInPips,
    tpInPips,
  };
}

function plausiblePair(a, b) {
  return Math.abs(a - b) / Math.max(a, b) < 0.05;
}

function near(v, ref) {
  return Math.abs(v - ref) / ref < 0.25;
}

/**
 * @param {unknown} json  parsed result.json
 * @returns {{ calls: import('./calls.mjs').Call[], skipped: {ref:string, reason:string}[], channel: object }}
 */
export function parseTelegramExport(json) {
  const data = /** @type {any} */ (json);
  const messages = Array.isArray(data?.messages) ? data.messages : null;
  if (!messages) {
    return { calls: [], skipped: [{ ref: 'file', reason: 'not a Telegram export: no "messages" array (export as JSON from Telegram Desktop)' }], channel: {} };
  }

  const calls = [];
  const skipped = [];
  const callByMessageId = new Map();
  let claimedWins = 0;
  let claimedLosses = 0;
  const claimsByCall = new Map();
  /** Messages that name a side and a price but could not be read as a call. */
  const unparsed = [];

  const ids = messages.map((m) => Number(m.id)).filter(Number.isFinite).sort((a, b) => a - b);
  let missingIds = 0;
  for (let i = 1; i < ids.length; i++) missingIds += Math.max(0, ids[i] - ids[i - 1] - 1);

  for (const m of messages) {
    if (m.type && m.type !== 'message') continue;
    const text = flattenText(m.text);
    if (!text.trim()) continue;
    const time = m.date_unixtime ? Number(m.date_unixtime) * 1000 : parseTime(m.date);
    const ref = `message ${m.id}`;

    const win = RE_CLAIM_WIN.test(text);
    const loss = RE_CLAIM_LOSS.test(text);
    if (win || loss) {
      if (win) claimedWins++;
      if (loss) claimedLosses++;
      const target = m.reply_to_message_id != null ? callByMessageId.get(Number(m.reply_to_message_id)) : null;
      if (target) claimsByCall.set(target.id, win && !loss ? 'win' : loss && !win ? 'loss' : 'mixed');
    }

    const parsed = parseSignalText(text);
    if (!parsed) {
      if (!win && !loss && RE_SIDE.test(text) && /\d{2,}/.test(text)) unparsed.push({ ref, text: text.slice(0, 200) });
      continue;
    }
    const res = buildCall({
      id: `msg${m.id}`,
      time,
      rawSymbol: parsed.market,
      side: parsed.side,
      entry: parsed.entry,
      entryRange: parsed.entryRange,
      orderType: parsed.orderType,
      sl: parsed.sl,
      tps: parsed.tps,
      source: { kind: 'telegram', ref, edited: Boolean(m.edited || m.edited_unixtime), text: text.slice(0, 280) },
    });
    if (res.error) {
      skipped.push({ ref, reason: res.error });
      continue;
    }
    if (parsed.slInPips) res.call.warnings.push('stop given in pips, not a price; treated as no stop');
    if (parsed.tpInPips) res.call.warnings.push('target given in pips, not a price; ignored');
    calls.push(res.call);
    callByMessageId.set(Number(m.id), res.call);
  }

  for (const c of calls) c.claim = claimsByCall.get(c.id) ?? null;

  return {
    calls,
    skipped,
    channel: {
      name: typeof data.name === 'string' ? data.name : null,
      messages: messages.length,
      firstId: ids[0] ?? null,
      lastId: ids[ids.length - 1] ?? null,
      missingIds,
      editedCalls: calls.filter((c) => c.source.edited).length,
      claimedWins,
      claimedLosses,
      unparsed: unparsed.length,
      unparsedExamples: unparsed.slice(0, 20),
    },
  };
}
