// Social posts for Bluesky and X. Nothing is posted without Francisco's approval.
//
//   node scripts/social.mjs draft          print the review issue for the coming week
//   node scripts/social.mjs post           post what's approved for today
//   node scripts/social.mjs post --dry-run same, but only print what would go out
//
// How it fits together (.github/workflows/social-*.yml):
//   1. Every Monday the draft job opens an issue with the next seven days' posts.
//   2. Francisco edits any text he likes and adds the label "approved to post".
//   3. Once a day the post job reads that issue and sends that day's posts.
//      No label, no post.
// Each sent post is noted in a comment on the issue, so a re-run never sends it twice.

import { createHmac, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dailyPuzzle, puzzleNumber } from '../public/daily.js';

const SITE = 'https://wiki-game-swart.vercel.app';
const LABEL = 'approved to post';
const BOT = 'github-actions[bot]';
const NAMES = { bluesky: 'Bluesky', x: 'X' };
const LIMIT = { bluesky: 300, x: 280 };
const URL_RE = /https?:\/\/[^\s]+/g;

// ---- Drafts ---------------------------------------------------------------------

const dateKey = (d) => d.toISOString().slice(0, 10);
const addDays = (key, n) => dateKey(new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000));
const dayName = (key) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

// X suspends accounts that repeat themselves, so the wording rotates by puzzle number.
const OPENERS = [
  (n) => `Puzzle #${n} is up. Three mystery people today:`,
  (n) => `Who are today's mystery people? Puzzle #${n}:`,
  (n) => `Seven tries to name each mystery person. Puzzle #${n}:`,
  (n) => `New day, three new mystery people. Puzzle #${n}:`,
  (n) => `Which one will you get first? Puzzle #${n}:`,
];
const TIER = { easy: '🟢 Easy', medium: '🟡 Medium', hard: '🔴 Hard' };

const categoriesOn = (data, key) => dailyPuzzle(data, key).map(({ category }) => category);
// Kept in the issue so the post job can tell if a day's categories changed after the draft.
const fingerprint = (data, key) => categoriesOn(data, key).map((c) => `${c.id}:${c.tier}`).join(',');

export function dailyText(data, key) {
  const n = puzzleNumber(key);
  const lines = categoriesOn(data, key).map((c) => `${TIER[c.tier] ?? ''}: ${c.name}`);
  return `${OPENERS[n % OPENERS.length](n)}\n\n${lines.join('\n')}`;
}

const section = (key, where, text, cats = '') => `<!-- post day=${key} to=${where} cats=${cats} -->\n**${where.split('+').map((w) => NAMES[w]).join(' and ')}**\n\`\`\`\n${text}\n\`\`\`\n`;

export function draftIssue(data, start, statsBody = '') {
  const hardest = statsBody.match(/\*\*Ready to post\*\*[^\n]*\n+```\n([\s\S]*?)\n```/)?.[1];
  const out = [
    `## Social posts: ${dayName(start)} to ${dayName(addDays(start, 6))}`, '',
    `**To approve the week, add the label \`${LABEL}\`.** Without it, nothing is posted.`, '',
    'You can edit the text inside the boxes first (press ⋯ → Edit at the top of this issue). To skip a post, empty its box. To stop the rest of the week, remove the label.', '',
  ];
  for (let i = 0; i < 7; i++) {
    const key = addDays(start, i);
    const text = dailyText(data, key);
    const cats = fingerprint(data, key);
    out.push(`### ${dayName(key)}`, '');
    // Posts with a link cost far more on X, so there the link stays in the profile.
    out.push(section(key, 'bluesky', `${text}\n\n${SITE}/?day=${key}`, cats), section(key, 'x', text, cats));
    if (i === 0 && hardest) out.push('Hardest puzzle of last week:', '', section(key, 'bluesky+x', hardest));
  }
  return out.join('\n');
}

// ---- Reading an approved issue --------------------------------------------------

