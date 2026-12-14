// Vercel serverless function for anonymous play stats.
//
//   POST /api/stats                 the game sends one finished game (JSON)
//   GET  /api/stats                 shows the totals as a page (password needed)
//   GET  /api/stats?days=7          the same for the last 7 days (default 30)
//   GET  /api/stats?format=json     the same numbers as JSON
//
// Nothing about the player is kept, not even one row per game. Each finished
// game only adds 1 to a few counters for that day, such as "a gap of 12 seconds
// between two guesses" or "someone quit after 3 guesses". Medians and modes are
// worked out from those counters when the page is opened.
//
// Each game also adds 1 to a counter for its puzzle (date + category), such
// as "2026-12-12 sport: lost", so the weekly summary (scripts/weekly-stats.mjs)
// can name the hardest puzzle. Archive replays aren't counted there.
//
// Uses the same Upstash Redis database as api/report.js, and the same password
// (REPORTS_KEY) to read the totals. Signing in here is separate from the reports
// page because each page keeps its own cookie.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const MAX_BODY = 2 * 1024;
const MAX_GUESSES = 10; // the bonus round has the most guesses
const CAP_SECONDS = 1800; // gaps longer than 30 minutes are counted as "30 min or more"
const KEEP_DAYS = 400; // daily counters delete themselves after this
const RATE_LIMIT = 40; // finished games per hour from one connection
const DAILY_LIMIT = 50000; // finished games per day from everyone
const LOGIN_LIMIT = 10;
const MIN_KEY_LENGTH = 20;
const COOKIE = 'stats_session';
const COOKIE_DAYS = 30;
const MODES = ['daily', 'extra', 'bonus', 'archive'];
const OUTCOMES = ['won', 'lost', 'quit'];
const PUZZLE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CATEGORY_ID = /^[a-z0-9-]{1,40}$/;
const puzzleKey = (date) => `stats:puzzle:${date}`;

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

// IP addresses are never stored. A one-way hash is used only to count requests
// per hour, and that counter expires after an hour.
function rateKey(request, prefix) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  return `${prefix}:${createHash('sha256').update(`${ip}:${hour}`).digest('hex').slice(0, 24)}`;
}

const wholeNumber = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const seconds = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), CAP_SECONDS) : null);
const dayKey = (d) => `stats:${d.toISOString().slice(0, 10)}`;

// ---- Saving one finished game --------------------------------------------------

export async function POST(request) {
  const type = request.headers.get('content-type') || '';
  if (type.startsWith('application/x-www-form-urlencoded')) return login(request);
  if (!REDIS_URL || !REDIS_TOKEN) return json({ ok: false }, 503);

  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: 'Too long' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ error: 'Bad request' }, 400);

  const outcome = OUTCOMES.includes(body.outcome) ? body.outcome : null;
  const mode = MODES.includes(body.mode) ? body.mode : null;
  const guesses = wholeNumber(body.guesses, MAX_GUESSES);
  if (!outcome || !mode || guesses == null) return json({ error: 'Bad request' }, 400);
  const gaps = (Array.isArray(body.gaps) ? body.gaps.slice(0, MAX_GUESSES) : []).map(seconds).filter((g) => g != null);
  const first = seconds(body.first);
  const viaIdle = outcome === 'quit' && body.via === 'idle';
  // Which puzzle: only today's (give or take a day for time zones), so old or
  // made-up dates can't fill the database.
  const now = Date.now();
  const puzzle = typeof body.puzzle === 'string' && PUZZLE_DATE.test(body.puzzle)
    && Math.abs(Date.parse(`${body.puzzle}T12:00:00Z`) - now) < 1.5 * 86400000 ? body.puzzle : null;
  const cat = typeof body.cat === 'string' && CATEGORY_ID.test(body.cat) ? body.cat : null;

  const limit = rateKey(request, 'statslimit');
  const key = dayKey(new Date());
  const [count, , today] = await redis(['INCR', limit], ['EXPIRE', limit, 3600], ['HINCRBY', `${key}:games`, 'all', 1], ['EXPIRE', `${key}:games`, KEEP_DAYS * 86400]);
  if (count > RATE_LIMIT || today > DAILY_LIMIT) return json({ ok: true }); // quietly drop; players don't need to know

  const ttl = KEEP_DAYS * 86400;
  const commands = [
    ['HINCRBY', `${key}:games`, `${mode}:${outcome}`, 1],
    ['EXPIRE', `${key}:games`, ttl],
  ];
  const add = (name, field) => commands.push(['HINCRBY', `${key}:${name}`, String(field), 1], ['EXPIRE', `${key}:${name}`, ttl]);
  for (const g of gaps) add('gap', g);
  if (first != null) add('first', first);
  if (outcome === 'quit') {
    add('quit', guesses);
    if (viaIdle) commands.push(['HINCRBY', `${key}:games`, 'quit:idle', 1]);
  }
  if (outcome === 'won') add('won', guesses);
  if (puzzle && cat && mode !== 'archive') {
    const pk = puzzleKey(puzzle);
    commands.push(['HINCRBY', pk, `${cat}:${outcome}`, 1], ['EXPIRE', pk, ttl]);
    if (outcome === 'won') commands.push(['HINCRBY', pk, `${cat}:wonGuesses`, guesses]);
  }
  await redis(...commands);
  return json({ ok: true });
}

