// Draws the posts in extras.mjs: same colours and letters as the puzzle posts,
// with a layout of its own for each kind. Two slides, the question and the answer.

import { credit, dateOf, extraAlts, extraCaption, extraFor, filled } from './extras.mjs';
import { C, col, dailyPost, dailySlides, fit, gameData, h, H, img, label, portrait, serif, slide, toJpeg, W } from './slides.mjs';

const SWIPE = 'Swipe for the answer →';
// Bluesky can't swipe, so it sets its own footer for the question.
const next = (x, words = SWIPE) => x.footer ?? words;
const MORE = 'New puzzles every day';
const green = { background: C.green, color: '#fff' };
const yellow = { background: C.yellow };
const body = (text, style = {}) => h({ fontSize: 44, lineHeight: 1.35, ...style }, text);
// Pushes what follows down to the footer.
const gap = () => h({ flexGrow: 1 });
const source = (x) => [gap(), h({ fontSize: 27, lineHeight: 1.35, marginBottom: 36 }, credit(x).replace('CC BY-SA 4.0', 'CC\u00a0BY\u2011SA\u00a04.0'))];
// Big letters for short text, smaller for long.
const size = (text, steps) => steps.find(([n]) => text.length <= n)?.[1] ?? steps.at(-1)[1];

// A portrait across the whole slide, with the question on a card over it.
function questionSlide(x, picture) {
  const q = serif(size(x.q, [[50, 96], [75, 84], [200, 74]]), { lineHeight: 1.12 }, x.q);
  if (!picture) return slide(yellow, next(x), serif(560, { lineHeight: 0.8, marginTop: 10, marginLeft: -14 }, '?'), h({ marginTop: 90 }, q));
  return h({ width: W, height: H, position: 'relative', fontFamily: 'Inter', fontWeight: 500, fontSize: 32, color: C.ink },
    img(picture, W, H, { position: 'absolute', top: 0, left: 0 }),
    h({ ...col, position: 'absolute', left: 0, bottom: 0, width: 996, background: C.yellow, padding: '56px 84px 60px' },
      q, h({ marginTop: 40 }, next(x))));
}
const answerSlide = (x) => slide(green, MORE, body(x.q),
  serif(size(x.a, [[9, 210], [15, 172], [40, 150]]), { marginTop: 64, lineHeight: 1 }, x.a),
  body(x.more, { marginTop: 64 }), ...source(x));

// The quote fills the slide, with a yellow gap where the word was.
function quoteParts(x, blank) {
  return x.quote.split(' ').map((w) => (w.includes('___')
    ? h({ alignItems: 'baseline' }, blank, w.replace('___', ''))
    : h({}, w)));
}
function quoteSlide(x) {
  const big = size(x.quote, [[70, 104], [100, 84], [200, 70]]);
  return slide({ background: C.ink, color: '#fff' }, next(x), label('Finish the quote'),
    serif(big, { flexWrap: 'wrap', columnGap: big * 0.24, marginTop: 44, lineHeight: 1.18 }, quoteParts(x, h({ width: big * 2.6, height: big * 0.78, background: C.yellow }))),
    gap(),
    h({ ...col, marginBottom: 56 }, x.options.map((o, i) => h({ alignItems: 'center', borderTop: '2px solid #ffffff55', padding: '22px 0' },
      h({ width: 100, fontSize: 56, fontWeight: 600, color: C.yellow }, 'ABC'[i]), serif(80, { letterSpacing: 0 }, o)))));
}
function quoteAnswerSlide(x, picture) {
  const big = size(x.quote, [[70, 92], [100, 74], [200, 60]]);
  const word = h({ background: C.yellow, color: C.ink, padding: '0 14px', whiteSpace: 'nowrap' }, x.options[x.right]);
  return slide({ background: C.ink, color: '#fff' }, MORE,
    ...(picture ? [img(picture, 300, 360, { marginBottom: 48 })] : []),
    serif(big, { flexWrap: 'wrap', columnGap: big * 0.24, lineHeight: 1.22 }, quoteParts(x, word)),
    h({ fontSize: 38, fontWeight: 600, marginTop: 40 }, x.by), body(x.more, { fontSize: 38, marginTop: 14 }), ...source(x));
}

