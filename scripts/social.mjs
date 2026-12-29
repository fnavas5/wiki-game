// Bluesky posts for @peoplepuzzle.bsky.social, up to three a day:
//
//   morning   today's three categories, with a link
//   midday    one of yesterday's mystery people as a puzzle, the answer in a reply
//   evening   on a holiday or a famous round birthday, a question about it, the
//             answer in a reply (calendar.mjs). On other Mondays, last week's
//             hardest puzzle, if one was really hard. Otherwise three people born
//             in the same year, the year in a reply (same-year.mjs)
//
//   node scripts/social.mjs auto                               the next post that is due
//   node scripts/social.mjs morning|midday|evening [--dry-run]  this one
//
// Run by .github/workflows/social-post.yml. Francisco approved posting without a
// review on 2026-12-28, so every post is checked here first and skipped if a
// check fails. Each post has a fixed id for its day and time, so a second run
// can't post it twice.

import { fileURLToPath } from 'node:url';
import { dailyPuzzle, puzzleNumber } from '../public/daily.js';
import { addDays, canShow } from './slide-words.mjs';
import { calendarSlides, dailySlides, gameData, sameYearSlides } from './slides.mjs';

const SITE = 'https://wiki-game-swart.vercel.app';
const API = 'https://bsky.social/xrpc';
const LIMIT = 300; // characters Bluesky allows
const HARD = 60; // "only X% solved it" needs fewer than this share of winners
// When each post may go out, in hours UTC counted from the start of its day
// (28.5 is 4:30 the next morning, still the evening in America).
const DUE = { morning: [14, 24], midday: [18, 24], evening: [22.5, 28.5] };
const URL_RE = /https?:\/\/[^\s]+/g;
const SLOTS = ['morning', 'midday', 'evening'];

// ---- The posts: [{ text, image?, card? }, reply?] or { problem } ----------------------

// The wording rotates by puzzle number so the account doesn't repeat itself.
const turn = (list, key) => list[puzzleNumber(key) % list.length];
const OPENERS = [
  (n) => `Puzzle #${n} is up. Three mystery people today:`,
  (n) => `Who are today's mystery people? Puzzle #${n}:`,
  (n) => `Seven tries to name each mystery person. Puzzle #${n}:`,
  (n) => `New day, three new mystery people. Puzzle #${n}:`,
  (n) => `Which one will you get first? Puzzle #${n}:`,
];
const TIER = { easy: '🟢 Easy', medium: '🟡 Medium', hard: '🔴 Hard' };

export function morning(data, key) {
  const lines = dailyPuzzle(data, key).map(({ category: c }) => `${TIER[c.tier] ?? ''}: ${c.name}`);
  const link = `${SITE}/?day=${key}`;
  return [{ text: `${turn(OPENERS, key)(puzzleNumber(key))}\n\n${lines.join('\n')}\n\n${link}`, card: link }];
}

export async function midday(key, now) {
  const { slides, post, problem } = await dailySlides(key, { now });
  if (problem) return { problem };
  const ask = post.cover === 'board'
    ? turn(['Three guesses in. Who was yesterday\'s mystery person?', 'Could you get yesterday\'s mystery person from this board?', 'Yesterday\'s puzzle, three guesses in. What would you type next?'], key)
    : turn(['Who was yesterday\'s mystery person? Here are the clues.', 'Could you name yesterday\'s mystery person from these clues?', 'Yesterday\'s mystery person, name blacked out. Who is it?'], key);
  return [
    { text: `${ask}\n\nCategory: ${post.from}. Answer in the replies.`, image: slides[0] },
    { text: `It was ${post.person.name}.\n\nToday's three are waiting: ${SITE}`, image: slides[1] },
  ];
}

export async function evening(key) {
  const { slides, post, problem } = await sameYearSlides(key);
  if (problem) return { problem };
  const [a, b, c] = post.people.map((p) => p.name);
  const ask = turn([`${a}, ${b} and ${c} were all born in the same year. Which one?`, `Which year gave us ${a}, ${b} and ${c}?`, `${a}, ${b}, ${c}: one birth year. What's your guess?`], key);
  return [
    { text: `${ask}\n\nAnswer in the replies.`, image: slides[0] },
    { text: `It was ${post.year}.\n\nGuess today's mystery people: ${SITE}`, image: slides[1] },
  ];
}

