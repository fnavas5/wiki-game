// "All born in the same year. Which year?": three famous people for the
// evening Bluesky post. slides.mjs draws it.

import { rng, shuffle } from '../public/daily.js';
import { addDays, factProblem, suitable } from './slide-words.mjs';

const FAMOUS = 2500; // only the most looked-up people...
const LANGUAGES = 60; // ...with articles in many languages, so not just this month's news
// Every year from 1924 to 1999 (earlier ones have too few), in a fixed shuffled
// order: one a day, so a year comes back after 76 days whatever changes in the data.
const YEARS = shuffle([...Array(76).keys()].map((n) => 1924 + n), rng('same-year'));
// Not for a light-hearted post: living politicians, and people best known
// for violence (Jim Jones, O. J. Simpson, Charlie Kirk, XXXTentacion).
const SENSITIVE = new Set(['Q213861', 'Q44473', 'Q30121972', 'Q28561969']);
const fits = (p) => !SENSITIVE.has(p.id) && !(p.died == null && p.occupations.includes('politician'));
const LONGEST = 22; // characters, so a name fits on the picture

const day = (bday) => new Date(`2000-${bday}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

// { key, year, people: [{ id, name, date }, x3] } in birthday order, or null.
export function sameYear(data, key) {
  // Anyone who is an answer today or later stays out, and so does anyone with a
  // birthday around now: they could be the "Born on this day" bonus answer.
  const live = new Set(Object.entries(data.schedule).filter(([k]) => k >= addDays(key, -1)).flatMap(([, v]) => v.map((x) => x.answer)));
  const birthdays = new Set([-1, 0, 1, 2].map((n) => addDays(key, n).slice(5)));
  const pool = [...data.byId.values()].sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, FAMOUS)
    .filter((p) => p.bday && !live.has(p.id) && !birthdays.has(p.bday) && p.sitelinks >= LANGUAGES && fits(p) && suitable(p) && !factProblem(p) && p.name.length <= LONGEST
      && p.description?.includes(String(p.born))); // the year must be confirmed by a second source
  const n = Math.floor(Date.parse(`${key}T00:00:00Z`) / 86400000);
  for (let i = 0; i < YEARS.length; i++) {
    const year = YEARS[(n + i * 37) % YEARS.length]; // a year without three people jumps to another
    // The best known three, known for different things if possible.
    const all = pool.filter((p) => p.born === year);
    const varied = all.filter((p, j) => all.findIndex((x) => x.known?.[0] === p.known?.[0]) === j);
    const people = [...varied, ...all.filter((p) => !varied.includes(p))].slice(0, 3);
    if (people.length === 3) {
      return { key, year, people: people.sort((a, b) => a.bday.localeCompare(b.bday)).map((p) => ({ id: p.id, name: p.name, date: day(p.bday) })) };
    }
  }
  return null;
}
