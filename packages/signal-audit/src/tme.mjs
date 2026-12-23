/**
 * Public Telegram channels, read from their web preview (t.me/s/<name>).
 *
 * Telegram serves the latest posts of every public channel as a plain web
 * page, about 20 posts at a time, with "load older" links. Reading those
 * pages lets anyone audit a channel from its link, on a phone, with no
 * export. Private channels and invite links have no such page.
 *
 * The pages turn into the same shape as a Telegram Desktop export, so the
 * rest of the audit does not care where the posts came from:
 *   { name, source: 'web', messages: [{ id, type, date_unixtime, text, edited, reply_to_message_id }] }
 */

const RE_NAME = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
const RESERVED = new Set(['joinchat', 'addstickers', 'addemoji', 'share', 'proxy', 'socks', 'login', 'iv', 'setlanguage', 'boost', 'contact', 'addlist']);

/**
 * "t.me/goldcalls", "https://t.me/s/goldcalls/123", "@goldcalls" or "goldcalls" -> "goldcalls".
 * @param {string} input
 * @returns {{ name: string } | { error: string }}
 */
export function channelFromInput(input) {
  let s = String(input ?? '').trim();
  if (!s) return { error: 'Paste a channel link, like t.me/channelname.' };
  s = s.replace(/^https?:\/\//i, '').replace(/^(?:www\.)?(?:t|telegram)\.(?:me|dog)\//i, '').replace(/^s\//i, '');
  s = s.replace(/^@/, '').split(/[/?#\s]/)[0];
  if (s.startsWith('+') || s.toLowerCase() === 'joinchat') {
    return { error: 'That is an invite link to a private channel. Private channels have no public page, so export the chat from Telegram Desktop instead.' };
  }
  if (!RE_NAME.test(s) || RESERVED.has(s.toLowerCase())) {
    return { error: 'That does not look like a public channel name. A public channel link looks like t.me/channelname.' };
  }
  return { name: s };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', '#39': "'" };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** The text of one message body: line breaks kept, tags and emoji images out. */
function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|blockquote|li)>/gi, '\n')
      .replace(/<i class="emoji"[^>]*>(.*?)<\/i>/gi, '$1')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Inner HTML of the first element with this class, matching nested divs. */
function innerOf(chunk, className) {
  const open = new RegExp(`<div[^>]*class="${className}(?:\\s[^"]*)?"[^>]*>`, 'i').exec(chunk);
  if (!open) return null;
  let depth = 1;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = open.index + open[0].length;
  for (let m; (m = re.exec(chunk)); ) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return chunk.slice(open.index + open[0].length, m.index);
  }
  return chunk.slice(open.index + open[0].length);
}

/**
 * One page of t.me/s/<name>.
 * @param {string} html
 * @returns {{ title: string | null, before: number | null, messages: any[], albumIds: number[] }}
 */
export function parseTmePage(html) {
  const page = String(html ?? '');
  const titleMatch =
    /<div class="tgme_channel_info_header_title"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/i.exec(page) ??
    /<meta property="og:title" content="([^"]*)"/i.exec(page);
  const title = titleMatch ? htmlToText(titleMatch[1]) || null : null;
  const beforeMatch = /<a[^>]*class="tme_messages_more[^"]*"[^>]*data-before="(\d+)"/i.exec(page);
  const before = beforeMatch ? Number(beforeMatch[1]) : null;

  const messages = [];
  const albumIds = [];
  const starts = [...page.matchAll(/<div class="tgme_widget_message\b[^"]*"[^>]*data-post="[^"/]+\/(\d+)"[^>]*>/gi)];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const chunk = page.slice(start.index, i + 1 < starts.length ? starts[i + 1].index : page.length);
    const id = Number(start[1]);
    const isService = /\bservice_message\b/.test(start[0]);
    const body = innerOf(chunk, 'tgme_widget_message_text');
    const text = body == null ? '' : htmlToText(body);
    // The footer's <time> is the post's own; a reply preview has none.
    const times = [...chunk.matchAll(/<time[^>]*datetime="([^"]+)"/gi)];
    const date = times.length ? Date.parse(times[times.length - 1][1]) : NaN;
    const meta = /<span class="tgme_widget_message_meta">([\s\S]*?)<a /i.exec(chunk);
    const edited = meta ? /\bedited\b/i.test(meta[1]) : false;
    const reply = /<a class="tgme_widget_message_reply"[^>]*href="[^"]*\/(\d+)(?:\?[^"]*)?"/i.exec(chunk);
    // Extra photos of an album have their own ids but no post of their own.
    for (const a of chunk.matchAll(/href="https?:\/\/t\.me\/[^"/]+\/(\d+)\?single"/gi)) {
      const n = Number(a[1]);
      if (n !== id) albumIds.push(n);
    }
    if (!Number.isFinite(date)) continue;
    messages.push({
      id,
      type: isService ? 'service' : 'message',
      date: new Date(date).toISOString(),
      date_unixtime: String(Math.floor(date / 1000)),
      text,
      edited,
      ...(reply ? { reply_to_message_id: Number(reply[1]) } : {}),
    });
  }
  return { title, before, messages, albumIds };
}

/**
 * Pages of a channel, newest first, merged into an export-shaped object.
 * @param {{ title: string | null, messages: any[], albumIds?: number[] }[]} pages
 * @param {string} name
 */
export function mergeTmePages(pages, name) {
  const byId = new Map();
  const albumIds = new Set();
  let title = null;
  for (const p of pages) {
    title ??= p.title;
    for (const m of p.messages) byId.set(m.id, m);
    for (const a of p.albumIds ?? []) albumIds.add(a);
  }
  // Album photos get an empty placeholder so their ids do not read as deleted posts.
  for (const a of albumIds) if (!byId.has(a)) byId.set(a, { id: a, type: 'message', text: '', placeholder: true });
  const messages = [...byId.values()].sort((a, b) => a.id - b.id);
  return { name: title ?? name, username: name, source: 'web', messages };
}

/**
 * Read a public channel's web preview, newest posts first, back to `since` or `maxPages`.
 * @param {string} name
 * `fetchPage` returns the page's HTML, or a page already parsed by parseTmePage (as /api/audit/channel does).
 * @param {{ fetchPage: (name: string, before: number | null) => Promise<string | ReturnType<typeof parseTmePage>>, maxPages?: number, since?: number, onPage?: (pages: number, messages: number) => void }} options
 */
export async function readPublicChannel(name, { fetchPage, maxPages = 40, since, onPage }) {
  const pages = [];
  let before = null;
  let count = 0;
  for (let i = 0; i < maxPages; i++) {
    const raw = await fetchPage(name, before);
    const page = typeof raw === 'string' ? parseTmePage(raw) : raw;
    pages.push(page);
    count += page.messages.length;
    onPage?.(pages.length, count);
    const oldest = page.messages.reduce((t, m) => Math.min(t, Number(m.date_unixtime) * 1000), Infinity);
    if (!page.before || !page.messages.length || page.before === before) break;
    if (since != null && oldest < since) break;
    before = page.before;
  }
  const merged = mergeTmePages(pages, name);
  return { ...merged, complete: !pages[pages.length - 1]?.before, pages: pages.length };
}
