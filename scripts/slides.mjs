// Draws the slides of the daily picture post (see slide-words.mjs for the words).
//
//   import { dailySlides } from './slides.mjs';
//   const post = await dailySlides('2026-12-29');
//   // { slides: [{ jpeg, alt }, ...3], caption, source, post } or { problem: 'why not' }
//
// Slides 1 and 2 are yesterday's mystery person (puzzle, then reveal) and slide 3
// is today's categories. `source` is the portrait's page on Wikimedia Commons,
// or null when slide 2 has no portrait. Bluesky can use any of the slides.

import { readFileSync } from 'node:fs';
import { ImageResponse } from '@vercel/og';
import sharp from 'sharp';
import { addDays, altTexts, captionFor, instagramPost, isDay, postProblem, prepare, SLIDES } from './slide-words.mjs';
import { calendarPost } from './calendar.mjs';
import { day, sameYear } from './same-year.mjs';

export const W = 1080, H = 1350;
const AGENT = 'daily-people-puzzle/1.0 (https://wiki-game-swart.vercel.app)';
const file = (path) => readFileSync(new URL(path, import.meta.url));
const FONTS = [
  { name: 'Serif', data: file('./fonts/LibertinusSerif-Regular.ttf'), weight: 400, style: 'normal' },
  { name: 'Inter', data: file('./fonts/Inter-Medium.otf'), weight: 500, style: 'normal' },
  { name: 'Inter', data: file('./fonts/Inter-SemiBold.otf'), weight: 600, style: 'normal' },
];
const MARK = `data:image/png;base64,${file('./fonts/mark.png').toString('base64')}`;
let cached;
export const gameData = () => (cached ??= prepare(JSON.parse(file('../public/data/people.json'))));

// ---- Portraits: only ones marked public domain, only of people who have died -------
const FREE = /^(public domain|cc0|pd\b)/i;
// { picture, source } when there is one to use, { picture: null } when there isn't,
// { picture: null, failed: true } when Wikimedia didn't answer.
export async function portrait(person, width = W, height = 800) {
  if (person.died == null || !person.image?.page) return { picture: null };
  const wiki = async (url) => {
    for (let i = 0; ; i++) {
      const res = await fetch(url, { headers: { 'User-Agent': AGENT } });
      if (res.ok) return res;
      const wait = Number(res.headers.get('retry-after')) || 2;
      if (i === 3 || wait > 12) throw new Error(`Wikimedia answered ${res.status}`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  };
  try {
    const title = decodeURIComponent(person.image.page.split('/wiki/')[1]);
    const q = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '1280', titles: title });
    const { query } = await (await wiki(`https://commons.wikimedia.org/w/api.php?${q}`)).json();
    const info = Object.values(query.pages)[0].imageinfo?.[0];
    if (!info || !FREE.test(info.extmetadata?.LicenseShortName?.value ?? '') || info.extmetadata?.Restrictions?.value) return { picture: null };
    const bytes = Buffer.from(await (await wiki(info.thumburl ?? info.url)).arrayBuffer());
    const size = await sharp(bytes).metadata();
    if (size.width < 400) return { picture: null }; // would look blurry
    const small = await sharp(bytes).rotate().flatten({ background: '#fff' }).toColourspace('srgb')
      .resize(width, height, { fit: 'cover', position: size.height > size.width ? 'top' : 'centre' }).jpeg({ quality: 90 }).toBuffer();
    return { picture: `data:image/jpeg;base64,${small.toString('base64')}`, source: person.image.page };
  } catch (e) {
    console.error(`Portrait: ${e.message}`);
    return { picture: null, failed: true };
  }
}

