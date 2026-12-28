// What the day's picture post says: who, which clues, captions, alt text.
// slides.mjs draws it. Used for Instagram, and shared with Bluesky.
//
// A post has three slides:
//   1. one of YESTERDAY'S mystery people as a puzzle (a game board, or their clues)
//   2. who it was
//   3. TODAY'S three categories, with only the decade each person was born in

import { dailyPuzzle, puzzleNumber, rng, shuffle } from '../public/daily.js';
import { DARK, NOT_CELEBRATED } from '../public/themes.js';

export const SLIDES = 3;
const DAY = 86400000;
export const addDays = (key, n) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
// Yesterday is over everywhere on Earth at noon UTC, as in api/pages.js.
export const canShow = (key, now = Date.now()) => now >= Date.parse(`${key}T12:00:00Z`);
export const isDay = (key) => /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(Date.parse(`${key}T00:00:00Z`));

// Francisco: no porn actors in the posts for the first two months. After that
// it's fine, so this line can go from March 2027.
const ADULT = /porn/i;
// Never in a post: children, people the birthday round leaves out too, others known for
// sex crimes whose description doesn't say so (R. Kelly, Bill Cosby, 6ix9ine,
// Roman Polanski, Andrew Mountbatten-Windsor), and early figures of Islam, whose
// portraits many Muslims object to.
const LEAVE_OUT = new Set(['Q273055', 'Q213512', 'Q44479972', 'Q51552', 'Q153330', 'Q8467', 'Q334923', 'Q112128', 'Q39619', 'Q4730963']);
const isChild = (p) => p.died == null && p.born > new Date().getUTCFullYear() - 19;
export const suitable = (p) => !isChild(p) && !NOT_CELEBRATED.has(p.id) && !LEAVE_OUT.has(p.id) && !DARK.test(p.description ?? '') && !/sex offender/i.test(p.description ?? '')
  && !p.occupations.includes('drug lord') && !ADULT.test(`${p.description} ${p.occupations}`);

// ---- The game's data, with the same names and countries the game shows ------------
const COUNTRY_ALIASES = { England: 'United Kingdom', 'United States of America': 'United States', Denmark: 'Kingdom of Denmark' };
export function prepare(data) {
  const byId = new Map(data.people.map((p) => {
    const title = (p.wiki ?? '').replace(/\s*\([^)]*\)$/, '');
    const country = (c) => COUNTRY_ALIASES[c] ?? c;
    return [p.id, { ...p, name: title || p.name, country: country(p.country), countries: [...new Set(p.countries.map(country))] }];
  }));
  return { ...data, byId };
}

const year = (y) => (y < 0 ? `${-y} BC` : String(y));
const JOBS = {
  'association football player': 'footballer', 'association football coach': 'football manager',
  'athletics competitor': 'athlete', 'mixed martial arts fighter': 'MMA fighter',
};
const job = (p, category) => p.known?.[0] ?? category.mainOccupations.find((o) => p.occupations.includes(o)) ?? p.occupations[0];

// ---- The game board ----------------------------------------------------------------
// The same comparison as compare() in public/game.js, for the six tiles drawn here.
// Change both together.
const near = (gap) => (gap === 0 ? 'match' : gap <= 5 ? 'close' : 'miss');
const group = (g) => (g === 'male' || g === 'trans man' ? 'man' : g === 'female' || g === 'trans woman' ? 'woman' : 'non-binary');
const later = (g, a) => (a > g ? ' →' : a < g ? ' ←' : '');
export function tiles(guess, answer, category, data) {
  const continents = (p) => data.countryContinents?.[p.country] ?? p.continents;
  const genders = (p) => (p.genders ?? [p.gender]).map(group);
  const mainJobs = answer.known ?? (category.mainOccupations.some((o) => answer.occupations.includes(o))
    ? category.mainOccupations.filter((o) => answer.occupations.includes(o)) : answer.occupations);
  const work = job(guess, category);
  const bothDead = guess.died != null && answer.died != null;
  const langs = Math.abs(guess.sitelinks - answer.sitelinks);
  return [
    { label: 'Born', text: year(guess.born) + later(guess.born, answer.born), state: near(Math.abs(guess.born - answer.born)) },
    { label: 'Country', text: guess.country === 'statelessness' ? 'Stateless' : guess.country,
      state: guess.country === answer.country ? 'match'
        : guess.countries.some((c) => c !== 'statelessness' && answer.countries.includes(c)) || continents(guess).some((c) => continents(answer).includes(c)) ? 'close' : 'miss' },
    { label: 'Occupation', text: JOBS[work] ?? work,
      state: mainJobs.includes(work) ? 'match' : guess.occupations.some((o) => answer.occupations.includes(o)) ? 'close' : 'miss' },
    { label: 'Died', text: guess.died == null ? 'Living' : year(guess.died) + (bothDead ? later(guess.died, answer.died) : ''),
      state: (guess.died == null) !== (answer.died == null) ? 'miss' : bothDead ? near(Math.abs(guess.died - answer.died)) : 'match' },
    { label: 'Gender', text: guess.gender,
      state: group(guess.gender) === group(answer.gender) ? 'match' : genders(guess).some((g) => genders(answer).includes(g)) ? 'close' : 'miss' },
    { label: 'Wikipedia languages', text: `${guess.sitelinks}${answer.sitelinks > guess.sitelinks ? ' ↑' : answer.sitelinks < guess.sitelinks ? ' ↓' : ''}`,
      state: langs === 0 ? 'match' : langs / answer.sitelinks <= 0.1 ? 'close' : 'miss' },
  ];
}

