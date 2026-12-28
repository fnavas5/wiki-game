// Social posts for Bluesky. Nothing is posted without Francisco's approval.
//
//   node scripts/social.mjs draft          print the review issue for the coming week
//   node scripts/social.mjs post           post what's approved for today
//   node scripts/social.mjs post --dry-run same, but only print what would go out
//   node scripts/social.mjs now            post today's puzzle right away, without a weekly
//                                          issue (only ever started by hand)
//
// How it fits together (.github/workflows/social-*.yml):
//   1. Every Monday the draft job opens an issue with the next seven days' posts.
//   2. Francisco edits any text he likes and adds the label "approved to post".
//   3. Once a day the post job reads that issue and sends that day's posts.
//      No label, no post.
// Each sent post is noted in a comment on the issue, so a re-run never sends it twice.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dailyPuzzle, puzzleNumber } from '../public/daily.js';

const SITE = 'https://wiki-game-swart.vercel.app';
const LABEL = 'approved to post';
const BOT = 'github-actions[bot]';
const LIMIT = 300; // characters Bluesky allows
const URL_RE = /https?:\/\/[^\s]+/g;

// ---- Drafts ---------------------------------------------------------------------

const dateKey = (d) => d.toISOString().slice(0, 10);
const addDays = (key, n) => dateKey(new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000));
const dayName = (key) => new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

// The wording rotates by puzzle number so the account doesn't repeat itself.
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

const dailyPost = (data, key) => `${dailyText(data, key)}\n\n${SITE}/?day=${key}`;

const section = (key, text, cats = '') => `<!-- post day=${key} cats=${cats} -->\n\`\`\`\n${text}\n\`\`\`\n`;

export function draftIssue(data, start, statsBody = '') {
  const hardest = statsBody.match(/\*\*Ready to post\*\*[^\n]*\n+```\n([\s\S]*?)\n```/)?.[1];
  const out = [
    `## Social posts: ${dayName(start)} to ${dayName(addDays(start, 6))}`, '',
    `**To approve the week, add the label \`${LABEL}\`.** Without it, nothing is posted.`, '',
    'You can edit the text inside the boxes first (press ⋯ → Edit at the top of this issue). To skip a post, empty its box. To stop the rest of the week, remove the label.', '',
  ];
  for (let i = 0; i < 7; i++) {
    const key = addDays(start, i);
    out.push(`### ${dayName(key)}`, '');
    out.push(section(key, dailyPost(data, key), fingerprint(data, key)));
    if (i === 0 && hardest) out.push('Hardest puzzle of last week:', '', section(key, hardest));
  }
  return out.join('\n');
}

// ---- Reading an approved issue --------------------------------------------------

// [{ id, day, cats, text }]
export function parseIssue(body) {
  const re = /<!-- post day=(\d{4}-\d{2}-\d{2}) cats=(\S*) -->[^`]*```[^\n]*\n([\s\S]*?)```/g;
  let extra = 0;
  return [...body.replace(/\r\n/g, '\n').matchAll(re)].map(([, day, cats, raw]) => (
    { id: `${day}/${cats ? 'daily' : `extra${++extra}`}`, day, cats, text: raw.trim() }));
}

export const textLength = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;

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
    body: JSON.stringify({ identifier: env.BLUESKY_HANDLE.trim().replace(/^@/, ''), password: env.BLUESKY_APP_PASSWORD.trim() }),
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

const KEYS = ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'];

// ---- Posting --------------------------------------------------------------------

const MARK = (id, state) => `<!-- social ${state} ${id} -->`;

// `gh(path, options)` calls the GitHub API; `send` and `data` can be swapped in tests.
export async function postToday({ today, data, gh, env, dryRun = false, send = blueskyPost, log = console.log }) {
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
      if (handled.has(post.id) || comments.includes(MARK(post.id, 'started'))) { log(`${post.id}: already handled`); continue; }
      handled.add(post.id);
      if (!dryRun && KEYS.some((k) => !env[k])) { log(`${post.id}: Bluesky keys not set up, skipped`); continue; }
      const size = textLength(post.text);
      const problem = /<!--|```/.test(post.text) ? "its box in the issue is broken (each text needs a line of ``` above and below)"
        : post.cats && post.cats !== fingerprint(data, post.day) ? "the day's categories changed after the draft was written"
        : size > LIMIT ? `it is ${size} characters and Bluesky allows ${LIMIT}` : null;
      if (problem) { log(`::error::${post.id}: not posted, ${problem}`); failed++; continue; }
      if (dryRun) { log(`${post.id}: would post\n${post.text}\n`); continue; }
      // Note the attempt first: if the run dies half way, a re-run skips the post instead of doubling it.
      const note = await gh(`/issues/${issue.number}/comments`, { method: 'POST', body: { body: `${MARK(post.id, 'started')}\nSending the ${dayName(post.day)} post to Bluesky…` } });
      const update = (body) => gh(`/issues/comments/${note.id}`, { method: 'PATCH', body: { body: `${MARK(post.id, 'started')}\n${body}` } });
      let link;
      try {
        link = await send(post.text, env);
      } catch (e) {
        failed++;
        log(`::error::${post.id}: ${e.message}`);
        await update(`The ${dayName(post.day)} post to Bluesky may not have gone out: the run's log has the error. To try again today, delete this comment and re-run the job.`);
        continue;
      }
      log(`${post.id}: posted ${link}`);
      await update(`Posted to Bluesky: ${link}`);
    }
  }
  return failed;
}

// Today's puzzle, once: does nothing if the account already posted today's link.
export async function postNow({ today, data, env, send = blueskyPost, log = console.log }) {
  const missing = KEYS.filter((k) => !env[k]);
  if (missing.length) { log(`::error::Not posted: the secret ${missing.join(' and ')} is missing`); return 1; }
  const actor = env.BLUESKY_HANDLE.trim().replace(/^@/, '');
  const { feed } = await call(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?limit=30&actor=${encodeURIComponent(actor)}`);
  if (feed.some((f) => f.post.record.text?.includes(`?day=${today}`))) { log("Today's puzzle is already posted."); return 0; }
  log(`Posted: ${await send(dailyPost(data, today), env)}`);
  return 0;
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
  } else if (command === 'now') {
    process.exitCode = await postNow({ today, data, env: process.env });
  } else {
    console.error('Usage: node scripts/social.mjs draft | post [--dry-run] | now');
    process.exitCode = 1;
  }
}