// ---- Reading the totals --------------------------------------------------------

const keyOk = () => (process.env.REPORTS_KEY || '').length >= MIN_KEY_LENGTH;
const sha = (s) => createHash('sha256').update(s).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
const sessionValue = () => createHmac('sha256', process.env.REPORTS_KEY).update('stats-session-v1').digest('hex');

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

const STYLE = `<style>body{font:14px/1.5 sans-serif;margin:2rem;color:#202122;max-width:52rem}table{border-collapse:collapse;margin:.5rem 0 1.5rem}
    td,th{border:1px solid #a2a9b1;padding:4px 8px;text-align:left}th{background:#eaecf0}td.n{text-align:right}
    input,button{font:inherit;padding:4px 8px}.note{background:#fdf2d5;border:1px solid #ab7f2a;padding:8px 12px}
    .bar{display:inline-block;height:10px;background:#36c;vertical-align:middle}.muted{color:#54595d}</style>`;

function loginPage(note = '', status = 401) {
  const body = keyOk()
    ? `<form method="post" action="/api/stats">
      <input type="hidden" name="action" value="login">
      <label>Password <input type="password" name="key" autocomplete="current-password" required autofocus></label>
      <button>Show stats</button></form>
      <p>Same password as the reports page. This browser stays signed in for ${COOKIE_DAYS} days.</p>`
    : `<p class="note">Reading stats is switched off until <code>REPORTS_KEY</code> in Vercel is set to a password
      of at least ${MIN_KEY_LENGTH} characters.</p>`;
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Play stats</title>${STYLE}
    <h1>Play stats</h1>${note ? `<p class="note">${esc(note)}</p>` : ''}${body}`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE_HEADERS } },
  );
}

async function login(request) {
  const form = new URLSearchParams((await request.text()).slice(0, 2000));
  const back = (cookie) =>
    new Response(null, { status: 303, headers: { Location: '/api/stats', 'Set-Cookie': cookie, ...PRIVATE_HEADERS } });
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  if (form.get('action') === 'logout') return back(`${COOKIE}=; Path=/api/stats; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  if (!keyOk()) return loginPage();
  if (REDIS_URL && REDIS_TOKEN) {
    const key = rateKey(request, 'loginlimit');
    const [tries] = await redis(['INCR', key], ['EXPIRE', key, 3600]);
    if (tries > LOGIN_LIMIT) return loginPage('Too many tries. Please wait an hour and try again.', 429);
  }
  if (!same(form.get('key') || '', process.env.REPORTS_KEY)) return loginPage('That password is not right.');
  return back(`${COOKIE}=${sessionValue()}; Path=/api/stats; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_DAYS * 86400}${secure}`);
}