// [{ id, day, to, cats, text }], one entry per network.
export function parseIssue(body) {
  const posts = [];
  const re = /<!-- post day=(\d{4}-\d{2}-\d{2}) to=([a-z+]+) cats=(\S*) -->[^`]*```[^\n]*\n([\s\S]*?)```/g;
  let extra = 0;
  for (const [, day, to, cats, raw] of body.replace(/\r\n/g, '\n').matchAll(re)) {
    const kind = cats ? 'daily' : `extra${++extra}`;
    for (const where of to.split('+')) if (NAMES[where]) posts.push({ id: `${day}/${kind}/${where}`, day, to: where, cats, text: raw.trim() });
  }
  return posts;
}

const segments = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;
// X counts every link as 23 characters and most emoji and non-Latin letters as 2.
const xLength = (s) => {
  const bare = s.replace(URL_RE, '');
  let n = (s.match(URL_RE) ?? []).length * 23;
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(bare)) n += segment.codePointAt(0) <= 0x10ff ? 1 : 2;
  return n;
};
export const lengthOn = (where, text) => (where === 'x' ? xLength(text) : segments(text));

// ---- Bluesky --------------------------------------------------------------------

export function linkFacets(text) {
  const bytes = (s) => Buffer.byteLength(s, 'utf8');
  return [...text.matchAll(URL_RE)].map((m) => ({
    index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index)) + bytes(m[0]) },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }],
  }));
}

async function call(url, options = {}) {
  const res = await fetch(url, options);
  const body = await res.text();
  if (!res.ok) throw new Error(`${url.split('?')[0]}: ${res.status} ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : {};
}

// Bluesky asks automated accounts to label themselves as bots on their profile.
// Adds the label once and leaves the rest of the profile as it is.
async function labelAsBot(api, session, headers) {
  const where = `repo=${session.did}&collection=app.bsky.actor.profile&rkey=self`;
  const { value, cid } = await call(`${api}/com.atproto.repo.getRecord?${where}`, { headers });
  const values = value.labels?.values ?? [];
  if (values.some((l) => l.val === 'bot')) return;
  const record = { ...value, labels: { $type: 'com.atproto.label.defs#selfLabels', values: [...values, { val: 'bot' }] } };
  await call(`${api}/com.atproto.repo.putRecord`, {
    method: 'POST', headers,
    body: JSON.stringify({ repo: session.did, collection: 'app.bsky.actor.profile', rkey: 'self', record, swapRecord: cid }),
  });
}

async function blueskyPost(text, env) {
  const api = 'https://bsky.social/xrpc';
  const json = { 'Content-Type': 'application/json' };
  const session = await call(`${api}/com.atproto.server.createSession`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ identifier: env.BLUESKY_HANDLE.replace(/^@/, ''), password: env.BLUESKY_APP_PASSWORD }),
  });
  const auth = { Authorization: `Bearer ${session.accessJwt}` };
  await labelAsBot(api, session, { ...auth, ...json }).catch((e) => console.log(`Bot label not added: ${e.message}`));
  const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString(), langs: ['en'], facets: linkFacets(text) };
  const link = text.match(URL_RE)?.[0];
  if (link?.startsWith(SITE)) {
    const external = { uri: link, title: 'Daily people puzzle', description: "Guess today's mystery person in seven tries." };
    try { // the preview picture is a nice extra: post without it if it fails
      const day = new URL(link).searchParams.get('day');
      const img = await fetch(`${SITE}/api/og${day ? `?day=${day}` : ''}`);
      if (!img.ok) throw new Error(`picture ${img.status}`);
      const up = await call(`${api}/com.atproto.repo.uploadBlob`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/png' }, body: Buffer.from(await img.arrayBuffer()) });
      external.thumb = up.blob;
    } catch (e) { console.log(`No preview picture: ${e.message}`); }
    record.embed = { $type: 'app.bsky.embed.external', external };
  }
  const made = await call(`${api}/com.atproto.repo.createRecord`, {
    method: 'POST', headers: { ...auth, ...json },
    body: JSON.stringify({ repo: session.did, collection: 'app.bsky.feed.post', record }),
  });
  return `https://bsky.app/profile/${session.did}/post/${made.uri.split('/').pop()}`;
}

// ---- X --------------------------------------------------------------------------

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// OAuth 1.0a signature for a request with a JSON body (the body isn't signed).
export function oauthHeader(method, url, keys, nonce = randomBytes(16).toString('hex'), time = Math.floor(Date.now() / 1000)) {
  const p = {
    oauth_consumer_key: keys.X_API_KEY, oauth_nonce: nonce, oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(time), oauth_token: keys.X_ACCESS_TOKEN, oauth_version: '1.0',
  };
  const params = Object.keys(p).sort().map((k) => `${enc(k)}=${enc(p[k])}`).join('&');
  const base = [method, enc(url), enc(params)].join('&');
  p.oauth_signature = createHmac('sha1', `${enc(keys.X_API_SECRET)}&${enc(keys.X_ACCESS_SECRET)}`).update(base).digest('base64');
  return `OAuth ${Object.keys(p).sort().map((k) => `${enc(k)}="${enc(p[k])}"`).join(', ')}`;
}

