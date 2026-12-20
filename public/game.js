// Daily people puzzle: all game logic runs in the browser.
// Data comes from data/people.json, made by scripts/build-people.mjs.
// Progress and stats are stored in localStorage (no accounts, no server).
// Which categories and answers belong to each day comes from daily.js.

import { dailyPuzzle, puzzleNumber, pickAnswer, EPOCH } from './daily.js';
import { holidayCategory, birthdayCategory, HOLIDAYS } from './themes.js';

const MAX_GUESSES = 7;
const BONUS_GUESSES = 10; // the bonus round allows more guesses, so it's worth more points
const IDLE_PROMPT_MS = 90 * 1000; // ask "too hard?" after this long without a guess
const HINT_AFTER = 3; // the clue menu opens after this many wrong guesses
const HINT2_AFTER = 5; // the blurred photo, the strongest clue, waits until this many
const HINT_COST = 1; // each clue bought takes this much off a win's score, before the category multiplier
const STORAGE_KEY = 'people-puzzle-v1';

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
};

// ---- Dates -------------------------------------------------------------------
// Everyone gets the same puzzle on the same local calendar date.
function todayKey(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---- Storage ----------------------------------------------------------------
function load() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? { days: {} }; }
  catch { return { days: {} }; }
}
function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); }

// ---- Comparing a guess with the answer --------------------------------------
// The job a person is best known for now (scripts/known-for.mjs works it out
// from their Wikidata description: José Mourinho is a football manager, not a
// player). People without one fall back to the category's own job list.
function mainOccupation(person, category) {
  return person.known?.[0] ?? category.mainOccupations.find((o) => person.occupations.includes(o)) ?? person.occupations[0];
}
// Shorter, everyday names for a few long Wikidata jobs, used only for what's
// shown ("association football player" broke mid-word on small phones).
// Matching still compares Wikidata's own names.
const JOB_LABELS = {
  'association football player': 'footballer',
  'association football coach': 'football manager',
  'athletics competitor': 'athlete',
  'mixed martial arts fighter': 'MMA fighter',
};
function jobLabel(job) { return JOB_LABELS[job] ?? job; }
// The jobs that count as someone's main work for a green occupation tile.
// People without a known job (Michael Faraday, "British scientist") use the
// category's jobs they have (physicist, chemist, inventor), so a guess who is
// a writer isn't green just because Faraday once wrote a book. Only if none
// of those fit does every listed job count.
function mainJobs(person, category) {
  if (person.known) return person.known;
  const inCategory = category.mainOccupations.filter((o) => person.occupations.includes(o));
  return inCategory.length ? inCategory : person.occupations;
}
function lifeStatus(p) { return p.died == null ? 'Living' : `Died ${formatYear(p.died)}`; }
function formatYear(y) { return y < 0 ? `${-y} BC` : String(y); }
// Phones and narrow windows (matches the 720px breakpoint in style.css)
const isSmallScreen = () => window.matchMedia('(max-width: 720px)').matches;
const CLOSE_YEARS = 5; // a birth or death year this near the answer's is "close"
// Numbers: ↑ the answer's is higher, ↓ lower.
function arrow(guess, answer) { return answer > guess ? ' ↑' : answer < guess ? ' ↓' : ''; }
// Years: → the answer's is later (more recent), ← earlier.
function timeArrow(guess, answer) { return answer > guess ? ' →' : answer < guess ? ' ←' : ''; }

// Gender values: "gender" is the main one; "genders" (only when Wikidata lists
// more than one) has them all, main one first.
function gendersOf(p) { return p.genders ?? [p.gender]; }
function genderGroup(g) {
  if (g === 'male' || g === 'trans man') return 'man';
  if (g === 'female' || g === 'trans woman') return 'woman';
  return 'non-binary'; // non-binary, genderfluid, genderqueer, agender, …
}
// What a tap and hold on the gender tile shows ('' when there's nothing more).
function moreGenders(p) {
  const all = gendersOf(p);
  const parts = [];
  if (all.length > 1) parts.push(`${p.name}'s gender is listed as ${all[0]}, and also ${all.slice(1).join(', ')}.`);
  if (all.some((g) => genderGroup(g) === 'non-binary')) {
    parts.push('Genderfluid, non-binary and similar identities count as the same group when guesses are compared.');
  }
  return parts.join(' ');
}

// Wikidata sometimes gives a modern country under a second item with its own
// name: Jude Bellingham's citizenship is "England" while every other English
// player's is "United Kingdom", so his Citizenship tile was never green for
// them. These names are shown and compared as the usual one.
const COUNTRY_ALIASES = {
  'England': 'United Kingdom',
  'United States of America': 'United States',
  'Denmark': 'Kingdom of Denmark',
};

// Wikidata lists "statelessness" like a country (Einstein was stateless for
// a few years). It's shown as a note, never as a shared citizenship.
const STATELESS = 'statelessness';
// What a tap and hold on the citizenship tile shows ('' when there's nothing more).
function moreCountries(p) {
  const others = p.countries.filter((c) => c !== p.country && c !== STATELESS);
  const parts = [];
  if (others.length) parts.push(`${p.name}'s main citizenship is ${p.country}. Also: ${others.join(', ')}.`);
  if (p.country !== STATELESS && p.countries.includes(STATELESS)) parts.push('Was stateless at one point.');
  return parts.join(' ');
}

// The continents of a person's main citizenship. Falls back to the continents
// of all their citizenships if the data has no entry for that country.
function mainContinents(p) { return data.countryContinents?.[p.country] ?? p.continents; }

// "5 years away" plus which way, for the words shown when a yellow tile is tapped.
function yearsAway(guessYear, answerYear, verb) {
  const n = Math.abs(answerYear - guessYear);
  return `${n} ${n === 1 ? 'year' : 'years'} away: the mystery person ${verb} ${n} ${n === 1 ? 'year' : 'years'} ${answerYear > guessYear ? 'later' : 'earlier'}.`;
}

// Each cell has text, a state (match, close or miss) and, when close, "why":
// a sentence explaining it, shown when the player taps the yellow tile.
function compare(guess, answer, category) {
  const cells = {};
  // Born
  const gap = Math.abs(guess.born - answer.born);
  cells.born = {
    text: formatYear(guess.born) + timeArrow(guess.born, answer.born),
    state: gap === 0 ? 'match' : gap <= CLOSE_YEARS ? 'close' : 'miss',
    why: yearsAway(guess.born, answer.born, 'was born'),
  };
  // Gender
  // Gender: compared by group (a trans woman and a woman match; genderfluid
  // and non-binary match). Some people have more than one gender listed:
  // only the main ones decide a match, any other overlap is close.
  const groupsOf = (p) => gendersOf(p).map(genderGroup);
  const sharedGroup = groupsOf(guess).some((g) => groupsOf(answer).includes(g));
  cells.gender = {
    text: guess.gender,
    state: genderGroup(guess.gender) === genderGroup(answer.gender) ? 'match' : sharedGroup ? 'close' : 'miss',
    why: `Partly: ${guess.name} and the mystery person share a gender listed for them, but not their main one.`,
    more: moreGenders(guess),
    extra: gendersOf(guess).length - 1,
  };
  // Citizenship: only the main citizenship (the one a person is best known
  // by, such as Brazil for Ronaldinho, who also holds Spanish citizenship)
  // decides a match. Sharing any other citizenship, or a continent, is close.
  // Having been stateless at some point isn't a shared citizenship.
  const shared = guess.countries.find((c) => c !== STATELESS && answer.countries.includes(c));
  // Same continent compares the two MAIN citizenships (Messi's Spanish one
  // doesn't put him in Europe).
  const continent = mainContinents(guess).find((c) => mainContinents(answer).includes(c));
  cells.country = {
    text: guess.country === STATELESS ? 'Stateless' : guess.country,
    state: guess.country === answer.country ? 'match' : shared || continent ? 'close' : 'miss',
    // Yellow here has two possible reasons; say which one applies (or both).
    why: [
      continent ? `Same continent: the mystery person's main citizenship is also in ${continent}, but it isn't ${guess.country}.` : '',
      shared ? `${continent ? 'Also, a' : 'A'} shared citizenship: both are citizens of ${shared}, but that isn't the mystery person's main one.` : '',
    ].filter(Boolean).join(' '),
    more: moreCountries(guess),
    extra: guess.countries.length - 1,
  };
  // Occupation
  const occ = mainOccupation(guess, category);
  cells.occupation = {
    text: jobLabel(occ),
    state: mainJobs(answer, category).includes(occ)
      ? 'match'
      : guess.occupations.some((o) => answer.occupations.includes(o)) ? 'close' : 'miss',
    wrap: true, // long job names wrap, so the wider board still fits
    why: answer.occupations.includes(occ)
      ? `Related work: the mystery person has also worked as a ${jobLabel(occ)}, but it isn't what they're best known for.`
      : `Related work: the mystery person isn't a ${jobLabel(occ)}, but shares another of ${guess.name}'s occupations.`,
  };
  // Living or dead
  const sameStatus = (guess.died == null) === (answer.died == null);
  cells.status = {
    text: lifeStatus(guess) + (sameStatus && guess.died != null ? timeArrow(guess.died, answer.died) : ''),
    // Both living is a match. Both dead: same year is a match, within
    // CLOSE_YEARS is close, otherwise no match (before, any two deaths
    // counted as close, even 50 years apart).
    state: !sameStatus ? 'miss'
      : guess.died === answer.died ? 'match'
      : Math.abs(guess.died - answer.died) <= CLOSE_YEARS ? 'close' : 'miss',
    why: sameStatus && guess.died != null ? yearsAway(guess.died, answer.died, 'died') : '',
  };
  // Languages (number of Wikipedia editions)
  const ratio = Math.abs(guess.sitelinks - answer.sitelinks) / answer.sitelinks;
  cells.languages = {
    text: guess.sitelinks + arrow(guess.sitelinks, answer.sitelinks),
    state: guess.sitelinks === answer.sitelinks ? 'match' : ratio <= 0.1 ? 'close' : 'miss',
    why: `Within 10%: the mystery person has articles in a few ${answer.sitelinks > guess.sitelinks ? 'more' : 'fewer'} languages than ${guess.sitelinks}.`,
  };
  // Height (sports only, see columns()). The answer always has one there;
  // a guess with no height listed can't be compared.
  if (answer.height) {
    const hGap = guess.height ? Math.abs(guess.height - answer.height) : null;
    cells.height = guess.height ? {
      text: `${guess.height} cm` + arrow(guess.height, answer.height),
      state: hGap === 0 ? 'match' : hGap <= CLOSE_CM ? 'close' : 'miss',
      why: `Within ${CLOSE_CM} cm: the mystery person is ${hGap} cm ${answer.height > guess.height ? 'taller' : 'shorter'} than ${guess.name}.`,
    } : { text: 'Not listed', state: 'miss', why: '' };
  }
  // Awards: how many Wikidata lists. "None listed" counts as 0.
  const ga = guess.awards ?? 0;
  const aa = answer.awards ?? 0;
  const aGap = Math.abs(ga - aa);
  cells.awards = {
    text: (ga ? String(ga) : 'None listed') + arrow(ga, aa),
    state: aGap === 0 ? 'match' : aGap <= closeAwards(aa) ? 'close' : 'miss',
    why: `Within ${closeAwards(aa)}: the mystery person has a few ${aa > ga ? 'more' : 'fewer'} awards listed than ${guess.name}.`,
  };
  return cells;
}
// Height is only well filled in for athletes, so only sports shows it.
const SPORTS = new Set(['sports', 'football', 'us-sports', 'sport']);
const CLOSE_CM = 5; // a height this near the answer's is "close"
// Awards within 2, or within a fifth for people with many, are "close".
const closeAwards = (n) => Math.max(2, Math.round(n * 0.2));
const BASE_COLUMNS = ['born', 'gender', 'country', 'occupation', 'status'];
function columns() {
  const sports = SPORTS.has(category.id.replace(/^bonus-/, '')) && answer.height;
  return [...BASE_COLUMNS, ...(sports ? ['height'] : []), 'awards', 'languages'];
}
const COLUMN_HEADS = { born: 'Born', gender: 'Gender', country: 'Citizenship', occupation: 'Occupation', status: 'Status', height: 'Height', awards: 'Awards', languages: 'Languages' };
const COLUMN_TITLES = {
  height: 'Height in cm. ↑ the answer is taller, ↓ shorter',
  awards: 'Number of awards listed on Wikidata. ↑ the answer has more, ↓ fewer',
  languages: 'Number of Wikipedia language editions with an article',
};

