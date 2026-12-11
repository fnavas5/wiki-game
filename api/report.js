// Vercel serverless function for player reports ("Report a problem").
//
//   POST /api/report                 saves one report (JSON, sent by the game page)
//   GET  /api/report                 shows saved reports, newest first, as a page
//   GET  /api/report?format=csv      downloads them all as a CSV file
//   GET  /api/report?format=json     the same as JSON
//   GET  /api/report?format=status   how full storage is (used by the weekly check)
//
// Reports are kept in an Upstash Redis database connected through the Vercel
// Marketplace (see README, "Collecting problem reports"). Vercel adds the
// database address and token as environment variables. To read reports you
// also set REPORTS_KEY, a long password of your choice (at least 20 characters).
//
// Reading needs that password, but never in the web address (addresses end up
// in logs and browser history, and get pasted into chats):
//   - in a browser, the page asks for it once and remembers you with a cookie
//     that only this page can see;
//   - scripts send it in a header: Authorization: Bearer <password>.
// Wrong passwords are limited to a few tries an hour per connection.
//
// No packages needed: this talks to Upstash's REST API with fetch.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const MAX_MESSAGE = 2000;
const MAX_BODY = 8 * 1024; // bytes; a real report is well under 3 KB
// Room for 50,000 reports (about 25 MB, well inside Upstash's free 256 MB).
// Past that the oldest are dropped, so download a CSV before it fills up.
const MAX_REPORTS = 50000;
const WARN_AT = 0.8; // warn when 80% full
const RATE_LIMIT = 5; // reports per hour from one connection
const DAILY_LIMIT = 1000; // reports per day from everyone, so a flood can't push out real ones
const LOGIN_LIMIT = 10; // wrong passwords per hour from one connection
const MIN_KEY_LENGTH = 20;
const COOKIE = 'reports_session';
const COOKIE_DAYS = 30;
const KINDS = ['too-hard', 'wrong-fact', 'confusing', 'bug', 'idea', 'other'];

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...commands) {
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Database error ${res.status}`);
  return (await res.json()).map((r) => r.result);
}

// Everything that shows reports: never cached, never indexed, never framed,
// and links out of it don't pass the page's address along.
const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : v == null ? null : String(v).slice(0, n));
// Keep a value only if it looks like what the game sends; otherwise store nothing.
const only = (re, v) => (typeof v === 'string' && re.test(v) ? v : null);
const QID = /^Q\d{1,12}$/;

// We never store IP addresses. A one-way hash of it is used only to count
// requests per hour, and that counter expires after an hour.
// (On Vercel, x-forwarded-for is set by Vercel itself, so players can't fake it.)
function rateKey(request, prefix) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  return `${prefix}:${createHash('sha256').update(`${ip}:${hour}`).digest('hex').slice(0, 24)}`;
}

export async function POST(request) {
  const type = request.headers.get('content-type') || '';
  if (type.startsWith('application/x-www-form-urlencoded')) return login(request);
  if (!type.startsWith('application/json')) return json({ error: 'Bad request' }, 415);
  if (!REDIS_URL || !REDIS_TOKEN) return json({ error: 'Reports are not set up yet.' }, 503);

  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: 'That report is too long.' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'Bad request' }, 400);
  // "website" is a hidden field people never see; bots tend to fill it in.
  if (body.website) return json({ ok: true });

  const message = clip(body.message, MAX_MESSAGE)?.trim();
  if (!message || message.length < 3) return json({ error: 'Please write a few words.' }, 400);
  const kind = KINDS.includes(body.kind) ? body.kind : 'other';

  const key = rateKey(request, 'ratelimit');
  const dayKey = `reports:day:${new Date().toISOString().slice(0, 10)}`;
  const [count, , today] = await redis(['INCR', key], ['EXPIRE', key, 3600], ['INCR', dayKey], ['EXPIRE', dayKey, 172800]);
  if (count > RATE_LIMIT) return json({ error: 'Too many reports. Please try again later.' }, 429);
  if (today > DAILY_LIMIT) return json({ error: 'We are getting a lot of reports today. Please try again tomorrow.' }, 429);

  const report = {
    at: new Date().toISOString(),
    kind,
    message,
    puzzle: only(/^\d{1,6}$/, String(body.puzzle ?? '')),
    date: only(/^\d{4}-\d{2}-\d{2}$/, body.date),
    category: only(/^[a-z0-9-]{1,40}$/, body.category),
    answer: only(QID, body.answer), // Wikidata ID of the day's answer
    guesses: Array.isArray(body.guesses) ? body.guesses.slice(0, 10).filter((g) => QID.test(g)) : [],
    finished: Boolean(body.finished),
    gaveUp: Boolean(body.gaveUp),
    dataBuiltAt: clip(body.dataBuiltAt, 40),
  };
  await redis(['LPUSH', 'reports', JSON.stringify(report)], ['LTRIM', 'reports', 0, MAX_REPORTS - 1]);
  return json({ ok: true });
}

// ---- Reading reports ----------------------------------------------------------

const keyOk = () => (process.env.REPORTS_KEY || '').length >= MIN_KEY_LENGTH;
const sha = (s) => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b)); // constant time, any lengths
// The cookie holds a signature made from the password, not the password itself.
// Changing REPORTS_KEY signs everyone out.
const sessionValue = () => createHmac('sha256', process.env.REPORTS_KEY).update('reports-session-v1').digest('hex');

function cookieValue(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
}

function authorized(request) {
  if (!keyOk()) return false;
  const auth = request.headers.get('authorization') || '';
  if (auth.startsWith('Bearer ')) return same(auth.slice(7).trim(), process.env.REPORTS_KEY);
  const c = cookieValue(request, COOKIE);
  return Boolean(c) && same(c, sessionValue());
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STYLE = `<style>body{font:14px/1.5 sans-serif;margin:2rem;color:#202122}table{border-collapse:collapse}
    td,th{border:1px solid #a2a9b1;padding:4px 8px;vertical-align:top;text-align:left}th{background:#eaecf0}
    input,button{font:inherit;padding:4px 8px}.note{background:#fdf2d5;border:1px solid #ab7f2a;padding:8px 12px}</style>`;

function loginPage(note = '', status = 401) {
  const body = keyOk()
    ? `<form method="post" action="/api/report">
      <input type="hidden" name="action" value="login">
      <label>Password <input type="password" name="key" autocomplete="current-password" required autofocus></label>
      <button>Show reports</button></form>
      <p>This browser stays signed in for ${COOKIE_DAYS} days.</p>`
    : `<p class="note">Reading reports is switched off until <code>REPORTS_KEY</code> in Vercel is set to a password
      of at least ${MIN_KEY_LENGTH} characters. Change it in Settings → Environment Variables, then redeploy.</p>`;
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Player reports</title>${STYLE}
    <h1>Player reports</h1>${note ? `<p class="note">${esc(note)}</p>` : ''}${body}`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE_HEADERS } },
  );
}

async function login(request) {
  const form = new URLSearchParams((await request.text()).slice(0, 2000));
  const back = (cookie) =>
    new Response(null, { status: 303, headers: { Location: '/api/report', 'Set-Cookie': cookie, ...PRIVATE_HEADERS } });
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  if (form.get('action') === 'logout') return back(`${COOKIE}=; Path=/api/report; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  if (!keyOk()) return loginPage();

  // Count every try (right or wrong) so nobody can guess the password by trying many.
  if (REDIS_URL && REDIS_TOKEN) {
    const key = rateKey(request, 'loginlimit');
    const [tries] = await redis(['INCR', key], ['EXPIRE', key, 3600]);
    if (tries > LOGIN_LIMIT) return loginPage('Too many tries. Please wait an hour and try again.', 429);
  }
  if (!same(form.get('key') || '', process.env.REPORTS_KEY)) return loginPage('That password is not right.');
  return back(`${COOKIE}=${sessionValue()}; Path=/api/report; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_DAYS * 86400}${secure}`);
}

export async function GET(request) {
  const url = new URL(request.url);
  if (url.searchParams.has('key')) {
    return loginPage('Links with the password in the address no longer work. Type the password below instead.');
  }
  // A password sent in a header counts as a try, like the form, before it's checked.
  if (request.headers.get('authorization') && REDIS_URL && REDIS_TOKEN) {
    const key = rateKey(request, 'loginlimit');
    const [tries] = await redis(['INCR', key], ['EXPIRE', key, 3600]);
    if (tries > LOGIN_LIMIT) return json({ error: 'Too many tries' }, 429, PRIVATE_HEADERS);
  }
  if (!authorized(request)) {
    if (url.searchParams.get('format')) return json({ error: 'Not signed in' }, 401, PRIVATE_HEADERS);
    return loginPage();
  }
  if (!REDIS_URL || !REDIS_TOKEN) return new Response('Database not connected', { status: 503, headers: PRIVATE_HEADERS });

  const [count] = await redis(['LLEN', 'reports']);
  const status = { count, max: MAX_REPORTS, percent: Math.round((count / MAX_REPORTS) * 100), warn: count >= MAX_REPORTS * WARN_AT };
  if (url.searchParams.get('format') === 'status') return json(status, 200, PRIVATE_HEADERS);

  // The page shows the newest 500; the CSV and JSON downloads include all.
  const wantsFile = ['csv', 'json'].includes(url.searchParams.get('format'));
  const [items] = await redis(['LRANGE', 'reports', 0, wantsFile ? -1 : 499]);
  const reports = items.map((s) => JSON.parse(s));
  if (url.searchParams.get('format') === 'json') return json(reports, 200, PRIVATE_HEADERS);
  if (url.searchParams.get('format') === 'csv') {
    // A cell starting with = + - @ would run as a formula in Excel or Sheets,
    // so a leading ' keeps players' text as plain text.
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['when_utc', 'type', 'message', 'puzzle', 'date', 'category', 'answer', 'guesses', 'finished', 'data_built_at'];
    const lines = reports.map((r) =>
      [r.at, r.kind, r.message, r.puzzle, r.date, r.category, r.answer, (r.guesses || []).join(' '), r.finished, r.dataBuiltAt]
        .map(cell)
        .join(','),
    );
    return new Response('\ufeff' + [header.join(','), ...lines].join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reports-${new Date().toISOString().slice(0, 10)}.csv"`,
        ...PRIVATE_HEADERS,
      },
    });
  }

  const link = (q) => (QID.test(q ?? '') ? `<a href="https://www.wikidata.org/wiki/${q}">${q}</a>` : esc(q));
  const rows = reports
    .map(
      (r) => `<tr><td>${esc(String(r.at).replace('T', ' ').slice(0, 16))}</td><td>${esc(r.kind)}</td>
      <td style="white-space:pre-wrap">${esc(r.message)}</td><td>#${esc(r.puzzle)} ${esc(r.category)}</td>
      <td>${link(r.answer)}</td><td>${(r.guesses || []).map(link).join(' ')}</td></tr>`,
    )
    .join('');
  const page = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">
    <title>Player reports</title>${STYLE}
    <h1>Player reports</h1>
    <p>Storage: ${status.count.toLocaleString('en-US')} of ${status.max.toLocaleString('en-US')} reports (${status.percent}% full).
    Showing the newest ${reports.length}.</p>
    ${status.warn ? `<p class="note"><b>Storage is ${status.percent}% full.</b>
    Download the CSV now. When it reaches 100%, the oldest reports are deleted to make room.</p>` : ''}
    <p><a href="?format=csv">Download all as CSV</a> (opens in Excel or Google Sheets) · <a href="?format=json">JSON</a></p>
    <form method="post" action="/api/report"><input type="hidden" name="action" value="logout"><button>Sign out</button></form>
    <table><tr><th>When (UTC)</th><th>Type</th><th>Message</th><th>Puzzle</th><th>Answer</th><th>Guesses</th></tr>${rows}</table>`;
  return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE_HEADERS } });
}