async function xPost(text, env) {
  const url = 'https://api.x.com/2/tweets';
  const made = await call(url, {
    method: 'POST',
    headers: { Authorization: oauthHeader('POST', url, env), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  return `https://x.com/i/status/${made.data.id}`;
}

const NETWORKS = {
  bluesky: { needs: ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'], send: blueskyPost },
  x: { needs: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'], send: xPost },
};

// ---- Posting --------------------------------------------------------------------

const MARK = (id, state) => `<!-- social ${state} ${id} -->`;

// `gh(path, options)` calls the GitHub API; `send` and `data` can be swapped in tests.
export async function postToday({ today, data, gh, env, dryRun = false, networks = NETWORKS, log = console.log }) {
  const issues = (await gh(`/issues?state=open&labels=${encodeURIComponent(LABEL)}&per_page=100`))
    .filter((i) => i.user.login === BOT && !i.pull_request && i.title.startsWith('Social posts:'));
  if (!issues.length) { log('No approved week. Nothing to post.'); return 0; }
  let failed = 0;
  const handled = new Set();
  for (const issue of issues) {
    const due = parseIssue(issue.body ?? '').filter((p) => p.day === today && p.text);
    if (!due.length) continue;
    const comments = (await gh(`/issues/${issue.number}/comments?per_page=100`)).filter((c) => c.user.login === BOT).map((c) => c.body).join('\n');
    for (const post of due) {
      const net = networks[post.to];
      if (handled.has(post.id) || comments.includes(MARK(post.id, 'started'))) { log(`${post.id}: already handled`); continue; }
      handled.add(post.id);
      if (!dryRun && net.needs.some((k) => !env[k])) { log(`${post.id}: ${NAMES[post.to]} keys not set up, skipped`); continue; }
      const size = lengthOn(post.to, post.text);
      const problem = /<!--|```/.test(post.text) ? "its box in the issue is broken (each text needs a line of ``` above and below)"
        : post.cats && post.cats !== fingerprint(data, post.day) ? "the day's categories changed after the draft was written"
        : size > LIMIT[post.to] ? `it is ${size} characters and ${NAMES[post.to]} allows ${LIMIT[post.to]}` : null;
      if (problem) { log(`::error::${post.id}: not posted, ${problem}`); failed++; continue; }
      if (dryRun) { log(`${post.id}: would post\n${post.text}\n`); continue; }
      // Note the attempt first: if the run dies half way, a re-run skips the post instead of doubling it.
      const note = await gh(`/issues/${issue.number}/comments`, { method: 'POST', body: { body: `${MARK(post.id, 'started')}\nSending the ${dayName(post.day)} post to ${NAMES[post.to]}…` } });
      const update = (body) => gh(`/issues/comments/${note.id}`, { method: 'PATCH', body: { body: `${MARK(post.id, 'started')}\n${body}` } });
      let link;
      try {
        link = await net.send(post.text, env);
      } catch (e) {
        failed++;
        log(`::error::${post.id}: ${e.message}`);
        await update(`The ${dayName(post.day)} post to ${NAMES[post.to]} may not have gone out: the run's log has the error. To try again today, delete this comment and re-run the job.`);
        continue;
      }
      log(`${post.id}: posted ${link}`);
      await update(`Posted to ${NAMES[post.to]}: ${link}`);
    }
  }
  return failed;
}

// ---- Command line ---------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, flag] = process.argv.slice(2);
  const data = JSON.parse(await readFile(new URL('../public/data/people.json', import.meta.url), 'utf8'));
  const today = process.env.TODAY || dateKey(new Date());
  if (command === 'draft') {
    const stats = process.env.STATS_BODY_FILE ? await readFile(process.env.STATS_BODY_FILE, 'utf8') : '';
    console.log(draftIssue(data, addDays(today, 1), stats));
  } else if (command === 'post') {
    const gh = (path, { method = 'GET', body } = {}) => call(`https://api.github.com/repos/${process.env.REPO}${path}`, {
      method,
      headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'daily-people-puzzle-social/1.0' },
      body: body && JSON.stringify(body),
    });
    process.exitCode = (await postToday({ today, data, gh, env: process.env, dryRun: flag === '--dry-run' })) ? 1 : 0;
  } else {
    console.error('Usage: node scripts/social.mjs draft | post [--dry-run]');
    process.exitCode = 1;
  }
}
