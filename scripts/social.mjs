// Bluesky posts for @peoplepuzzle.bsky.social, up to three a day:
//
//   morning   today's three categories, with a link
//   midday    the day's extra from extras.mjs (trivia, a quote to finish, on this day,
//             two truths and a lie, two lives). On days without one, one of
//             yesterday's mystery people as a puzzle. The answer in a reply the next day
//   evening   on a holiday or a famous round birthday, a question about it, the
//             answer in a reply the next day (calendar.mjs). On other Mondays, last week's
//             hardest puzzle, if one was really hard. Otherwise three people born
//             in the same year, the year in a reply the next day (same-year.mjs)
//
//   node scripts/social.mjs            queue what's missing, and add the answers
//   node scripts/social.mjs --dry-run  show today's three, without posting
//
// Run once a day by .github/workflows/social-post.yml. Buffer publishes the posts
// at their times (see WHEN), because GitHub starts timed runs hours late. Its free
// plan can't queue several posts with replies, so the answers are added here, by
// the next day's run, straight on Bluesky.
//
// Francisco approved posting without a review on 2026-12-28, so every post is
// checked here first and skipped if a check fails.

import { fileURLToPath } from 'node:url';
import { ImageResponse } from '@vercel/og';
import sharp from 'sharp';
import { previewImage } from '../api/og.js';
import { dailyPuzzle, puzzleNumber } from '../public/daily.js';
import { connect } from './buffer.mjs';
import { drawExtra } from './extra-slides.mjs';
import { article, EXTRAS, extraFor, LETTERS } from './extras.mjs';
import { addDays, canShow } from './slide-words.mjs';
import { calendarSlides, dailySlides, gameData, sameYearSlides } from './slides.mjs';

const SITE = 'https://wiki-game-swart.vercel.app';
const API = 'https://bsky.social/xrpc';
const COLLECTION = 'app.bsky.feed.post';
const MAX_PICTURE = 950000; // bytes, a little under what Bluesky allows
const LIMIT = 300; // characters Bluesky allows
const HARD = 60; // "only X% solved it" needs fewer than this share of winners
// Eastern time. Midday must be after noon UTC, when yesterday is over everywhere on Earth.
const WHEN = { morning: [9, 30], midday: [13, 0], evening: [17, 30] };
const DAYS_AHEAD = 2; // with today that's 9 posts, and Buffer's free plan holds 10
const ANSWER_DAYS = 4; // how far back to look for questions without an answer
const MINUTE = 60000;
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

// The day's extra, the same one Instagram has that day. The article's name can
// give the answer away, so the source comes with the answer.
const LATER = 'Answer and Wikipedia source here tomorrow.';
export const extraQuestion = (x) => ({
  question: () => `${x.q}\n\nReply with your guess.`,
  quote: () => `Finish the quote: ${LETTERS[0]}) ${x.options[0]}, ${LETTERS[1]}) ${x.options[1]} or ${LETTERS[2]}) ${x.options[2]}?\n\nReply with A, B or C.`,
  date: () => `On this day in ${x.year}: ${x.q}\n\nReply with your guess.`,
  lie: () => `Two truths and a lie about ${x.name}. Which one is the lie?\n\nReply with 1, 2 or 3.`,
  met: () => `${x.people[0].name} and ${x.people[1].name}: were they ever alive at the same time?\n\nReply yes or no.`,
}[x.kind]() + ` ${LATER}`);
export function extraAnswer(x) {
  const answer = {
    question: () => x.a, date: () => x.a, met: () => x.a,
    quote: () => `${LETTERS[x.right]}) ${x.options[x.right]}`,
    lie: () => `Number ${x.lie + 1} is the lie`,
  }[x.kind]();
  return `${/[.!?]$/.test(answer) ? answer : `${answer}.`}\n\nSource: Wikipedia, CC BY-SA 4.0\n${x.from.map(article).join('\n')}\n\nToday's mystery people: ${SITE}`;
}
async function extra(x) {
  const { slides } = await drawExtra({ ...x, footer: 'Answer here tomorrow' });
  const images = await Promise.all(slides.map(async ({ jpeg, alt }) => {
    let small = jpeg; // full-page portraits can be over Bluesky's limit
    for (let quality = 85; small.length > MAX_PICTURE && quality > 40; quality -= 10) small = await sharp(jpeg).jpeg({ quality }).toBuffer();
    return { jpeg: small, alt };
  }));
  return [{ text: extraQuestion(x), image: images[0] }, { text: extraAnswer(x), image: images[1] }];
}

