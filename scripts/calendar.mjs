// Evening Bluesky posts for special dates, instead of "same year" (same-year.mjs):
//
//   - a holiday from the game's own list (public/themes.js): "which of these
//     three was born first?", or "born on Halloween?"
//   - a round birthday today of someone well known: "born 100 years ago today. Who?"
//
// It only reads the game's data. The bonus rounds' answers are never named (see famous()).

import { rng, shuffle } from '../public/daily.js';
import { holidayCategory, holidayOn } from '../public/themes.js';
import { day, famous } from './same-year.mjs';
import { aboutLine } from './slide-words.mjs';

// A round birthday is only for people among this many best known, or this many
// when they were born 100, 150, 200... years ago.
const WELL_KNOWN = 400, LONG_AGO = 1200;
// Too divisive for a holiday: Ho Chi Minh, J. Edgar Hoover, Wernher von Braun.
const NOT_ON_HOLIDAYS = new Set(['Q36014', 'Q210435', 'Q57384']);
const words = (name) => name.replace(/^\P{L}+/u, ''); // without the emoji

const gap = (key, bday) => Math.abs(Date.parse(`2000-${key.slice(5)}`) - Date.parse(`2000-${bday}`)) / 86400000;

function holidayPost(data, key, pool) {
  const holiday = holidayOn(key);
  if (!holiday) return null;
  const rand = rng(`calendar:${key}`);
  const name = holiday.born ?? holiday.name;
  if (holiday.born) {
    const right = pool.filter((p) => p.bday === key.slice(5))[0];
    if (!right) return null;
    const wrong = shuffle(pool.slice(0, 150).filter((p) => gap(key, p.bday) > 20 && gap(key, p.bday) < 340 && p.gender === right.gender && Math.abs(p.born - right.born) < 25), rand).slice(0, 2);
    if (wrong.length < 2) return null;
    const when = words(name).replace(/^Born on /, '');
    return { kind: 'born', name: when, title: name, people: shuffle([right, ...wrong], rand), right, question: [`Which of them was`, `born on ${when}?`], value: (p) => day(p.bday) };
  }
  const inTheme = holidayCategory(data, key);
  const ids = inTheme && new Set([...inTheme.people, ...(inTheme.alsoGuessable ?? [])]);
  // For a holiday about a job, only people best known for it (Tom Cruise has sung, but isn't a musician).
  const jobs = holiday.cat && new Set(inTheme?.mainOccupations);
  const fits = pool.filter((p) => p.born > 1400 && ids?.has(p.id) && (!jobs || p.known?.slice(0, 2).some((k) => jobs.has(k)))).slice(0, 40);
  // Three people born at least two years apart, so there's one clear answer.
  const people = [];
  for (const p of shuffle(fits, rand)) if (people.length < 3 && people.every((x) => Math.abs(x.born - p.born) > 1)) people.push(p);
  if (people.length < 3) return null;
  const right = people.reduce((a, b) => (a.born < b.born ? a : b));
  return { kind: 'first', name: words(name), title: name, people, right, question: ['Which of them was', 'born first?'], value: (p) => String(p.born) };
}

function birthdayPost(data, key, pool) {
  const year = Number(key.slice(0, 4));
  const round = pool.slice(0, LONG_AGO).map((p, rank) => ({ person: p, rank, years: year - p.born })).filter(({ person: p }) => p.bday === key.slice(5))
    .find(({ person: p, rank, years }) => (p.died == null ? rank < WELL_KNOWN && years >= 40 && years % 10 === 0 : years >= 100 && years % 50 === 0));
  if (!round) return null;
  const { person, years } = round;
  const category = data.categories.find((c) => !c.retired && c.people.includes(person.id));
  if (!category) return null;
  const about = aboutLine(person, category);
  const named = (text) => person.name.toLowerCase().split(/\W+/).some((w) => w.length > 3 && text.toLowerCase().includes(w));
  if (named(about)) return null;
  // One of the game's clues, without the kinds that are most often odd (as in slide-words.mjs).
  const clue = (person.clues ?? []).find(([l, v]) => v.length <= 45 && !/they were in$|spouse/.test(l.replace('A band they were in', '')) && !named(v));
  return { kind: 'birthday', clue: clue ? `${clue[0]}: ${clue[1]}.` : '', person, years, living: person.died == null, about };
}

// The special post for a day, or null on ordinary days.
export function calendarPost(data, key) {
  const pool = famous(data, key).filter((p) => !NOT_ON_HOLIDAYS.has(p.id));
  const post = holidayPost(data, key, pool) ?? birthdayPost(data, key, pool);
  return post && { key, ...post };
}
