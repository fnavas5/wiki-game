// Vercel serverless function: plain pages for search engines and for sharing.
//
//   /puzzles                  every past puzzle, newest first
//   /puzzle/2026-12-12        that day's three categories and their answers
//   /category/movies          a category: what it is and its past answers
//   /sitemap.xml              every page above, for search engines
//   /robots.txt               points search engines at the sitemap
//
// vercel.json sends those addresses here. Pages are built from
// public/data/people.json each time they're asked for (Vercel's CDN keeps a
// copy for an hour), so there's nothing to generate or commit: a new day's page
// appears on its own once that day is over.
//
// Never shows today's or a future answer. A day counts as over only once it has
// ended everywhere on Earth (the last time zone is UTC-12), which is noon UTC
// the next day. Until then its page answers "not found".

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dailyPuzzle, puzzleNumber, EPOCH } from '../public/daily.js';
import { modernCountries } from '../public/countries.js';

const DAY = 86400000;
const REVEAL_AFTER = DAY + 12 * 3600000; // the day's start (UTC) + 36 hours
const SITE_NAME = 'Daily people puzzle';
const CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

// ---- Data -------------------------------------------------------------------------
let cached = null; // { data, at }
async function loadData(origin) {
  if (cached && Date.now() - cached.at < 10 * 60000) return cached.data;
  let text = null;
  for (const file of [join(process.cwd(), 'public/data/people.json'), new URL('../public/data/people.json', import.meta.url)]) {
    try { text = await readFile(file, 'utf8'); break; } catch { /* try the next one */ }
  }
  // Fallback: the same file from the live site.
  if (text == null) text = await (await fetch(`${origin}/data/people.json`)).text();
  const data = JSON.parse(text);
  // Show people by their English Wikipedia title, like the game does.
  for (const p of data.people) {
    const title = (p.wiki ?? '').replace(/\s*\([^)]*\)$/, '');
    if (title) p.name = title;
  }
  data.byId = new Map(data.people.map((p) => [p.id, p]));
  cached = { data, at: Date.now() };
  return data;
}

// ---- Dates ------------------------------------------------------------------------
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (key) => Date.parse(`${key}T00:00:00Z`);
const isRevealed = (key, now) => now >= dayStart(key) + REVEAL_AFTER;
const FIRST_DAY = dateKey(EPOCH);
function longDate(key) {
  return new Date(dayStart(key)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
function shortDate(key) {
  return new Date(dayStart(key)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
}
// Past days whose answers can be shown, newest first.
function revealedDays(now) {
  const days = [];
  for (let t = EPOCH; isRevealed(dateKey(t), now); t += DAY) days.unshift(dateKey(t));
  return days;
}

// ---- HTML helpers -----------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formatYear = (y) => (y < 0 ? `${-y} BC` : String(y));
const wikiUrl = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
const TIERS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

function page({ origin, path, title, description, body, status = 200 }) {
  const url = `${origin}${path}`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
  <link rel="stylesheet" href="/style.css">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(origin)}/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <style>
    .info-page { max-width: 44rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; line-height: 1.6; }
    .info-page h1 { font-family: var(--font-family-serif); font-weight: normal; border-bottom: 1px solid var(--border-color-subtle); margin-bottom: 0.5rem; }
    .info-page h2 { font-size: 1.15rem; margin: 1.75rem 0 0.5rem; }
    .info-page .lede { color: var(--color-subtle); margin-top: 0; }
    .info-page .play { display: inline-block; margin: 0.75rem 0; padding: 0.5rem 1rem; background: var(--color-progressive); color: #fff; border-radius: var(--border-radius-base); font-weight: bold; }
    .info-page .play:hover { background: var(--color-progressive--hover); text-decoration: none; }
    .answer { border: 1px solid var(--border-color-subtle); border-radius: var(--border-radius-base); padding: 0.75rem 1rem; margin: 0.75rem 0; background: var(--background-color-neutral-subtle); }
    .answer h2 { margin: 0 0 0.25rem; }
    .answer summary { cursor: pointer; color: var(--color-progressive); }
    .answer dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.15rem 1rem; margin: 0.5rem 0; }
    .answer dt { color: var(--color-subtle); }
    .answer dd { margin: 0; }
    .meta { color: var(--color-subtle); font-size: 0.9rem; }
    .day-list { padding-left: 1.2rem; }
    .day-list li { margin: 0.3rem 0; }
    .pager { display: flex; justify-content: space-between; gap: 1rem; margin-top: 2rem; }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="site-header__inner">
      <a class="wordmark" href="/">
        <span class="wordmark__mark" aria-hidden="true">?</span>
        <span class="wordmark__text">
          <span class="wordmark__title">${SITE_NAME}</span>
          <span class="wordmark__tagline">Guess the person in seven tries</span>
        </span>
      </a>
    </div>
  </header>
  <main class="info-page">
${body}
  </main>
  <footer class="site-footer">
    <ul class="footer-links">
      <li><a href="/">Play today's puzzle</a></li>
      <li><a href="/puzzles">Past puzzles and answers</a></li>
      <li><a href="/privacy">Privacy</a></li>
      <li>Contact: <a href="mailto:puzzlepeople9@gmail.com">puzzlepeople9@gmail.com</a></li>
    </ul>
    <p>Built with data from <a href="https://www.wikidata.org/">Wikidata</a> (CC0) and Wikipedia page views.</p>
    <p>This is an independent game and is not affiliated with or endorsed by the Wikimedia Foundation.</p>
  </footer>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': status === 200 ? CACHE : 'public, max-age=60, s-maxage=600',
    },
  });
}

