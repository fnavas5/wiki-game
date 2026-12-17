// Holiday and birthday themes for the bonus rounds (used by game.js).
//
// Two kinds of themed bonus round, both worked out in the browser from the
// date, so they never touch the fixed daily schedule in people.json:
//
//   - "Born on this day" (?bonus=born): every day, an extra puzzle whose
//     mystery person was born on today's date. It needs the "bday" field that
//     scripts/birthdays.mjs adds to people.json.
//   - Holidays: on the dates below, the usual bonus round (?bonus=1) swaps its
//     weekday theme or weekend challenge for the holiday's theme.
//
// Some holidays only rename the birthday round ("Born on Christmas Day")
// instead of changing the bonus round.
//
// Dates are month-day ("03-17"), or full dates for holidays that move
// ("2027-02-06"). Keep themes light: no days of mourning or remembrance.

export const HOLIDAYS = [
  { dates: ['01-01'], born: '🎆 Born on New Year\'s Day' },
  { dates: ['2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03'], id: 'lunar-new-year', name: '🧧 Lunar New Year',
    themeOf: 'people from China, Korea, Taiwan and Vietnam in the game', tier: 'hard', multiplier: 3,
    filter: (p) => p.countries.some((c) => /China|Korea|Taiwan|Hong Kong|Vietnam/.test(c)) },
  { dates: ['02-14'], born: '💘 Born on Valentine\'s Day' },
  { dates: ['03-08'], id: 'womens-day', name: '♀️ International Women\'s Day',
    themeOf: 'women in the game, from every category', tier: 'hard', multiplier: 3,
    filter: (p) => p.gender === 'female' || p.gender === 'trans woman' },
  { dates: ['03-14'], id: 'pi-day', name: '🥧 Pi Day', cat: 'scientists' },
  { dates: ['03-17'], id: 'st-patricks', name: '☘️ St Patrick\'s Day',
    themeOf: 'Irish people in the game', tier: 'hard', multiplier: 3,
    filter: (p) => p.countries.some((c) => /Ireland/.test(c)) },
  { dates: ['04-01'], id: 'april-fools', name: '🤡 April Fools\' Day', cat: 'comedy' },
  { dates: ['04-22'], id: 'earth-day', name: '🌍 Earth Day', cat: 'explorers' },
  { dates: ['04-23'], id: 'book-day', name: '📚 World Book Day', cat: 'writers' },
  { dates: ['05-25'], id: 'africa-day', name: '🌍 Africa Day',
    themeOf: 'people from Africa in the game', tier: 'hard', multiplier: 3,
    filter: (p, data) => (data.countryContinents?.[p.country] ?? p.continents).includes('Africa') },
  { dates: ['06-21'], id: 'music-day', name: '🎶 World Music Day', cat: 'musicians' },
  { dates: ['07-04'], id: 'fourth-of-july', name: '🎇 Fourth of July',
    themeOf: 'Americans who made history', tier: 'medium', multiplier: 2,
    cats: ['world-leaders', 'rulers', 'figures', 'explorers', 'thinkers', 'scientists', 'business'],
    filter: (p) => p.country === 'United States' },
  { dates: ['07-14'], id: 'bastille-day', name: '🇫🇷 Bastille Day',
    themeOf: 'French people in the game', tier: 'hard', multiplier: 3,
    filter: (p) => p.country === 'France' },
  { dates: ['10-31'], born: '🎃 Born on Halloween' },
  { dates: ['12-25'], born: '🎄 Born on Christmas Day' },
  { dates: ['12-31'], born: '🥂 Born on New Year\'s Eve' },
];

const MIN_POOL = 30; // a filtered holiday with fewer people falls back to the usual theme
const ANSWER_FROM = 80; // a filtered holiday's mystery person is one of its best-known people
const BORN_ANSWER_FROM = 5; // the birthday mystery person is one of the day's best-known birthdays

export function holidayOn(key) {
  return HOLIDAYS.find((h) => h.dates.some((d) => d === key || d === key.slice(5)));
}

function livePeople(data) {
  const ids = new Set(data.categories.filter((c) => !c.retired).flatMap((c) => c.people));
  return data.people.filter((p) => ids.has(p.id));
}
function allOccupations(data) {
  return [...new Set(data.categories.filter((c) => !c.retired).flatMap((c) => c.mainOccupations ?? []))];
}
const byViews = (a, b) => (b.views ?? 0) - (a.views ?? 0);

// A birthday round celebrates the mystery person, so it never picks someone
// famous for crimes or atrocities (they can still be typed as guesses).
// Descriptions don't always say so, so some are listed by Wikidata id too
// (Stalin, Mao, Mussolini, Pinochet, Idi Amin, bin Laden, Escobar…).
export const NOT_CELEBRATED = new Set([
  'Q1317', 'Q48231', 'Q23559', 'Q855', 'Q5816', 'Q187447', 'Q368', 'Q76361', 'Q5721', 'Q12967', 'Q181182', 'Q18637166', 'Q123867', 'Q150552', 'Q5556756', 'Q76433', 'Q132899', 'Q1316', 'Q56226', 'Q10665', 'Q216936', 'Q1463', 'Q118725', 'Q34448', 'Q5947347',
]);
export const DARK = /\b(convicted|criminal|offender|murderer|killer|terrorist|fraudster|mobster|gangster|dictator|nazi|hitler|ss officer|war crimes?|trafficker|autocratic|supreme leader)\b/i;

// The holiday version of the bonus round, or null on other days.
export function holidayCategory(data, key) {
  const h = holidayOn(key);
  if (!h?.id) return null;
  if (h.cat) {
    const base = data.categories.find((c) => c.id === h.cat);
    return base && { ...base, id: `bonus-${h.id}`, name: h.name, themeOf: base.name.toLowerCase(), holiday: true, bonus: true };
  }
  const cats = h.cats ? data.categories.filter((c) => h.cats.includes(c.id)) : null;
  const inCats = cats && new Set(cats.flatMap((c) => c.people));
  const pool = livePeople(data).filter((p) => (!inCats || inCats.has(p.id)) && h.filter(p, data)).sort(byViews);
  if (pool.length < MIN_POOL) return null;
  return {
    id: `bonus-${h.id}`, name: h.name, themeOf: h.themeOf, tier: h.tier, multiplier: h.multiplier,
    holiday: true, bonus: true,
    people: pool.slice(0, ANSWER_FROM).map((p) => p.id),
    alsoGuessable: pool.slice(ANSWER_FROM).map((p) => p.id),
    mainOccupations: allOccupations(data),
  };
}

// "Born on this day": anyone in the game can be guessed; the mystery person
// is one of the best-known people born on this date. Null if the data has
// no birthdays (yet) or nobody was born on this date.
export function birthdayCategory(data, key) {
  const md = key.slice(5);
  const live = livePeople(data);
  const born = live.filter((p) => p.bday === md && !NOT_CELEBRATED.has(p.id) && !DARK.test(p.description ?? '')).sort(byViews).slice(0, BORN_ANSWER_FROM);
  if (!born.length) return null;
  const answers = new Set(born.map((p) => p.id));
  const [, m, d] = key.split('-').map(Number);
  const date = new Date(2000, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  return {
    id: 'bonus-born', name: holidayOn(key)?.born ?? '🎂 Born on this day',
    themeOf: `people born on ${date}`, date, tier: 'medium', multiplier: 2, bonus: true, born: true,
    people: [...answers],
    alsoGuessable: live.filter((p) => !answers.has(p.id)).map((p) => p.id),
    mainOccupations: allOccupations(data),
  };
}
