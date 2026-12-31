/**
 * Parse a price the way signal channels write it.
 * "2,345.50" -> 2345.5, "64,200" -> 64200, "1,0850" -> 1.085 (decimal comma),
 * "1.0850" -> 1.085. Returns null for anything that is not a positive number.
 * @param {string | number | null | undefined} raw
 */
export function parsePrice(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  let s = String(raw).trim().replace(/[\s$]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const [head, tail, ...rest] = s.split(',');
    if (rest.length === 0 && tail.length === 3 && /^\d+$/.test(head) && head.length <= 3) {
      s = head + tail; // thousands separator: 64,200
    } else if (rest.length > 0 && [tail, ...rest].every((p) => p.length === 3)) {
      s = [head, tail, ...rest].join(''); // 1,234,567
    } else {
      s = `${head}.${[tail, ...rest].join('')}`; // decimal comma
    }
  }
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Parse a timestamp. Accepts epoch seconds or milliseconds, ISO 8601, and
 * "YYYY-MM-DD HH:MM[:SS]" / "YYYY.MM.DD HH:MM" (MT4/MT5). Strings without
 * an offset are read in `tzOffsetMinutes` (default UTC).
 * @param {string | number} raw
 * @param {number} [tzOffsetMinutes]
 * @returns {number | null} epoch ms
 */
export function parseTime(raw, tzOffsetMinutes = 0) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' || /^\d{9,13}$/.test(String(raw).trim())) {
    const n = Number(raw);
    return n < 1e12 ? n * 1000 : n;
  }
  const s = String(raw).trim().replace(/^(\d{4})\.(\d{2})\.(\d{2})/, '$1-$2-$3');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if (!m) {
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : null;
  }
  const [, y, mo, d, h = '0', mi = '0', sec = '0', tz] = m;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec);
  if (tz && tz.toUpperCase() !== 'Z') {
    const sign = tz[0] === '-' ? -1 : 1;
    const digits = tz.slice(1).replace(':', '');
    ms -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) * 60_000;
  } else if (!tz) {
    ms -= tzOffsetMinutes * 60_000;
  }
  return ms;
}
