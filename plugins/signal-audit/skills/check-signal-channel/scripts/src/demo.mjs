/**
 * Synthetic demo: a made-up gold channel trading on generated prices, so
 * `tradeclaw-audit --demo` shows a full report with no network and no file.
 * Nothing here is market data. The channel behaves the way the bad ones do:
 * it posts after a move with the pre-move price as "entry", sometimes skips
 * the stop, edits a few calls, deletes a few posts, and announces wins.
 */

const MIN = 60_000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random-walk 1-minute candles. */
export function demoCandles({ start = Date.UTC(2026, 0, 5), days = 75, price = 2620, seed = 7 } = {}) {
  const r = rng(seed);
  const out = [];
  let p = price;
  for (let t = start; t < start + days * 1440 * MIN; t += MIN) {
    const dow = new Date(t).getUTCDay();
    if (dow === 6 || (dow === 0 && new Date(t).getUTCHours() < 22)) continue;
    const vol = 0.00045 * p;
    const o = p;
    const steps = [0, 0, 0].map(() => (r() - 0.5) * vol * 1.6);
    const path = steps.reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [o]);
    const c = path[path.length - 1];
    out.push({ t, d: MIN, o, h: Math.max(...path) + r() * vol * 0.3, l: Math.min(...path) - r() * vol * 0.3, c });
    p = c;
  }
  return out;
}

/** A Telegram-export-shaped object for the synthetic channel. */
export function demoTelegramExport(candles, { seed = 11 } = {}) {
  const r = rng(seed);
  const messages = [];
  let id = 100;
  const push = (t, text, extra = {}) => {
    messages.push({ id: id++, type: 'message', date: new Date(t).toISOString().slice(0, 19), date_unixtime: String(Math.floor(t / 1000)), from: 'Demo Gold Signals', text, ...extra });
  };
  const at = (i) => candles[Math.max(0, Math.min(candles.length - 1, i))];
  for (let i = 240; i < candles.length - 2000; i += 300 + Math.floor(r() * 500)) {
    // Chase the last 20 minutes' move, quoting the price from before it.
    const k = at(i), before = at(i - 20);
    const up = k.c > before.c;
    const side = up ? 'BUY' : 'SELL';
    const quoted = Math.round((before.c + (k.c - before.c) * 0.3) * 10) / 10;
    const dist = Math.round((4 + r() * 6) * 10) / 10;
    const dir = up ? 1 : -1;
    const sl = Math.round((quoted - dir * dist) * 10) / 10;
    const tp1 = Math.round((quoted + dir * dist * 1.2) * 10) / 10;
    const tp2 = Math.round((quoted + dir * dist * 2.5) * 10) / 10;
    const noStop = r() < 0.25;
    const text = `🔥 XAUUSD ${side} NOW @ ${quoted}\n${noStop ? '' : `SL ${sl}\n`}TP1 ${tp1}\nTP2 ${tp2}`;
    const callId = id;
    push(k.t + 30_000, text, r() < 0.1 ? { edited: new Date(k.t + 3_600_000).toISOString().slice(0, 19), edited_unixtime: String(Math.floor((k.t + 3_600_000) / 1000)) } : {});
    if (r() < 0.08) id += 1 + Math.floor(r() * 2); // a deleted post
    // Announce wins generously, losses rarely.
    const later = at(i + 90 + Math.floor(r() * 200));
    const nowUp = later.c > k.c;
    if (nowUp === up && r() < 0.8) push(later.t, `✅ XAUUSD ${side} TP1 hit! +${Math.round(dist * 10)} pips 🚀`, { reply_to_message_id: callId });
    else if (nowUp !== up && r() < 0.15) push(later.t, `SL hit, it happens. Next one 💪`, { reply_to_message_id: callId });
    if (r() < 0.3) push(later.t + 600_000, 'VIP members are printing today 💰 DM for access');
  }
  return { name: 'Demo Gold Signals (synthetic)', type: 'public_channel', id: 1, messages };
}