// ---- App state --------------------------------------------------------------
let data, peopleById, store, key, day, category, answer, pool;
// Archive mode (?day=YYYY-MM-DD): replay a past day's puzzle. Archive games are
// saved separately (store.archive) and never count toward points, streaks,
// stats or the leaderboard.
const TODAY = todayKey();
let archive = false;
// Challenge links (?day=…&cat=…&friend=4&clues=1): a friend's result on the
// same puzzle, to compare guess counts (and clues used, as a tie-break).
// No server: it's all in the link.
let challenge = null;
// Extra categories (?extra=<category id>): once today's first pick is
// finished, the other two categories can be played too. They're saved
// separately (store.extra[category][date]). Their points add to your total
// (like the bonus round), but only the first pick counts as the day's game
// for wins, streaks and the daily stats.
let extra = null;
const book = () => (bonus === 'born' ? (store.born ??= {})
  : bonus ? (store.bonus ??= {})
  : extra ? ((store.extra ??= {})[extra] ??= {})
  : archive ? (store.archive ??= {}) : store.days);
// Doesn't count toward points: archive games.
const forFun = () => archive;
const FIRST_DAY = new Date(EPOCH).toISOString().slice(0, 10);
function dateOf(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }

// ---- Bonus round (?bonus=1) ------------------------------------------------------
// An optional extra puzzle every day, on top of the daily category pick:
// weekdays have a theme ("Musicians Monday"), weekends "In the news": people
// whose Wikipedia views spiked last week (people.json "news", from the weekly
// refresh, so a week behind), worth ×2. If a week has no news list, the
// weekend falls back to the "Weekend challenge" (least-looked-up people, ×4).
// 10 guesses, so a win is worth up to 10 × the multiplier. Bonus points add to
// your total, but bonus games don't count as daily wins or toward streaks.
// Saved separately in store.bonus.
// Holidays swap the theme for a holiday one, and a second bonus round,
// "Born on this day" (?bonus=born, saved in store.born), has a mystery person
// born on today's date. Both come from themes.js.
let bonus = false; // false, 'theme' (?bonus=1) or 'born' (?bonus=born)
let maxGuesses = MAX_GUESSES;
const THEMES = {
  1: { cat: 'musicians', name: 'Musicians Monday' },
  2: { cat: 'sports', name: 'Sports Tuesday' },
  3: { cat: 'writers', name: 'Writers\' Wednesday' },
  4: { cat: 'scientists', name: 'Thinkers\' Thursday' },
  5: { cat: 'movies', name: 'Film Friday' },
};
function bonusCategory(k) {
  return bonus === 'born' ? birthdayCategory(data, k) : themeCategory(k);
}
function themeCategory(k) {
  const holiday = holidayCategory(data, k);
  if (holiday) return holiday;
  const theme = THEMES[dateOf(k).getDay()];
  const base = theme && data.categories.find((c) => c.id === theme.cat);
  if (base) return { ...base, id: `bonus-${base.id}`, name: theme.name, themeOf: base.name, bonus: true };
  const allJobs = [...new Set(data.categories.filter((c) => !c.retired).flatMap((c) => c.mainOccupations))];
  if (data.news?.people?.length) {
    return {
      id: 'bonus-news', name: 'In the news', themeOf: 'people in the news last week',
      tier: 'medium', multiplier: 2, bonus: true, weekend: true,
      people: data.news.people.filter((id) => peopleById.has(id)),
      mainOccupations: allJobs,
    };
  }
  // Weekend challenge: the least-viewed quarter of everyone in the game.
  const ids = new Set(data.categories.filter((c) => !c.retired).flatMap((c) => c.people));
  const people = data.people.filter((p) => ids.has(p.id)).sort((a, b) => (a.views ?? 0) - (b.views ?? 0));
  return {
    id: 'bonus-weekend', name: 'Weekend challenge', themeOf: 'least-known people in the game',
    tier: 'hard', multiplier: 4, bonus: true, weekend: true,
    people: people.slice(0, Math.max(50, Math.floor(people.length / 4))).map((p) => p.id),
    mainOccupations: allJobs,
  };
}
function bonusAnswer(cat, k) {
  // Never the same person as one of the day's three regular answers.
  // The birthday round also avoids the themed bonus round's answer.
  const skip = new Set(dailyPuzzle(data, k).map((x) => x.answer));
  if (cat.born) {
    const theme = themeCategory(k);
    skip.add(store.bonus?.[k]?.answer ?? pickAnswer(theme, k, skip));
  }
  return pickAnswer(cat, k, skip); // cat.id ("bonus-…") gives its own order
}
// Links to today's bonus rounds, leaving out the one being played.
function bonusLink() {
  const links = document.createDocumentFragment();
  const status = (b) => (b?.done ? (b.won ? ` · won in ${b.guesses.length}, +${b.points} points` : ' · played') : '');
  if (bonus !== 'theme') {
    const cat = themeCategory(key);
    links.append(el('p', { class: 'bonus-link' },
      el('a', { href: './?bonus=1' }, `${cat.holiday ? '' : '🎁 '}Bonus round: ${cat.name}`),
      ` · ${BONUS_GUESSES} guesses, up to ${BONUS_GUESSES * cat.multiplier} points${status(store.bonus?.[key])}`));
  }
  const born = bonus !== 'born' && birthdayCategory(data, key);
  if (born) {
    links.append(el('p', { class: 'bonus-link' },
      el('a', { href: './?bonus=born' }, `${born.name} (${born.date})`),
      ` · ${BONUS_GUESSES} guesses, up to ${BONUS_GUESSES * born.multiplier} points${status(store.born?.[key])}`));
  }
  return links;
}

async function init() {
  const res = await fetch('data/people.json');
  data = await res.json();
  // Show each person by their English Wikipedia article title, not their
  // Wikidata label: labels are sometimes vandalised ("Niki pls" for Niki
  // Lauda, "Andy Murray Bartoli") or odd ("Miley", "Αrda Güler" spelt with a
  // Greek A, so typing "arda" found nothing). Search matches either one.
  for (const p of data.people) {
    const title = (p.wiki ?? '').replace(/\s*\([^)]*\)$/, '');
    if (title && title !== p.name) { p.label = p.name; p.name = title; }
    // One country, one name, so the same citizenship always matches.
    p.country = COUNTRY_ALIASES[p.country] ?? p.country;
    p.countries = [...new Set(p.countries.map((c) => COUNTRY_ALIASES[c] ?? c))];
  }
  peopleById = new Map(data.people.map((p) => [p.id, p]));
  store = load();
  key = TODAY;
  const wantBonus = new URLSearchParams(location.search).get('bonus');
  bonus = wantBonus === 'born' ? 'born' : wantBonus != null ? 'theme' : false;
  // No birthdays in the data (or none today): back to the daily puzzle.
  if (bonus === 'born' && !birthdayCategory(data, TODAY)) { location.replace('./'); return; }
  if (bonus) maxGuesses = BONUS_GUESSES;
  const asked = new URLSearchParams(location.search).get('day');
  // An extra category is only open once today's first pick is finished, and
  // only for one of today's other two categories. Anything else goes back to
  // the daily puzzle.
  const wantExtra = new URLSearchParams(location.search).get('extra');
  if (!bonus && wantExtra) {
    if (!otherCategories().some((c) => c.id === wantExtra)) { location.replace('./'); return; }
    // Once a category is started it must be finished before another one opens.
    const unfinished = otherCategories().find((c) => c.id !== wantExtra && extraGame(c.id) && !extraGame(c.id).done);
    if (unfinished) { location.replace(`./?extra=${encodeURIComponent(unfinished.id)}`); return; }
    extra = wantExtra;
  }
  if (!bonus && !extra && /^\d{4}-\d{2}-\d{2}$/.test(asked ?? '') && asked >= FIRST_DAY && asked < TODAY) {
    key = asked;
    // A past day already finished as the daily puzzle is shown as it was played.
    archive = !store.days[key]?.done;
  }
  day = book()[key];

  const params = new URLSearchParams(location.search);
  const friend = params.get('friend');
  const friendCat = dailyPuzzle(data, key).find((x) => x.category.id === params.get('cat'))?.category;
  if (friendCat && /^([1-7]|X)$/.test(friend ?? '')) {
    // Older links have no clue count: treat that as unknown, not as zero.
    const clues = /^[0-9]$/.test(params.get('clues') ?? '') ? params.get('clues') : null;
    challenge = { cat: friendCat.id, friend, clues };
    if (day?.category === challenge.cat && !day.challenge) { setChallenge(day); save(); }
  }

  $('#built-at').textContent = new Date(data.builtAt).toLocaleDateString(undefined, { dateStyle: 'long' });
  $('#subtitle').textContent = `Puzzle #${puzzleNumber(key)} · ${dateOf(key).toLocaleDateString(undefined, { dateStyle: 'full' })}`;
  if (extra) {
    $('#archive-note').hidden = false;
    $('#archive-note').replaceChildren(
      el('b', {}, 'Extra category. '),
      'Its points add to your total, but only your first pick each day counts for your streak. ',
      el('a', { href: './' }, 'Back to your daily puzzle'),
    );
  }
  if (key !== TODAY) {
    $('#title').textContent = `Past puzzle #${puzzleNumber(key)}`;
    $('#archive-note').hidden = false;
    $('#archive-note').replaceChildren(
      el('b', {}, 'Past puzzle. '),
      archive ? 'Archive games are just for fun: they don\'t count toward your points, streak or stats. ' : 'You played this one on the day. ',
      el('a', { href: './' }, 'Back to today\'s puzzle'),
    );
  }

  awardBadges(); // badges already earned by games saved before badges existed
  setupTabs();
  setupSearch();
  setupReports();
  if (bonus) {
    $('#bonus-note').hidden = false;
    $('#bonus-note').replaceChildren(el('b', {}, bonus === 'born' ? `${bonusCategory(key).name}. ` : '🎁 Bonus round. '),
      bonus === 'born' ? 'They could be from any category. ' : '',
      `An extra puzzle with ${BONUS_GUESSES} guesses. Its points add to your total, but it doesn't change your daily streak. `,
      el('a', { href: './' }, 'Back to the daily puzzle'));
    startCategory(bonusCategory(key).id, !day?.category);
  } else if (extra) startCategory(extra, !day?.category);
  else if (day?.category) startCategory(day.category, false);
  else showChooser();
  // ./?tab=archive opens a tab directly (used by "Play another past puzzle").
  const wanted = new URLSearchParams(location.search).get('tab');
  if (wanted) document.querySelector(`.tab[data-tab="${CSS.escape(wanted)}"]`)?.click();
}

function showChooser() {
  $('#choose').hidden = false;
  $('#play').hidden = true;
  $('#search').hidden = true;
  const list = $('#category-list');
  list.replaceChildren();
  showChallengeNote();
  for (const { category: c } of dailyPuzzle(data, key)) {
    const picked = challenge?.cat === c.id;
    list.append(
      el('button', { class: `category-card${picked ? ' is-challenge' : ''}`, type: 'button', onclick: () => startCategory(c.id, true) },
        picked ? el('span', { class: 'category-card__badge' }, '⚔️ Your friend\'s pick') : '',
        el('span', { class: 'category-card__name' }, c.name),
        el('span', {}, el('span', { class: `tier tier--${c.tier}` }, `${cap(c.tier)} · ×${c.multiplier} points`)),
        el('span', { class: 'category-card__meta' }, `${c.people.length} possible people`),
      ),
    );
  }
  // The bonus round is only for today (its link always opens today's), so a
  // past puzzle doesn't advertise it.
  $('#bonus-teaser').replaceChildren(key === TODAY ? bonusLink() : '');
}

