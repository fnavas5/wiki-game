// Shared by api/preview.js and api/og.js: which puzzle a shared link points to.
//
// Link previews are built for crawlers (iMessage, WhatsApp, X, Slack...), which
// can't tell us the reader's time zone, so "today" here is the UTC date. Links
// shared from the game name their day (?day=…&cat=…), so those are exact.
//
// Nothing here ever looks at the answer: a preview shows the day, the
// category and a friend's guess count, never who the mystery person is.

import { readFileSync } from 'node:fs';
import { dailyPuzzle, puzzleNumber, EPOCH } from '../public/daily.js';

export const SITE_NAME = 'Daily people puzzle';
export const MAX_GUESSES = 7;
const FIRST_DAY = new Date(EPOCH).toISOString().slice(0, 10);

let cached;
function data() {
  if (!cached) {
    // people.json is big (people, clues...). Keep only what a preview needs.
    const full = JSON.parse(readFileSync(new URL('../public/data/people.json', import.meta.url), 'utf8'));
    cached = { categories: full.categories.map(({ people, alsoGuessable, ...c }) => ({ ...c, people })), schedule: full.schedule };
  }
  return cached;
}

export function todayUTC(now = new Date()) { return now.toISOString().slice(0, 10); }

// Reads ?day, ?cat and ?friend and keeps only values that match a real puzzle,
// so nobody can put their own words on our preview cards.
export function sharedPuzzle(query, now = new Date()) {
  const today = todayUTC(now);
  const asked = String(query.day ?? '');
  const key = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= FIRST_DAY && asked <= today ? asked : today;
  const categories = dailyPuzzle(data(), key).map((x) => x.category);
  const category = categories.find((c) => c.id === query.cat) ?? null;
  const friend = category && /^([1-7]|X)$/.test(String(query.friend ?? '')) ? String(query.friend) : null;
  return { key, today, number: puzzleNumber(key), categories, category, friend };
}

export function dateText(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

// "A friend got it in 3 guesses. Can you beat them?"
export function friendText(friend) {
  if (!friend) return '';
  return friend === 'X' ? 'A friend didn\'t get this one. Can you?'
    : `A friend got it in ${friend} ${friend === '1' ? 'guess' : 'guesses'}. Can you beat them?`;
}

// Words for the preview's title and description.
export function previewText(p) {
  const when = p.key === p.today ? 'today\'s' : `puzzle #${p.number}'s`;
  if (p.category) {
    return {
      title: `${SITE_NAME} #${p.number} · ${p.category.name}`,
      description: p.friend
        ? `${friendText(p.friend)} Guess the mystery person in ${MAX_GUESSES} tries.`
        : `Can you guess ${when} mystery person from ${p.category.name.toLowerCase()} in ${MAX_GUESSES} tries?`,
    };
  }
  return {
    title: `${SITE_NAME} #${p.number}: who is ${when} mystery person?`,
    description: `Pick a category (${p.categories.map((c) => c.name).join(', ')}) and guess the person in ${MAX_GUESSES} tries. A new puzzle every day.`,
  };
}

// The query string for this puzzle's preview image and page.
export function puzzleQuery(p) {
  const q = new URLSearchParams({ day: p.key });
  if (p.category) q.set('cat', p.category.id);
  if (p.friend) q.set('friend', p.friend);
  return q.toString();
}

export function originOf(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'wiki-game-swart.vercel.app';
  return `https://${String(host).split(',')[0].trim()}`;
}
