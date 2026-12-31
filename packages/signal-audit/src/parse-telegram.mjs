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

const RE_SIDE = /\b(BUY|SELL|LONG|SHORT|BELI|JUAL)\b(?:\s+(LIMIT|STOP))?/i;
const RE_CLAIM_WIN = /\b(?:TP\s*\d?|TARGET\s*\d?|TAKE[\s-]*PROFIT)\s*(?:\d\s*)?(?:hit|reached|smashed|done|secured|achieved)\b|\bprofit\s+(?:secured|booked)\b|\ball\s+(?:targets?|tps?)\s+(?:hit|done|reached|complete[d]?|smashed)\b|\b(?:pips?|points?)\s+(?:profit\s+)?(?:done|secured|booked)\b/i;
/**
 * A results line that puts the losses at zero: "Total loss: -0 PIPS", "Loss: 0 | Win: 15",
 * "0 losses this week". Only ledger-style lines count, never a question or a line about
 * streaks, because a wrong match would put words in a channel's mouth.
 */
const RE_NO_LOSS_LINE = /\b(?:total\s+)?loss(?:es)?\s*[:=]\s*[-−]?\s*0+(?:[.,]0+)?\s*(?:pips?|points?|pts|%|r|usd|\$)?(?![\d.,])|\b0\s+loss(?:es)?\b(?!\s+streak)/i;

/** Does any line of the post claim zero losses? */
function claimsNoLoss(text) {
  return text.split(/\r?\n/).some((line) => !line.includes('?') && RE_NO_LOSS_LINE.test(line));
}

const RE_CLAIM_LOSS = /\b(?:SL|STOP[\s-]*LOSS)\s*(?:hit|reached|triggered)\b|\bstopped\s+out\b/i;

/**
 * Labels that open a section of numbers. Order matters where one label
 * contains another (STOP LOSS before STOP, ENTRY TARGETS before TARGETS).
 * Each section runs from its label to the next label.
 */
const LABELS = [
  ['sl', String.raw`STOP[\s-]*LOSS(?:ES)?|STOPLOSS|STOP\s+TARGETS?|S\/L|SL|STOP`],
  ['entry', String.raw`ENTRY\s+(?:TARGETS?|ZONE|PRICES?|POINTS?|RANGE)|BUY\s+ZONE|SELL\s+ZONE|ENTRY|ENTER|PRICE|ZONE|OPEN|NOW|AT|MASUK|@`],
  ['tp', String.raw`TAKE[\s-]*PROFIT(?:\s+TARGETS?)?|TARGETS?|TPS|TP\s*\d(?![\d.,])|TP|T\/P|TGT`],
];
const RE_LABEL = new RegExp(LABELS.map(([k, re]) => `(?<${k}>(?:^|(?<=[^A-Za-z0-9]))(?:${re})(?![A-Za-z]))`).join('|'), 'gim');

/** Flatten Telegram's text field (string or array of strings / entity objects). */
export function flattenText(text) {
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) return text.map((p) => (typeof p === 'string' ? p : (p?.text ?? ''))).join('');
  return '';
}

/** Emoji out; keycap digits (1️⃣) and line-start list markers ("1)", "2.") out. */
function normalise(s) {
  return s
    .replace(/\d\uFE0F?\u20E3/g, ' ')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/\u00A0/g, ' ')
    .replace(/^[ \t]*(?:\(?\d{1,2}[).:\-]|[•\-*])[ \t]+/gm, ' ');
}

/** Prices in a piece of text, skipping percentages, leverage (20x) and times (14:05). */
function numbersIn(seg) {
  const out = [];
  for (const m of seg.matchAll(/\d[\d.,]*\d|\d/g)) {
    const after = seg.slice(m.index + m[0].length, m.index + m[0].length + 6);
    const before = seg.slice(Math.max(0, m.index - 1), m.index);
    if (/^\s?%|^[xX]\b|^:\d|^\+?\s*(?:pips?|points?|pts)\b/i.test(after) || (before === ':' && /^\d{2}$/.test(m[0]))) continue;
    const v = parsePrice(m[0]);
    if (v != null) out.push(v);
  }
  return out;
}

/**
 * Parse one message's text. Returns null when it is not a call.
 * @param {string} rawText
 */
