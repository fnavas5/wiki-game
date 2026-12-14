// Vercel serverless function: the picture shown in link previews.
//
//   GET /api/og?day=2026-12-13                      the day's three categories
//   GET /api/og?day=2026-12-13&cat=football         one category
//   GET /api/og?day=2026-12-13&cat=football&friend=3   plus a friend's result
//
// Only values that match a real puzzle are drawn (see _puzzle.js), never the
// answer. Each picture is the same forever for its link, so Vercel's cache
// serves it after the first time and the function rarely runs.

import { ImageResponse } from '@vercel/og';
import { sharedPuzzle, dateText, friendText, MAX_GUESSES, SITE_NAME } from './_puzzle.js';

const C = {
  bg: '#f8f9fa', text: '#202122', muted: '#54595d', border: '#a2a9b1', panel: '#eaecf0',
  green: '#14866d', greenBg: '#d5fdf4', yellow: '#edab00', yellowBg: '#fef6e7', white: '#ffffff',
};
const TIER = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

// A tiny helper so the layout reads like HTML without a JSX build step.
const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter((c) => c !== '' && c != null) } });

function pill(category, big) {
  return h('div', {
    alignItems: 'center', gap: 14, padding: big ? '14px 26px' : '8px 18px', borderRadius: 999,
    border: `2px solid ${C.border}`, background: C.white, fontSize: big ? 38 : 26, color: C.text,
  },
  category.name,
  h('span', { fontSize: big ? 26 : 19, color: C.muted }, `${TIER[category.tier] ?? ''} ×${category.multiplier ?? 1}`));
}

function tiles() {
  const look = [['greenBg', 'green'], ['yellowBg', 'yellow'], ['white', 'border'], ['greenBg', 'green'], ['greenBg', 'green'], ['yellowBg', 'yellow']];
  return h('div', { gap: 12 }, look.map(([bg, line]) => h('div', { width: 48, height: 48, background: C[bg], border: `3px solid ${C[line]}` })));
}

function mysteryCard(category) {
  const rows = ['Born', 'Country', 'Occupation'];
  return h('div', { flexDirection: 'column', width: 300, border: `2px solid ${C.border}`, background: C.white },
    h('div', { justifyContent: 'center', padding: '16px 0', background: C.panel, fontSize: 26, color: C.text }, 'Mystery person'),
    h('div', { justifyContent: 'center', padding: '22px 0 10px' },
      h('div', { width: 170, height: 190, background: C.panel, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
        h('div', { width: 72, height: 72, borderRadius: 999, background: '#c8ccd1', marginBottom: 14 }),
        h('div', { width: 130, height: 70, borderRadius: '65px 65px 0 0', background: '#c8ccd1' }))),
    h('div', { flexDirection: 'column', padding: '8px 18px 16px' },
      rows.map((r) => h('div', { justifyContent: 'space-between', padding: '8px 0', fontSize: 22, color: C.text }, r, h('span', { color: C.muted }, '?')))),
    category ? h('div', { justifyContent: 'center', padding: '10px 0', borderTop: `1px solid ${C.panel}`, fontSize: 20, color: C.muted }, category.name) : '');
}

export function previewImage(p) {
  const headline = p.friend ? friendText(p.friend)
    : p.key === p.today ? 'Who is today\'s mystery person?' : `Who was the mystery person on puzzle #${p.number}?`;
  return h('div', { width: 1200, height: 630, background: C.bg, padding: '56px 72px', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'Geist' },
    h('div', { flexDirection: 'column', width: 720, gap: 26 },
      h('div', { alignItems: 'center', gap: 22 },
        h('div', { width: 76, height: 76, borderRadius: 999, border: `2px solid ${C.border}`, background: C.white, alignItems: 'center', justifyContent: 'center', fontSize: 50, color: C.text }, '?'),
        h('div', { flexDirection: 'column', fontSize: 24, color: C.muted, letterSpacing: 1 },
          h('span', {}, `${SITE_NAME.toUpperCase()} #${p.number}`),
          h('span', {}, dateText(p.key)))),
      h('div', { fontSize: p.friend ? 54 : 58, lineHeight: 1.1, color: C.text }, headline),
      p.category ? h('div', {}, pill(p.category, true))
        : h('div', { flexDirection: 'column', gap: 12 },
          h('span', { fontSize: 24, color: C.muted }, p.key === p.today ? 'Pick one of today\'s categories:' : 'Pick a category:'),
          h('div', { flexWrap: 'wrap', gap: 10 }, p.categories.map((c) => pill(c, false)))),
      h('div', { alignItems: 'center', gap: 24 }, tiles(), h('span', { fontSize: 26, color: C.muted }, `${MAX_GUESSES} tries`))),
    mysteryCard(p.category));
}

export default async function handler(req, res) {
  const p = sharedPuzzle(req.query ?? {});
  const image = new ImageResponse(previewImage(p), { width: 1200, height: 630 });
  const png = Buffer.from(await image.arrayBuffer());
  res.setHeader('Content-Type', 'image/png');
  // A past day's picture never changes. Today's link without a day changes at
  // midnight UTC, so it's kept for an hour at most.
  const fixed = String(req.query?.day ?? '') === p.key;
  res.setHeader('Cache-Control', fixed ? 'public, max-age=86400, s-maxage=31536000, immutable' : 'public, max-age=0, s-maxage=3600');
  res.status(200).send(png);
}