// A tear-off calendar page.
function dateSlide(x) {
  return slide(green, next(x),
    h({ ...col, width: 912, background: '#fff', color: C.ink, alignItems: 'center' },
      h({ width: 912, background: C.yellow, padding: '18px 0', justifyContent: 'center', fontSize: 50, fontWeight: 600 }, dateOf(x.key, { month: 'long' })),
      serif(400, { lineHeight: 1, letterSpacing: -16, marginTop: -4 }, dateOf(x.key, { day: 'numeric' })),
      h({ fontSize: 50, fontWeight: 600, marginBottom: 34, marginTop: 4 }, String(x.year))),
    serif(size(x.q, [[60, 78], [85, 70], [200, 62]]), { marginTop: 52, lineHeight: 1.15 }, x.q));
}
function dateAnswerSlide(x, picture) {
  const a = serif(size(x.a, [[9, 190], [20, 140], [60, 104]]), { lineHeight: 1.02, marginTop: 20 }, x.a);
  const when = label(`${dateOf(x.key, { month: 'long', day: 'numeric' })}, ${x.year}`);
  if (picture) return slide({ ...yellow, padding: '0 84px 72px' }, MORE, img(picture, W, 560, { marginLeft: -84, marginBottom: 44 }), when, a, body(x.more, { fontSize: 38, marginTop: 26 }), ...source(x));
  return slide(yellow, MORE, when, h({ marginTop: 30 }, a), body(x.more, { marginTop: 56 }), ...source(x));
}

// Three numbered statements beside each other's numbers, then the lie marked.
function lieSlide(x, picture) {
  return slide({}, next(x, 'Which one? Swipe →'),
    h({ alignItems: 'center', gap: 40 }, ...(picture ? [img(picture, 250, 300)] : []),
      h({ ...col, width: picture ? 620 : 912 }, serif(fit(x.name.split(' ').reduce((a, b) => (b.length > a.length ? b : a)), 104, picture ? 600 : 912), { lineHeight: 1.02 }, x.name),
        h({ fontSize: 38, fontWeight: 600, marginTop: 20 }, 'Two truths and a lie'))),
    h({ ...col, gap: 20, marginTop: 48 }, x.says.map((s, i) => h({ alignItems: 'stretch', minHeight: 220, background: '#fff' },
      serif(130, { width: 150, background: C.green, color: '#fff', alignItems: 'center', justifyContent: 'center' }, String(i + 1)),
      serif(54, { width: 762, padding: '20px 34px', alignItems: 'center', lineHeight: 1.18, letterSpacing: 0 }, s)))));
}
function lieAnswerSlide(x) {
  return slide({}, MORE, serif(98, { lineHeight: 1, whiteSpace: 'nowrap' }, `Number ${x.lie + 1} is the lie.`),
    h({ ...col, gap: 20, marginTop: 48 }, x.says.map((s, i) => {
      const lie = i === x.lie;
      return h({ alignItems: 'stretch', minHeight: lie ? 320 : 160, background: lie ? C.yellow : '#fff' },
        h({ ...col, width: 762 + 150, padding: '24px 34px', justifyContent: 'center' },
          h({ fontSize: 30, fontWeight: 600 }, lie ? 'Lie' : 'True'),
          serif(lie ? 46 : 42, { lineHeight: 1.2, letterSpacing: 0, marginTop: 6, ...(lie ? { textDecoration: 'line-through' } : {}) }, s),
          ...(lie ? [serif(54, { lineHeight: 1.18, letterSpacing: 0, marginTop: 16 }, x.truth)] : [])));
    })), ...source(x));
}

