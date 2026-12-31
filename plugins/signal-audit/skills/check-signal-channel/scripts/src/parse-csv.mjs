import { buildCall } from './calls.mjs';
import { parsePrice, parseTime } from './numbers.mjs';

/** Split CSV text into rows. Handles quotes, and comma / semicolon / tab delimiters. */
export function parseCsvRows(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) if (ch in counts) counts[ch]++;
  const delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ',';

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  time: ['time', 'date', 'datetime', 'timestamp', 'posted', 'posted_at', 'created_at', 'open_time'],
  symbol: ['symbol', 'pair', 'ticker', 'market', 'instrument', 'asset'],
  side: ['side', 'direction', 'action', 'type', 'signal'],
  entry: ['entry', 'price', 'entry_price', 'open', 'open_price'],
  entryHigh: ['entry_high', 'entry2', 'entry_to'],
  sl: ['sl', 'stop', 'stoploss', 'stop_loss', 'stop_price'],
  tp: ['tp', 'tp1', 'target', 'target1', 'take_profit', 'takeprofit'],
  tp2: ['tp2', 'target2'],
  tp3: ['tp3', 'target3'],
  tp4: ['tp4', 'target4'],
  order: ['order_type', 'ordertype', 'order'],
};

function headerIndex(header) {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  /** @type {Record<string, number>} */
  const idx = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    const i = norm.findIndex((h) => names.includes(h));
    if (i >= 0) idx[key] = i;
  }
  return idx;
}

/**
 * Parse a CSV of calls. Required columns: time, symbol, side. Optional:
 * entry, sl, tp / tp1..tp4, order_type (market | limit | stop).
 * A side column such as "BUY LIMIT" also sets the order type.
 * @param {string} text
 * @param {{ tzOffsetMinutes?: number }} [opts]
 */
export function parseCallsCsv(text, opts = {}) {
  const rows = parseCsvRows(text);
  if (rows.length < 2) return { calls: [], skipped: [{ ref: 'file', reason: 'no data rows' }] };
  const idx = headerIndex(rows[0]);
  const missing = ['time', 'symbol', 'side'].filter((k) => idx[k] === undefined);
  if (missing.length) {
    return { calls: [], skipped: [{ ref: 'header', reason: `missing column(s): ${missing.join(', ')}. Found: ${rows[0].join(', ')}` }] };
  }
  const calls = [];
  const skipped = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (k) => (idx[k] === undefined ? '' : (r[idx[k]] ?? '').trim());
    const sideRaw = get('side');
    const [sideWord, orderWord] = sideRaw.split(/[\s_-]+/);
    const orderRaw = (get('order') || orderWord || 'market').toLowerCase();
    const orderType = orderRaw.startsWith('lim') ? 'limit' : orderRaw.startsWith('stop') ? 'stop' : 'market';
    const entry = parsePrice(get('entry'));
    const entryHigh = parsePrice(get('entryHigh'));
    const res = buildCall({
      id: `row${line}`,
      time: parseTime(get('time'), opts.tzOffsetMinutes ?? 0),
      rawSymbol: get('symbol'),
      side: sideWord,
      entry,
      entryRange: entry != null && entryHigh != null ? [entry, entryHigh] : null,
      orderType,
      sl: parsePrice(get('sl')),
      tps: ['tp', 'tp2', 'tp3', 'tp4'].map((k) => parsePrice(get(k))).filter((x) => x != null),
      source: { kind: 'csv', ref: `line ${line}` },
    });
    if (res.error) skipped.push({ ref: `line ${line}`, reason: res.error });
    else calls.push(res.call);
  });
  return { calls, skipped };
}
