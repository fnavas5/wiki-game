// Vercel serverless function for daily reminder notifications.
//
//   GET  /api/push                    the public key browsers need to subscribe
//   POST /api/push  {action:"subscribe", endpoint, tz, hour}
//                                     turn a device's reminder on, or change its time
//   POST /api/push  {action:"unsubscribe", endpoint}
//                                     turn it off (deletes what we stored)
//   POST /api/push?send=1             send the reminders that are due this hour
//                                     (the hourly GitHub Action calls this,
//                                     with Authorization: Bearer <REPORTS_KEY>)
//
// What we store per device: the push address its browser gives us (a random
// web address at Google, Apple, Mozilla or Microsoft's push service), its time
// zone, the hour it wants the reminder, and the last date one was sent. No
// name, account, IP address or game data. The push is sent with no content at
// all: the service worker (public/sw.js) writes the notification text itself,
// so the push services never see anything but "wake up".
//
// Needs, in Vercel's environment variables:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   the key pair that proves pushes come
//                                         from this site (see README)
//   REPORTS_KEY                           reused to protect ?send
// plus the Upstash Redis database already used for reports.
//
// No packages needed: VAPID signing uses node:crypto, Redis is called with fetch.

import { createHash, createPrivateKey, sign, timingSafeEqual } from 'node:crypto';

const HASH = 'push:subs'; // field: hash of the endpoint, value: JSON {endpoint, tz, hour, last}
const MAX_SUBS = 100000; // about 30 MB at most, inside Upstash's free 256 MB
const RATE_LIMIT = 20; // subscribe/unsubscribe calls per hour from one connection
const MAX_BODY = 2048;
const BATCH = 50; // pushes sent at once
const SUBJECT = process.env.VAPID_SUBJECT || 'https://wiki-game-swart.vercel.app';

// Only real browser push services, so this function can't be used to make
// requests to any other address.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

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
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const idFor = (endpoint) => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

function validEndpoint(v) {
  if (typeof v !== 'string' || v.length > 1024) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname)) ? u.href : null;
  } catch { return null; }
}
function validTz(v) {
  if (typeof v !== 'string' || v.length > 64) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: v }); return v; } catch { return null; }
}

// Same approach as reports: a one-way hash of the IP, only to count requests
// per hour, expiring after an hour. The IP itself is never stored.
function rateKey(request) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hour = Math.floor(Date.now() / 3600000);
  return `push-rate:${createHash('sha256').update(`${ip}:${hour}`).digest('hex').slice(0, 24)}`;
}

function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---- VAPID (RFC 8292) --------------------------------------------------------
const b64url = (buf) => Buffer.from(buf).toString('base64url');
let privateKey = null;
function vapidKey() {
  if (privateKey) return privateKey;
  const pub = Buffer.from(process.env.VAPID_PUBLIC_KEY || '', 'base64url');
  const d = process.env.VAPID_PRIVATE_KEY || '';
  if (pub.length !== 65 || pub[0] !== 4 || !d) throw new Error('VAPID keys are not set');
  privateKey = createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d, x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33)) },
    format: 'jwk',
  });
  return privateKey;
}
function vapidHeader(endpoint) {
  const aud = new URL(endpoint).origin;
  const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64url(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: vapidKey(), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${process.env.VAPID_PUBLIC_KEY}`;
}

// The local date and hour in a time zone, e.g. ["2026-12-14", 9].
function localNow(tz, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return [`${parts.year}-${parts.month}-${parts.day}`, Number(parts.hour)];
}

// ---- Handlers ----------------------------------------------------------------
export async function GET() {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return json({ error: 'Reminders are not set up yet' }, 503);
  return json({ publicKey: key });
}

export async function POST(request) {
  if (new URL(request.url).searchParams.has('send')) return sendDue(request);
  if (!REDIS_URL || !REDIS_TOKEN || !process.env.VAPID_PUBLIC_KEY) return json({ error: 'Reminders are not set up yet' }, 503);

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'Too large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'Bad request' }, 400); }
  const endpoint = validEndpoint(body?.endpoint);
  if (!endpoint) return json({ error: 'Unknown push service' }, 400);

  const rk = rateKey(request);
  const [count] = await redis(['INCR', rk], ['EXPIRE', rk, 3600]);
  if (count > RATE_LIMIT) return json({ error: 'Too many requests, try again later' }, 429);

  const id = idFor(endpoint);
  if (body.action === 'unsubscribe') {
    await redis(['HDEL', HASH, id]);
    return json({ ok: true });
  }
  if (body.action !== 'subscribe') return json({ error: 'Bad request' }, 400);
  const tz = validTz(body.tz) || 'UTC';
  const hour = Number.isInteger(body.hour) && body.hour >= 0 && body.hour <= 23 ? body.hour : 9;
  const [size, exists] = await redis(['HLEN', HASH], ['HEXISTS', HASH, id]);
  if (!exists && size >= MAX_SUBS) return json({ error: 'Reminders are full right now' }, 503);
  // Don't remind today if it's already past the chosen hour (they just played).
  const [today] = localNow(tz);
  await redis(['HSET', HASH, id, JSON.stringify({ endpoint, tz, hour, last: today })]);
  return json({ ok: true });
}

async function sendDue(request) {
  const auth = request.headers.get('authorization') || '';
  const key = process.env.REPORTS_KEY || '';
  if (key.length < 20 || !auth.startsWith('Bearer ') || !same(auth.slice(7).trim(), key)) return json({ error: 'Not allowed' }, 401);

  const [all] = await redis(['HGETALL', HASH]);
  const due = [];
  for (let i = 0; i < (all?.length ?? 0); i += 2) {
    let s;
    try { s = JSON.parse(all[i + 1]); } catch { continue; }
    const [date, hour] = localNow(s.tz);
    // Due at the chosen hour, or later the same day if a run was late or missed.
    if (s.last !== date && hour >= s.hour) due.push([all[i], s, date]);
  }

  let sent = 0, removed = 0, failed = 0;
  for (let i = 0; i < due.length; i += BATCH) {
    const results = await Promise.all(due.slice(i, i + BATCH).map(async ([id, s, date]) => {
      try {
        const res = await fetch(s.endpoint, {
          method: 'POST',
          headers: { Authorization: vapidHeader(s.endpoint), TTL: String(6 * 3600), Urgency: 'normal', 'Content-Length': '0' },
        });
        // 404/410: the player turned notifications off or uninstalled. Forget them.
        if (res.status === 404 || res.status === 410) return ['HDEL', HASH, id];
        if (!res.ok) { failed++; return null; }
        sent++;
        return ['HSET', HASH, id, JSON.stringify({ ...s, last: date })];
      } catch { failed++; return null; }
    }));
    const cmds = results.filter(Boolean);
    removed += cmds.filter((c) => c[0] === 'HDEL').length;
    if (cmds.length) await redis(...cmds);
  }
  return json({ due: due.length, sent, removed, failed, total: (all?.length ?? 0) / 2 });
}
