/**
 * Symbol normalisation for signal calls.
 *
 * Signal channels write the same market many ways ("GOLD", "XAU/USD",
 * "#XAUUSD", "BTC", "BTCUSDT.P"). Every call is mapped to one canonical
 * symbol, an asset class (for the cost model) and the free feeds that can
 * resolve it.
 */

/** @typedef {'crypto' | 'fx' | 'metals' | 'index' | 'stock'} AssetClass */

/**
 * @typedef {object} SymbolInfo
 * @property {string} symbol     canonical, e.g. XAUUSD, EURUSD, BTCUSDT
 * @property {AssetClass} assetClass
 * @property {string | null} binance  Binance spot pair, when crypto
 * @property {string | null} yahoo    Yahoo Finance chart symbol, when listed
 * @property {boolean} yahooIsProxy   true when the Yahoo series is a futures proxy with a basis to spot
 */

const ALIASES = new Map([
  ['GOLD', 'XAUUSD'],
  ['EMAS', 'XAUUSD'], // Malay for gold
  ['XAU', 'XAUUSD'],
  ['SILVER', 'XAGUSD'],
  ['XAG', 'XAGUSD'],
  ['BITCOIN', 'BTCUSDT'],
  ['ETHEREUM', 'ETHUSDT'],
  ['US30', 'US30'],
  ['DJ30', 'US30'],
  ['DOW', 'US30'],
  ['WS30', 'US30'],
  ['NAS100', 'NAS100'],
  ['NAS', 'NAS100'],
  ['US100', 'NAS100'],
  ['USTEC', 'NAS100'],
  ['NASDAQ', 'NAS100'],
  ['SPX500', 'SPX500'],
  ['US500', 'SPX500'],
  ['SP500', 'SPX500'],
  ['GER40', 'GER40'],
  ['DE40', 'GER40'],
  ['DAX', 'GER40'],
  ['UK100', 'UK100'],
  ['JP225', 'JP225'],
  ['OIL', 'USOIL'],
  ['WTI', 'USOIL'],
  ['USOIL', 'USOIL'],
  ['XTIUSD', 'USOIL'],
  ['UKOIL', 'UKOIL'],
  ['BRENT', 'UKOIL'],
  ['XBRUSD', 'UKOIL'],
]);

const INDEX_YAHOO = {
  US30: 'YM=F',
  NAS100: 'NQ=F',
  SPX500: 'ES=F',
  GER40: '^GDAXI',
  UK100: '^FTSE',
  JP225: '^N225',
  USOIL: 'CL=F',
  UKOIL: 'BZ=F',
};

const METAL_YAHOO = { XAUUSD: 'GC=F', XAGUSD: 'SI=F', XPTUSD: 'PL=F', XPDUSD: 'PA=F' };

const FIAT = new Set(['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'CNH', 'MXN', 'ZAR', 'TRY', 'SEK', 'NOK', 'DKK', 'PLN', 'MYR', 'THB', 'IDR', 'INR']);

const CRYPTO_QUOTES = ['USDT', 'USDC', 'FDUSD', 'BUSD'];

/** Common crypto tickers channels write without a quote currency. */
const BARE_CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'DOT', 'LINK', 'AVAX', 'MATIC', 'POL', 'LTC', 'BCH', 'TRX', 'TON', 'SUI', 'APT', 'ARB', 'OP', 'NEAR', 'ATOM', 'INJ', 'SEI', 'PEPE', 'SHIB', 'WIF', 'TIA', 'FIL', 'UNI', 'AAVE', 'ETC', 'HBAR', 'ICP', 'RNDR', 'RENDER', 'FET', 'TAO', 'ENA', 'JUP', 'ONDO', 'WLD', 'BONK', 'FLOKI', 'HYPE']);

/**
 * Coins whose plain Yahoo ticker is the same coin as on Binance: daily closes
 * within 2% on three dates, checked 2026-12-23. Others are not used from
 * Yahoo, because it gives some tickers to another coin (ARB-USD, TON-USD and
 * JUP-USD are not Arbitrum, Toncoin and Jupiter).
 */