function notFound(origin, path, message) {
  return page({
    origin, path, status: 404,
    title: `Not found · ${SITE_NAME}`,
    description: message,
    body: `    <h1>Not found</h1>
    <p>${esc(message)}</p>
    <p><a class="play" href="/">Play today's puzzle</a></p>
    <p><a href="/puzzles">See all past puzzles</a></p>`,
  });
}

// ---- Pages ------------------------------------------------------------------------
function answerBlock(data, { category, answer }) {
  const p = data.byId.get(answer);
  if (!p) return '';
  const rows = [
    ['Born', p.born != null ? formatYear(p.born) : null],
    ['Died', p.died != null ? formatYear(p.died) : 'Living'],
    ['Country', modernCountries(p).country],
    ['Known as', (p.known ?? p.occupations ?? []).slice(0, 3).join(', ')],
  ].filter(([, v]) => v);
  return `    <section class="answer">
      <h2><a href="/category/${esc(category.id)}">${esc(category.name)}</a></h2>
      <p class="meta">${esc(TIERS[category.tier] ?? '')}${category.multiplier ? ` · points ×${category.multiplier}` : ''}</p>
      <details>
        <summary>Show the answer</summary>
        <p><b>${esc(p.name)}</b>${p.description ? `: ${esc(p.description)}` : ''}</p>
        <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${p.wiki ? `<p><a href="${esc(wikiUrl(p.wiki))}" rel="noopener">Read about ${esc(p.name)} on Wikipedia</a></p>` : ''}
      </details>
    </section>`;
}

