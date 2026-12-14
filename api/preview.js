// Vercel serverless function: the game's page with link-preview tags for the
// puzzle a link points to.
//
// vercel.json sends only link-preview crawlers here (iMessage, WhatsApp, X,
// Facebook, Slack, Discord, Telegram, LinkedIn...). Players always get the
// plain static page, so this can't slow down or break the game. If anything
// goes wrong, the crawler gets the static page and its general preview.
//
// The preview names the day, the category and a friend's guess count from the
// link, never the answer.

import { readFileSync } from 'node:fs';
import { sharedPuzzle, previewText, puzzleQuery, originOf } from './_puzzle.js';

let page;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function withPreview(html, origin, query, now = new Date()) {
  const p = sharedPuzzle(query, now);
  const { title, description } = previewText(p);
  const q = puzzleQuery(p);
  const tags = {
    'og:title': title,
    'og:description': description,
    // Point back at the link that was shared (the plain address stays plain).
    'og:url': p.category ? `${origin}/?${q}` : `${origin}/`,
    'og:image': `${origin}/api/og?${q}`,
    'og:image:alt': `${title.replace(/[?.!]$/, '')}. ${description}`,
  };
  let out = html;
  for (const [prop, value] of Object.entries(tags)) {
    out = out.replace(new RegExp(`(<meta property="${prop}" content=")[^"]*(">)`), `$1${esc(value)}$2`);
  }
  // X reads its own title and description tags when there are any; add them.
  out = out.replace('<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:card" content="summary_large_image">\n  <meta name="twitter:title" content="${esc(title)}">\n  <meta name="twitter:description" content="${esc(description)}">`);
  return { html: out, puzzle: p };
}

export default function handler(req, res) {
  page ??= readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  let html = page;
  let maxAge = 300;
  try {
    const result = withPreview(page, originOf(req), req.query ?? {});
    html = result.html;
    // A past day's preview never changes; today's changes at midnight UTC.
    if (result.puzzle.key !== result.puzzle.today) maxAge = 86400;
  } catch (err) {
    console.error('preview failed, sending the plain page', err);
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${maxAge}`);
  res.status(200).send(html);
}