function startCategory(categoryId, isNew) {
  // A daily category is labelled and scored by that day's answer (daily.js).
  category = bonus ? bonusCategory(key)
    : dailyPuzzle(data, key).find((x) => x.category.id === categoryId)?.category ?? data.categories.find((c) => c.id === categoryId);
  if (!category) { delete book()[key]; save(); return showChooser(); }
  // The answer comes from the fixed daily schedule in people.json. Once a
  // player starts, their answer is also saved, so it never changes for them.
  const scheduled = bonus ? bonusAnswer(category, key) : dailyPuzzle(data, key).find((x) => x.category.id === categoryId)?.answer;
  answer = peopleById.get(day?.answer) ?? peopleById.get(scheduled) ?? peopleById.get(pickAnswer(category, key));
  // Anyone in the category can be guessed, including guess-only people who are
  // never the mystery person (so players can type whoever they think of).
  pool = [...new Set([...category.people, ...(category.alsoGuessable ?? [])])].map((id) => peopleById.get(id)).filter(Boolean);
  if (isNew) {
    day = book()[key] = { category: category.id, tier: category.tier, answer: answer.id, guesses: [], done: false, won: false, points: 0 };
    day.startedAt = Date.now(); // for the anonymous play stats (see sendPlayStats)
    if (challenge?.cat === categoryId) setChallenge(day);
    save();
  }
  showChallengeNote();
  $('#choose').hidden = true;
  $('#play').hidden = false;
  $('#title').textContent = category.name;
  $('#play-lead').replaceChildren(
    key === TODAY ? 'Today\'s mystery person is one of the ' : 'This day\'s mystery person is one of the ',
    // Holiday and birthday themes are written ready to show ("Irish people…").
    el('b', {}, poolName(category)),
    '. ',
    el('span', { class: `tier tier--${category.tier}` }, `${cap(category.tier)} · ×${category.multiplier}`),
    ` Use the search box at the top to make up to ${maxGuesses} guesses.`,
  );
  render();
  resetIdleTimer();
}

function render() {
  const guesses = day.guesses.map((id) => peopleById.get(id)).filter(Boolean);
  const done = day.done;

  // Search box
  $('#search').hidden = done;
  const input = $('#guess-input');
  input.disabled = done;
  if (!done) input.placeholder = `Guess ${guesses.length + 1} of ${maxGuesses}: ${isSmallScreen() ? "type a name" : "search for a person…"}`;

  // Status line
  const left = maxGuesses - guesses.length;
  $('#status').textContent = done
    ? ''
    : `${left} ${left === 1 ? 'guess' : 'guesses'} left.` +
      (wrongCount(guesses) < HINT_AFTER
        ? ` Clues unlock after ${HINT_AFTER} guesses.`
        : clueOptions().some((o) => !hasClue(o.key) && clueReady(o, guesses))
          ? ` Stuck? Pick a clue ${isSmallScreen() ? 'below' : 'in the infobox'}.`
          : '');

  // Guess rows, plus empty rows for the guesses still to come
  const rows = $('#guess-rows');
  closeTip();
  rows.replaceChildren();
  const COLUMNS = columns();
  $('#guess-head').replaceChildren(
    el('th', { scope: 'col' }, '#'), el('th', { scope: 'col' }, 'Person'),
    ...COLUMNS.map((c) => el('th', { scope: 'col', ...(COLUMN_TITLES[c] ? { title: COLUMN_TITLES[c] } : {}) }, COLUMN_HEADS[c])),
  );
  const cellsFor = guesses.map((g) => compare(g, answer, category));
  guesses.forEach((g, i) => {
    const cells = cellsFor[i];
    const isAnswer = g.id === answer.id;
    const tr = el('tr', { class: i === guesses.length - 1 && justGuessed ? 'is-new' : '' },
      el('td', {}, String(i + 1)),
      el('td', { class: `person ${isAnswer ? 'match' : ''}` },
        el('a', { href: wikiUrl(g), target: '_blank', rel: 'noopener' }, g.name),
        el('small', {}, g.description),
      ),
      COLUMNS.map((c) => tile(cells[c])),
    );
    rows.append(tr);
  });
  for (let i = guesses.length; i < maxGuesses && !done; i++) {
    rows.append(el('tr', { class: 'empty' }, el('td', {}, String(i + 1)), el('td', { colspan: COLUMNS.length + 1 }, i === HINT_AFTER && guesses.length < HINT_AFTER ? 'Clues unlock before this guess' : i === HINT2_AFTER && guesses.length < HINT2_AFTER && answer.image && !hasClue('photo') ? 'The blurred photo unlocks before this guess' : '')));
  }

  renderCards(guesses, cellsFor);

  renderInfobox(guesses);
  renderResult(guesses);
  renderQuit();
  justGuessed = false;
}

// Phones: each guess is a card of coloured tiles (one per column), newest
// first. The newest card is open; earlier guesses fold into one-line rows of
// small squares, and a tap opens or folds them.
const CARD_LABELS = COLUMN_HEADS;
let openCards = new Set(); // guess indexes the player has opened
function renderCards(guesses, cellsFor) {
  const COLUMNS = columns();
  const box = $('#guess-cards');
  closeTip();
  if (justGuessed) openCards = new Set();
  const newest = guesses.length - 1;
  const cards = guesses.map((g, i) => {
    const cells = cellsFor[i];
    const isAnswer = g.id === answer.id;
    const open = i === newest || openCards.has(i);
    const toggle = () => { openCards.has(i) ? openCards.delete(i) : openCards.add(i); renderCards(guesses, cellsFor); };
    if (!open) {
      return el('button', { class: 'gfold', type: 'button', 'aria-expanded': 'false', onclick: toggle },
        el('span', { class: 'gfold__num' }, `#${i + 1}`),
        el('span', { class: 'gfold__name' }, g.name),
        el('span', { class: 'gfold__squares', 'aria-hidden': 'true' }, COLUMNS.map((c) => el('i', { class: cells[c].state }))),
        el('span', { class: 'gfold__chev', 'aria-hidden': 'true' }, '▾'),
      );
    }
    return el('div', { class: `gcard${i === newest && justGuessed ? ' is-new' : ''}${isAnswer ? ' is-answer' : ''}` },
      el('div', { class: 'gcard__head' },
        el('span', { class: 'gcard__num' }, `#${i + 1}`),
        el('a', { class: 'gcard__name', href: wikiUrl(g), target: '_blank', rel: 'noopener' }, g.name),
        i === newest
          ? el('span', { class: 'gcard__tag' }, isAnswer ? 'Got it!' : 'Newest')
          : el('button', { class: 'gcard__fold', type: 'button', 'aria-expanded': 'true', onclick: toggle }, 'Fold ▴'),
      ),
      el('div', { class: 'gcard__desc' }, g.description),
      el('div', { class: 'gcard__grid' }, COLUMNS.map((c) => tile(cells[c], CARD_LABELS[c]))),
    );
  }).reverse();
  if (guesses.length > 1 && !day.done) cards.push(el('p', { class: 'gcards__help' }, 'Tap an earlier guess to open it.'));
  box.replaceChildren(...cards);
}

// The mystery person's infobox fills in as facts are matched.
function renderInfobox(guesses) {
  const showAll = day.done;
  const clue = showAll || day.hint;
  const COLUMNS = columns();
  const known = {};
  for (const g of guesses) {
    const cells = compare(g, answer, category);
    // Show what the matching guess revealed, not more (an occupation match
    // reveals that one occupation, not the full list).
    for (const c of COLUMNS) if (cells[c].state === 'match') known[c] = cells[c].text.replace(/ [↑↓←→]$/, '');
  }
  const values = {
    born: formatYear(answer.born),
    gender: answer.gender,
    country: answer.country,
    occupation: mainJobs(answer, category).slice(0, 3).join(', '), // what they're known for, not Wikidata's first three
    status: lifeStatus(answer),
    height: answer.height ? `${answer.height} cm` : '',
    awards: answer.awards ? `${answer.awards} listed` : 'None listed',
    languages: `${answer.sitelinks} Wikipedias`,
  };
  const labels = { ...COLUMN_HEADS, languages: 'Articles in' };

  $('#ib-name').textContent = showAll ? answer.name : 'Mystery person';
  const img = $('#ib-image');
  const caption = $('#ib-caption');
  const bought = boughtClues();
  const fresh = bought.slice(shownCount); // fade in only what was just revealed
  shownCount = bought.length;

  // Photo: hidden until bought as a clue, blurred while playing, sharp once it's over.
  const alt = showAll ? answer.name : 'Blurred photo of the mystery person';
  const shown = img.querySelector('img');
  if ((showAll || hasClue('photo')) && answer.image) {
    const cls = showAll ? '' : 'is-blurred';
    if (shown?.getAttribute('src') === answer.image.src) { shown.alt = alt; shown.className = `fade-in is-loaded ${cls}`; }
    else img.replaceChildren(el('img', { class: `fade-in ${cls}`, src: answer.image.src, alt, onload: (e) => e.target.classList.add('is-loaded') }));
  } else if (!img.querySelector('.infobox__silhouette')) {
    img.replaceChildren(el('div', { class: 'infobox__silhouette', 'aria-hidden': 'true' }));
  }

  if (showAll) {
    if (caption.dataset.state !== 'done') {
      caption.dataset.state = 'done';
      caption.replaceChildren(el('span', {},
        answer.description ? cap(hideDates(answer.description)) : 'No description available.',
        answer.image ? el('span', {}, ' (', el('a', { href: answer.image.page, target: '_blank', rel: 'noopener' }, 'photo'), ')') : '',
      ));
    }
    return renderInfoboxRows(known, values, labels, showAll);
  }
  caption.dataset.state = '';
  const parts = [];
  if (hasClue('first') && day.firstLine === undefined && !loadingFirstLine) loadFirstLine(day, answer);
  // Bought clues, in the order they were bought (the photo shows up top).
  for (const key of bought) {
    const option = clueOptions().find((o) => o.key === key);
    if (!option || key === 'photo') continue;
    const text = key === 'first'
      ? (day.firstLine === undefined ? 'Loading the first line…'
        : day.firstLine || (answer.description ? cap(hideDates(answer.description)) : 'No first line available.'))
      : option.value;
    const box = el('span', { class: `first-line${fresh.includes(key) ? ' fade-in' : ''}` }, el('b', {}, `${option.label}: `), text);
    parts.push(box);
    if (fresh.includes(key)) requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('is-loaded')));
  }
  const menu = clueMenu(guesses);
  if (menu) parts.push(menu);
  caption.replaceChildren(...parts);
  renderInfoboxRows(known, values, labels, showAll);
}

// The clue menu: once unlocked, players pick which clue to buy. Desktop shows
// it in the infobox; on phones a "Get a clue" button beside quit opens the
// same menu up there, since the infobox sits below the guesses.
function clueMenu(guesses, { compact = false } = {}) {
  if (day.done) return null;
  const options = clueOptions().filter((o) => !hasClue(o.key));
  if (!options.length) return null;
  const cost = HINT_COST * category.multiplier;
  const costText = `${cost} ${cost === 1 ? 'point' : 'points'}`;
  const wrong = wrongCount(guesses);
  const box = el('span', { class: 'clue-menu' });
  if (wrong < HINT_AFTER) {
    box.append(
      el('span', { class: 'hint-note' }, `After ${HINT_AFTER} guesses you can buy clues about who this is. Each costs ${costText} if you win.`),
      el('button', { class: 'button button--quiet hint-button', type: 'button', disabled: true }, `💡 Clues after ${HINT_AFTER} guesses`),
    );
    return box;
  }
  box.append(el('span', { class: 'hint-note' }, `Pick a clue. Each one costs ${costText} if you win.`));
  const flash = justGuessed && wrong === HINT_AFTER;
  for (const o of options) {
    const ready = clueReady(o, guesses);
    box.append(el('button', {
      class: `button button--quiet hint-button${ready && flash ? ' is-flashing' : ''}`,
      type: 'button',
      disabled: !ready,
      onclick: () => buyClue(o.key, { scroll: compact }),
    }, ready ? `${o.icon} ${o.label}` : `${o.icon} ${o.label} after ${o.after} guesses`));
  }
  return box;
}

// Phones: after buying, bring the infobox (where the clue appears) into view.
function scrollToInfobox() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#infobox').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
}

function renderInfoboxRows(known, values, labels, showAll) {
  $('#ib-rows').replaceChildren(
    ...columns().map((c) => {
      const show = showAll || known[c];
      return el('tr', {},
        el('th', { scope: 'row' }, labels[c]),
        el('td', { class: known[c] ? 'known' : show ? '' : 'unknown' }, showAll ? values[c] : known[c] ?? '?'),
      );
    }),
  );
}

