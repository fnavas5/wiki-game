// "All born in the same year. Which year?": three famous people for the
// evening Bluesky post. slides.mjs draws it.

import { pickAnswer, rng, shuffle } from '../public/daily.js';
import { birthdayCategory, holidayCategory } from '../public/themes.js';
import { isControversial } from './holidays.mjs';
import { addDays, factProblem, suitable } from './slide-words.mjs';

const FAMOUS = 2500; // only the most looked-up people...
const LANGUAGES = 60; // ...with articles in many languages, so not just this month's news
// Every year from 1924 to 1999 (earlier ones have too few), in a fixed shuffled
// order: one a day, so a year comes back after 76 days whatever changes in the data.
const YEARS = shuffle([...Array(76).keys()].map((n) => 1924 + n), rng('same-year'));
// Not for a light-hearted post: living politicians, people the holiday puzzles
// leave out, and people best known for violence (Jim Jones, Charlie Kirk, XXXTentacion).
const SENSITIVE = new Set(['Q213861', 'Q30121972', 'Q28561969']);
const fits = (p) => !SENSITIVE.has(p.id) && !isControversial(p) && !(p.died == null && p.occupations.includes('politician'));
const LONGEST = 22; // characters, so a name fits on the picture

export const day = (bday) => new Date(`2000-${bday}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

// The answers of the day's birthday and holiday bonus rounds, as public/game.js
// picks them, for every day that is "today" somewhere.
function bonusAnswers(data, key) {
  const out = new Set();
  for (const k of [-1, 0, 1].map((n) => addDays(key, n))) {
    const scheduled = new Set((data.schedule[k] ?? []).map((x) => x.answer));
    const holiday = holidayCategory(data, k);
    const born = birthdayCategory(data, k);
    if (holiday) out.add(pickAnswer(holiday, k, scheduled)).add(pickAnswer(holiday, k));
    // The birthday round may skip other answers of the day, so its next choice is left out too.
    if (born) for (const skip of [new Set(), scheduled, new Set([...scheduled, ...out])]) out.add(pickAnswer(born, k, skip));
  }
  return out;
}

// The people these posts may name, best known first. Anyone who is an answer
// today or later stays out, and so do today's bonus round answers.
export function famous(data, key) {
  const live = new Set(Object.entries(data.schedule).filter(([k]) => k >= addDays(key, -1)).flatMap(([, v]) => v.map((x) => x.answer)));
  const secret = bonusAnswers(data, key);
  return [...data.byId.values()].sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, FAMOUS)
    .filter((p) => p.bday && !live.has(p.id) && !secret.has(p.id) && p.sitelinks >= LANGUAGES && fits(p) && suitable(p) && !factProblem(p) && p.name.length <= LONGEST
      && p.description?.includes(String(p.born))); // the year must be confirmed by a second source
}

// { key, year, people: [{ id, name, date }, x3] } in birthday order, or null.
export function sameYear(data, key) {
  // Anyone with a birthday around now could be the "Born on this day" bonus answer.
  const birthdays = new Set([-1, 0, 1, 2].map((n) => addDays(key, n).slice(5)));
  const pool = famous(data, key).filter((p) => !birthdays.has(p.bday));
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