// Two people side by side, then their lives on one timeline.
function metSlide(x, pictures) {
  const half = (p, picture, background, color) => h({ ...col, width: W / 2, height: 810, background, color },
    picture ? img(picture, W / 2, 660) : h({ height: 660, width: W / 2, alignItems: 'center', justifyContent: 'center' }, serif(400, {}, p.name.split(' ').at(-1)[0])),
    h({ height: 150, alignItems: 'center', padding: '0 36px' }, serif(fit(p.name, 72, 468), { whiteSpace: 'nowrap' }, p.name)));
  return slide({ padding: '0 84px 72px' }, next(x, 'Yes or no? Swipe →'),
    h({ marginLeft: -84, width: W }, half(x.people[0], pictures[0], C.green, '#fff'), half(x.people[1], pictures[1], C.yellow, C.ink)),
    serif(96, { marginTop: 56, lineHeight: 1.08 }, 'Were they ever alive at the same time?'));
}
function metAnswerSlide(x) {
  const [a, b] = x.people;
  const from = Math.min(a.born, b.born), to = Math.max(a.died, b.died);
  const at = (y) => Math.round(((y - from) / (to - from)) * 912);
  const start = Math.max(a.born, b.born), end = Math.min(a.died, b.died);
  const bar = (p, background, top) => [
    h({ position: 'absolute', top, ...(p.born === from ? { left: 0 } : { right: 0 }), alignItems: 'baseline', gap: 18 },
      serif(56, { letterSpacing: 0, whiteSpace: 'nowrap' }, p.name), h({ fontSize: 30, whiteSpace: 'nowrap' }, `${p.about ?? p.born} to ${p.died}`)),
    h({ position: 'absolute', top: top + 78, left: at(p.born), width: Math.max(at(p.died) - at(p.born), 8), height: 76, background }),
  ];
  return slide({ background: '#fff' }, MORE, serif(size(x.a, [[18, 130], [60, 116]]), { lineHeight: 1.02 }, x.a),
    h({ position: 'relative', width: 912, height: 400, marginTop: 76 },
      // the years they shared
      ...(x.yes ? [h({ position: 'absolute', top: 78, left: at(start), width: Math.max(at(end) - at(start), 6), height: 286, background: '#eaecf0' })] : []),
      ...bar(a, C.green, 0), ...bar(b, C.yellow, 210)),
    body(x.more, { marginTop: 40 }), ...source(x));
}

// The pictures to fetch for a post, each [person, width, height].
const someone = (data, p) => (p.image ? { died: 0, image: { page: `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.image)}` } } : data.byId.get(p.id ?? p));
const wanted = (x, data) => {
  if (x.kind === 'met') return x.people.map((p) => [someone(data, p), W / 2, 660]);
  if (!x.person) return [];
  return [[someone(data, x.person), ...{ question: [W, H], quote: [300, 360], date: [W, 560], lie: [250, 300] }[x.kind]]];
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function drawExtra(x, { data = gameData(), wait = sleep } = {}) {
  const pictures = [];
  for (const [person, width, height] of wanted(x, data)) {
    let got = person ? await portrait(person, width, height) : { picture: null };
    for (let i = 0; i < 2 && got.failed; i++) { await wait(30000); got = await portrait(person, width, height); }
    pictures.push(got.picture);
  }
  const [first, second] = {
    question: () => [questionSlide(x, pictures[0]), answerSlide(x)],
    quote: () => [quoteSlide(x), quoteAnswerSlide(x, pictures[0])],
    date: () => [dateSlide(x), dateAnswerSlide(x, pictures[0])],
    lie: () => [lieSlide(x, pictures[0]), lieAnswerSlide(x)],
    met: () => [metSlide(x, pictures), metAnswerSlide(x)],
  }[x.kind]();
  const alts = extraAlts(x);
  return { slides: [{ jpeg: await toJpeg(first), alt: alts[0] }, { jpeg: await toJpeg(second), alt: alts[1] }], caption: extraCaption(x), post: x };
}

// The day's Instagram post, whichever kind it is: what dailyPost and dailySlides
// in slides.mjs give for the puzzle post.
export function instagramPostFor(key, now) {
  const extra = extraFor(gameData(), key);
  return extra ? { post: extra } : dailyPost(key, now);
}
export function instagramSlides(key, options = {}) {
  const extra = extraFor(gameData(), key);
  return extra ? drawExtra(extra, options) : dailySlides(key, options);
}