// Three guesses that narrow it down: well-known people from the category who
// share a lot with the answer and lived around the same time, warmest last. No
// two rows with the same colours and arrows, since the second would add nothing.
function guesses(answer, category, data, key) {
  const score = { match: 2, close: 1, miss: 0 };
  // Naming someone who is an answer today or in the coming days would be a hint.
  const soon = new Set([0, 1, 2, 3].flatMap((n) => (data.schedule[addDays(key, n)] ?? []).map((x) => x.answer)));
  const known = category.people.map((id) => data.byId.get(id))
    .filter((p) => p && p.id !== answer.id && !soon.has(p.id) && suitable(p) && p.name.length <= 28)
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 120)
    .map((p) => { const t = tiles(p, answer, category, data); return { name: p.name, tiles: t, score: t.reduce((s, x) => s + score[x.state], 0) - Math.min(4, Math.abs(p.born - answer.born) / 25) }; })
    .filter((g) => g.tiles.every((t) => t.text.length <= (t.label === 'Country' ? 22 : t.label === 'Occupation' ? 16 : 20)))
    .sort((a, b) => b.score - a.score);
  const colours = (g) => g.tiles.map((t) => t.state + (t.text.match(/[←→↑↓]/) ?? '')).join();
  const mixed = shuffle(known.slice(0, 12), rng(`instagram:${key}`));
  const different = mixed.filter((g, i) => mixed.findIndex((x) => colours(x) === colours(g)) === i);
  return [...different, ...mixed.filter((g) => !different.includes(g))].slice(0, 3).sort((a, b) => a.score - b.score);
}

// ---- One day's post -----------------------------------------------------------------
const tier = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const decade = (y) => (y < 0 ? 'BC years' : `${Math.floor(y / 10) * 10}s`);
const plain = (name) => name.replace(/ \(all\)$/, '');

// "American theoretical physicist". Wikidata descriptions can be vandalised, so
// one that mentions no job at all is replaced by their main job.
const ROLE = /\b(actress|actor|emperor|empress|king|queen|monarch|ruler|scientist|physicist|chemist|mathematician|president|prime minister|general|singer|musician|footballer|writer|artist|philosopher)\b/i;
export function aboutLine(p, category) {
  const text = (p.description ?? '').replace(/\s*\([^)]*\)\s*$/, '');
  const words = p.occupations.flatMap((o) => o.split(' ')).filter((w) => w.length > 3).map((w) => w.slice(0, 6));
  const work = job(p, category);
  const line = text.length <= 110 && (words.some((w) => text.toLowerCase().includes(w)) || ROLE.test(text)) ? text : JOBS[work] ?? work;
  return `${line[0].toUpperCase()}${line.slice(1)}.`;
}

// Facts that disagree with each other: the birth and death years in the
// description, such as "(1904–1967)", against the ones the game uses.
export function factProblem(p) {
  if (p.died != null && (p.died <= p.born || p.died - p.born > 115)) return 'the birth and death years don\'t fit together';
  const said = p.description?.match(/\((\d{4})\s*[–-]\s*(\d{4})\)/);
  if (said && (Math.abs(said[1] - p.born) > 1 || p.died == null || Math.abs(said[2] - p.died) > 1)) return 'the years in the description don\'t match';
  const born = p.description?.match(/\(born (?:\w+ )*(\d{4})\)/);
  if (born && Math.abs(born[1] - p.born) > 1) return 'the birth year in the description doesn\'t match';
  return null;
}

