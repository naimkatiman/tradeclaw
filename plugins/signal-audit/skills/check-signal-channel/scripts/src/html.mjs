/** Small HTML helpers shared by the t.me web reader and the Telegram Desktop HTML export reader. */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', '#39': "'" };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** The text of one message body: line breaks kept, tags and emoji images out. */
export function htmlToText(html) {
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
export function innerOf(chunk, className) {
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
