// Big holidays, and who is kept off the daily puzzle on them.
//
// Used by schedule.mjs: on a big holiday the day's three answers never
// include a politician (the "World leaders" category is skipped) or anyone
// controversial (criminals, Nazis and other perpetrators, extremists,
// people known for hateful remarks, sex offenders…). They can still be
// typed as guesses; they just aren't the mystery person that day.
//
// Holiday dates are worked out from the date, so the list never runs out:
// fixed dates, US holidays by weekday, Easter, and the Hebrew, Islamic and
// Islamic calendars (from the ICU data built into Node). Lunar New Year and
// Diwali dates are listed by hand.

import { NOT_CELEBRATED, DARK, HOLIDAYS } from "../public/themes.js";

const DAY = 86400000;
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);

// Categories never used on a big holiday.
export const HOLIDAY_SKIP_CATEGORIES = new Set(["world-leaders"]);

// People kept off big holidays on top of NOT_CELEBRATED (themes.js) and the
// descriptions matched below. By Wikidata id, because descriptions often
// don't say why someone is controversial.
const CONTROVERSIAL = new Set([
  "Q15935", // Kanye West (antisemitic remarks)
  "Q18637166", // Andrew Tate
  "Q273055", // R. Kelly
  "Q531599", // Harvey Weinstein
  "Q213512", // Bill Cosby
  "Q25144", // Kevin Spacey
  "Q42229", // Mel Gibson
  "Q51552", // Roman Polanski
  "Q25089", // Woody Allen
  "Q186327", // Marilyn Manson
  "Q155700", // Chris Brown
  "Q44473", // O. J. Simpson
  "Q170846", // Elizabeth Báthory
  "Q298364", // Jeffrey Dahmer
  "Q319121", // Alex Jones
  "Q51120751", // Nick Fuentes
  "Q43302090", // Candace Owens
  "Q743162", // Tucker Carlson
  "Q49075", // Louis Farrakhan
  "Q8768", // Henry Ford (antisemitic publications)
  "Q1618", // Charles Lindbergh
  "Q163366", // Ezra Pound
  "Q1511", // Richard Wagner
  "Q48301", // Martin Heidegger
  "Q45661", // Coco Chanel
  "Q41314", // Bobby Fischer
  "Q55415", // Leni Riefenstahl
  "Q22686", // Donald Trump
  "Q317521", // Elon Musk
  "Q7747", // Vladimir Putin
  "Q855", // Joseph Stalin
  "Q5809", // Che Guevara
  "Q705525", // Peter Thiel (political donor)
  "Q116508021", // Erika Kirk (Turning Point USA)
  "Q223839", // Larry Flynt (pornography publisher)
  "Q194280", // Hugh Hefner
  "Q17131", // Pontius Pilate
  "Q53944", // Rupert Murdoch
]);
const ALSO_DARK = /\b(antisemit\w*|sex offender|conspiracy theorist|supremacist|neo-nazi|genocide|perpetrator|collaborator|propagandist|drug lord|cult leader|assassin|serial killer|felon|fraud)\b/i;
// Politics outside the World leaders category: commentators, activists and
// modern politicians (a 19th-century poet who sat in parliament is fine).
const POLITICAL = /\b(political (commentator|activist|advis\w*|strategist|pundit|figure)|far-right|alt-right|manosphere|conservative|Turning Point)\b/i;
const NOT_DARK = /\b(survivor|rescuer|hunter|anti-nazi|resistance)\b/i;

export function isControversial(p) {
  if (CONTROVERSIAL.has(p.id) || NOT_CELEBRATED.has(p.id)) return true;
  const d = p.description ?? "";
  if (POLITICAL.test(d) || (/\bpolitician\b/i.test(d) && (p.born ?? 0) >= 1900)) return true;
  return (DARK.test(d) || ALSO_DARK.test(d)) && !NOT_DARK.test(d);
}

// Lunar New Year, from the bonus-round themes (first two days).
const LUNAR_NEW_YEAR = HOLIDAYS.find((h) => h.id === "lunar-new-year")?.dates ?? [];

// Diwali (main day), from published interfaith calendars.
const DIWALI = ["2026-11-08", "2027-10-29", "2028-10-17", "2029-11-05", "2030-10-26"];

const FIXED = {
  "01-01": "New Year's Day",
  "01-27": "Holocaust Remembrance Day",
  "06-19": "Juneteenth",
  "07-04": "Fourth of July",
  "11-11": "Veterans and Remembrance Day",
  "12-24": "Christmas Eve",
  "12-25": "Christmas Day",
  "12-26": "Boxing Day",
  "12-31": "New Year's Eve",
};

function parts(cal, ms) {
  const f = new Intl.DateTimeFormat(`en-u-ca-${cal}`, { timeZone: "UTC", day: "numeric", month: "long" });
  const p = f.formatToParts(new Date(ms));
  return { month: p.find((x) => x.type === "month")?.value ?? "", day: Number(p.find((x) => x.type === "day")?.value) };
}

// nth weekday (0 = Sunday) of a month; n = -1 for the last one.
function nthWeekday(year, month, weekday, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return Date.UTC(year, month, 1 + ((weekday - first + 7) % 7) + 7 * (n - 1));
  }
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return lastDay.getTime() - ((lastDay.getUTCDay() - weekday + 7) % 7) * DAY;
}

// Western Easter Sunday (anonymous Gregorian algorithm).
function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

// The big holiday on a date ("YYYY-MM-DD"), or null.
export function bigHoliday(key) {
  if (FIXED[key.slice(5)]) return FIXED[key.slice(5)];
  if (DIWALI.includes(key)) return "Diwali";
  const t = Date.parse(key);
  const year = Number(key.slice(0, 4));
  const is = (ms) => dateKey(ms) === key;
  if (is(nthWeekday(year, 0, 1, 3))) return "Martin Luther King Jr. Day";
  if (is(nthWeekday(year, 4, 1, -1))) return "Memorial Day";
  if (is(nthWeekday(year, 10, 4, 4))) return "Thanksgiving";
  const e = easter(year);
  if (t >= e - 2 * DAY && t <= e) return "Easter";

  // Jewish holidays start at sundown, so the day before counts too.
  const heb = parts("hebrew", t), next = parts("hebrew", t + DAY);
  const jewish = (h) =>
    (h.month === "Tishri" && [1, 2].includes(h.day) && "Rosh Hashanah") ||
    (h.month === "Tishri" && h.day === 10 && "Yom Kippur") ||
    (h.month === "Nisan" && h.day >= 15 && h.day <= 22 && "Passover") ||
    (h.month === "Nisan" && h.day === 27 && "Yom HaShoah") ||
    (((h.month === "Kislev" && h.day >= 25) || (h.month === "Tevet" && h.day <= 3)) && "Hanukkah");
  const j = jewish(heb) || jewish(next);
  if (j) return j;

  // Eid dates depend on the moon sighting, so a day either side counts too.
  for (const ms of [t - DAY, t, t + DAY]) {
    const isl = parts("islamic-umalqura", ms);
    if (isl.month === "Shawwal" && isl.day <= 3) return "Eid al-Fitr";
    if (isl.month.startsWith("Dhuʻl-Hijjah") && isl.day >= 10 && isl.day <= 13) return "Eid al-Adha";
  }
  if (LUNAR_NEW_YEAR.some((d) => d === key || dateKey(Date.parse(d) + DAY) === key)) return "Lunar New Year";
  return null;
}