// Counters (value -> how many times) to median, mode and total.
// The median is the middle value; with an even count, the lower of the two middle ones.
export function summarize(counts) {
  const rows = Object.entries(counts).map(([v, n]) => [Number(v), Number(n)]).filter(([v, n]) => Number.isFinite(v) && n > 0).sort((a, b) => a[0] - b[0]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  if (!total) return { total: 0, median: null, mode: null, rows };
  let seen = 0, median = null;
  for (const [v, n] of rows) { seen += n; if (seen >= total / 2) { median = v; break; } }
  const mode = rows.reduce((best, r) => (r[1] > best[1] ? r : best))[0];
  return { total, median, mode, rows };
}

function addInto(target, hash) {
  for (const [k, v] of Object.entries(hash || {})) target[k] = (target[k] || 0) + Number(v);
}

// Upstash returns HGETALL as a flat [field, value, field, value…] list.
const pairs = (flat) => {
  const out = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) out[flat[i]] = flat[i + 1];
  return out;
};

// Per puzzle: { "2026-12-12": { sport: { won, lost, quit, wonGuesses } } }
function byPuzzle(dates, results) {
  const out = {};
  dates.forEach((date, i) => {
    for (const [field, n] of Object.entries(pairs(results[i]))) {
      const cut = field.lastIndexOf(':');
      const cat = field.slice(0, cut), what = field.slice(cut + 1);
      ((out[date] ??= {})[cat] ??= { won: 0, lost: 0, quit: 0, wonGuesses: 0 })[what] = Number(n);
    }
  });
  return out;
}

async function totals(days) {
  const names = ['games', 'gap', 'first', 'quit', 'won'];
  const dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - i * 86400000));
  // Puzzle dates run a day ahead of UTC for players east of it.
  const puzzleDates = [new Date(Date.now() + 86400000), ...dates].map((d) => d.toISOString().slice(0, 10));
  const commands = dates.flatMap((d) => names.map((n) => ['HGETALL', `${dayKey(d)}:${n}`]));
  const results = await redis(...commands, ...puzzleDates.map((d) => ['HGETALL', puzzleKey(d)]));
  const puzzleResults = results.splice(commands.length);
  const sums = Object.fromEntries(names.map((n) => [n, {}]));
  results.forEach((r, i) => addInto(sums[names[i % names.length]], pairs(r)));
  return {
    days,
    from: dates.at(-1).toISOString().slice(0, 10),
    to: dates[0].toISOString().slice(0, 10),
    games: sums.games,
    secondsBetweenGuesses: summarize(sums.gap),
    secondsToFirstGuess: summarize(sums.first),
    guessesBeforeQuit: summarize(sums.quit),
    guessesToWin: summarize(sums.won),
    puzzles: byPuzzle(puzzleDates, puzzleResults),
  };
}