export function parseSignalText(rawText) {
  const text = normalise(rawText);
  const side = text.match(RE_SIDE);
  if (!side) return null;

  const market = text
    .split(/[\s,;|()[\]!?*]+/)
    .map((w) => w.replace(/^[^A-Za-z#$]+|[^A-Za-z0-9.+]+$/g, ''))
    .find((w) => w && !/^(BUY|SELL|LONG|SHORT|BELI|JUAL|LIMIT|STOP|NOW|TP\d?|SL)$/i.test(w) && looksLikeMarket(w));
  if (!market) return null;

  // Cut the text into labelled sections.
  const labels = [...text.matchAll(RE_LABEL)].map((m) => ({
    kind: m.groups.sl ? 'sl' : m.groups.entry ? 'entry' : 'tp',
    label: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
  const sections = labels.map((l, k) => {
    const seg = text.slice(l.end, labels[k + 1]?.start ?? text.length);
    return { kind: l.kind, label: l.label, seg, nums: numbersIn(seg), pips: /^\s*[:=\-–]?\s*\d[\d.,]*\s*pips?\b/i.test(seg) };
  });

  let sl = null;
  let slInPips = false;
  const slSec = sections.find((x) => x.kind === 'sl' && (x.nums.length || x.pips));
  if (slSec) {
    if (slSec.pips) slInPips = true;
    else sl = slSec.nums[0];
  }

  const tps = [];
  let tpInPips = false;
  for (const x of sections.filter((y) => y.kind === 'tp')) {
    if (x.pips) { tpInPips = true; continue; }
    tps.push(...x.nums);
  }

  // Claims of results ("TP1 hit", "SL hit") are not new calls.
  const isClaim = RE_CLAIM_WIN.test(text) || RE_CLAIM_LOSS.test(text);
  if (isClaim && sl == null) return null;

  const ref = sl ?? tps[0] ?? null;
  const plausible = (v) => (ref == null ? v >= 0.0001 : near(v, ref));

  let entry = null;
  let entryRange = null;
  const entrySec = sections.find((x) => x.kind === 'entry' && x.nums.some(plausible));
  /** @type {number[]} */
  let entryNums = entrySec ? entrySec.nums.filter(plausible) : [];
  if (!entryNums.length) {
    // No entry label: numbers after the side or market word, before any label.
    const anchor = Math.max(text.search(RE_SIDE), 0);
    const firstLabel = labels.find((l) => l.start > anchor)?.start ?? text.length;
    entryNums = numbersIn(text.slice(anchor, firstLabel)).filter(plausible);
  }
  if (entryNums.length >= 2 && plausiblePair(Math.min(...entryNums.slice(0, 3)), Math.max(...entryNums.slice(0, 3)))) {
    const zone = entryNums.slice(0, 3);
    entryRange = [zone[0], zone[zone.length - 1]];
  } else if (entryNums.length) {
    entry = entryNums[0];
  }
  if (entry == null && entryRange == null && sl == null && tps.length === 0) return null;
  // With no stop and no target, the side, the market and the entry must sit together as
  // one short call ("Gold buy now 2340", "XAUUSD BUY 2345", "2340 gold buy"), with nothing
  // but punctuation, a line break or a call word after the price. Otherwise it is chatter
  // that happens to hold a side word, a ticker and a number ("you can now buy TON in 50
  // countries"), and counting it would add a fake call with no stop to the score.
  // A post that names its entry outright ("Entry Zone: 63800 - 64200", "Masuk 2340") is a
  // call however it is laid out, as in Cornix-style posts with the targets sent later.
  const namedEntry = entrySec && STRONG_ENTRY.test(entrySec.label.trim());
  if (sl == null && tps.length === 0 && !slInPips && !tpInPips && !namedEntry && !isTerseCall(text, entry ?? entryRange?.[0])) return null;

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

/** Entry labels that only a call uses, unlike NOW, AT, PRICE or @, which chatter uses too. */
const STRONG_ENTRY = /^(?:ENTRY|ENTER|BUY\s+ZONE|SELL\s+ZONE|MASUK)\b/i;
/** Most words a bare call phrase can have ("EURUSD SELL LIMIT AT PRICE 1.0850 now"). */
const CALL_WORDS = 6;
const RE_SIDE_WORD = /^(?:BUY|SELL|LONG|SHORT|BELI|JUAL)$/i;
const RE_NEGATION = /\b(?:not|don'?t|never|jangan|avoid|stop\s+buying|stop\s+selling)\b/i;

/**
 * Does the text hold a bare call: one short phrase (or up to three in a row) with
 * the side, a market and the price, that isn't a question or a "don't"?
 * @param {string} text normalised text
 * @param {number | null | undefined} price the entry read
 */
function isTerseCall(text, price) {
  if (price == null) return false;
  // Phrases end at a line break, ; ! ?, a full stop or comma followed by a space, or just
  // before a stop or target word ("XAUUSD buy now 2345 TP and SL coming").
  const phrases = [];
  const re = /\r?\n|[;!?]+|[.,](?=\s)|(?=\b(?:SL|TP\d?|STOP|STOPLOSS|TARGETS?)\b)/gi;
  let from = 0;
  for (const m of text.matchAll(re)) {
    phrases.push({ text: text.slice(from, m.index), question: m[0].includes('?') });
    from = m.index + m[0].length;
  }
  phrases.push({ text: text.slice(from), question: false });
  const fits = (p) => {
    if (p.question || RE_NEGATION.test(p.text)) return false;
    const words = p.text.split(/[\s,]+/).map((w) => w.replace(/^[^\p{L}\p{N}#$@]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
    const counted = words.filter((w) => !w.startsWith('#') && /\p{L}/u.test(w));
    if (counted.length > CALL_WORDS) return false;
    return words.some((w) => RE_SIDE_WORD.test(w))
      && words.some((w) => !RE_SIDE_WORD.test(w) && looksLikeMarket(w.replace(/^[#$]/, '')))
      && numbersIn(p.text).includes(price);
  };
  // A call can be spread over up to three short lines ("#XAUUSD / SELL / 2361").
  for (let i = 0; i < phrases.length; i++) {
    for (let k = 1; k <= 3 && i + k <= phrases.length; k++) {
      const run = phrases.slice(i, i + k);
      if (fits({ text: run.map((p) => p.text).join(' '), question: run.some((p) => p.question) })) return true;
    }
  }
  return false;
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
  /** Posts with a results line that puts the losses at zero. */
  const noLossClaims = [];
  const claimsByCall = new Map();
  /** Result words in the call's own text, usually added by an edit. */
  const ownClaims = new Map();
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

    if (claimsNoLoss(text)) noLossClaims.push({ ref, time });
    const win = RE_CLAIM_WIN.test(text);
    const loss = RE_CLAIM_LOSS.test(text);
    if (win || loss) {
      if (win) claimedWins++;
      if (loss) claimedLosses++;
      const target = m.reply_to_message_id != null ? callByMessageId.get(Number(m.reply_to_message_id)) : null;
      if (target) {
        // Several replies to one call ("TP1 hit", later "SL hit") read as mixed. The time kept is
        // the latest reply's, to tell a win claimed after the stop from one claimed before it.
        const kind = win && !loss ? 'win' : loss && !win ? 'loss' : 'mixed';
        const was = claimsByCall.get(target.id);
        claimsByCall.set(target.id, { claim: was && was.claim !== kind ? 'mixed' : kind, time: Math.max(was?.time ?? -Infinity, time) });
      }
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
    // A channel that marks the result by editing the call itself ("✅ TP1 HIT") has said it.
    if (win || loss) ownClaims.set(res.call.id, win && !loss ? 'win' : loss && !win ? 'loss' : 'mixed');
    calls.push(res.call);
    callByMessageId.set(Number(m.id), res.call);
  }

  for (const c of calls) {
    const reply = claimsByCall.get(c.id);
    c.claim = reply?.claim ?? ownClaims.get(c.id) ?? null;
    c.claimTime = reply ? reply.time : null; // null when the claim is only in the call's own text
  }

  return {
    calls,
    skipped,
    channel: {
      name: typeof data.name === 'string' ? data.name : null,
      source: data.source === 'web' || data.source === 'html-export' ? data.source : 'export',
      editsMarked: data.editsMarked !== false,
      messages: messages.filter((m) => !m.placeholder).length,
      firstId: ids[0] ?? null,
      lastId: ids[ids.length - 1] ?? null,
      missingIds,
      editedCalls: calls.filter((c) => c.source.edited).length,
      claimedWins,
      claimedLosses,
      noLossClaims,
      unparsed: unparsed.length,
      unparsedExamples: unparsed.slice(0, 20),
    },
  };
}