function puzzlePage(data, origin, key, now) {
  const path = `/puzzle/${key}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(dayStart(key)) || key < FIRST_DAY) {
    return notFound(origin, path, 'There is no puzzle for that date.');
  }
  if (!isRevealed(key, now)) {
    return notFound(origin, path, 'That puzzle is still being played somewhere in the world, so its answers aren\'t shown yet. Check back after the day is over everywhere.');
  }
  const n = puzzleNumber(key);
  const puzzle = dailyPuzzle(data, key);
  const names = puzzle.map((x) => x.category.name).join(', ');
  const prev = key > FIRST_DAY ? dateKey(dayStart(key) - DAY) : null;
  const next = dateKey(dayStart(key) + DAY);
  return page({
    origin, path,
    title: `Who was the mystery person on ${shortDate(key)}? Puzzle #${n} answers · ${SITE_NAME}`,
    description: `Answers to daily people puzzle #${n} (${shortDate(key)}): ${names}. See who the mystery people were, or play the puzzle first.`,
    body: `    <p><a href="/puzzles">← All past puzzles</a></p>
    <h1>Who was the mystery person on ${esc(shortDate(key))}?</h1>
    <p class="lede">Puzzle #${n} · ${esc(longDate(key))}</p>
    <p>Each day has three categories with one mystery person each. Players pick a category and guess the person in seven tries, using clues like birth year, country and job. The answers stay hidden below until you open them.</p>
    <p><a class="play" href="/?day=${esc(key)}">Play puzzle #${n} first</a></p>
${puzzle.map((x) => answerBlock(data, x)).join('\n')}
    <p><a href="/">Play today's puzzle →</a></p>
    <nav class="pager" aria-label="Other days">
      <span>${prev ? `<a href="/puzzle/${prev}">← Puzzle #${n - 1}</a>` : ''}</span>
      <span>${isRevealed(next, now) ? `<a href="/puzzle/${next}">Puzzle #${n + 1} →</a>` : ''}</span>
    </nav>`,
  });
}

function puzzlesPage(data, origin, now) {
  const days = revealedDays(now);
  const cats = data.categories.filter((c) => !c.retired);
  return page({
    origin, path: '/puzzles',
    title: `Past puzzles and answers · ${SITE_NAME}`,
    description: `Every past daily people puzzle, with the mystery people revealed. ${days.length} puzzles so far.`,
    body: `    <h1>Past puzzles and answers</h1>
    <p class="lede">Every day has three categories, each with its own mystery person. Open a day to see who they were, or play it in the game's past-puzzles list.</p>
    <p><a class="play" href="/">Play today's puzzle</a></p>
    <h2>Past days</h2>
    ${days.length ? `<ul class="day-list">${days.map((k) => `<li><a href="/puzzle/${k}">Puzzle #${puzzleNumber(k)}: ${esc(shortDate(k))}</a> <span class="meta">· ${esc(dailyPuzzle(data, k).map((x) => x.category.name).join(', '))}</span></li>`).join('')}</ul>` : '<p>No past puzzles yet. Come back tomorrow.</p>'}
    <h2>Categories</h2>
    <ul class="day-list">${cats.map((c) => `<li><a href="/category/${esc(c.id)}">${esc(c.name)}</a> <span class="meta">· ${esc(TIERS[c.tier] ?? '')}</span></li>`).join('')}</ul>`,
  });
}

function categoryPage(data, origin, id, now) {
  const path = `/category/${id}`;
  const c = data.categories.find((x) => x.id === id);
  if (!c) return notFound(origin, path, 'There is no category with that name.');
  const past = revealedDays(now).flatMap((k) => dailyPuzzle(data, k).filter((x) => x.category.id === id).map((x) => ({ key: k, person: data.byId.get(x.answer) })))
    .filter((x) => x.person);
  const jobs = (c.mainOccupations ?? []).slice(0, 8).join(', ');
  return page({
    origin, path,
    title: `${c.name}: guess the famous person · ${SITE_NAME}`,
    description: `${c.name} is a ${TIERS[c.tier]?.toLowerCase() ?? ''} category in the daily people puzzle: guess the mystery person in seven tries.${past.length ? ` ${past.length} past ${past.length === 1 ? 'answer' : 'answers'}.` : ''}`,
    body: `    <p><a href="/puzzles">← All past puzzles</a></p>
    <h1>${esc(c.name)}</h1>
    <p class="lede">${esc(TIERS[c.tier] ?? '')} category${c.multiplier ? `, points ×${c.multiplier}` : ''}. ${c.people?.length ? `About ${c.people.length.toLocaleString('en-US')} well-known people.` : ''}${jobs ? ` Jobs that count: ${esc(jobs)}.` : ''}</p>
    ${c.retired ? '<p>This category is no longer in the daily rotation.</p>' : '<p>It comes up in the daily puzzle every so often. Each day offers three categories, and you pick one.</p>'}
    <p><a class="play" href="/">Play today's puzzle</a></p>
    <h2>Past answers</h2>
    ${past.length ? `<details><summary>Show ${past.length} past ${past.length === 1 ? 'answer' : 'answers'}</summary><ul class="day-list">${past.map(({ key, person }) => `<li><a href="/puzzle/${key}">${esc(shortDate(key))}</a>: ${esc(person.name)}${person.description ? ` <span class="meta">· ${esc(person.description)}</span>` : ''}</li>`).join('')}</ul></details>` : '<p>None yet.</p>'}`,
  });
}

function sitemap(data, origin, now) {
  const days = revealedDays(now);
  const urls = [
    { loc: '/', changefreq: 'daily' },
    { loc: '/puzzles', changefreq: 'daily', lastmod: days[0] },
    ...data.categories.filter((c) => !c.retired).map((c) => ({ loc: `/category/${c.id}`, changefreq: 'weekly' })),
    ...days.map((k) => ({ loc: `/puzzle/${k}`, lastmod: dateKey(dayStart(k) + DAY) })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(origin + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ''}</url>`).join('\n')}
</urlset>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': CACHE } });
}

function robots(origin) {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': CACHE },
  });
}

// ---- Entry point ------------------------------------------------------------------
export async function GET(request) {
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host;
  const origin = `https://${host}`;
  const now = Date.now();
  const which = url.searchParams.get('page');
  if (which === 'robots') return robots(origin);
  const data = await loadData(origin);
  if (which === 'sitemap') return sitemap(data, origin, now);
  if (which === 'puzzles') return puzzlesPage(data, origin, now);
  if (which === 'puzzle') return puzzlePage(data, origin, url.searchParams.get('date') ?? '', now);
  if (which === 'category') return categoryPage(data, origin, url.searchParams.get('id') ?? '', now);
  return notFound(origin, url.pathname, 'There is no page here.');
}

// For tests: node -e "import('./api/pages.js').then(m => m.render('/puzzle/2026-12-10'))"
export async function render(path, now = Date.now()) {
  const m = path.match(/^\/(puzzle|category)\/([^/]+)$/);
  const q = path === '/sitemap.xml' ? 'page=sitemap' : path === '/robots.txt' ? 'page=robots' : path === '/puzzles' ? 'page=puzzles'
    : m ? `page=${m[1]}&${m[1] === 'puzzle' ? 'date' : 'id'}=${encodeURIComponent(m[2])}` : '';
  const realNow = Date.now;
  Date.now = () => now;
  try { return await GET(new Request(`https://example.test/api/pages?${q}`)); } finally { Date.now = realNow; }
}