// " (−4 for clues)" after a win's points, when clues lowered them.
function hintCostText() {
  const cost = winPoints(day.guesses.length, 0) - day.points;
  return cost > 0 ? ` (−${cost} for ${hintLevel() === 1 ? 'the clue' : 'clues'})` : '';
}

function renderResult(guesses) {
  const box = $('#result');
  if (!day.done) { box.hidden = true; return; }
  box.hidden = false;
  box.className = `result ${day.won ? 'is-win' : 'is-loss'}`;
  const grid = guesses.map((g) => {
    const cells = compare(g, answer, category);
    const icons = columns().map((c) => ({ match: '🟩', close: '🟨', miss: '⬜' })[cells[c].state]);
    return icons.join('') + (g.id === answer.id ? ' ✅' : '');
  }).join('\n');
  const headline = day.won
    ? `You got it in ${guesses.length}!${forFun() ? '' : ` +${day.points} points${hintCostText()}`}`
    : day.gaveUp ? 'You gave up on this one' : 'Out of guesses';
  const shareText = resultShareText(grid);

  // Share: the phone's share sheet where there is one, otherwise copy.
  // The grid has colours only, never names, so it doesn't spoil the answer.
  const copyBtn = el('button', { class: 'button button--quiet', type: 'button', onclick: () => copyResult(shareText, copyBtn) }, '📋 Copy');
  const shareBtn = el('button', { class: 'button', type: 'button', onclick: async () => {
    if (navigator.share) {
      try { await navigator.share({ text: shareText }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    copyResult(shareText, shareBtn);
  } }, '📤 Share result');

  box.replaceChildren(
    el('h2', {}, headline),
    el('p', {}, 'The answer was ', el('a', { href: wikiUrl(answer), target: '_blank', rel: 'noopener' }, el('b', {}, answer.name)),
      answer.description ? `, ${answer.description}.` : '.'),
    // The payoff: go read about the person on Wikipedia.
    el('p', { class: 'result__read' }, el('a', { class: 'button read-button', href: wikiUrl(answer), target: '_blank', rel: 'noopener' }, `📖 Read the article about ${answer.name}`)),
    funFact(),
    challengeVerdict(),
    newBadgesBox(),
    el('pre', {}, grid),
    el('p', { class: 'result__share' }, shareBtn, ' ', navigator.share ? copyBtn : '', ' ', bonus ? '' : challengeButton(), ' ', key !== TODAY ? el('a', { href: './?tab=archive' }, 'Play another past puzzle') : bonus || otherCategories().some((c) => !extraGame(c.id)?.done) ? '' : el('span', { class: 'category-card__meta' }, 'Three new categories at midnight.')),
    key === TODAY ? nextPuzzleLine() : '',
    easyOffer(),
    bonus || key !== TODAY ? '' : otherCategoriesBox(),
    key !== TODAY ? '' : bonusLink(),
    installOffer(),
    reminderBox(),
    el('ul', { class: 'result__links' },
      el('li', {}, el('a', { href: editUrl(answer), target: '_blank', rel: 'noopener' }, `Improve ${answer.name}'s Wikipedia article`)),
      el('li', {}, el('a', { href: `https://www.wikidata.org/wiki/${answer.id}`, target: '_blank', rel: 'noopener' }, 'Check or fix these facts on Wikidata')),
      el('li', {}, el('a', { href: 'https://donate.wikimedia.org/', target: '_blank', rel: 'noopener' }, 'Donate to Wikipedia')),
      el('li', {}, el('button', { class: 'linklike', type: 'button', onclick: () => openReport() }, 'Report a problem')),
    ),
  );
}

// ---- Streak and "next puzzle in" countdown -------------------------------------
// Under a finished game of today: the daily streak (first pick only) and a
// countdown to the next puzzle, which starts at local midnight.
let countdownTimer = null;
function untilMidnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next - now;
}
function countdownText(ms) {
  const mins = Math.ceil(ms / 60000);
  const h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}
function nextPuzzleLine() {
  const { streak } = streaks();
  const time = el('b', {}, countdownText(untilMidnight()));
  const line = el('p', { class: 'result__next' },
    streak ? `🔥 ${streak}-day streak · ` : '',
    '⏰ Next puzzle in ', time);
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    if (!line.isConnected) { clearInterval(countdownTimer); return; }
    if (todayKey() !== TODAY) {
      clearInterval(countdownTimer);
      line.replaceChildren('⏰ A new puzzle is ready. ', el('a', { href: './' }, 'Play it now'));
      return;
    }
    time.textContent = countdownText(untilMidnight());
  }, 20000);
  return line;
}

// ---- Today's other categories -------------------------------------------------
// After the first pick of the day is finished, the other two open up as extra
// games (no points). Empty until then.
function otherCategories() {
  const first = store.days[TODAY];
  if (!first?.done) return [];
  return dailyPuzzle(data, TODAY).map((x) => x.category).filter((c) => c.id !== first.category);
}
function extraGame(catId) { return store.extra?.[catId]?.[TODAY]; }
function extraLink(c) {
  const u = new URLSearchParams({ extra: c.id });
  // Keep a friend's challenge for that category, so the games can be compared.
  if (challenge?.cat === c.id) {
    u.set('cat', c.id); u.set('friend', challenge.friend);
    if (challenge.clues != null) u.set('clues', challenge.clues);
  }
  return `./?${u}`;
}
function otherCategoriesBox() {
  // The Easy category offered after a loss is shown on its own above, not here too.
  const offered = easyOfferCategory()?.id;
  const others = otherCategories().filter((c) => c.id !== (extra ?? '') && c.id !== offered);
  if (!others.length) return '';
  const first = data.categories.find((c) => c.id === store.days[TODAY].category);
  // The same boxes as the first screen. Each opens that category as an extra game.
  return el('div', { class: 'more-categories' },
    el('h3', { class: 'more-categories__title' }, extra ? 'Today\'s other categories' : 'Want more? Play today\'s other categories'),
    el('p', { class: 'category-card__meta' }, 'Their points add to your total. Your streak only follows your first pick.'),
    el('div', { class: 'category-list' }, ...others.map((c) => {
      const g = extraGame(c.id);
      const status = !g ? `${c.people.length} possible people` : !g.done ? 'In progress: keep playing'
        : g.won ? `Won in ${g.guesses.length}, +${g.points} points` : g.gaveUp ? 'You gave up' : 'Out of guesses';
      return el('a', { class: `category-card${g?.done ? ' is-done' : ''}`, href: extraLink(c) },
        el('span', { class: 'category-card__name' }, c.name),
        el('span', {}, el('span', { class: `tier tier--${c.tier}` }, `${cap(c.tier)} · ×${c.multiplier} points`)),
        el('span', { class: 'category-card__meta' }, status));
    })),
    extra && first ? el('p', { class: 'more-categories__back' }, el('a', { href: './' }, `Back to your daily pick (${first.name})`)) : '',
  );
}

// Easy mode: after quitting or running out of guesses on today's Medium or
// Hard category, offer today's Easy category straight away (if it hasn't been
// played yet), so the day doesn't end on a loss. The lost game still counts as
// a loss; an Easy win scores at ×1 like any Easy game.
function easyOfferCategory() {
  if (bonus || key !== TODAY || !day?.done || day.won || category.tier === 'easy') return null;
  return otherCategories().find((c) => c.tier === 'easy' && c.id !== category.id && !extraGame(c.id)) ?? null;
}
function easyOffer() {
  const easy = easyOfferCategory();
  if (!easy) return '';
  return el('div', { class: 'easy-offer' },
    el('h3', { class: 'easy-offer__title' }, 'Try an easy one instead?'),
    el('p', { class: 'category-card__meta' }, `${category.name} was a tough one. Today's Easy category is a good way to end the day on a win. Its points add to your total.`),
    el('a', { class: 'category-card', href: extraLink(easy) },
      el('span', { class: 'category-card__name' }, easy.name),
      el('span', {}, el('span', { class: 'tier tier--easy' }, `Easy · ×${easy.multiplier} points`)),
      el('span', { class: 'category-card__meta' }, `${easy.people.length} possible people`)),
  );
}

// ---- Challenge a friend -----------------------------------------------------------
function cluesText(n) { return `${n} ${n === 1 ? 'clue' : 'clues'}`; }
function friendText(f, clues = null) {
  if (f === 'X') return 'didn\'t get it';
  const used = clues == null ? '' : Number(clues) ? ` with ${cluesText(Number(clues))}` : ' with no clues';
  return `got it in ${f} ${f === '1' ? 'guess' : 'guesses'}${used}`;
}
function setChallenge(d) {
  d.challenge = challenge.friend;
  if (challenge.clues != null) d.challengeClues = challenge.clues;
}

function showChallengeNote() {
  const note = $('#challenge-note');
  note.hidden = !challenge;
  if (!challenge) return;
  const cat = data.categories.find((c) => c.id === challenge.cat);
  if (!day?.category) {
    note.replaceChildren(el('b', {}, '⚔️ You\'ve been challenged! '),
      `A friend played ${cat.name.toLowerCase()} and ${friendText(challenge.friend, challenge.clues)}. Pick ${cat.name} below to play the same puzzle and see who does better.`);
  } else if (day.category !== challenge.cat) {
    note.replaceChildren(el('b', {}, '⚔️ Challenge: '),
      `your friend played ${cat.name.toLowerCase()} and ${friendText(challenge.friend, challenge.clues)}, but you picked a different category. `,
      key !== TODAY ? 'Your games can\'t be compared.'
        : otherCategories().some((c) => c.id === cat.id) ? el('a', { href: extraLink(cat) }, `Play ${cat.name} too to compare`)
        : 'Finish yours, then you can play theirs too to compare.');
  } else if (!day.done) {
    note.replaceChildren(el('b', {}, '⚔️ Challenge: '), `your friend ${friendText(challenge.friend, challenge.clues)}. Can you beat them?`);
  } else note.hidden = true; // the result box shows the comparison
}

// Who did better: fewer guesses wins; a loss or quit is worst. When both got
// it in the same number of guesses, fewer clues wins (if the link says how
// many the friend used; older links don't).
function challengeVerdict() {
  const f = day.challenge;
  if (!f) return '';
  const theirClues = day.challengeClues ?? null;
  const mine = day.won ? day.guesses.length : 99;
  const theirs = f === 'X' ? 99 : Number(f);
  let diff = mine - theirs;
  if (!diff && day.won && theirClues != null) diff = hintLevel() - Number(theirClues);
  const myClues = theirClues != null ? (hintLevel() ? ` with ${cluesText(hintLevel())}` : ' with no clues') : '';
  const you = day.won ? `you got it in ${day.guesses.length}${myClues}` : 'you didn\'t get it';
  const verdict = diff < 0 ? 'You win! 🏆' : diff > 0 ? 'Your friend wins this one.' : 'It\'s a tie!';
  return el('p', { class: 'challenge-result' }, el('b', {}, '⚔️ Challenge: '), `Your friend ${friendText(f, theirClues)}, ${you}. ${verdict}`);
}