const YAHOO_CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'DOT', 'LINK', 'AVAX', 'LTC', 'BCH', 'TRX', 'OP', 'NEAR', 'ATOM', 'INJ', 'SEI', 'WIF', 'TIA', 'FIL', 'AAVE', 'ETC', 'HBAR', 'ICP', 'RENDER', 'FET', 'ENA', 'ONDO', 'WLD']);

/** @param {string} base @returns {SymbolInfo} */
function crypto(base) {
  return { symbol: `${base}USDT`, assetClass: 'crypto', binance: `${base}USDT`, yahoo: YAHOO_CRYPTO.has(base) ? `${base}-USD` : null, yahooIsProxy: false };
}

/**
 * Clean a raw ticker the way channels write it: strip #, $, slashes,
 * separators and perpetual suffixes.
 * @param {string} raw
 */
export function cleanTicker(raw) {
  return String(raw)
    .trim()
    // broker suffixes: XAUUSDm, EURUSD.r, GBPJPY+, XAUUSD.pro
    .replace(/(\.[a-z]{1,4}|\+|(?<=[A-Z]{6})[a-z]{1,2})$/, '')
    .toUpperCase()
    .replace(/^[#$]/, '')
    .replace(/\.(P|PERP)$/, '')
    .replace(/[-_](PERP|SWAP)$/, '')
    .replace(/(?<=USDT)PERP$/, '')
    .replace(/[\s/_.-]/g, '');
}

/**
 * @param {string} raw
 * @returns {SymbolInfo | null}
 */
export function resolveSymbol(raw) {
  if (!raw) return null;
  let t = cleanTicker(raw);
  if (ALIASES.has(t)) t = ALIASES.get(t);

  if (METAL_YAHOO[t]) {
    return { symbol: t, assetClass: 'metals', binance: t === 'XAUUSD' ? 'PAXGUSDT' : null, yahoo: METAL_YAHOO[t], yahooIsProxy: true };
  }
  if (INDEX_YAHOO[t]) {
    const yahoo = INDEX_YAHOO[t];
    return { symbol: t, assetClass: 'index', binance: null, yahoo, yahooIsProxy: yahoo.endsWith('=F') };
  }

  if (BARE_CRYPTO.has(t)) t = `${t}USDT`;
  for (const q of CRYPTO_QUOTES) {
    if (t.endsWith(q) && t.length > q.length) {
      return crypto(t.slice(0, -q.length));
    }
  }
  // BTCUSD style crypto
  if (/^[A-Z0-9]{2,10}USD$/.test(t) && BARE_CRYPTO.has(t.slice(0, -3))) {
    return crypto(t.slice(0, -3));
  }

  if (t.length === 6 && FIAT.has(t.slice(0, 3)) && FIAT.has(t.slice(3))) {
    return { symbol: t, assetClass: 'fx', binance: null, yahoo: `${t}=X`, yahooIsProxy: false };
  }

  // Plain stock tickers (AAPL, TSLA). Only accepted when explicitly prefixed
  // with $ upstream; here we accept 1-5 letters as a last resort.
  if (/^[A-Z]{1,5}$/.test(t)) {
    return { symbol: t, assetClass: 'stock', binance: null, yahoo: t, yahooIsProxy: false };
  }
  return null;
}

/** Tickers the Telegram parser treats as a market name when found in free text. */
export function looksLikeMarket(word) {
  const t = cleanTicker(word);
  if (ALIASES.has(t) || METAL_YAHOO[t] || INDEX_YAHOO[t] || BARE_CRYPTO.has(t)) return true;
  if (CRYPTO_QUOTES.some((q) => t.endsWith(q) && t.length > q.length + 1)) return true;
  if (t.length === 6 && FIAT.has(t.slice(0, 3)) && FIAT.has(t.slice(3))) return true;
  return false;
}