// ---- Drawing -----------------------------------------------------------------------
export const C = { ink: '#101418', paper: '#f8f9fa', green: '#0c5f4d', yellow: '#edab00' };
const TILE = { match: ['#d5fdf4', '#14866d'], close: ['#fdeec5', '#edab00'], miss: ['#eaecf0', '#eaecf0'] };
export const h = (style, ...children) => ({ type: 'div', props: { style: { display: 'flex', ...style }, children: children.flat() } });
export const img = (src, width, height, style = {}) => ({ type: 'img', props: { src, width, height, style } });
export const col = { flexDirection: 'column' };
export const serif = (size, style, ...c) => h({ fontFamily: 'Serif', fontWeight: 400, fontSize: size, lineHeight: 1.1, letterSpacing: -size * 0.015, ...style }, ...c);
// The biggest size at which the text still fits the width (serif letters are about half as wide as tall).
export const fit = (text, max, width = 912) => Math.min(max, Math.floor(width / (text.length * 0.49)));

export function slide(style, right, ...children) {
  return h({ ...col, width: W, height: H, padding: '72px 84px', background: C.paper, color: C.ink, fontFamily: 'Inter', fontWeight: 500, fontSize: 32, ...style },
    ...children,
    h({ marginTop: 'auto', justifyContent: 'space-between', alignItems: 'center' },
      h({ alignItems: 'center', gap: 18 }, img(MARK, 68, 68, { borderRadius: 34 }), 'Daily people puzzle'), right));
}
export const label = (text) => h({ fontSize: 36, fontWeight: 600 }, text);