// A link to this exact puzzle (day and category) with your result in it.
// It never contains the answer.
function challengeButton() {
  const u = new URL('./', location.href);
  u.search = new URLSearchParams({ day: key, cat: category.id, friend: day.won ? String(day.guesses.length) : 'X', clues: String(hintLevel()) });
  const clueNote = day.won && hintLevel() ? ` (with ${cluesText(hintLevel())})` : '';
  const text = `Daily people puzzle #${puzzleNumber(key)} · ${category.name}: I ${day.won ? `got it in ${day.guesses.length}${clueNote}` : 'didn\'t get it'}. Can you beat me?`;
  const btn = el('button', { class: 'button button--quiet', type: 'button', onclick: async () => {
    if (navigator.share) {
      try { await navigator.share({ text, url: u.href }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text}\n${u.href}`); btn.textContent = '✓ Link copied! Send it to a friend'; }
    catch { btn.textContent = 'Could not copy'; }
    setTimeout(() => { btn.textContent = '⚔️ Challenge a friend'; }, 2500);
  } }, '⚔️ Challenge a friend');
  return btn;
}

// ---- "Did you know?" ------------------------------------------------------------
// After the game, a fact from the start of the person's Wikipedia article.
// It is fetched from Wikipedia's public page-summary API only once the answer
// is shown, so it can never spoil the puzzle. If it fails, nothing is shown.
const factCache = new Map();
const API_USER_AGENT = 'DailyPeoplePuzzle/1.0 (https://wiki-game-swart.vercel.app; independent game using Wikipedia data)';

function funFact() {
  const box = el('div', { class: 'fact', hidden: true, 'aria-live': 'polite' });
  const person = answer;
  const show = (text) => {
    if (!text || answer !== person) return;
    box.replaceChildren(el('b', {}, 'Did you know? '), text, ' ', el('a', { href: wikiUrl(person), target: '_blank', rel: 'noopener' }, 'More'));
    box.hidden = false;
  };
  if (factCache.has(person.id)) show(factCache.get(person.id));
  else {
    fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(person.wiki.replaceAll(' ', '_'))}`,
      { headers: { 'Api-User-Agent': API_USER_AGENT } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { const t = pickFact(j?.extract); factCache.set(person.id, t); show(t); })
      .catch(() => {});
  }
  return box;
}

// The first sentence of an article mostly repeats the short description, so
// prefer the sentences after it (up to about 280 characters).
function pickFact(extract) {
  if (!extract) return '';
  const sentences = extract
    .replace(/\s+/g, ' ')
    // Split after . ! ? followed by a space and a capital letter, but not after
    // initials or common abbreviations (J. R. R., Jr., U.S., St., c.).
    .split(/(?<!\b(?:[A-Z]|Jr|Sr|Dr|Mr|Mrs|Ms|St|Mt|vs|c|ca|U\.S|U\.K|No)\.)(?<=[.!?])\s+(?=[A-Z"“(])/)
    .map((x) => x.trim())
    .filter(Boolean);
  const rest = sentences.slice(1);
  if (!rest.length) return sentences[0] ?? '';
  let out = rest[0];
  for (const next of rest.slice(1)) {
    if ((out + ' ' + next).length > 280) break;
    out += ' ' + next;
  }
  return out.length > 400 ? out.slice(0, 397).replace(/\s+\S*$/, '') + '…' : out;
}

// The text behind "Share result", Wordle style: score first, then the colour
// grid (never names, so it doesn't spoil the answer), then a link that opens
// this same puzzle as a challenge, so a friend lands on the same category and
// their link preview shows it.
//
//   Daily people puzzle #13 · Footballers (×1) · 3/7
//   +3 points · 💡 1 clue · 🔥 4-day streak
//   🟨⬜🟩⬜🟨⬜
//   🟩🟩🟩🟩🟩🟩 ✅
//   Can you beat me? https://…/?day=2026-12-13&cat=football&friend=3
function resultShareText(grid) {
  const score = day.won ? `${day.guesses.length}/${maxGuesses}` : day.gaveUp ? 'gave up' : `X/${maxGuesses}`;
  const tag = archive ? ' (archive)' : extra ? ' (extra)' : bonus ? ' (bonus)' : '';
  const clues = hintLevel() ? `💡 ${hintLevel()} ${hintLevel() === 1 ? 'clue' : 'clues'}` : '';
  // The streak only follows the day's first pick, like the Stats tab.
  const streak = !bonus && !extra && !archive && day.won ? streaks().streak : 0;
  const details = [
    forFun() || !day.won ? '' : `+${day.points} ${day.points === 1 ? 'point' : 'points'}`,
    clues,
    streak >= 2 ? `🔥 ${streak}-day streak` : '',
  ].filter(Boolean).join(' · ');
  return [
    `Daily people puzzle #${puzzleNumber(key)}${tag} · ${category.name} (×${category.multiplier}) · ${score}`,
    details,
    grid,
    `${day.won ? 'Can you beat me?' : 'Can you get it?'} ${shareLink()}`,
  ].filter(Boolean).join('\n');
}

// A link to this exact puzzle with your result in it (the same kind of link as
// "Challenge a friend"). The bonus round has no such link: it opens the game.
function shareLink() {
  if (bonus) return `${location.origin}/`;
  const u = new URL('/', location.origin);
  u.search = new URLSearchParams({ day: key, cat: category.id, friend: day.won ? String(day.guesses.length) : 'X', clues: String(hintLevel()) });
  return u.href;
}

async function copyResult(text, btn) {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = '✓ Copied! Paste it anywhere'; }
  catch { btn.textContent = 'Could not copy'; }
  setTimeout(() => { btn.textContent = label; }, 2500);
}

let justGuessed = false;
// ---- Clues ----------------------------------------------------------------------
// Clues are only ever shown when bought. After 3 wrong guesses the player can
// pick any of these, in any order:
//   - the first line of the person's Wikipedia article, with the name and
//     dates hidden (fetched when bought, then saved);
//   - up to 3 clues about who they are, which depend on the category: a film
//     for an actor, a team for an athlete, an album for a singer, an office
//     for a leader (people.json `clues`, made by scripts/clues.mjs);
//   - after 5 wrong guesses, a blurred photo (it stays blurred).
// day.clues lists the bought clues in order. Older saved games used
// day.hints (1 = first line, 2 = first line and photo) or day.hint = true.
let shownCount = 0;
// A win scores (guesses left + 1), minus HINT_COST for each clue bought,
// times the category multiplier. A win is always worth at least 1 × multiplier.
function winPoints(guessCount, hints) {
  return Math.max(1, maxGuesses + 1 - guessCount - hints * HINT_COST) * category.multiplier;
}

function boughtClues() {
  if (day.clues) return day.clues;
  const level = day.hints ?? (day.hint ? 2 : 0);
  return ['first', 'photo'].slice(0, level);
}
function hasClue(key) { return boughtClues().includes(key); }
function hintLevel() { return boughtClues().length; }
function wrongCount(guesses) { return guesses.filter((g) => g.id !== answer.id).length; }

// The clues on offer for today's answer.
function clueOptions() {
  const options = [{ key: 'first', icon: '📖', label: 'First line', after: HINT_AFTER }];
  // A clue whose value repeats an earlier one is left out (Lenny Kravitz's
  // album and song are both "Are You Gonna Go My Way"): it would cost points
  // and tell nothing new. Keys keep their place, so saved games still match.
  const seen = new Set();
  (answer.clues ?? []).forEach(([label, value], i) => {
    const v = normalize(value);
    if (!seen.has(v)) options.push({ key: `c${i}`, icon: '💡', label, value, after: HINT_AFTER });
    seen.add(v);
  });
  if (answer.image) options.push({ key: 'photo', icon: '📷', label: 'Blurred photo', after: HINT2_AFTER });
  return options;
}
function clueReady(option, guesses) { return wrongCount(guesses) >= option.after; }

function buyClue(key, { scroll = false } = {}) {
  const guesses = day.guesses.map((id) => peopleById.get(id)).filter(Boolean);
  const option = clueOptions().find((o) => o.key === key);
  if (day.done || !option || hasClue(key) || !clueReady(option, guesses)) return;
  day.clues = [...boughtClues(), key];
  day.hints = day.clues.length; // kept for the "No help needed" badge
  day.hint = true;
  clueMenuOpen = false;
  save();
  render();
  if (scroll) scrollToInfobox();
}

let loadingFirstLine = false;
async function loadFirstLine(d, person) {
  loadingFirstLine = true;
  try {
    const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(person.wiki.replaceAll(' ', '_'))}`,
      { headers: { 'Api-User-Agent': API_USER_AGENT } });
    const j = r.ok ? await r.json() : null;
    d.firstLine = redactFirstLine(j?.extract_html || j?.extract || '', person);
  } catch { d.firstLine = ''; }
  loadingFirstLine = false;
  save();
  if (d === day) render();
}

// The article's first sentence, with the name, any (bracketed) part such as
// dates or pronunciation, and every word of the name blacked out.
const BLOCK = '█████';
function redactFirstLine(html, person) {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<div>${html.replace(/<b>[\s\S]*?<\/b>/g, BLOCK)}</div>`, 'text/html');
  let text = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  // Drop bracketed parts, innermost first (dates, pronunciation, other names).
  for (let i = 0; i < 3; i++) text = text.replace(/\s*\([^()]*\)/g, '');
  const first = text.split(/(?<!\b(?:[A-Z]|Jr|Sr|Dr|Mr|Mrs|Ms|St|Mt|vs|c|ca|U\.S|U\.K|No)\.)(?<=[.!?])\s+(?=[A-Z"“])/)[0] ?? '';
  const words = new Set([...person.name.split(/[\s,-]+/), ...person.wiki.split(/[\s,()-]+/)]
    .map((w) => w.replace(/[^\p{L}'’]/gu, ''))
    .filter((w) => w.length >= 3));
  let out = first;
  for (const w of words) out = out.replace(new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s|’s)?(?![\\p{L}])`, 'giu'), BLOCK);
  out = out.replace(new RegExp(`${BLOCK}(?:[\\s,]*${BLOCK})+`, 'g'), BLOCK);
  return out.length > 320 ? out.slice(0, 317).replace(/\s+\S*$/, '') + '…' : out;
}

function makeGuess(person) {
  if (day.done || day.guesses.includes(person.id)) return;
  day.guesses.push(person.id);
  (day.times ??= []).push(Date.now());
  idlePrompt = false;
  resetIdleTimer();
  justGuessed = true;
  if (person.id === answer.id) {
    day.done = true; day.won = true;
    day.points = winPoints(day.guesses.length, hintLevel());
  } else if (day.guesses.length >= maxGuesses) {
    day.done = true; day.won = false; day.points = 0;
  }
  save();
  if (day.done) sendPlayStats(day.won ? 'won' : 'lost');
  if (day.done && !forFun()) newBadges = awardBadges();
  render();
  if (day.done) $('#result').scrollIntoView({ behavior: 'smooth', block: 'center' });
  else showNewestGuess();
}

// On phones, after a guess bring the new card (always first) into view:
// close the on-screen keyboard and scroll the card to just below the pinned
// search box.
function showNewestGuess() {
  if (!isSmallScreen()) return;
  const row = $('#guess-cards > :first-child');
  if (!row) return;
  $('#guess-input').blur();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Scroll the page itself (not scrollIntoView, which on phones can move only
  // the zoomed "visual" viewport while the keyboard is closing), after a beat
  // so the keyboard has started to close.
  setTimeout(() => {
    const header = $('.site-header').getBoundingClientRect().bottom;
    const box = row.getBoundingClientRect();
    const top = window.scrollY + box.top - header - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  }, 150);
}

// ---- Tile explanations ----------------------------------------------------------
// One guess tile. Yellow tiles explain themselves on a tap. Tiles with more
// to see (other citizenships, other genders) show a softly pulsing badge
// ("+1", "+2", or "i" for a note on how gender is compared); tap and
// hold reveals the rest. On a tile that isn't yellow a plain tap does too.
// With a label it is a phone card tile (a div with the label above the
// value); without one it is a cell of the desktop table.
const HOLD_MS = 450;
function tile(cell, label) {
  const close = cell.state === 'close';
  const more = cell.more || '';
  const tag = label ? 'div' : 'td';
  const base = label ? `tile ${cell.state}` : `${cell.state}${cell.wrap ? ' wrap' : ''}`;
  const content = label ? [el('b', {}, label), el('span', { class: 'tile__text' }, cell.text)] : [cell.text];
  if (!close && !more) return el(tag, { class: base }, ...content);
  const tap = close ? cell.why : more;
  let timer = null, held = false;
  const td = el(tag, {
    class: `${base} is-explained${more ? ' has-more' : ''}`,
    tabindex: '0', role: 'button',
    'aria-label': [cell.text, close ? cell.why : '', more].filter(Boolean).join('. '),
    onpointerdown: (e) => {
      if (!more || (e.pointerType === 'mouse' && e.button !== 0)) return;
      held = false;
      clearTimeout(timer);
      timer = setTimeout(() => { held = true; td.classList.add('is-held'); openTip(td, more); }, HOLD_MS);
    },
    onpointerup: () => { clearTimeout(timer); td.classList.remove('is-held'); },
    onpointerleave: () => clearTimeout(timer),
    onpointercancel: () => clearTimeout(timer),
    oncontextmenu: (e) => { if (more) e.preventDefault(); }, // no long-press menu on phones
    onclick: (e) => {
      if (held) { held = false; return; } // the hold already showed it
      toggleTip(e.currentTarget, tap);
    },
    // Keyboard: Enter or Space shows everything there is for this tile.
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleTip(e.currentTarget, [close ? cell.why : '', more].filter(Boolean).join(' '));
      }
    },
  }, ...content, more ? el('span', { class: 'more-mark', 'aria-hidden': 'true' }, cell.extra > 0 ? `+${cell.extra}` : 'i') : '');
  return td;
}
function openTip(cell, text) { closeTip(); toggleTip(cell, text); }

// Tapping (or clicking) a yellow tile shows in words how close it is, such as
// "5 years away: the mystery person was born 5 years later." Tapping it again,
// tapping anywhere else, scrolling the table or pressing Escape closes it.
let tip = null;
function toggleTip(cell, text) {
  if (tip?.cell === cell) return closeTip();
  closeTip();
  const box = el('div', { class: 'tile-tip', role: 'status' }, text);
  document.body.append(box);
  const r = cell.getBoundingClientRect();
  const w = box.offsetWidth;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), document.documentElement.clientWidth - w - 8);
  box.style.left = `${left + window.scrollX}px`;
  box.style.top = `${r.bottom + window.scrollY + 6}px`;
  box.style.setProperty('--arrow-x', `${Math.min(Math.max(12, r.left + r.width / 2 - left), w - 12)}px`);
  cell.classList.add('is-tipped');
  tip = { cell, box };
}
function closeTip() {
  if (!tip) return;
  tip.box.remove();
  tip.cell.classList.remove('is-tipped');
  tip = null;
}
document.addEventListener('click', (e) => { if (tip && !tip.cell.contains(e.target)) closeTip(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTip(); });
window.addEventListener('resize', closeTip);
document.addEventListener('scroll', (e) => { if (tip && e.target !== document && e.target.contains?.(tip.cell)) closeTip(); }, true);

// Who a category's mystery person is drawn from, ready to go in a sentence:
// "writers and poets", "people in the news last week". Holiday and birthday
// themes are written ready to show ("Irish people…").
function poolName(category) {
  return category.holiday || category.born ? category.themeOf : (category.themeOf ?? category.name).toLowerCase();
}

// ---- Search (typeahead) ------------------------------------------------------
// Kept small on purpose: a long list let players browse candidates after one letter.
const MAX_SUGGESTIONS = 3;
function normalize(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\./g, '').toLowerCase();
}
// "J. K. Rowling" can also be typed "jk rowling".
const joinInitials = (n) => n.replace(/\b([a-z]) (?=[a-z]\b)/g, '$1');
// Edit distance between two short strings, counting a missing, extra or
// wrong letter, or two swapped letters, as one typo ("wiliams", "hnaks").
function editDistance(a, b) {
  let before = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
    }
    before = prev; prev = cur;
  }
  return prev[b.length];
}
// A typed word is "close" to a word of a name when it's one letter off (two
// for long words), counting a half-typed word against the start of the name's.
function nearWord(w, x) {
  if (x.startsWith(w)) return true;
  // Three-letter words ("jon" for John) only count if the first letter is right.
  if (w.length < 3 || (w.length === 3 && w[0] !== x[0])) return false;
  const k = w.length >= 8 ? 2 : 1;
  return [x, x.slice(0, w.length), x.slice(0, w.length + 1)].some((y) => editDistance(w, y) <= k);
}
function setupSearch() {
  const input = $('#guess-input');
  const menu = $('#suggestions');
  let items = [];
  let active = -1;

  const close = () => { menu.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const choose = (p) => { input.value = ''; close(); makeGuess(p); if (!isSmallScreen()) input.focus(); };
  const highlight = (i) => {
    active = i;
    const options = [...menu.querySelectorAll('[role="option"]')]; // not the "Did you mean…" line
    options.forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    if (i >= 0) {
      options[i]?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `sugg-${i}`);
    }
  };

  input.addEventListener('input', () => {
    const q = normalize(input.value.trim());
    if (!q) return close();
    const words = q.split(/\s+/);
    // The shown name or the Wikidata label (see init) may match.
    const named = pool.map((p) => { const n = normalize(p.name); return { p, n, alt: normalize(p.label ?? ''), ini: joinInitials(n) }; });
    const fresh = named.filter(({ p }) => !day.guesses.includes(p.id));
    const rank = (list) => list
      .sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || a.n.localeCompare(b.n))
      .slice(0, MAX_SUGGESTIONS)
      .map(({ p }) => p);
    const exact = ({ n, alt, ini }) => [n, alt, ini].some((x) => x && words.every((w) => x.includes(w)));
    items = rank(fresh.filter(exact));
    // Nothing matches exactly: offer names one typo away ("robin wiliams").
    let typo = false;
    if (!items.length) {
      items = rank(fresh.filter(({ n }) => { const parts = n.split(/[\s-]+/); return words.every((w) => parts.some((x) => nearWord(w, x))); }));
      typo = items.length > 0;
    }
    // Still nothing: say so, and say when it's someone already guessed
    // (before, "No one called that" made players think they had it wrong).
    const already = items.length ? null
      : named.find((x) => day.guesses.includes(x.p.id) && exact(x))?.p;
    const row = (p, i) => el('li', { id: `sugg-${i}`, class: 'search__item', role: 'option', 'aria-selected': 'false', onmousedown: (e) => { e.preventDefault(); choose(p); } },
      el('span', { class: 'search__item-name' }, p.name),
      el('span', { class: 'search__item-desc' }, hideDates(p.description)),
    );
    menu.replaceChildren(
      ...(items.length
        ? [typo ? el('li', { class: 'search__item search__item--empty', role: 'presentation' }, 'Did you mean…') : null, ...items.map(row)].filter(Boolean)
        : [el('li', { class: 'search__item search__item--empty' }, already ? `You already guessed ${already.name}` : (category.alsoGuessable?.length ? 'No one called that in the game' : `No one called that among ${poolName(category)}`))]),
    );
    menu.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(items.length ? 0 : -1);
  });
  input.addEventListener('keydown', (e) => {
    if (menu.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight(Math.min(active + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(Math.max(active - 1, 0)); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(items[active]); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 100));
}

// ---- Tabs and stats ---------------------------------------------------------
function setupTabs() {
  for (const tab of document.querySelectorAll('.tab[data-tab]')) {
    tab.addEventListener('click', () => {
      for (const t of document.querySelectorAll('.tab[data-tab]')) {
        t.classList.toggle('is-selected', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      }
      for (const p of document.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== tab.dataset.tab;
      const titles = { help: 'How to play', leaderboard: 'Leaderboard', stats: 'Your stats', archive: 'Past puzzles' };
      $('#title').textContent = titles[tab.dataset.tab] ?? (category && day?.category ? category.name : key === TODAY ? "Today's puzzle" : `Past puzzle #${puzzleNumber(key)}`);
      if (tab.dataset.tab === 'stats') renderStats();
      if (tab.dataset.tab === 'leaderboard') renderLeaderboard();
      if (tab.dataset.tab === 'archive') renderArchive();
      setMenuOpen(false);
    });
  }
  // Phones: the tabs open from the ☰ button in the header.
  $('#menu-button').addEventListener('click', (e) => {
    e.stopPropagation();
    setMenuOpen($('#menu-button').getAttribute('aria-expanded') !== 'true');
  });
  $('#report-open').addEventListener('click', () => setMenuOpen(false));
  document.addEventListener('click', (e) => { if (!$('#page-menu').contains(e.target)) setMenuOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenuOpen(false); });
}
function setMenuOpen(open) {
  const button = $('#menu-button'), menu = $('#page-menu');
  if (open) menu.style.setProperty('--menu-top', `${Math.max(0, $('.site-header').getBoundingClientRect().bottom) + 4}px`);
  menu.classList.toggle('is-open', open);
  button.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('.tab.is-selected')?.focus();
}

// ---- Past puzzles (archive) -------------------------------------------------------
function renderArchive() {
  const list = $('#archive-list');
  list.replaceChildren();
  const d = dateOf(TODAY);
  for (d.setDate(d.getDate() - 1); ; d.setDate(d.getDate() - 1)) {
    const k = todayKey(d);
    if (k < FIRST_DAY) break;
    const played = store.days[k]?.done ? store.days[k] : store.archive?.[k];
    const status = !played?.category ? 'Not played'
      : !played.done ? 'In progress'
      : played.won ? `Won in ${played.guesses.length}`
      : played.gaveUp ? 'Gave up' : 'Lost';
    list.append(el('li', {},
      el('a', { href: `./?day=${k}` }, `Puzzle #${puzzleNumber(k)}`),
      ` · ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · `,
      el('span', { class: `archive__status${played?.done ? (played.won ? ' is-won' : ' is-lost') : ''}` }, status),
      store.days[k]?.done ? el('span', { class: 'category-card__meta' }, ' (played on the day)') : '',
    ));
  }
  if (!list.children.length) list.append(el('li', {}, 'No past puzzles yet. Come back tomorrow.'));
}

// ---- Leaderboard (PLACEHOLDER) -------------------------------------------------
// PLACEHOLDER DATA: these players and numbers are made up. There are no
// accounts and no shared scores yet (Francisco chose no log-in for now,
// December 2026, to keep it separate from future ads). Before this becomes a
// real leaderboard, rethink how players are identified and how scores are
// collected. See the GitHub issue "Leaderboard uses placeholder numbers".
const SAMPLE_LEADERBOARD = [
  { name: 'QuizOwl', points: 212, wins: 21, best: 14 },
  { name: 'HistoryBuff88', points: 187, wins: 19, best: 11 },
  { name: 'MarieC', points: 164, wins: 18, best: 9 },
  { name: 'trivia_tom', points: 141, wins: 16, best: 7 },
  { name: 'Lena', points: 118, wins: 14, best: 8 },
  { name: 'guessmaster', points: 97, wins: 12, best: 5 },
  { name: 'pagewalker', points: 76, wins: 10, best: 4 },
  { name: 'Sam_R', points: 54, wins: 8, best: 3 },
  { name: 'nightowl', points: 31, wins: 5, best: 2 },
  { name: 'newbie42', points: 12, wins: 2, best: 1 },
];

function myStats() {
  const days = Object.entries(store.days).filter(([, d]) => d.done).sort(([a], [b]) => a.localeCompare(b));
  const wins = days.filter(([, d]) => d.won);
  const points = days.reduce((s, [, d]) => s + (d.points || 0), 0) + extraPoints();
  let best = 0, run = 0, prev = null;
  for (const [k, d] of days) {
    const n = puzzleNumber(k);
    run = d.won ? (prev !== null && n === prev + 1 ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    prev = d.won ? n : null;
  }
  return { points, wins: wins.length, best };
}

// Points from the bonus round and extra categories, on top of the daily picks.
function extraPoints() {
  const games = [...Object.values(store.bonus ?? {}), ...Object.values(store.born ?? {}), ...Object.values(store.extra ?? {}).flatMap((byDay) => Object.values(byDay))];
  return games.reduce((s, d) => s + (d.points || 0), 0);
}

function renderLeaderboard() {
  const me = { name: 'You', ...myStats(), isMe: true };
  const rows = [...SAMPLE_LEADERBOARD, me].sort((a, b) => b.points - a.points || (a.isMe ? -1 : 1));
  $('#leaderboard-table tbody').replaceChildren(...rows.map((r, i) =>
    el('tr', { class: r.isMe ? 'is-me' : '' },
      el('td', {}, String(i + 1)),
      el('td', {}, r.isMe ? el('b', {}, 'You') : r.name),
      el('td', {}, String(r.points)),
      el('td', {}, String(r.wins)),
      el('td', {}, String(r.best)),
    )));
}

// Win streaks: consecutive puzzle numbers won. The current one must end today
// or yesterday.
function streaks() {
  const days = Object.entries(store.days).filter(([, d]) => d.done).sort(([a], [b]) => a.localeCompare(b));
  let streak = 0, best = 0, run = 0, prev = null;
  for (const [k, d] of days) {
    const n = puzzleNumber(k);
    run = d.won ? (prev !== null && n === prev + 1 ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    prev = d.won ? n : null;
  }
  const lastWin = days.filter(([, d]) => d.won).at(-1);
  if (lastWin && puzzleNumber(TODAY) - puzzleNumber(lastWin[0]) <= 1) streak = run;
  return { streak, best };
}

function renderStats() {
  const days = Object.entries(store.days).filter(([, d]) => d.done).sort(([a], [b]) => a.localeCompare(b));
  const wins = days.filter(([, d]) => d.won);
  const points = days.reduce((s, [, d]) => s + (d.points || 0), 0) + extraPoints();
  const { streak, best } = streaks();
  const rows = [
    ['Puzzles played', days.length],
    ['Wins', `${wins.length}${days.length ? ` (${Math.round((wins.length / days.length) * 100)}%)` : ''}`],
    ['Total points', points],
    ['Bonus rounds won', [...Object.values(store.bonus ?? {}), ...Object.values(store.born ?? {})].filter((d) => d.won).length],
    ['Current streak', streak],
    ['Best streak', best],
  ];
  $('#stats-table tbody').replaceChildren(...rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row', style: 'text-align:left' }, k), el('td', {}, String(v)))));
  renderDistribution(days);
  renderBadges();
}

// Guess distribution: how many wins took 1, 2, ... 7 guesses, plus losses.
// Today's result is highlighted.
function renderDistribution(days) {
  const counts = Array(MAX_GUESSES).fill(0);
  let lost = 0;
  for (const [, d] of days) {
    if (d.won) counts[d.guesses.length - 1]++;
    else lost++;
  }
  const today = store.days[key];
  const todayRow = today?.done ? (today.won ? today.guesses.length - 1 : MAX_GUESSES) : -1;
  const rows = [...counts.map((n, i) => [String(i + 1), n]), ['Lost', lost]];
  const most = Math.max(1, ...rows.map(([, n]) => n));
  const box = $('#distribution');
  box.replaceChildren(
    el('h2', { class: 'section-heading' }, 'Guess distribution'),
    days.length
      ? el('div', { class: 'dist', role: 'table', 'aria-label': 'Wins by number of guesses' },
          rows.map(([label, n], i) => el('div', { class: 'dist__row', role: 'row' },
            el('span', { class: 'dist__label', role: 'rowheader' }, label),
            el('span', { class: 'dist__track', role: 'cell' },
              el('span', { class: `dist__bar${i === todayRow ? ' is-today' : ''}${i === MAX_GUESSES ? ' is-lost' : ''}`, style: `width: ${Math.max(n / most * 100, n ? 6 : 0)}%` }),
              el('span', { class: 'dist__count' }, String(n)),
            ),
          )))
      : el('p', {}, 'Play a puzzle to see how many guesses your wins take.'),
  );
}

// ---- Achievement badges ----------------------------------------------------------
// Badges are worked out from the games saved in this browser (no server, no
// login). Once earned, a badge is kept in store.badges ({ id: date earned })
// even if the data changes later, for example a category's difficulty moving.
// Daily picks, extra categories and bonus rounds count; past-puzzle (archive)
// games don't, like for points. Streaks follow the daily first pick only.
const BADGES = [
  { id: 'first-win', icon: '🎉', name: 'First win', desc: 'Win your first puzzle.' },
  { id: 'quick', icon: '⚡', name: 'Quick thinker', desc: 'Win in 3 guesses or fewer.' },
  { id: 'bullseye', icon: '🎯', name: 'Bullseye', desc: 'Get the mystery person on your first guess.' },
  { id: 'no-hints', icon: '🧠', name: 'No help needed', desc: 'Win without buying a clue.' },
  { id: 'hard', icon: '⛰️', name: 'Deep cut', desc: 'Win a Hard category.' },
  { id: 'full-set', icon: '🗂️', name: 'Full set', desc: 'Finish all three of a day\'s categories.' },
  { id: 'bonus', icon: '🎁', name: 'Bonus hunter', desc: 'Win a bonus round.' },
  { id: 'weekend', icon: '🌙', name: 'Weekend warrior', desc: 'Win a weekend bonus round.' },
  { id: 'streak-3', icon: '🔥', name: 'On a roll', desc: 'Win 3 days in a row.' },
  { id: 'streak-7', icon: '📅', name: 'Full week', desc: 'Win 7 days in a row.' },
  { id: 'streak-30', icon: '🏆', name: 'Regular', desc: 'Win 30 days in a row.' },
  { id: 'points-100', icon: '💯', name: 'Century', desc: 'Reach 100 points in total.' },
];

// Difficulty of a saved game's category ("bonus-science" is the Thinkers'
// Thursday bonus round, so it takes the Scientists category's tier).
// Holiday and birthday rounds aren't categories: their tier comes from themes.js.
const THEMED_TIERS = { 'bonus-weekend': 'hard', 'bonus-news': 'medium', 'bonus-born': 'medium' };
function tierOf(categoryId) {
  if (THEMED_TIERS[categoryId]) return THEMED_TIERS[categoryId];
  const h = HOLIDAYS.find((x) => x.id && `bonus-${x.id}` === categoryId);
  if (h) return h.tier ?? data.categories.find((c) => c.id === h.cat)?.tier;
  const id = String(categoryId ?? '').replace(/^bonus-/, '');
  return data.categories.find((c) => c.id === id)?.tier;
}

// Every finished game that counts for badges, with which book it came from.
function badgeGames() {
  const daily = Object.entries(store.days).map(([k, d]) => ({ k, d, kind: 'daily' }));
  const extras = Object.values(store.extra ?? {}).flatMap((byDay) => Object.entries(byDay).map(([k, d]) => ({ k, d, kind: 'extra' })));
  const bonuses = [...Object.entries(store.bonus ?? {}), ...Object.entries(store.born ?? {})].map(([k, d]) => ({ k, d, kind: 'bonus' }));
  return [...daily, ...extras, ...bonuses].filter(({ d }) => d?.done);
}

// Which badges the games saved so far have earned.
function badgesMet() {
  const games = badgeGames();
  const wins = games.filter(({ d }) => d.won);
  const met = new Set();
  if (wins.length) met.add('first-win');
  if (wins.some(({ d }) => d.guesses.length <= 3)) met.add('quick');
  if (wins.some(({ d }) => d.guesses.length === 1)) met.add('bullseye');
  if (wins.some(({ d }) => !(d.hints ?? (d.hint ? 2 : 0)))) met.add('no-hints');
  if (wins.some(({ d }) => (d.tier ?? tierOf(d.category)) === 'hard')) met.add('hard');
  if (wins.some(({ kind }) => kind === 'bonus')) met.add('bonus');
  if (wins.some(({ kind, d }) => kind === 'bonus' && ['bonus-weekend', 'bonus-news'].includes(d.category))) met.add('weekend');
  // Full set: the day's first pick plus both other categories, all finished.
  for (const [k, d] of Object.entries(store.days)) {
    if (!d.done) continue;
    const others = Object.values(store.extra ?? {}).filter((byDay) => byDay[k]?.done).length;
    if (others >= 2) { met.add('full-set'); break; }
  }
  const { best, points } = myStats();
  if (best >= 3) met.add('streak-3');
  if (best >= 7) met.add('streak-7');
  if (best >= 30) met.add('streak-30');
  if (points >= 100) met.add('points-100');
  return met;
}

// Saves any badges earned since last time and returns the new ones.
function awardBadges() {
  const earned = (store.badges ??= {});
  const met = badgesMet();
  const fresh = BADGES.filter((b) => !earned[b.id] && met.has(b.id));
  for (const b of fresh) earned[b.id] = TODAY;
  if (fresh.length) save();
  return fresh;
}

function badgeTile(b, earnedOn) {
  const when = earnedOn && dateOf(earnedOn).toLocaleDateString(undefined, { dateStyle: 'medium' });
  return el('li', { class: `badge${earnedOn ? ' is-earned' : ''}` },
    el('span', { class: 'badge__icon', 'aria-hidden': 'true' }, earnedOn ? b.icon : '🔒'),
    el('span', { class: 'badge__text' },
      el('b', { class: 'badge__name' }, b.name),
      el('span', { class: 'badge__desc' }, b.desc),
      earnedOn ? el('span', { class: 'badge__when' }, `Earned ${when}`) : el('span', { class: 'visually-hidden' }, 'Not earned yet'),
    ),
  );
}

function renderBadges() {
  const earned = store.badges ?? {};
  const count = BADGES.filter((b) => earned[b.id]).length;
  // Earned badges first (newest first), then the ones still to get.
  const list = [...BADGES].sort((a, b) => (earned[b.id] ?? '').localeCompare(earned[a.id] ?? ''));
  $('#badges').replaceChildren(
    el('h2', { class: 'section-heading' }, 'Badges'),
    el('p', { class: 'badges__count' }, `${count} of ${BADGES.length} earned. Past puzzles don't count toward badges.`),
    el('ul', { class: 'badges' }, list.map((b) => badgeTile(b, earned[b.id]))),
  );
}

// Badges this game just earned, shown in the result box until the page reloads.
let newBadges = [];
function newBadgesBox() {
  if (!newBadges.length) return '';
  const earned = store.badges ?? {};
  return el('div', { class: 'new-badges', role: 'status' },
    el('p', { class: 'new-badges__title' }, newBadges.length === 1 ? '🏅 New badge!' : `🏅 ${newBadges.length} new badges!`),
    el('ul', { class: 'badges badges--compact' }, newBadges.map((b) => badgeTile(b, earned[b.id]))),
    el('button', { class: 'linklike', type: 'button', onclick: showBadges }, 'See all your badges'),
  );
}
function showBadges() {
  document.querySelector('.tab[data-tab="stats"]')?.click();
  $('#badges').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---- Problem reports ----------------------------------------------------------
// Sends free-text reports to /api/report (a Vercel function that stores them).
// ---- Quitting -----------------------------------------------------------------
// "This is too hard. I quit" needs two presses: the first asks "Are you sure?", the second
// reveals the answer. After 90 seconds without a new guess the game gently
// asks whether this one is too hard. Quitting counts as a loss (0 points, and
// the win streak ends) and opens the report form pre-filled with
// "This was too hard", so we learn which puzzles are too hard.
let quitArmed = false, quitArmTimer = null, idlePrompt = false, idleTimer = null;
let clueMenuOpen = false; // phones: the clue menu beside quit is open

function resetIdleTimer() {
  clearTimeout(idleTimer);
  if (!day || day.done) return;
  idleTimer = setTimeout(() => {
    if (day.done) return;
    if (document.hidden) { // wait until they come back to the tab
      document.addEventListener('visibilitychange', resetIdleTimer, { once: true });
      return;
    }
    idlePrompt = true;
    renderQuit();
  }, IDLE_PROMPT_MS);
}

function renderQuit() {
  const box = $('#quit');
  if (!day || day.done) { box.hidden = true; clearTimeout(idleTimer); return; }
  box.hidden = false;
  const quitBtn = el('button', {
    class: `button button--quiet quit__button${quitArmed ? ' is-armed' : ''}`,
    type: 'button',
    onclick: () => {
      if (!quitArmed) {
        quitArmed = true;
        clearTimeout(quitArmTimer);
        quitArmTimer = setTimeout(() => { quitArmed = false; renderQuit(); }, 6000);
        return renderQuit();
      }
      giveUp();
    },
  }, quitArmed ? 'Are you sure? Press again to see the answer' : 'This is too hard. I quit');
  // Phones only (CSS hides it on desktop): a "Get a clue" button sits up
  // here, beside quit, and opens the clue menu.
  const guesses = day.guesses.map((id) => peopleById.get(id)).filter(Boolean);
  const left = clueOptions().filter((o) => !hasClue(o.key));
  const ready = wrongCount(guesses) >= HINT_AFTER;
  const cost = HINT_COST * category.multiplier;
  const hint = left.length ? el('span', { class: 'quit__hint' },
    el('button', {
      class: `button button--quiet hint-button${ready && justGuessed && wrongCount(guesses) === HINT_AFTER ? ' is-flashing' : ''}`,
      type: 'button',
      disabled: !ready,
      'aria-expanded': String(clueMenuOpen),
      onclick: () => { clueMenuOpen = !clueMenuOpen; renderQuit(); },
    }, ready ? `💡 Get a clue (−${cost} ${cost === 1 ? 'pt' : 'pts'} each)` : `💡 Clues after ${HINT_AFTER} guesses`),
    clueMenuOpen && ready ? clueMenu(guesses, { compact: true }) : '') : '';
  if (idlePrompt) {
    box.replaceChildren(el('div', { class: 'quit__prompt', role: 'status' },
      el('span', {}, 'Is this one too hard? ',),
      el('button', { class: 'button button--quiet', type: 'button', onclick: () => { idlePrompt = false; resetIdleTimer(); renderQuit(); $('#guess-input').focus(); } }, 'Keep trying'),
      ' ',
      el('button', { class: 'button quit__toohard', type: 'button', onclick: giveUp }, 'This is too hard. I quit'),
    ), hint);
  } else {
    box.replaceChildren(hint, quitBtn);
  }
}

function giveUp() {
  if (day.done) return;
  const via = idlePrompt ? 'idle' : 'button';
  quitArmed = false; idlePrompt = false;
  clearTimeout(quitArmTimer); clearTimeout(idleTimer);
  day.done = true; day.won = false; day.gaveUp = true; day.points = 0;
  save();
  sendPlayStats('quit', via);
  if (!forFun()) newBadges = awardBadges();
  render();
  $('#result').scrollIntoView({ behavior: 'smooth', block: 'center' });
  openReport({ kind: 'too-hard', message: 'This was too hard.' });
}

function openReport(prefill) {
  const dialog = $('#report-dialog');
  $('#report-status').textContent = '';
  $('#report-status').className = 'report-status';
  $('#report-send').disabled = false;
  // Once today's puzzle is over, point straight at the answer's Wikidata item.
  const help = $('#report-wikidata');
  if (day?.done && answer) {
    help.replaceChildren('Facts come from Wikidata, which anyone can edit. You can check or fix ',
      el('a', { href: `https://www.wikidata.org/wiki/${answer.id}`, target: '_blank', rel: 'noopener' }, `${answer.name}'s facts`),
      ' yourself.');
  }
  // Quitting pre-fills "This was too hard"; other ways in start blank.
  if (prefill?.kind) {
    $('#report-kind').value = prefill.kind;
    $('#report-message').value = prefill.message ?? '';
  }
  dialog.showModal();
  $('#report-message').focus();
}

function setupReports() {
  const dialog = $('#report-dialog');
  const form = $('#report-form');
  const status = $('#report-status');
  $('#report-open').addEventListener('click', () => openReport());
  $('#report-open-footer').addEventListener('click', () => openReport());
  $('#report-close').addEventListener('click', () => dialog.close());
  $('#report-cancel').addEventListener('click', () => dialog.close());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const send = $('#report-send');
    send.disabled = true;
    status.className = 'report-status';
    status.textContent = 'Sending…';
    const payload = {
      kind: form.kind.value,
      message: form.message.value,
      website: form.website.value,
      puzzle: puzzleNumber(key),
      date: key,
      category: day?.category ?? null,
      answer: day?.category ? answer?.id : null,
      guesses: day?.guesses ?? [],
      finished: Boolean(day?.done),
      gaveUp: Boolean(day?.gaveUp),
      dataBuiltAt: data?.builtAt,
    };
    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Something went wrong.');
      status.className = 'report-status is-ok';
      status.textContent = 'Thank you! Your report was sent.';
      form.message.value = '';
      setTimeout(() => dialog.open && dialog.close(), 1800);
    } catch (err) {
      status.className = 'report-status is-error';
      status.textContent = `Sorry, the report could not be sent. ${err.message === 'Failed to fetch' ? 'Check your connection.' : err.message}`;
      send.disabled = false;
    }
  });
}

// ---- Anonymous play stats ---------------------------------------------------------
// When a game ends, sends how it ended, how many guesses were made, and the
// seconds between guesses to /api/stats, which only adds them to daily totals
// (see privacy.html). It also says which puzzle (date and category) it was, so
// the weekly stats can tell which puzzles were hardest. Nothing that identifies
// the player is sent.
// Sent once per game; games started before this existed send no times.
function sendPlayStats(outcome, via) {
  if (day.statsSent) return;
  day.statsSent = true;
  save();
  const t = day.times?.length === day.guesses.length ? day.times : null;
  const payload = {
    outcome,
    via,
    mode: bonus ? 'bonus' : extra ? 'extra' : archive ? 'archive' : 'daily',
    guesses: day.guesses.length,
    first: t && day.startedAt ? (t[0] - day.startedAt) / 1000 : null,
    gaps: t ? t.slice(1).map((x, i) => (x - t[i]) / 1000) : [],
    puzzle: key,
    cat: category.id,
  };
  try {
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    if (!navigator.sendBeacon?.('/api/stats', blob)) {
      fetch('/api/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true }).catch(() => {});
    }
  } catch { /* stats are optional; never break the game */ }
}

// ---- Install on the home screen -----------------------------------------------
// The manifest (manifest.webmanifest) and service worker (sw.js) make the game
// installable and let it open offline. After a finished daily game, offer to
// add it to the home screen: a real install button where the browser supports
// one (Chrome, Edge, Samsung Internet), or the two steps on iPhone and iPad,
// where Safari has no button a page can use. Hidden once installed, when
// already opened from the home screen, or after "Not now".
const INSTALL_KEY = 'people-puzzle-install'; // 'dismissed' or 'installed'
let installPrompt = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // show our own offer after a game instead of the browser's banner
  installPrompt = e;
  const box = $('#install-offer');
  if (box) fillInstallOffer(box);
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  try { localStorage.setItem(INSTALL_KEY, 'installed'); } catch { /* ignore */ }
  $('#install-offer')?.remove();
});

function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function installOffer() {
  if (bonus || extra || key !== TODAY || isInstalled()) return '';
  try { if (localStorage.getItem(INSTALL_KEY)) return ''; } catch { return ''; }
  const box = el('div', { class: 'install-offer', id: 'install-offer' });
  fillInstallOffer(box);
  return box;
}
function fillInstallOffer(box) {
  const ios = isIOS();
  if (!installPrompt && !ios) { box.hidden = true; return; }
  box.hidden = false;
  const notNow = el('button', { class: 'button button--quiet', type: 'button', onclick: () => {
    try { localStorage.setItem(INSTALL_KEY, 'dismissed'); } catch { /* ignore */ }
    box.remove();
  } }, 'Not now');
  const addBtn = installPrompt ? el('button', { class: 'button', type: 'button', onclick: async () => {
    const p = installPrompt;
    installPrompt = null;
    p.prompt();
    const { outcome } = await p.userChoice.catch(() => ({}));
    if (outcome === 'accepted') box.remove(); else fillInstallOffer(box);
  } }, '📲 Add to home screen') : '';
  box.replaceChildren(
    el('h3', { class: 'install-offer__title' }, 'Play tomorrow in one tap'),
    el('p', { class: 'category-card__meta' }, 'Add the puzzle to your home screen. It opens like an app, with no app store and no account.'),
    ios && !installPrompt ? el('ol', { class: 'install-offer__steps' },
      el('li', {}, 'Tap the ', el('b', {}, 'Share'), ' button ', el('span', { class: 'install-offer__share', 'aria-hidden': 'true' }, '⎙'), ' in Safari\'s toolbar.'),
      el('li', {}, 'Choose ', el('b', {}, 'Add to Home Screen'), '. You may need to scroll down to find it.')) : '',
    el('p', { class: 'install-offer__actions' }, addBtn, ' ', notNow),
  );
}

// ---- Daily reminders ------------------------------------------------------------
// Opt-in push notification at an hour the player picks (api/push.js, sw.js).
// iPhones and iPads only allow it once the game is on the home screen, so
// there the install offer above comes first. The choice is remembered here:
// { hour } when on, 'dismissed' after "Not now".
const REMINDER_KEY = 'people-puzzle-reminder';
const REMINDER_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

function reminderState() {
  try { const v = localStorage.getItem(REMINDER_KEY); return v === 'dismissed' ? v : JSON.parse(v); } catch { return null; }
}
function setReminderState(v) {
  try { v == null ? localStorage.removeItem(REMINDER_KEY) : localStorage.setItem(REMINDER_KEY, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* ignore */ }
}
function remindersSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && (!isIOS() || isInstalled());
}
function hourText(h) {
  return new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function reminderBox() {
  if (bonus || extra || key !== TODAY || !remindersSupported()) return '';
  const state = reminderState();
  if (state === 'dismissed') return '';
  const box = el('div', { class: 'install-offer reminder', id: 'reminder' });
  fillReminderBox(box, state);
  return box;
}

async function pushCall(body) {
  const res = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
}
function urlKey(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function turnOnReminder(hour) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('blocked');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const res = await fetch('/api/push');
    if (!res.ok) throw new Error('Reminders are not set up yet');
    const { publicKey } = await res.json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(publicKey) });
  }
  await pushCall({ action: 'subscribe', endpoint: sub.endpoint, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, hour });
  setReminderState({ hour });
}
async function turnOffReminder() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await pushCall({ action: 'unsubscribe', endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  setReminderState(null);
}

function fillReminderBox(box, state, message = '') {
  const on = state && typeof state === 'object';
  const picker = el('select', { class: 'reminder__hour', 'aria-label': 'Reminder time' },
    ...REMINDER_HOURS.map((h) => el('option', { value: h, selected: h === (on ? state.hour : 9) ? 'selected' : false }, hourText(h))));
  const busy = (fn) => async (e) => {
    e.target.disabled = true;
    try { await fn(); }
    catch (err) {
      const blocked = err.message === 'blocked' || Notification.permission === 'denied';
      fillReminderBox(box, reminderState(), blocked
        ? 'Notifications are blocked for this site. You can allow them in your browser or phone settings, then try again.'
        : `Sorry, that didn't work (${err.message}). Please try again later.`);
    }
  };
  const save = el('button', { class: 'button', type: 'button', onclick: busy(async () => {
    const hour = Number(picker.value);
    await turnOnReminder(hour);
    fillReminderBox(box, { hour }, `Done. You'll get a reminder each day at ${hourText(hour)}.`);
  }) }, on ? 'Change time' : '🔔 Remind me');
  const off = el('button', { class: 'button button--quiet', type: 'button', onclick: busy(async () => {
    await turnOffReminder();
    fillReminderBox(box, null, 'Reminders are off.');
  }) }, 'Turn off');
  const notNow = el('button', { class: 'button button--quiet', type: 'button', onclick: () => { setReminderState('dismissed'); box.remove(); } }, 'Not now');

  box.replaceChildren(
    el('h3', { class: 'install-offer__title' }, on ? '🔔 Daily reminder is on' : 'Get a daily reminder?'),
    el('p', { class: 'category-card__meta' }, on
      ? `You'll get a notification each day at ${hourText(state.hour)}. You can change the time or turn it off here.`
      : 'A notification when the new puzzle is ready, once a day at the time you pick. No account needed, and you can turn it off any time.'),
    el('p', { class: 'install-offer__actions' }, el('label', { class: 'reminder__label' }, 'At ', picker), ' ', save, ' ', on ? off : notNow),
    message ? el('p', { class: 'reminder__message', role: 'status' }, message) : '',
  );
}

// ---- Helpers -----------------------------------------------------------------
function editUrl(p) { return `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(p.wiki.replaceAll(' ', '_'))}&veaction=edit`; }
function wikiUrl(p) { return `https://en.wikipedia.org/wiki/${encodeURIComponent(p.wiki.replaceAll(' ', '_'))}`; }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
// Short descriptions must not give away years: the clue and the search
// dropdown would otherwise show "(1915–1982)", "(born 1947)" or "from 1901 to
// 1909", and the year arrows make those a shortcut to the answer.
const ERA = String.raw`(?:\s*(?:BCE|BC|CE|AD)\b)?`;
const YEAR_PHRASE = new RegExp(String.raw`,?\s*\b(?:from|since|in|until|between|during|c\.|circa|born|died|active)\s+(?:c\.\s*|AD\s+)?\d{1,4}` + ERA + String.raw`(?:\s*(?:to|and|[-–−])\s*\d{1,4}` + ERA + ')?', 'gi');
const YEAR_RANGE = new RegExp(String.raw`\s*\b\d{3,4}` + ERA + String.raw`\s*[-–−]\s*\d{2,4}` + ERA, 'g');
function hideDates(s) {
  return (s ?? '')
    .replace(/\s*\([^)]*\d[^)]*\)/g, '') // (1858–1919), (born 1947), (2017–2021; since 2025)
    .replace(YEAR_PHRASE, '')               // from 1901 to 1909, since 2022, from 51 to 30 BCE
    .replace(YEAR_RANGE, '')                // 1913–1921
    .replace(/(^|\s)\d{3,4}s?(?=[\s,]|$)/g, '$1') // a bare year or decade
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/(?:[,;\s]|\s(?:and|or))+$/, '')
    .trim();
}

init().catch((err) => {
  console.error(err);
  $('#subtitle').textContent = 'Sorry, the puzzle could not load. Please refresh the page.';
});