export function instagramPost(data, key) {
  const today = dailyPuzzle(data, key);
  // Someone long dead first (their portrait is likely to be free to use), then the best known.
  const old = (p) => (p.died != null && p.died < 1955 ? 0 : 1);
  const pick = dailyPuzzle(data, addDays(key, -1)).map((x) => ({ ...x, person: data.byId.get(x.answer) }))
    .filter((x) => x.person && suitable(x.person) && !factProblem(x.person))
    .sort((a, b) => old(a.person) - old(b.person) || (b.person.views ?? 0) - (a.person.views ?? 0))[0];
  if (!pick) return null; // nobody suitable, or facts that don't add up: no post that day
  const { person, category } = pick;
  // Nobody reads a post before it goes out, so leave out the clues that are most
  // often wrong or odd (cameo roles, spouses) and any that give the name away.
  const nameWords = person.name.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const clues = (person.clues ?? []).filter(([l, v]) => v.length <= 60 && !/they were in$|spouse/.test(l.replace('A band they were in', ''))
    && !nameWords.some((w) => v.toLowerCase().includes(w)));
  const board = guesses(person, category, data, key);
  return {
    key,
    number: puzzleNumber(key),
    from: plain(category.name),
    cover: (clues.length >= 3 && puzzleNumber(key) % 2 === 0) || board.length < 3 ? 'clues' : 'board',
    board,
    clues,
    person,
    about: aboutLine(person, category),
    life: person.died == null ? `Born in ${year(person.born)}.` : `Born in ${year(person.born)}, died in ${year(person.died)}.`,
    today: today.map((x) => ({ name: plain(x.category.name), tier: tier[x.tier ?? x.category.tier] ?? '', born: decade(data.byId.get(x.answer).born) })),
  };
}

export function captionFor(post) {
  const open = post.cover === 'board'
    ? 'Three guesses in. Can you name yesterday\'s mystery person before you swipe?'
    : 'Can you name yesterday\'s mystery person from these clues? Swipe to check.';
  return `${open}\n\nToday's three (puzzle #${post.number}):\n${post.today.map((t) => `${t.tier}: ${t.name}`).join('\n')}\n\nSeven tries each. Link in bio.\n\n#dailypuzzle #trivia #guessinggame`;
}

// The last check before posting: null, or why this post must not go out.
export function postProblem(data, post, now = Date.now()) {
  if (!canShow(post.key, now)) return 'yesterday\'s puzzle is still being played somewhere until noon UTC';
  const caption = captionFor(post);
  if (caption.length > 2200) return 'the caption is too long';
  // No one still playable may be named, and the answer only on slide 2.
  const [first, , third] = altTexts(post);
  if (`${first} ${caption}`.includes(post.person.name)) return 'the answer shows before the reveal';
  const live = Object.entries(data.schedule).filter(([k]) => k >= post.key).flatMap(([, v]) => v.map((x) => x.answer));
  const todays = dailyPuzzle(data, post.key).map((x) => x.answer);
  if (todays.includes(post.person.id) || todays.some((id) => `${first} ${third} ${caption}`.includes(data.byId.get(id).name))) return 'it names one of today\'s answers';
  if (live.includes(post.person.id)) return 'the person is an answer again soon';
  return null;
}

export function altTexts(post) {
  return [
    post.cover === 'board'
      ? `A game board for yesterday's mystery person (${post.from}). Guesses so far: ${post.board.map((g) => `${g.name}: ${g.tiles.map((t) => `${t.label} ${t.text} ${t.state === 'miss' ? 'no match' : t.state}`).join(', ')}`).join('. ')}.`
      : `Yesterday's mystery person (${post.from}), name blacked out. ${post.clues.map(([l, v]) => `${l}: ${v}`).join('. ')}.`,
    `The answer: ${post.person.name}. ${post.about} ${post.life}`,
    `Puzzle #${post.number}. ${post.today.map((t) => `${t.name}, ${t.tier.toLowerCase()}, born in the ${t.born}`).join('. ')}.`,
  ].map((s) => s.slice(0, 1000));
}
