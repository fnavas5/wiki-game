// Vercel serverless function for player reports ("Report a problem").
//
//   POST /api/report            saves one report (called by the game page)
//   GET  /api/report?key=...    shows saved reports, newest first, as a page
//   GET  /api/report?key=...&format=csv   downloads them all as a CSV file
//   GET  /api/report?key=...&format=status  how full storage is (used by the weekly check)
//
// Reports are kept in an Upstash Redis database connected through the Vercel
// Marketplace (see README, "Collecting problem reports"). Vercel adds the
// database address and token as environment variables. To read reports you
// also set REPORTS_KEY, a password of your choice.
//
// No packages needed: this talks to Upstash's REST API with fetch.

const MAX_MESSAGE = 2000;
// Room for 50,000 reports (about 25 MB, well inside Upstash's free 256 MB).
// Past that the oldest are dropped, so download a CSV before it fills up.
const MAX_REPORTS = 50000;
const WARN_AT = 0.8; // warn when 80% full
const RATE_LIMIT = 5; // reports per hour from one connection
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

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : v == null ? null : String(v).slice(0, n));

// We never store IP addresses. A one-way hash of it is used only to count
// reports per hour, and that counter expires after an hour.
async function rateKey(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}:${hour}`));
  return `ratelimit:${Buffer.from(digest).toString('hex').slice(0, 24)}`;
}

export async function POST(request) {
  if (!REDIS_URL || !REDIS_TOKEN) return json({ error: 'Reports are not set up yet.' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  // "website" is a hidden field people never see; bots tend to fill it in.
  if (body.website) return json({ ok: true });

  const message = clip(body.message, MAX_MESSAGE)?.trim();
  if (!message || message.length < 3) return json({ error: 'Please write a few words.' }, 400);
  const kind = KINDS.includes(body.kind) ? body.kind : 'other';

  const key = await rateKey(request);
  const [count] = await redis(['INCR', key], ['EXPIRE', key, 3600]);
  if (count > RATE_LIMIT) return json({ error: 'Too many reports. Please try again later.' }, 429);

  const report = {
    at: new Date().toISOString(),
    kind,
    message,
    puzzle: clip(body.puzzle, 20),
    date: clip(body.date, 20),
    category: clip(body.category, 40),
    answer: clip(body.answer, 20), // Wikidata ID of the day's answer
    guesses: Array.isArray(body.guesses) ? body.guesses.slice(0, 7).map((g) => clip(g, 20)) : [],
    finished: Boolean(body.finished),
    gaveUp: Boolean(body.gaveUp),
    dataBuiltAt: clip(body.dataBuiltAt, 40),
  };
  await redis(['LPUSH', 'reports', JSON.stringify(report)], ['LTRIM', 'reports', 0, MAX_REPORTS - 1]);
  return json({ ok: true });
}

export async function GET(request) {
  const url = new URL(request.url);
  const key = process.env.REPORTS_KEY;
  if (!key || url.searchParams.get('key') !== key) return new Response('Not found', { status: 404 });
  if (!REDIS_URL || !REDIS_TOKEN) return new Response('Database not connected', { status: 503 });

  const [count] = await redis(['LLEN', 'reports']);
  const status = { count, max: MAX_REPORTS, percent: Math.round((count / MAX_REPORTS) * 100), warn: count >= MAX_REPORTS * WARN_AT };
  if (url.searchParams.get('format') === 'status') return json(status);

  // The page shows the newest 500; the CSV and JSON downloads include all.
  const wantsFile = ['csv', 'json'].includes(url.searchParams.get('format'));
  const [items] = await redis(['LRANGE', 'reports', 0, wantsFile ? -1 : 499]);
  const reports = items.map((s) => JSON.parse(s));
  if (url.searchParams.get('format') === 'json') return json(reports);
  if (url.searchParams.get('format') === 'csv') {
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['when_utc', 'type', 'message', 'puzzle', 'date', 'category', 'answer', 'guesses', 'finished', 'data_built_at'];
    const lines = reports.map((r) =>
      [r.at, r.kind, r.message, r.puzzle, r.date, r.category, r.answer, r.guesses.join(' '), r.finished, r.dataBuiltAt]
        .map(cell)
        .join(','),
    );
    return new Response('\ufeff' + [header.join(','), ...lines].join('\r\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reports-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const link = (q) => (q ? `<a href="https://www.wikidata.org/wiki/${esc(q)}">${esc(q)}</a>` : '');
  const rows = reports
    .map(
      (r) => `<tr><td>${esc(r.at.replace('T', ' ').slice(0, 16))}</td><td>${esc(r.kind)}</td>
      <td style="white-space:pre-wrap">${esc(r.message)}</td><td>#${esc(r.puzzle)} ${esc(r.category)}</td>
      <td>${link(r.answer)}</td><td>${r.guesses.map(link).join(' ')}</td></tr>`,
    )
    .join('');
  const page = `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex">
    <title>Player reports</title>
    <style>body{font:14px/1.5 sans-serif;margin:2rem;color:#202122}table{border-collapse:collapse}
    td,th{border:1px solid #a2a9b1;padding:4px 8px;vertical-align:top;text-align:left}th{background:#eaecf0}</style>
    <h1>Player reports</h1>
    <p>Storage: ${status.count.toLocaleString('en-US')} of ${status.max.toLocaleString('en-US')} reports (${status.percent}% full).
    Showing the newest ${reports.length}.</p>
    ${status.warn ? `<p style="background:#fdf2d5;border:1px solid #ab7f2a;padding:8px 12px"><b>Storage is ${status.percent}% full.</b>
    Download the CSV now. When it reaches 100%, the oldest reports are deleted to make room.</p>` : ''}
    <p><a href="?key=${encodeURIComponent(key)}&format=csv">Download all as CSV</a> (opens in Excel or Google Sheets)
    · <a href="?key=${encodeURIComponent(key)}&format=json">JSON</a></p>
    <table><tr><th>When (UTC)</th><th>Type</th><th>Message</th><th>Puzzle</th><th>Answer</th><th>Guesses</th></tr>${rows}</table>`;
  return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
