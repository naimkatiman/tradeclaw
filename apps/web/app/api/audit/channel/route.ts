import { NextRequest, NextResponse } from 'next/server';
import { channelFromInput, parseTmePage } from 'tradeclaw-signal-audit';
import { check as rateLimitCheck } from '../../../../lib/rate-limit';

/**
 * GET /api/audit/channel?name=<channel>&before=<message id>
 *
 * One page (about 20 posts) of a public Telegram channel's web preview,
 * t.me/s/<name>, for the audit at /audit. Browsers can't read t.me
 * themselves (no CORS), so we fetch the page and return the posts as JSON.
 * The page asks for older pages with `before` until it has enough.
 *
 * Response: { name, title, before, messages: [{ id, type, date, date_unixtime, text, edited, reply_to_message_id? }], albumIds }
 */

export const runtime = 'nodejs';

const MAX_PER_WINDOW = 200; // a few long channels per visitor
const WINDOW_MS = 10 * 60_000;
/** All visitors together, so t.me never sees more than about 3 pages a second from us. Cached pages don't count. */
const MAX_ALL_PER_WINDOW = 1_500;
const TIMEOUT_MS = 15_000;

function clientKey(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  const first = fwd?.split(',')[0]?.trim();
  return `ip:${first || req.headers.get('x-real-ip') || 'anon'}:audit-channel`;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const parsed = channelFromInput(q.get('name') ?? '');
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const beforeRaw = q.get('before');
  const before = beforeRaw == null || beforeRaw === '' ? null : Number(beforeRaw);
  if (before != null && (!Number.isInteger(before) || before < 1)) {
    return NextResponse.json({ error: 'before must be a message id' }, { status: 400 });
  }

  const decision = await rateLimitCheck(clientKey(req), { max: MAX_PER_WINDOW, windowMs: WINDOW_MS });
  if (!decision.allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '60' } });
  }

  const all = await rateLimitCheck('global:audit-channel', { max: MAX_ALL_PER_WINDOW, windowMs: WINDOW_MS });
  if (!all.allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '120' } });
  }

  const url = `https://t.me/s/${encodeURIComponent(parsed.name)}${before ? `?before=${before}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeClawAudit/1.0; +https://tradeclaw.win/audit)', 'Accept-Language': 'en' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json({ error: 'Telegram did not answer. Please try again in a minute.' }, { status: 503 });
  }
  // t.me answers a channel without a public page with a redirect to t.me/<name>.
  if (res.status >= 300 && res.status < 400) {
    return NextResponse.json({ error: 'This channel does not show its posts on the web. Export it from Telegram Desktop instead.' }, { status: 404 });
  }
  if (res.status === 429) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '60' } });
  }
  if (!res.ok) return NextResponse.json({ error: `Telegram answered ${res.status}. Please try again later.` }, { status: 503 });

  const page = parseTmePage(await res.text());
  if (!page.messages.length && !page.title) {
    return NextResponse.json({ error: 'No public channel by that name, or it does not show its posts on the web.' }, { status: 404 });
  }
  return NextResponse.json(
    { name: parsed.name, ...page },
    {
      headers: {
        // The newest page changes as the channel posts; older pages only change when a post is edited or deleted.
        'Cache-Control': before ? 'public, max-age=300, s-maxage=3600' : 'public, max-age=60, s-maxage=120',
      },
    },
  );
}