function boardSlide(p) {
  const widths = [230, 392, 274];
  const tile = (t, i) => h({ ...col, width: widths[i % 3], height: 96, padding: '10px 6px 0 17px', background: TILE[t.state][0], borderLeft: `9px solid ${TILE[t.state][1]}` },
    h({ fontSize: 23, color: '#40464c', lineHeight: 1.15 }, t.label),
    h({ fontSize: t.text.length > (i % 3 === 1 ? 20 : 12) ? 29 : 34, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap' }, t.text));
  const key = (state, text) => h({ alignItems: 'center', gap: 12 }, h({ width: 34, height: 34, background: TILE[state][0], borderLeft: `9px solid ${TILE[state][1]}` }), text);
  return slide({ background: '#fff', paddingTop: 60 }, 'Who is it? →',
    label(`Yesterday: ${p.from}`), serif(92, { marginTop: 4 }, 'Three guesses in.'),
    ...p.board.map((g) => h({ ...col, marginTop: 22 },
      h({ fontSize: 36, fontWeight: 600, marginBottom: 8 }, g.name),
      h({ flexWrap: 'wrap', gap: 8, width: 912 }, g.tiles.map(tile)))),
    h({ gap: 28, fontSize: 27, marginTop: 24, alignItems: 'center' }, key('match', 'match'), key('close', 'close'), '→ later  ← earlier  ↑ more  ↓ fewer'));
}

function cluesSlide(p) {
  const words = p.person.name.split(' ').slice(0, 3).map((w) => Math.max(w.length, 3));
  const unit = Math.min(50, (912 - 24 * (words.length - 1)) / words.reduce((a, b) => a + b, 0));
  return slide({}, 'Who is it? →',
    label(`Yesterday: ${p.from}`),
    h({ gap: 24, marginTop: 44 }, words.map((n) => h({ width: Math.round(n * unit), height: 104, background: C.ink }))),
    ...p.clues.slice(0, 3).map(([name, value], i) => h({ ...col, marginTop: i ? 40 : 56 },
      h({ fontSize: 34, color: '#40464c' }, name),
      serif(value.length > 40 ? 64 : 84, { marginTop: 6 }, value))));
}

function revealSlide(p, picture) {
  const { name } = p.person;
  const about = `${p.about} ${p.life}`;
  const style = { background: C.green, color: '#fff' };
  if (picture) {
    return slide({ ...style, padding: '0 84px 72px' }, 'Today\'s puzzle →',
      img(picture, W, 800, { marginLeft: -84 }),
      serif(fit(name, 150), { marginTop: 32, whiteSpace: 'nowrap' }, name),
      serif(about.length > 90 ? 44 : 52, { marginTop: 16, lineHeight: 1.2, letterSpacing: 0 }, about));
  }
  const longest = name.split(' ').reduce((a, b) => (b.length > a.length ? b : a), '');
  return slide(style, 'Today\'s puzzle →',
    label('It was'),
    serif(Math.min(fit(longest, 220), name.split(' ').length > 3 ? 150 : 220), { marginTop: 24, lineHeight: 0.98 }, name),
    serif(68, { marginTop: 52, lineHeight: 1.2, letterSpacing: 0 }, about));
}

function todaySlide(p) {
  const date = new Date(`${p.key}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return slide({ background: C.yellow }, 'Seven tries. Link in bio',
    label(`Puzzle #${p.number}, ${date}`),
    serif(128, { ...col, marginTop: 20, lineHeight: 1 }, h({}, 'Your turn.'), h({}, 'Pick one.')),
    h({ ...col, gap: 18, marginTop: 56 }, p.today.map((t) => h({ height: 214, background: '#fff', alignItems: 'center' },
      serif(120, { width: 150, height: 214, background: C.ink, color: '#fff', alignItems: 'center', justifyContent: 'center', marginRight: 38 }, '?'),
      h({ ...col }, serif(fit(t.name, 66, 690), { whiteSpace: 'nowrap' }, t.name), h({ fontSize: 34, marginTop: 8 }, `${t.tier}. Born in the ${t.born}.`))))));
}

// "Same year", for Bluesky: the names, then the year (see same-year.mjs).
function namesSlide(p) {
  return slide({ background: C.green, color: '#fff' }, 'Answer here tomorrow',
    ...p.people.map(({ name }, i) => serif(fit(name, 124), { marginTop: i ? 34 : 0, whiteSpace: 'nowrap' }, name)),
    h({ fontSize: 50, lineHeight: 1.3, marginTop: 72 }, 'All born in the same year.'),
    h({ fontSize: 50, lineHeight: 1.3 }, 'Which year?'));
}
function yearSlide(p) {
  return slide({ background: C.green, color: '#fff' }, 'New puzzles every day',
    serif(440, { lineHeight: 0.9, letterSpacing: -20, marginLeft: -14 }, String(p.year)),
    h({ ...col, marginTop: 80 }, p.people.map(({ name, date }) => h({ alignItems: 'center', borderTop: '2px solid #ffffff55', padding: '24px 0' },
      h({ width: 300, fontSize: 38 }, date), serif(fit(name, 68, 612), { whiteSpace: 'nowrap', letterSpacing: 0 }, name)))));
}

export const toJpeg = async (tree) => {
  const png = Buffer.from(await new ImageResponse(tree, { width: W, height: H, fonts: FONTS }).arrayBuffer());
  return sharp(png).flatten().jpeg({ quality: 92 }).toBuffer();
};

// { slides: [{ jpeg, alt }, x2], post } or { problem }
export async function sameYearSlides(key) {
  const post = isDay(key) && sameYear(gameData(), key);
  if (!post) return { problem: 'no three suitable people share a birth year' };
  const names = post.people.map((p) => p.name);
  return {
    post,
    slides: [
      { jpeg: await toJpeg(namesSlide(post)), alt: `${names[0]}, ${names[1]} and ${names[2]} were all born in the same year. Which year?` },
      { jpeg: await toJpeg(yearSlide(post)), alt: `${post.year}. ${post.people.map((p) => `${p.name}, ${p.date}`).join('. ')}.` },
    ],
  };
}

// Special dates, for Bluesky (see calendar.mjs): a holiday question about three
// people, or a round birthday.
function holidaySlide(p) {
  return slide({ background: C.green, color: '#fff' }, 'Answer here tomorrow', label(p.name),
    ...p.people.map(({ name }, i) => serif(fit(name, 124), { marginTop: i ? 34 : 44, whiteSpace: 'nowrap' }, name)),
    ...p.question.map((line, i) => h({ fontSize: 50, lineHeight: 1.3, marginTop: i ? 0 : 72 }, line)));
}
function holidayAnswerSlide(p) {
  const rows = [p.right, ...p.people.filter((x) => x !== p.right).sort((a, b) => a.born - b.born)];
  const longest = p.right.name.split(' ').reduce((a, b) => (b.length > a.length ? b : a), '');
  return slide({ background: C.green, color: '#fff' }, 'New puzzles every day', label(p.name),
    serif(Math.min(fit(longest, 200), p.right.name.split(' ').length > 2 ? 140 : 200), { marginTop: 24, lineHeight: 1 }, p.right.name),
    h({ ...col, marginTop: 80 }, rows.map((x) => h({ alignItems: 'center', borderTop: '2px solid #ffffff55', padding: '24px 0' },
      h({ width: 300, fontSize: 38 }, p.value(x)), serif(fit(x.name, 68, 612), { whiteSpace: 'nowrap', letterSpacing: 0 }, x.name)))));
}
function birthdaySlide(p) {
  return slide({ background: C.yellow }, 'Answer here tomorrow', label(p.living ? 'Turning' : 'Born'),
    serif(440, { lineHeight: 0.9, letterSpacing: -20, marginLeft: -14, marginTop: 24 }, String(p.years)),
    serif(92, { marginTop: 36 }, p.living ? 'today.' : 'years ago today.'),
    h({ fontSize: 50, lineHeight: 1.3, marginTop: 72 }, p.about), ...(p.clue ? [h({ fontSize: 50, lineHeight: 1.3, marginTop: 24 }, p.clue)] : []), h({ fontSize: 50, lineHeight: 1.3, marginTop: 24 }, 'Who is it?'));
}

// { slides: [{ jpeg, alt }, x2], post } or null on ordinary days
export async function calendarSlides(key) {
  const post = isDay(key) && calendarPost(gameData(), key);
  if (!post) return null;
  if (post.kind === 'birthday') {
    const life = `Born ${day(post.person.bday)}, ${post.person.born}.`;
    const { picture } = await portrait(post.person);
    return { post, slides: [
      { jpeg: await toJpeg(birthdaySlide(post)), alt: `${post.living ? `Turning ${post.years} today` : `Born ${post.years} years ago today`}. ${post.about} ${post.clue} Who is it?`.replace('  ', ' ') },
      { jpeg: await toJpeg(revealSlide({ ...post, life }, picture)), alt: `The answer: ${post.person.name}. ${post.about} ${life}` },
    ] };
  }
  return { post, slides: [
    { jpeg: await toJpeg(holidaySlide(post)), alt: `${post.name}. ${post.people.map((p) => p.name).join(', ')}. ${post.question.join(' ')}` },
    { jpeg: await toJpeg(holidayAnswerSlide(post)), alt: `The answer: ${post.right.name}. ${post.people.map((p) => `${p.name}, ${post.value(p)}`).join('. ')}.` },
  ] };
}

// { jpeg, failed, source } for one slide
export async function draw(post, n) {
  const { picture, source, failed } = n === 2 ? await portrait(post.person) : {};
  const tree = n === 1 ? (post.cover === 'board' ? boardSlide(post) : cluesSlide(post)) : n === 2 ? revealSlide(post, picture) : todaySlide(post);
  return { jpeg: await toJpeg(tree), failed, source };
}

// The post for a day, or why there can't be one.
export function dailyPost(key, now = Date.now()) {
  const data = gameData();
  if (!isDay(key) || !data.schedule?.[key] || !data.schedule[addDays(key, -1)]) return { problem: 'that day isn\'t in the schedule' };
  const post = instagramPost(data, key);
  if (!post) return { problem: 'nobody from yesterday is suitable to show' };
  const problem = postProblem(data, post, now);
  return problem ? { problem } : { post };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function dailySlides(key, { now = Date.now(), wait = sleep } = {}) {
  const { post, problem } = dailyPost(key, now);
  if (problem) return { problem };
  const alts = altTexts(post);
  const drawn = [];
  for (let n = 1; n <= SLIDES; n++) {
    let slide = await draw(post, n);
    // Wikimedia was too busy to give the portrait: try twice more, then use the name only.
    for (let i = 0; i < 2 && slide.failed; i++) { await wait(30000); slide = await draw(post, n); }
    drawn.push(slide);
  }
  return { slides: drawn.map(({ jpeg }, i) => ({ jpeg, alt: alts[i] })), caption: captionFor(post), source: drawn[1].source ?? null, post };
}
