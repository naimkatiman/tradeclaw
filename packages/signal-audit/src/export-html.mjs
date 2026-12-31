/**
 * Telegram Desktop's HTML export (messages.html, messages2.html, ...) -> the
 * same shape as its JSON export, so the rest of the audit reads either.
 *
 * HTML is what Telegram Desktop picks unless you change the format, so most
 * people who export a channel get these files. Each file holds up to 1000
 * messages:
 *   <div class="message default clearfix" id="message123">
 *     <div class="pull_right date details" title="05.01.2026 10:00:00 UTC+08:00">10:00</div>
 *     <div class="reply_to details">In reply to <a href="#go_to_message122" ...>this message</a></div>
 *     <div class="text">XAUUSD BUY<br>SL 2640</div>
 * Older exports leave the time zone out of the title; those times are read in
 * `tzOffsetMinutes`. The HTML export does not mark edited posts, so it cannot
 * show which calls were edited after posting; the JSON export can.
 */
import { htmlToText, innerOf } from './html.mjs';

const RE_DATE = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*UTC\s*([+-])(\d{1,2})(?::?(\d{2}))?)?/;

/** "05.01.2026 10:00:00 UTC+08:00" -> ms. Without a zone, the time is read in tzOffsetMinutes. */
function exportTime(title, tzOffsetMinutes) {
  const m = RE_DATE.exec(String(title ?? '').trim());
  if (!m) return { ms: null, zone: false };
  const [, d, mo, y, h, mi, s = '0', sign, zh, zm] = m;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (sign) ms -= (sign === '-' ? -1 : 1) * (Number(zh) * 60 + Number(zm ?? 0)) * 60_000;
  else ms -= tzOffsetMinutes * 60_000;
  return { ms, zone: Boolean(sign) };
}

/** Does this text look like a Telegram Desktop HTML export page? */
export function isTelegramHtmlExport(text) {
  const head = String(text ?? '').slice(0, 4000);
  return /<html/i.test(head) && (/class="page_header"/.test(text) || /<div class="message (?:default|service)/.test(text));
}

/**
 * @param {string | string[]} pages  the HTML of messages.html, messages2.html, ... in any order
 * @param {{ tzOffsetMinutes?: number }} [options]
 * Each page links to the pages before and after it, so a page left out shows up
 * as `missingPages`: an id gap across it would read as a thousand deleted posts.
 * @returns {{ name: string | null, source: 'html-export', messages: any[], timesWithoutZone: number, editsMarked: false, pages: number, missingPages: number }}
 */
export function parseTelegramHtmlExport(pages, { tzOffsetMinutes = 0 } = {}) {
  const list = Array.isArray(pages) ? pages : [pages];
  const byId = new Map();
  let name = null;
  let timesWithoutZone = 0;
  let lastLinked = 0;
  for (const raw of list) {
    const page = String(raw ?? '');
    if (name == null) {
      const header = innerOf(page, 'page_header');
      const bold = header == null ? null : innerOf(header, 'text bold');
      if (bold != null) name = htmlToText(bold) || null;
    }
    for (const a of page.matchAll(/<a class="pagination[^"]*"[^>]*href="messages(\d*)\.html?"/gi)) lastLinked = Math.max(lastLinked, Number(a[1] || 1));
    const starts = [...page.matchAll(/<div class="message ([^"]*)"[^>]*\bid="message(-?\d+)"[^>]*>/gi)];
    for (let i = 0; i < starts.length; i++) {
      const start = starts[i];
      const id = Number(start[2]);
      if (!(id > 0)) continue; // date separators carry negative ids
      const chunk = page.slice(start.index, i + 1 < starts.length ? starts[i + 1].index : page.length);
      const isService = /\bservice\b/.test(start[1]);
      const dateTitle = /<div class="[^"]*\bdate\b[^"]*"[^>]*title="([^"]*)"/i.exec(chunk);
      const { ms, zone } = exportTime(dateTitle?.[1], tzOffsetMinutes);
      // Service notices ("channel created", pins) carry no time; keep their ids so they
      // do not read as deleted posts.
      if (ms == null) {
        if (!byId.has(id)) byId.set(id, { id, type: isService ? 'service' : 'message', text: '', placeholder: true });
        continue;
      }
      if (!zone) timesWithoutZone++;
      const replyBlock = innerOf(chunk, 'reply_to');
      const reply = replyBlock ? /go_to_message(\d+)|GoToMessage\((\d+)\)/.exec(replyBlock) : null;
      const body = isService ? null : innerOf(chunk, 'text');
      byId.set(id, {
        id,
        type: isService ? 'service' : 'message',
        date: new Date(ms).toISOString(),
        date_unixtime: String(Math.floor(ms / 1000)),
        text: body == null ? '' : htmlToText(body),
        ...(reply ? { reply_to_message_id: Number(reply[1] ?? reply[2]) } : {}),
      });
    }
  }
  const messages = [...byId.values()].sort((a, b) => a.id - b.id);
  return { name, source: 'html-export', messages, timesWithoutZone, editsMarked: false, pages: list.length, missingPages: Math.max(0, lastLinked - list.length) };
}

/** messages.html, messages2.html, ... messages10.html in page order. */
export function sortExportPages(names) {
  const n = (s) => Number(/messages(\d*)\.html?$/i.exec(s)?.[1] || 1);
  return [...names].sort((a, b) => n(a) - n(b));
}