const time = (s) => (s == null ? '–' : s >= CAP_SECONDS ? '30 min or more' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
const num = (n) => Number(n || 0).toLocaleString('en-US');

function histogram(summary, label, fmt, bucket) {
  if (!summary.total) return '<p class="muted">No games yet.</p>';
  // Group seconds into readable buckets for the table; median and mode above use exact values.
  const grouped = new Map();
  for (const [v, n] of summary.rows) {
    const b = bucket ? bucket(v) : fmt(v);
    grouped.set(b, (grouped.get(b) || 0) + n);
  }
  const most = Math.max(...grouped.values());
  return `<table><tr><th>${label}</th><th>Count</th><th></th></tr>${[...grouped]
    .map(([b, n]) => `<tr><td>${esc(b)}</td><td class="n">${num(n)}</td><td><span class="bar" style="width:${Math.max(2, Math.round((n / most) * 200))}px"></span></td></tr>`)
    .join('')}</table>`;
}

const timeBucket = (s) =>
  s >= CAP_SECONDS ? '30 min or more' : s < 10 ? '0–9 s' : s < 20 ? '10–19 s' : s < 30 ? '20–29 s' : s < 60 ? '30–59 s'
    : s < 120 ? '1–2 min' : s < 300 ? '2–5 min' : s < 600 ? '5–10 min' : '10–30 min';

function puzzleTable(puzzles) {
  const rows = Object.entries(puzzles).sort(([a], [b]) => (a < b ? 1 : -1))
    .flatMap(([date, cats]) => Object.entries(cats).map(([cat, c]) => {
      const played = c.won + c.lost + c.quit;
      return `<tr><td>${esc(date)}</td><td>${esc(cat)}</td><td class="n">${num(played)}</td>`
        + `<td class="n">${played ? Math.round((c.won / played) * 100) : 0}%</td><td class="n">${num(c.quit)}</td>`
        + `<td class="n">${c.won ? (c.wonGuesses / c.won).toFixed(1) : '–'}</td></tr>`;
    }));
  return rows.length
    ? `<table><tr><th>Puzzle date</th><th>Category</th><th>Played</th><th>Won</th><th>Quit</th><th>Average guesses to win</th></tr>${rows.join('')}</table>`
    : '<p class="muted">No games yet. Puzzles are only counted from games finished after this was added.</p>';
}

export async function GET(request) {
  const url = new URL(request.url);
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

  const days = Math.min(Math.max(parseInt(url.searchParams.get('days'), 10) || 30, 1), KEEP_DAYS);
  const t = await totals(days);
  if (url.searchParams.get('format') === 'json') return json(t, 200, PRIVATE_HEADERS);

  const g = t.games;
  const outcomeRows = MODES.map((m) => {
    const w = +g[`${m}:won`] || 0, l = +g[`${m}:lost`] || 0, q = +g[`${m}:quit`] || 0;
    return w + l + q ? `<tr><td>${m}</td><td class="n">${num(w)}</td><td class="n">${num(l)}</td><td class="n">${num(q)}</td></tr>` : '';
  }).join('');
  const card = (title, s, fmt, note = '') =>
    `<tr><td>${title}${note ? `<br><span class="muted">${note}</span>` : ''}</td><td>${s.median == null ? '–' : esc(fmt(s.median))}</td><td>${s.mode == null ? '–' : esc(fmt(s.mode))}</td><td class="n">${num(s.total)}</td></tr>`;
  const guessesFmt = (n) => `${n} ${n === 1 ? 'guess' : 'guesses'}`;
  const ranges = [1, 7, 30, 90, 365].map((d) => (d === days ? `<b>${d === 1 ? 'today' : `${d} days`}</b>` : `<a href="?days=${d}">${d === 1 ? 'today' : `${d} days`}</a>`)).join(' · ');

  const page = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Play stats</title>${STYLE}
    <h1>Play stats</h1>
    <p>${ranges} · ${esc(t.from)} to ${esc(t.to)} (UTC) · <a href="?days=${days}&format=json">JSON</a></p>
    <table><tr><th></th><th>Median</th><th>Mode (most common)</th><th>Counted</th></tr>
      ${card('Time between guesses', t.secondsBetweenGuesses, time, 'from one guess to the next')}
      ${card('Time to first guess', t.secondsToFirstGuess, time, 'from picking a category to the first guess')}
      ${card('Guesses before quitting', t.guessesBeforeQuit, guessesFmt, `players who pressed "I quit" (${num(g['quit:idle'])} of them after the "Is this one too hard?" prompt)`)}
      ${card('Guesses to win', t.guessesToWin, guessesFmt)}
    </table>
    <h2>Finished games</h2>
    ${outcomeRows ? `<table><tr><th>Mode</th><th>Won</th><th>Out of guesses</th><th>Quit</th></tr>${outcomeRows}</table>` : '<p class="muted">No games yet.</p>'}
    <h2>Puzzles</h2>${puzzleTable(t.puzzles)}
    <h2>Guesses before quitting</h2>${histogram(t.guessesBeforeQuit, 'Guesses made', guessesFmt)}
    <h2>Time between guesses</h2>${histogram(t.secondsBetweenGuesses, 'Gap', time, timeBucket)}
    <p class="muted">Counted only from games finished after this tracking went live. Times are rounded to whole seconds;
    a gap of 30 minutes or more (someone walked away) counts as "30 min or more".</p>
    <form method="post" action="/api/stats"><input type="hidden" name="action" value="logout"><button>Sign out</button></form>`;
  return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...PRIVATE_HEADERS } });
}