// A question for a special date, or null on ordinary days.
export async function calendar(key) {
  const made = await calendarSlides(key);
  if (!made) return null;
  const { post, slides } = made;
  let ask, answer;
  if (post.kind === 'birthday') {
    ask = `${post.living ? `Someone famous turns ${post.years} today.` : `Born ${post.years} years ago today.`} ${post.about}${post.clue && ` ${post.clue}`} Who is it?`;
    answer = post.living ? `Happy birthday, ${post.person.name}!` : `It was ${post.person.name}, born in ${post.person.born}.`;
  } else {
    const [a, b, c] = post.people.map((p) => p.name);
    ask = post.kind === 'first' ? `${post.title}! Who was born first: ${a}, ${b} or ${c}?`
      : `${post.title.match(/^\P{L}*/u)[0]}Who was born on ${post.name}: ${a}, ${b} or ${c}?`;
    answer = `It was ${post.right.name}, born ${post.kind === 'first' ? 'in' : 'on'} ${post.value(post.right)}.`;
  }
  return [
    { text: `${ask}\n\nAnswer in the replies.`, image: slides[0] },
    { text: `${answer}\n\nGuess today's mystery people: ${SITE}`, image: slides[1] },
  ];
}

// The line in the weekly stats issue, only if it is recent, about a finished puzzle and really hard.
export function hardest(issue, key, now) {
  if (!issue || now - Date.parse(issue.created_at) > 3 * 86400000) return null;
  const line = issue.body?.match(/only (\d+)% of players solved .+?'s "([^"\n]+)" mystery person\. Can you\? 🧩 \S+\?day=(\d{4}-\d{2}-\d{2})/);
  if (!line) return null;
  const [, share, category, day] = line;
  if (Number(share) >= HARD || day < addDays(key, -9) || !canShow(addDays(day, 1), now)) return null;
  const link = `${SITE}/?day=${day}`;
  return [{ text: `Last week's hardest puzzle: only ${share}% of players solved "${category}". Can you?\n\n${link}`, card: link }];
}

// The last look before anything goes out: null, or why it must not.
export function postProblem(data, key, posts) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const playable = dailyPuzzle(data, key).map((x) => data.byId.get(x.answer)?.name).filter(Boolean);
  for (const { text, image } of posts) {
    const size = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].length;
    if (size > LIMIT) return `a text is ${size} characters and Bluesky allows ${LIMIT}`;
    if (/undefined|null|NaN/.test(text)) return 'a text has a gap in it';
    if (playable.some((name) => new RegExp(`(^|\\P{L})${escape(name)}($|\\P{L})`, 'iu').test(`${text} ${image?.alt ?? ''}`))) return 'it names one of today\'s answers';
    if (image && (!image.alt || image.jpeg.length > 950000)) return 'a picture is too big or has no description';
  }
  return null;
}

// ---- Bluesky --------------------------------------------------------------------------

export function linkFacets(text) {
  const bytes = (s) => Buffer.byteLength(s, 'utf8');
  return [...text.matchAll(URL_RE)].map((m) => ({
    index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index)) + bytes(m[0]) },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }],
  }));
}

// Bluesky's record ids are a time in microseconds. Built from the day and slot
// instead of the clock, the same post always gets the same id.
export function recordId(key, slot, part) {
  const minutes = SLOTS.indexOf(slot) * 10 + part;
  let n = (BigInt(Date.parse(`${key}T12:00:00Z`) + minutes * 60000) * 1000n) << 10n;
  let id = '';
  for (let i = 0; i < 13; i++) { id = '234567abcdefghijklmnopqrstuvwxyz'[Number(n & 31n)] + id; n >>= 5n; }
  return id;
}

async function call(path, { token, body, type = 'application/json', missing = false, api = API } = {}) {
  const res = await fetch(`${api}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { 'Content-Type': type }) },
    body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  const text = await res.text();
  if (missing && res.status === 400 && /RecordNotFound|Could not locate record/.test(text)) return null;
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const upload = async (token, bytes, type) => (await call('com.atproto.repo.uploadBlob', { token, body: bytes, type })).blob;

async function embedFor({ image, card }, token) {
  if (image) return { $type: 'app.bsky.embed.images', images: [{ image: await upload(token, image.jpeg, 'image/jpeg'), alt: image.alt, aspectRatio: { width: 1080, height: 1350 } }] };
  const external = { uri: card, title: 'Daily people puzzle', description: 'Guess the mystery person in seven tries.' };
  try { // the preview picture is a nice extra: post without it if it fails
    const res = await fetch(`${SITE}/api/og${new URL(card).search}`);
    if (!res.ok) throw new Error(`picture ${res.status}`);
    external.thumb = await upload(token, Buffer.from(await res.arrayBuffer()), 'image/png');
  } catch (e) { console.log(`No preview picture: ${e.message}`); }
  return { $type: 'app.bsky.embed.external', external };
}

export async function send(posts, key, slot, env) {
  const { did, accessJwt: token } = await call('com.atproto.server.createSession', {
    body: { identifier: env.BLUESKY_HANDLE.trim().replace(/^@/, ''), password: env.BLUESKY_APP_PASSWORD.trim() },
  });
  const collection = 'app.bsky.feed.post';
  // Posts made before the fixed ids existed.
  const recent = await call(`com.atproto.repo.listRecords?repo=${did}&collection=${collection}&limit=20`, { token });
  let root;
  for (const [part, post] of posts.entries()) {
    const rkey = recordId(key, slot, part);
    const there = await call(`com.atproto.repo.getRecord?repo=${did}&collection=${collection}&rkey=${rkey}`, { token, missing: true })
      ?? (part === 0 ? recent.records.find((r) => r.value.text === post.text) : null);
    if (there) { console.log(`Already posted: ${post.text.split('\n')[0]}`); root ??= { uri: there.uri, cid: there.cid }; continue; }
    const record = {
      $type: collection, text: post.text, createdAt: new Date().toISOString(), langs: ['en'], facets: linkFacets(post.text), embed: await embedFor(post, token),
      ...(root && { reply: { root, parent: root } }),
    };
    const made = await call('com.atproto.repo.createRecord', { token, body: { repo: did, collection, rkey, record } });
    root ??= { uri: made.uri, cid: made.cid };
    console.log(`Posted: https://bsky.app/profile/${did}/post/${rkey}`);
  }
}