// `asked` is the question that went out, when this is for its answer. It settles
// which post it was: an extra can drop out later, if someone in it joins the game.
export async function midday(key, now, asked) {
  const data = gameData();
  const planned = EXTRAS[key] && { ...EXTRAS[key], key, number: puzzleNumber(key), today: dailyPuzzle(data, key) };
  if (planned && (asked ? extraQuestion(planned) === asked : extraFor(data, key))) return extra(planned);
  const { slides, post, problem } = await dailySlides(key, { now });
  if (problem) return { problem };
  const ask = post.cover === 'board'
    ? turn(['Three guesses in. Who was yesterday\'s mystery person?', 'Could you get yesterday\'s mystery person from this board?', 'Yesterday\'s puzzle, three guesses in. What would you type next?'], key)
    : turn(['Who was yesterday\'s mystery person? Here are the clues.', 'Could you name yesterday\'s mystery person from these clues?', 'Yesterday\'s mystery person, name blacked out. Who is it?'], key);
  return [
    { text: `${ask}\n\nCategory: ${post.from}. Answer here tomorrow.`, image: slides[0] },
    { text: `It was ${post.person.name}.\n\nToday's three are waiting: ${SITE}`, image: slides[1] },
  ];
}

export async function evening(key) {
  const { slides, post, problem } = await sameYearSlides(key);
  if (problem) return { problem };
  const [a, b, c] = post.people.map((p) => p.name);
  const ask = turn([`${a}, ${b} and ${c} were all born in the same year. Which one?`, `Which year gave us ${a}, ${b} and ${c}?`, `${a}, ${b}, ${c}: one birth year. What's your guess?`], key);
  return [
    { text: `${ask}\n\nAnswer here tomorrow.`, image: slides[0] },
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
    answer = post.living ? `It's ${post.person.name}. Happy birthday!` : `It was ${post.person.name}, born in ${post.person.born}.`;
  } else {
    const [a, b, c] = post.people.map((p) => p.name);
    ask = post.kind === 'first' ? `${post.title}! Who was born first: ${a}, ${b} or ${c}?`
      : `${post.title.match(/^\P{L}*/u)[0]}Who was born on ${post.name}: ${a}, ${b} or ${c}?`;
    answer = `It was ${post.right.name}, born ${post.kind === 'first' ? 'in' : 'on'} ${post.value(post.right)}.`;
  }
  return [
    { text: `${ask}\n\nAnswer here tomorrow.`, image: slides[0] },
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
    if (image && (!image.alt || image.jpeg.length > MAX_PICTURE)) return 'a picture is too big or has no description';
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
// instead of the clock, the same post always gets the same id and can't go up twice.
export function recordId(key, slot, part) {
  const minutes = SLOTS.indexOf(slot) * 10 + part;
  let n = (BigInt(Date.parse(`${key}T12:00:00Z`) + minutes * 60000) * 1000n) << 10n;
  let id = '';
  for (let i = 0; i < 13; i++) { id = '234567abcdefghijklmnopqrstuvwxyz'[Number(n & 31n)] + id; n >>= 5n; }
  return id;
}

async function call(path, { token, body, type = 'application/json' } = {}) {
  const res = await fetch(`${API}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { 'Content-Type': type }) },
    body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const upload = async (token, bytes, type) => (await call('com.atproto.repo.uploadBlob', { token, body: bytes, type })).blob;

async function signIn(env) {
  const { did, accessJwt: token } = await call('com.atproto.server.createSession', {
    body: { identifier: env.BLUESKY_HANDLE.trim().replace(/^@/, ''), password: env.BLUESKY_APP_PASSWORD.trim() },
  });
  const { records } = await call(`com.atproto.repo.listRecords?repo=${did}&collection=${COLLECTION}&limit=100`, { token });
  const find = (rkey) => records.find((r) => r.uri.endsWith(`/${rkey}`));
  async function reply(root, { text, image }, rkey) {
    const parent = { uri: root.uri, cid: root.cid };
    const embed = { $type: 'app.bsky.embed.images', images: [{ image: await upload(token, image.jpeg, 'image/jpeg'), alt: image.alt, aspectRatio: { width: 1080, height: 1350 } }] };
    const record = { $type: COLLECTION, text, createdAt: new Date().toISOString(), langs: ['en'], facets: linkFacets(text), embed, reply: { root: parent, parent } };
    await call('com.atproto.repo.createRecord', { token, body: { repo: did, collection: COLLECTION, rkey, record } });
  }
  return { profile: `https://bsky.app/profile/${did}`, find, reply };
}

// ---- The daily run ----------------------------------------------------------------------

// When a day's post goes out, in summer and winter time.
export function dueAt(key, slot) {
  const [hour, minute] = WHEN[slot];
  const guess = Date.parse(`${key}T00:00:00Z`) + ((hour + 5) * 60 + minute) * MINUTE;
  const there = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(guess));
  return guess - (there - hour) * 60 * MINUTE;
}
// From its time until the next post's: anything Buffer has in between is this post.
const nextDue = (key, slot) => (slot === 'evening' ? dueAt(addDays(key, 1), 'morning') : dueAt(key, SLOTS[SLOTS.indexOf(slot) + 1]));

// The site's own link picture. Drawn here because the site shows today's puzzle
// when asked for a day that hasn't come yet.
export async function cardPicture(day, today) {
  const categories = dailyPuzzle(gameData(), day).map((x) => x.category);
  const image = new ImageResponse(previewImage({ key: day, today, number: puzzleNumber(day), categories }), { width: 1200, height: 630 });
  return Buffer.from(await image.arrayBuffer());
}

async function queue(buffer, key, slot, { text, image, card }, due) {
  const name = `${key}-${slot}`;
  if (image) return buffer.schedule({ text, due, assets: [{ image: { id: await buffer.upload(`${name}.jpg`, image.jpeg), metadata: { altText: image.alt } } }] });
  const linkAttachment = { url: card, title: 'Daily people puzzle', description: 'Guess the mystery person in seven tries.' };
  linkAttachment.thumbnail = { id: await buffer.upload(`${name}.png`, await cardPicture(new URL(card).searchParams.get('day'), key)) };
  return buffer.schedule({ text, due, metadata: { bluesky: { linkAttachment } } });
}

// Returns a line about each post, and any problems. One bad post doesn't stop the
// others. Never says what a coming post is about: logs are public.
export async function daily(env, now = Date.now(), wait) {
  const bluesky = await signIn(env);
  const buffer = await connect(env.BUFFER_API_KEY, 'bluesky', bluesky.profile, wait);
  const data = gameData();
  const today = new Date(now).toISOString().slice(0, 10);
  const done = [], problems = [];
  const each = async (from, to, slots, job) => {
    for (let n = from; n <= to; n++) for (const slot of slots) {
      const key = addDays(today, n), name = `${key} ${slot}`;
      const due = dueAt(key, slot), end = nextDue(key, slot);
      const mine = buffer.posts.filter((p) => p.status !== 'draft' && Date.parse(p.dueAt) >= due && Date.parse(p.dueAt) < end);
      const inBuffer = mine.find((p) => p.status !== 'error') ?? mine[0];
      try {
        const line = await job({ key, slot, due, end, inBuffer });
        if (line) done.push(`${name}: ${line}`);
      } catch (e) { problems.push(`${name}: ${e.message}`); }
    }
  };

  await each(-ANSWER_DAYS, 0, SLOTS, async ({ key, slot, due, inBuffer }) => {
    if (!inBuffer || due > now) return null;
    if (inBuffer.status === 'error') {
      if (due < now - 36 * 60 * MINUTE) return null; // said so yesterday
      throw new Error('Bluesky refused the post');
    }
    if (due > now - 12 * 60 * MINUTE) return null; // people still have time to guess
    const rkey = recordId(key, slot, 1);
    if (bluesky.find(rkey)) return null;
    const question = bluesky.find(inBuffer.externalLink?.split('/').pop() || '-');
    if (!question) throw new Error('can\'t find the question on Bluesky, so its answer isn\'t up');
    if (question.value.embed?.$type !== 'app.bsky.embed.images') return null; // a link to a puzzle has no answer
    const { posts, problem } = await build(slot, key, due, env, question.value.text);
    if (problem) throw new Error(`answer held back, ${problem}`);
    if (posts[0].text !== question.value.text) throw new Error('the game\'s data changed since the question, so its answer isn\'t up');
    const leak = postProblem(data, today, [posts[1]]);
    if (leak) throw new Error(`answer held back, ${leak}`);
    await bluesky.reply(question, posts[1], rkey);
    return 'answer added';
  });

  await each(0, DAYS_AHEAD, SLOTS, async ({ key, slot, due, end, inBuffer }) => {
    if (inBuffer || bluesky.find(recordId(key, slot, 0))) return 'already posted or queued'; // the second: posted by the old job
    // A little late is fine. Hours late is not worth it: the next post is coming.
    const at = Math.max(due, now + 5 * MINUTE);
    if (at >= Math.min(end - 60 * MINUTE, due + 4 * 60 * MINUTE)) return null;
    // Monday's may be last week's hardest puzzle, which is known only on Monday.
    if (slot === 'evening' && key > today && isMonday(key)) return 'waits for the weekly stats';
    const { posts, problem } = await build(slot, key, at, env);
    if (problem) throw new Error(`held back, ${problem}`);
    await queue(buffer, key, slot, posts[0], at);
    return `queued for ${new Date(at).toISOString()}`;
  });
  return { done, problems };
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

const isMonday = (key) => new Date(`${key}T00:00:00Z`).getUTCDay() === 1;

// A day's post as it should read at that moment: the question, then its answer if it has one.
export async function build(slot, key, at, env = {}, asked) {
  const data = gameData();
  let posts;
  if (slot === 'morning') posts = morning(data, key);
  else if (slot === 'midday') posts = await midday(key, at, asked);
  else {
    posts = await calendar(key);
    if (!posts && isMonday(key)) posts = hardest(await statsIssue(env).catch((e) => console.log(e.message)), key, at);
    posts ??= await evening(key);
  }
  return { posts, problem: posts.problem ?? postProblem(data, key, posts) };
}

async function main() {
  const { env } = process;
  if (process.argv.includes('--dry-run')) {
    const key = new Date().toISOString().slice(0, 10);
    for (const slot of SLOTS) {
      const { posts, problem } = await build(slot, key, dueAt(key, slot), env);
      console.log(`---- ${slot} ----`);
      if (problem) console.log(`Held back: ${problem}`);
      else for (const p of posts) console.log(`${p.text}\n${p.image ? `[picture: ${p.image.alt}]\n` : ''}`);
    }
    if (!env.BLUESKY_HANDLE || !env.BLUESKY_APP_PASSWORD || !env.BUFFER_API_KEY) return console.log('Keys not set, so Bluesky and Buffer were not checked.');
    const { posts } = await connect(env.BUFFER_API_KEY, 'bluesky', (await signIn(env)).profile);
    return console.log(`Bluesky and Buffer: the keys work and the account is connected. ${posts.filter((p) => p.status === 'scheduled').length} posts are queued.`);
  }
  if (!env.BLUESKY_HANDLE || !env.BLUESKY_APP_PASSWORD || !env.BUFFER_API_KEY) return console.log('::notice::Bluesky or Buffer keys not set; skipping.');
  const { done, problems } = await daily(env);
  for (const line of done) console.log(line);
  if (problems.length) throw new Error(problems.join('; '));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.log(`::error::Bluesky: ${e.message}`); process.exitCode = 1; });
}