// GitHub starts timed runs hours late and skips many, so the job tries often and
// asks here what is due: the first post of the day that isn't up yet, or null.
// One at a time, so a late start doesn't send three posts at once.
export async function nextDue(now, isUp) {
  for (const slot of SLOTS) {
    const key = dayOf(slot, now);
    const hours = (now - Date.parse(`${key}T00:00:00Z`)) / 3600000;
    const [from, to] = DUE[slot];
    if (hours >= from && hours < to && !await isUp(key, slot)) return slot;
  }
  return null;
}

// Is this post up, with its reply if it has one? A post with a picture always has one.
export async function isPosted(key, slot, env) {
  const api = 'https://public.api.bsky.app/xrpc'; // can be read without signing in
  const { did } = await call(`com.atproto.identity.resolveHandle?handle=${env.BLUESKY_HANDLE.trim().replace(/^@/, '')}`, { api });
  const get = (part) => call(`com.atproto.repo.getRecord?repo=${did}&collection=app.bsky.feed.post&rkey=${recordId(key, slot, part)}`, { api, missing: true });
  const post = await get(0);
  return Boolean(post && (post.value.embed?.$type !== 'app.bsky.embed.images' || await get(1)));
}

// ---- Command line -----------------------------------------------------------------------

async function statsIssue(env) {
  if (!env.REPO) return null;
  const res = await fetch(`https://api.github.com/repos/${env.REPO}/issues?state=all&creator=github-actions[bot]&per_page=20`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'daily-people-puzzle-social/1.0' },
  });
  if (!res.ok) throw new Error(`GitHub issues: ${res.status}`);
  return (await res.json()).find((i) => i.title.startsWith('Weekly stats:'));
}

// GitHub can start a job hours late: an evening post still belongs to the day it was planned for.
const dayOf = (slot, now) => new Date(now - (slot === 'evening' ? 6 * 3600000 : 0)).toISOString().slice(0, 10);

export async function build(slot, now, env = {}) {
  const data = gameData();
  const key = dayOf(slot, now);
  let posts;
  if (slot === 'morning') posts = morning(data, key);
  else if (slot === 'midday') posts = await midday(key, now);
  else {
    posts = await calendar(key);
    if (!posts && new Date(`${key}T00:00:00Z`).getUTCDay() === 1) posts = hardest(await statsIssue(env).catch((e) => console.log(e.message)), key, now);
    posts ??= await evening(key);
  }
  const problem = posts.problem ?? postProblem(data, key, posts);
  return { key, posts, problem };
}

async function run(slot, dryRun) {
  const { key, posts, problem } = await build(slot, Date.now(), process.env);
  if (problem) console.log(`::warning::Skipped the ${slot} post for ${key}: ${problem}`);
  else if (dryRun) for (const p of posts) console.log(`${p.text}\n${p.image ? `[picture: ${p.image.alt}]\n` : ''}`);
  else await send(posts, key, slot, process.env);
  return !problem;
}

async function main() {
  const [slot, flag] = process.argv.slice(2);
  if (slot !== 'auto' && !SLOTS.includes(slot)) throw new Error('Usage: node scripts/social.mjs auto|morning|midday|evening [--dry-run]');
  const dryRun = flag === '--dry-run';
  if (!dryRun && (!process.env.BLUESKY_HANDLE || !process.env.BLUESKY_APP_PASSWORD)) return console.log('::notice::Bluesky keys not set; skipping.');
  if (slot !== 'auto') return run(slot, dryRun);
  const skipped = new Set(); // a post held back by a check doesn't hold up the next one
  for (;;) {
    const due = await nextDue(Date.now(), (key, s) => skipped.has(s) || isPosted(key, s, process.env));
    if (!due) return console.log('Nothing more is due right now.');
    if (await run(due, dryRun)) return;
    skipped.add(due);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
