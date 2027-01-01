#!/usr/bin/env node
// Builds public/data/people.json, the only data the game loads.
//
//   node scripts/build-people.mjs
//
// What it does:
//   1. Asks Wikidata (SPARQL) for people (P31 = Q5) in each category who have
//      an English Wikipedia article and are linked from many language editions.
//   2. Fetches the facts the game compares: birth year, death year, gender,
//      citizenship (and its continent), occupations, photo, short description.
//      When someone has several citizenships or genders, identity.mjs picks
//      the main one the game compares; the others are kept too.
//   3. Ranks people by English Wikipedia pageviews over the last 12 months
//      (Wikimedia Pageviews API). If that API is unavailable, it falls back to
//      the number of Wikipedia language editions as the popularity measure.
//   4. Keeps only the most popular share of each category (KEEP_TOP_FRACTION)
//      and gives each category a difficulty tier from its median popularity.
//   5. Categories with a guessPool (categories.mjs) also list more people who
//      can be typed as guesses but are never the mystery person
//      ("alsoGuessable").
//   6. Adds paid clues for each person (a film, a team, an album…), see clues.mjs.
//
// It needs Node 18 or newer and no packages. The live game never calls
// Wikipedia or Wikidata; it only reads the JSON file this script writes.

import { writeFile, readFile, mkdir } from "node:fs/promises";
import { CATEGORIES, CATEGORY_FIXES } from "./categories.mjs";
import { addSchedule } from "./schedule.mjs";
import { addKnownFor } from "./known-for.mjs";
import { addClues } from "./clues.mjs";
import { addBirthdays } from "./birthdays.mjs";
import { addAttributes } from "./attributes.mjs";
import { mainCategory, categoriesOf } from "./assign.mjs";
import {
  keepGender,
  orderGenders,
  orderCountries,
  fetchCountryFacts,
  fetchDemonyms,
  fetchSuccessors,
  foldHistorical,
} from "./identity.mjs";
import { pathToFileURL } from "node:url";
import { sparql } from "./sparql.mjs";
export { sparql };

// ---- Settings you may want to tweak ----------------------------------------
const MIN_SITELINKS = Number(process.env.MIN_SITELINKS ?? 40); // first, rough popularity cut
const KEEP_TOP_FRACTION = Number(process.env.KEEP_TOP_FRACTION ?? 0.25); // keep top 25%
const MIN_PER_CATEGORY = 60; // never keep fewer than this (if available)
const MAX_PER_CATEGORY = 250; // never keep more than this
const MIN_VIEWS = 200; // never keep anyone with fewer daily pageviews than this
const PRESELECT = 600; // most-linked people per category to look at closely
// Categories with a guessPool (categories.mjs) look at this many times their
// guess pool instead, so the guess-only people can still be ranked by views.
const GUESS_PRESELECT_FACTOR = 1.5;
// The weekly refresh looks at about 20,000 people, too many to fetch afresh
// every week. People under TAIL_VIEWS daily views (guess-only and Hard
// answers, whose rank barely moves) keep their Wikidata facts and pageviews
// for up to REUSE_WEEKS weeks: a quarter of them are fetched again each week.
// Everyone above TAIL_VIEWS is fetched every run.
const TAIL_VIEWS = 1000;
const REUSE_WEEKS = 4;
const PAGEVIEW_WORKERS = 3; // pageview requests in flight at once
const PAGEVIEWS = process.env.PAGEVIEWS !== "off"; // PAGEVIEWS=off skips the API
const TIER_NAMES = ["easy", "medium", "hard"];
const MULTIPLIER = { easy: 1, medium: 2, hard: 3 };
// Share of all possible answers in each answer tier, most viewed first.
const ANSWER_TIERS = { easy: 0.2, medium: 0.4, hard: 0.4 };
// "In the news" (the weekend bonus round): people whose views last week were
// at least NEWS_RATIO times their typical day and at least NEWS_MIN_VIEWS a
// day. Up to NEWS_MAX people, most viewed last week first.
const NEWS_RATIO = 4;
const NEWS_MIN_VIEWS = 3000;
const NEWS_MAX = 40;
const NEWS_MIN = 5; // fewer than this: no In the news round this week
// Bot check: people with at least BOT_CHECK_MIN views on a typical day also
// get their views from the Wikipedia app. Real readers use the app for a
// steady share of views (about 2–4%); automated traffic hits the mobile
// website, not the app. If someone's app share is under BOT_SHARE_FACTOR of
// the usual share, their views are estimated from the app instead.
const BOT_CHECK_MIN = 2000;
const BOT_SHARE_FACTOR = 0.2;
// ----------------------------------------------------------------------------

const USER_AGENT =
  "WikiPeopleGuessGame/0.1 (https://github.com/fnavas5/wiki-game; data build script)";
const OUT = new URL("../public/data/people.json", import.meta.url);
const CACHE = new URL("../.cache/wikidata-people.json", import.meta.url);
const VIEWS_CACHE = new URL("../.cache/pageviews.json", import.meta.url);
// Saved pageviews are only reused for the same 365-day window.
const viewsWindowKey = () => viewsEnd.toISOString().slice(0, 10);
// Which refresh week a run is in, from the last day of its pageviews window.
const weekOf = (dayKey) => Math.floor(Date.parse(dayKey) / (7 * 86400000));
// Each person's turn in the REUSE_WEEKS cycle, from their id or title.
function slot(key) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % REUSE_WEEKS;
}
// Data fetched on `day` (a pageviews window key) can still be used this run:
// always on the same day; for the tail, until it's that person's turn again.
export function reusable(day, key, tail, nowDay = viewsWindowKey()) {
  if (!day) return false;
  if (day === nowDay) return true;
  if (!tail) return false;
  const age = weekOf(nowDay) - weekOf(day);
  if (age < 0 || age >= REUSE_WEEKS) return false;
  return age === 0 || weekOf(nowDay) % REUSE_WEEKS !== slot(key);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);

// Step 1: candidates, one occupation at a time (small queries stay fast).
// Returns [qid, number of language editions] pairs.
// A big answer (actors: ~9,500 rows, 2.4 MB) can keep getting cut off on the
// way back. Then the query is split by number of language editions, so each
// part sends back less (weekly refresh of 20 Dec 2026 failed this way).
async function candidates(occupationQid, minSitelinks = MIN_SITELINKS, maxSitelinks = Infinity, depth = 0) {
  const below = maxSitelinks === Infinity ? "" : ` && ?sl < ${maxSitelinks}`;
  let rows;
  try {
    rows = await sparql(`
    SELECT ?p ?sl WHERE {
      ?p wdt:P106 wd:${occupationQid};
         wdt:P31 wd:Q5;
         wikibase:sitelinks ?sl .
      FILTER(?sl >= ${minSitelinks}${below})
    }`, 1, depth < 3 ? 2 : 4);
  } catch (err) {
    if (!err.cutOff || depth >= 3) throw err;
    const mid = maxSitelinks === Infinity ? minSitelinks * 2 : Math.floor((minSitelinks + maxSitelinks) / 2);
    if (mid <= minSitelinks || mid >= maxSitelinks) throw err;
    console.warn(`  Splitting ${occupationQid} at ${mid} language editions…`);
    return [
      ...(await candidates(occupationQid, minSitelinks, mid, depth + 1)),
      ...(await candidates(occupationQid, mid, maxSitelinks, depth + 1)),
    ];
  }
  return rows.map((r) => [qid(r.p.value), Number(r.sl.value)]);
}

// Citizenships vandalised on Wikidata: Joshua Kimmich's was a bryozoan
// genus ("Canda"), Mikel Merino's a district of Cairo. Each person listed
// here gets this one citizenship instead, until Wikidata is put right (see
// the manual edits list). Source: each person's English Wikipedia article.
export const CITIZENSHIP_FIXES = {
  Q13865408: ["Germany", "Europe"], // Joshua Kimmich ("Canda")
  Q17612631: ["Spain", "Europe"], // Mikel Merino ("Shobra")
  Q245207: ["Spain", "Europe"], // Florentino Pérez ("Cerrillo")
  Q334147: ["Italy", "Europe"], // Julius Evola ("Apodaca")
  Q106078330: ["United Kingdom", "Europe"], // Central Cee ("English people")
  Q163564: ["Serbia", "Europe"], // Nemanja Vidić (Serbia plus "Nemanja Žunić", a person)
};
export function fixCitizenships(people, countryContinents) {
  for (const [id, [country, continent]] of Object.entries(CITIZENSHIP_FIXES)) {
    const p = people.get(id);
    if (!p) continue;
    p.country = country;
    p.countries = [country];
    p.continents = [continent];
    countryContinents[country] ??= [continent];
  }
  // A main citizenship on no continent is often not a country at all (a town,
  // a genus): list them so they can be checked and added above.
  const odd = [...people.values()].filter((p) => !countryContinents[p.country]?.length && p.country !== "statelessness");
  if (odd.length) console.warn(`  Check these citizenships (no continent): ${odd.map((p) => `${p.name} (${p.id}): ${p.country}`).join("; ")}`);
}

// Step 2: details for a batch of people.
export async function details(ids) {
  const values = ids.map((id) => `wd:${id}`).join(" ");
  const rows = await sparql(`
    SELECT ?p ?label ?desc ?title ?sl ?birth ?death ?gender ?genderLabel
           ?country ?countryLabel ?sovereign ?continentLabel ?occ ?occLabel ?image
    WHERE {
      VALUES ?p { ${values} }
      # Wikidata now keeps many names only as a "mul" (all languages) label,
      # with no separate English one (Beyoncé, Lady Gaga), so take either.
      ?p rdfs:label ?label FILTER(lang(?label) = "en" || lang(?label) = "mul")
      ?p wikibase:sitelinks ?sl .
      ?article schema:about ?p; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title .
      ?p wdt:P569 ?birth .
      OPTIONAL { ?p schema:description ?desc FILTER(lang(?desc) = "en") }
      OPTIONAL { ?p wdt:P570 ?death }
      OPTIONAL { ?p wdt:P21 ?gender . ?gender rdfs:label ?genderLabel FILTER(lang(?genderLabel) = "en") }
      OPTIONAL {
        ?p wdt:P27 ?country .
        ?country rdfs:label ?countryLabel FILTER(lang(?countryLabel) = "en")
        OPTIONAL { ?country wdt:P31 wd:Q3624078 . BIND(true AS ?sovereign) }
        OPTIONAL { ?country wdt:P30 ?continent .
                   ?continent rdfs:label ?continentLabel FILTER(lang(?continentLabel) = "en") }
      }
      OPTIONAL { ?p wdt:P106 ?occ . ?occ rdfs:label ?occLabel FILTER(lang(?occLabel) = "en" || lang(?occLabel) = "mul") }
      OPTIONAL { ?p wdt:P18 ?image }
    }`);

  const people = new Map();
  for (const r of rows) {
    const id = qid(r.p.value);
    let p = people.get(id);
    if (!p) {
      p = {
        id,
        name: r.label.value,
        description: r.desc?.value ?? "",
        title: r.title.value,
        sitelinks: Number(r.sl.value),
        births: new Set(),
        deaths: new Set(),
        genders: [], // every gender Wikidata lists, in the order it gave them
        countries: new Map(), // qid -> {name, sovereign, continents:Set}
        occupations: new Map(), // qid -> label
        image: r.image?.value ?? null,
      };
      people.set(id, p);
    }
    // Prefer the English name over the "mul" one when Wikidata has both.
    if (r.label["xml:lang"] === "en") p.name = r.label.value;
    p.births.add(r.birth.value);
    if (r.death) p.deaths.add(r.death.value);
    if (r.gender && r.genderLabel && keepGender(qid(r.gender.value)) &&
        !p.genders.includes(r.genderLabel.value))
      p.genders.push(r.genderLabel.value);
    if (r.country && r.countryLabel) {
      const cid = qid(r.country.value);
      const c = p.countries.get(cid) ?? {
        name: r.countryLabel.value,
        sovereign: false,
        continents: new Set(),
      };
      if (r.sovereign) c.sovereign = true;
      if (r.continentLabel) c.continents.add(r.continentLabel.value);
      p.countries.set(cid, c);
    }
    if (r.occ && r.occLabel && (r.occLabel["xml:lang"] === "en" || !p.occupations.has(qid(r.occ.value))))
      p.occupations.set(qid(r.occ.value), r.occLabel.value);
  }
  return [...people.values()];
}

// Wikidata dates look like "1961-08-04T00:00:00Z" (BC dates start with "-").
function year(dateStrings) {
  const years = [...dateStrings]
    .map((d) => parseInt(d, 10))
    .filter((y) => Number.isFinite(y));
  if (!years.length) return null;
  return Math.min(...years); // if sources disagree, take the earliest
}

// Step 3: pageviews over the 365 days up to yesterday (so a weekly run
// really does pick up the latest week).
// Returns { median, mean, week }: views on a typical day (the median of the
// 365 days, so a one-week news spike doesn't make someone look famous), the
// average day, and the average day over the last 7 days. null if this one
// article kept failing.
const DAY = 86400000;
const viewsEnd = new Date(Math.floor(Date.now() / DAY) * DAY - DAY); // yesterday, UTC
const viewsStart = new Date(viewsEnd - 364 * DAY);
async function pageviews(title) {
  const start = viewsStart;
  const end = viewsEnd;
  const fmt = (d) => d.toISOString().slice(0, 10).replaceAll("-", "");
  const article = encodeURIComponent(title.replaceAll(" ", "_"));
  const url =
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/" +
    `${article}/daily/${fmt(start)}00/${fmt(end)}00`;
  // Retry busy (429) and server (5xx) errors and dropped connections, waiting
  // longer each time: 2, 4, 8, 16, 32 seconds.
  for (let attempt = 1; attempt <= 6; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    } catch {
      res = null;
    }
    if (res?.ok) {
      const json = await res.json();
      return viewStats(json.items.map((m) => m.views), (end - start) / DAY + 1);
    }
    if (res?.status === 404) return { median: 0, mean: 0, week: 0 }; // no views recorded
    if (res && res.status !== 429 && res.status < 500) return null;
    if (attempt < 6) {
      const retryAfter = Number(res?.headers.get("retry-after")) * 1000;
      await sleep(retryAfter || 2000 * 2 ** (attempt - 1));
    }
  }
  return null;
}

// Days with no views are missing from the API's answer, so count them as 0.
export function viewStats(daily, days) {
  const all = [...daily, ...Array(Math.max(0, days - daily.length)).fill(0)];
  const total = all.reduce((a, b) => a + b, 0);
  const lastWeek = daily.slice(-7);
  return {
    median: Math.round(median(all)),
    mean: Math.round(total / days),
    week: Math.round(lastWeek.reduce((a, b) => a + b, 0) / 7),
  };
}

// Year total of views from the Wikipedia apps, or null if it failed.
async function appViews(title) {
  const fmt = (d) => d.toISOString().slice(0, 10).replaceAll("-", "");
  const article = encodeURIComponent(title.replaceAll(" ", "_"));
  const url =
    "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/mobile-app/user/" +
    `${article}/daily/${fmt(viewsStart)}00/${fmt(viewsEnd)}00`;
  for (let attempt = 1; attempt <= 6; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    } catch {
      res = null;
    }
    if (res?.ok) return (await res.json()).items.reduce((sum, m) => sum + m.views, 0);
    if (res?.status === 404) return 0;
    if (res && res.status !== 429 && res.status < 500) return null;
    if (attempt < 6) {
      const retryAfter = Number(res?.headers.get("retry-after")) * 1000;
      await sleep(retryAfter || 2000 * 2 ** (attempt - 1));
    }
  }
  return null;
}

// Lowers the views of people whose traffic looks automated (see
// BOT_CHECK_MIN). Saves app totals in the pageviews cache as it goes.
async function checkBotTraffic(people, cache) {
  cache.app ??= {};
  const checked = [...people.values()].filter((p) => p.views >= BOT_CHECK_MIN);
  const todo = checked.filter((p) => !(p.wiki in cache.app));
  console.log(`Checking app views for ${checked.length} people (${todo.length} to fetch)…`);
  let next = 0, n = 0;
  const worker = async () => {
    while (next < todo.length) {
      const p = todo[next++];
      const app = await appViews(p.wiki);
      if (app !== null) cache.app[p.wiki] = app;
      if (++n % 50 === 0) {
        process.stdout.write(`  ${n}/${todo.length}\r`);
        await writeFile(VIEWS_CACHE, JSON.stringify(cache));
      }
      await sleep(150);
    }
  };
  await Promise.all(Array.from({ length: PAGEVIEW_WORKERS }, worker));
  await writeFile(VIEWS_CACHE, JSON.stringify(cache));
  // The usual app share: the median over everyone checked from the same
  // main country (readers in India, for example, use the app far less), or
  // over everyone if fewer than 15 people from that country were checked.
  const share = (p) => cache.app[p.wiki] / (cache.views[p.wiki].mean * ((viewsEnd - viewsStart) / DAY + 1));
  const withApp = checked.filter((p) => p.wiki in cache.app && cache.views[p.wiki].mean > 0);
  const overall = median(withApp.map(share));
  const byCountry = new Map();
  for (const p of withApp) byCountry.set(p.country, [...(byCountry.get(p.country) ?? []), share(p)]);
  const usualFor = (p) => {
    const list = byCountry.get(p.country) ?? [];
    return list.length >= 15 ? median(list) : overall;
  };
  let lowered = 0;
  for (const p of withApp) {
    const usual = usualFor(p);
    if (!usual) continue;
    if (share(p) >= usual * BOT_SHARE_FACTOR) continue;
    const estimate = Math.round(cache.app[p.wiki] / usual / ((viewsEnd - viewsStart) / DAY + 1));
    if (estimate < p.views) {
      console.log(`  Likely automated traffic: ${p.name} (${p.views} a day → about ${estimate})`);
      p.views = estimate;
      p.botTraffic = true; // kept out of In the news; not saved
      lowered++;
    }
  }
  console.log(`  Usual app share ${(overall * 100).toFixed(1)}% (by country where possible); lowered ${lowered} people.`);
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  if (!s.length) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// A person's citizenships with the main one first (see identity.mjs).
export function rankCountries(p, facts, demonyms, successors = new Map()) {
  const list = [...p.countries].map(([id, c]) => ({ id, ...c }));
  const ordered = orderCountries(list, { description: p.description, ...facts }, demonyms);
  return foldHistorical(ordered, successors);
}

// Extra facts used to choose the main citizenship: sport country, birthplace
// country, every country's demonym and its later states. Returns
// { facts, demonyms, successors }.
export async function countryFacts(people) {
  const facts = new Map();
  const ids = people.map((p) => p.id);
  for (let i = 0; i < ids.length; i += 150) {
    for (const [id, f] of await fetchCountryFacts(ids.slice(i, i + 150), sparql))
      facts.set(id, f);
    await sleep(500);
  }
  const countryIds = [...new Set(people.flatMap((p) => [...p.countries.keys()]))];
  const demonyms = await fetchDemonyms(countryIds, sparql);
  const successors = await fetchSuccessors(countryIds, sparql);
  return { facts, demonyms, successors };
}

// Music genres (P136) of people with a music job, as lowercase labels.
// Only used to pick pop, rap or rock as their main category.
const MUSIC_OCCUPATIONS = new Set(
  CATEGORIES.filter((c) => ["musicians", "pop", "rap", "rock"].includes(c.id))
    .flatMap((c) => Object.values(c.occupations)),
);
async function fetchGenres(people) {
  const ids = people
    .filter((p) => [...p.occupations.values()].some((o) => MUSIC_OCCUPATIONS.has(o)))
    .map((p) => p.id);
  const out = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await sparql(`
      SELECT ?p ?gl WHERE {
        VALUES ?p { ${ids.slice(i, i + 150).map((id) => `wd:${id}`).join(" ")} }
        ?p wdt:P136 ?g . ?g rdfs:label ?gl FILTER(lang(?gl) = "en")
      }`);
    for (const r of rows) {
      const id = qid(r.p.value);
      const list = out.get(id) ?? [];
      if (!list.includes(r.gl.value.toLowerCase())) list.push(r.gl.value.toLowerCase());
      out.set(id, list);
    }
    await sleep(500);
  }
  return out;
}

// Commons file URL -> a 330px thumbnail URL served by Wikimedia.
function thumb(imageUri) {
  if (!imageUri) return null;
  const file = decodeURIComponent(
    imageUri.slice(imageUri.lastIndexOf("/") + 1),
  );
  return {
    src: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=330`,
    page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(" ", "_"))}`,
  };
}

// Steps 1 and 2: who the candidates are and their facts.
async function fetchPeople() {
  console.log("Building people data from Wikidata…");
  const byId = new Map();
  const categoryMembers = new Map(CATEGORIES.map((c) => [c.id, new Map()]));

  for (const cat of CATEGORIES) {
    for (const occ of Object.keys(cat.occupations)) {
      const ids = await candidates(occ, cat.minSitelinks);
      ids.forEach(([id, sl]) => categoryMembers.get(cat.id).set(id, sl));
      console.log(`  ${cat.name} / ${cat.occupations[occ]}: ${ids.length}`);
      await sleep(500);
    }
  }

  // Only look closer at the most-linked people in each category: the final
  // cut keeps far fewer than this anyway.
  const candidateCount = new Map();
  for (const [catId, members] of categoryMembers) {
    candidateCount.set(catId, members.size);
    const cat = CATEGORIES.find((c) => c.id === catId);
    const look = Math.max(PRESELECT, (cat.guessPool ?? 0) * GUESS_PRESELECT_FACTOR);
    const top = [...members].sort((a, b) => b[1] - a[1]).slice(0, look);
    categoryMembers.set(catId, new Set(top.map(([id]) => id)));
  }
  const allIds = [
    ...new Set([...categoryMembers.values()].flatMap((s) => [...s])),
  ];
  // Tail people fetched in a recent week keep their facts (see TAIL_VIEWS).
  const prevRaw = await readFile(CACHE, "utf8").then(JSON.parse).catch(() => null);
  const prevViews = await readFile(VIEWS_CACHE, "utf8").then(JSON.parse).catch(() => ({}));
  const prevPeople = new Map((prevRaw?.people ?? []).map((p) => [p.id, p]));
  const reused = [];
  const ids = [];
  for (const id of allIds) {
    const old = prevPeople.get(id);
    const v = old && prevViews.views?.[old.wiki];
    const tail = typeof v === "object" && v.median < TAIL_VIEWS;
    if (old && reusable(old.fetched, id, tail)) reused.push(old);
    else ids.push(id);
  }
  console.log(`Fetching details for ${ids.length} people (${reused.length} reused from recent weeks)…`);
  for (let i = 0; i < ids.length; i += 150) {
    for (const p of await details(ids.slice(i, i + 150))) byId.set(p.id, p);
    process.stdout.write(
      `  ${Math.min(i + 150, ids.length)}/${ids.length}\r`,
    );
    await sleep(500);
  }
  console.log("");
  console.log("Fetching music genres, to tell pop, rap and rock apart…");
  const genres = await fetchGenres([...byId.values()]);
  console.log("Fetching sport and birth countries, to pick each main citizenship…");
  const { facts, demonyms, successors } = await countryFacts([...byId.values()]);

  // Turn raw rows into the compact shape the game uses; drop incomplete people.
  const people = new Map();
  // Country name -> its continents, so the game can tell which continent a
  // person's main citizenship is on (a person's "continents" covers all of
  // their citizenships).
  const countryContinents = {};
  for (const p of reused) {
    people.set(p.id, p);
    for (const c of p.countries)
      if (prevRaw.countryContinents?.[c]) countryContinents[c] = prevRaw.countryContinents[c];
  }
  for (const p of byId.values()) {
    const born = year(p.births);
    const countries = rankCountries(p, facts.get(p.id), demonyms, successors);
    const genders = orderGenders(p.genders);
    if (born === null || !genders.length || !countries.length || !p.occupations.size) continue;
    for (const c of countries)
      countryContinents[c.name] = [
        ...new Set([...(countryContinents[c.name] ?? []), ...c.continents]),
      ];
    if (/^Q\d+$/.test(p.name)) continue; // no English label
    people.set(p.id, {
      id: p.id,
      name: p.name,
      description: p.description,
      wiki: p.title,
      born,
      died: p.deaths.size ? year(p.deaths) : null,
      // gender and country are the main ones, which the game compares.
      // genders (only when there is more than one) and countries list them
      // all, main one first.
      gender: genders[0],
      ...(genders.length > 1 ? { genders } : {}),
      country: countries[0].name,
      countries: [...new Set(countries.map((c) => c.name))],
      continents: [
        ...new Set([...p.countries.values()].flatMap((c) => [...c.continents])),
      ],
      occupations: [...p.occupations.values()],
      ...(genres.has(p.id) ? { genres: genres.get(p.id) } : {}),
      sitelinks: p.sitelinks,
      image: thumb(p.image),
      fetched: viewsWindowKey(), // when these facts were fetched; not saved
    });
  }
  fixCitizenships(people, countryContinents);
  return {
    people: [...people.values()],
    candidateCount: Object.fromEntries(candidateCount),
    countryContinents,
  };
}

// Categories that are no longer in categories.mjs stay in the data, frozen,
// marked "retired": days already scheduled (and past puzzles in the archive)
// still use them, but they're never picked for a new day.
export function keepRetiredCategories(out, previous) {
  if (!previous) return out;
  const live = new Set(out.categories.map((c) => c.id));
  const have = new Set(out.people.map((p) => p.id));
  const prevPeople = new Map(previous.people.map((p) => [p.id, p]));
  for (const c of previous.categories) {
    if (live.has(c.id)) continue;
    out.categories.push({ ...c, retired: true });
    for (const id of c.people) {
      if (have.has(id) || !prevPeople.has(id)) continue;
      out.people.push(prevPeople.get(id));
      have.add(id);
    }
  }
  for (const [name, continents] of Object.entries(previous.countryContinents ?? {}))
    out.countryContinents[name] ??= continents;
  return out;
}

// Retired categories still run on already-scheduled days (the old "Actors and
// filmmakers" runs until early January 2027). They can't grow their mystery
// list, but players can type anyone from the live categories that replaced
// them.
const RETIRED_GUESSES_FROM = {
  screen: ["movies", "tv", "directors", "comedy"],
};
// Live categories that overlap: Albert Camus and Jean-Paul Sartre are
// "Philosophers and thinkers" answers, but a player will try them in
// "Writers and poets" too (and Voltaire the other way round). Each can be
// typed in the other; they are never the mystery person there.
const SHARED_GUESSES_FROM = {
  writers: ["thinkers"],
  thinkers: ["writers"],
};
export function widenRetiredGuesses(out) {
  const byId = new Map(out.categories.map((c) => [c.id, c]));
  for (const [id, from] of Object.entries(RETIRED_GUESSES_FROM)) {
    const c = byId.get(id);
    if (!c?.retired) continue;
    const own = new Set(c.people);
    const extra = new Set(
      from.flatMap((f) => [...(byId.get(f)?.people ?? []), ...(byId.get(f)?.alsoGuessable ?? [])]),
    );
    c.alsoGuessable = [...extra].filter((p) => !own.has(p));
  }
  for (const [id, from] of Object.entries(SHARED_GUESSES_FROM)) {
    const c = byId.get(id);
    if (!c || c.retired) continue;
    const own = new Set(c.people);
    const extra = new Set([...(c.alsoGuessable ?? []), ...from.flatMap((f) => byId.get(f)?.people ?? [])]);
    c.alsoGuessable = [...extra].filter((p) => !own.has(p));
  }
  return out;
}

async function main() {
  // USE_CACHE=1 reuses the last Wikidata download (handy while tuning).
  let raw;
  if (process.env.USE_CACHE) {
    raw = JSON.parse(await readFile(CACHE, "utf8"));
    console.log(`Using cached Wikidata download (${raw.people.length} people)`);
  } else {
    raw = await fetchPeople();
    await mkdir(new URL(".", CACHE), { recursive: true });
    await writeFile(CACHE, JSON.stringify(raw));
  }
  const people = new Map(raw.people.map((p) => [p.id, p]));

  // Popularity. Pageviews are saved to .cache/pageviews.json as they come
  // in, so if the run stops you can start it again and it carries on.
  let measure = PAGEVIEWS ? "pageviews" : "sitelinks";
  let cache = {};
  if (measure === "pageviews") {
    try {
      cache = JSON.parse(await readFile(VIEWS_CACHE, "utf8"));
    } catch {}
    cache.views ??= {};
    // Caches from before per-person dates: every entry is from cache.window.
    for (const v of Object.values(cache.views))
      if (typeof v === "object" && !v.day) v.day = cache.window;
    // Keep only entries for people still looked at, and fetch again whoever
    // isn't in the tail or whose turn it is (see TAIL_VIEWS).
    const titles = new Set([...people.values()].map((p) => p.wiki));
    for (const t of Object.keys(cache.views)) if (!titles.has(t)) delete cache.views[t];
    const fresh = (p) => {
      const v = cache.views[p.wiki];
      return typeof v === "object" && reusable(v.day, p.id, v.median < TAIL_VIEWS);
    };
    const todo = [...people.values()].filter((p) => !fresh(p));
    // App views (bot check) are only reused on the same day.
    if (cache.window !== viewsWindowKey()) cache.app = {};
    cache.window = viewsWindowKey();
    console.log(
      `Getting pageviews for ${todo.length} people (${people.size - todo.length} saved from recent runs). This takes a while…`,
    );
    let n = 0;
    let failedInARow = 0;
    let next = 0;
    // A few requests at a time, each worker pausing between its own, keeps
    // the total far under the API's rate limit but makes the job much shorter.
    const worker = async () => {
      while (next < todo.length && failedInARow < 10) {
        const p = todo[next++];
        const views = await pageviews(p.wiki);
        if (views === null) {
          failedInARow++;
          console.warn(`\n  No pageviews for "${p.wiki}", skipping.`);
          if (failedInARow === 10)
            console.warn(
              "  The Pageviews API failed 10 times in a row. Saved progress; run the script again later to carry on.",
            );
        } else {
          failedInARow = 0;
          cache.views[p.wiki] = { ...views, day: viewsWindowKey() };
        }
        if (++n % 50 === 0) {
          process.stdout.write(`  ${n}/${todo.length}\r`);
          await writeFile(VIEWS_CACHE, JSON.stringify(cache));
        }
        await sleep(150);
      }
    };
    await Promise.all(Array.from({ length: PAGEVIEW_WORKERS }, worker));
    await mkdir(new URL(".", VIEWS_CACHE), { recursive: true });
    await writeFile(VIEWS_CACHE, JSON.stringify(cache));
    console.log("");
    let missing = 0;
    // A person's popularity is views on a typical day (see pageviews()).
    for (const p of people.values()) {
      const v = cache.views[p.wiki];
      if (typeof v === "object") {
        p.views = v.median;
        // Only used for "In the news" below, not saved. A reused week is old news.
        p.weekViews = v.day === viewsWindowKey() ? v.week : 0;
      }
      else missing++;
    }
    if (missing > people.size * 0.02) {
      console.warn(
        `  Pageviews are missing for ${missing} people, too many to trust. Using language-edition counts instead.`,
      );
      console.warn("  Run the script again to fetch the rest.");
      measure = "sitelinks";
    } else if (missing) {
      // A handful of failures: leave those people out rather than guess.
      for (const p of [...people.values()])
        if (typeof cache.views[p.wiki] !== "object") people.delete(p.id);
      console.log(`  Left out ${missing} people whose pageviews failed.`);
    }
  }
  // The weekly GitHub job sets REQUIRE_PAGEVIEWS so a failed pageviews run
  // stops here instead of replacing good data with the fallback ranking.
  if (measure === "sitelinks" && process.env.REQUIRE_PAGEVIEWS) {
    console.error(
      "Pageviews were required but could not be fetched. Nothing written.",
    );
    process.exit(1);
  }
  if (measure === "pageviews") await checkBotTraffic(people, cache);
  if (measure === "sitelinks") for (const p of people.values()) delete p.views;
  const score = (p) => (measure === "pageviews" ? p.views : p.sitelinks);

  // Categories: each person gets ONE main category (see assign.mjs), and
  // broad categories (Musicians, Sports) also take everyone from the narrower
  // ones they include.
  const assigned = new Map(CATEGORIES.map((c) => [c.id, []]));
  for (const p of people.values()) {
    for (const id of categoriesOf(mainCategory(p))) assigned.get(id).push(p);
  }

  const categories = [];
  const used = new Set();
  for (const cat of CATEGORIES) {
    const members = assigned.get(cat.id)
      .filter((p) => measure !== "pageviews" || p.views >= MIN_VIEWS)
      .sort((a, b) => score(b) - score(a));
    const max = cat.maxPeople ?? MAX_PER_CATEGORY;
    // maxPeople also skips the top-fraction rule: keep that many if there are.
    const keep = cat.includes || cat.maxPeople
      ? max
      : Math.min(
          max,
          Math.max(
            MIN_PER_CATEGORY,
            Math.round(raw.candidateCount[cat.id] * KEEP_TOP_FRACTION),
          ),
        );
    const kept = members.slice(0, keep);
    kept.forEach((p) => used.add(p.id));
    categories.push({
      id: cat.id,
      name: cat.name,
      family: cat.family,
      medianPopularity: median(kept.map(score)),
      // The occupation shown for a guess (when the person has no "known" job)
      // is the first one in this list it has. Broad categories list their
      // narrower categories' jobs too.
      mainOccupations: [...new Set([
        ...Object.values(cat.occupations),
        ...(cat.includes ?? []).flatMap((id) => Object.values(CATEGORIES.find((c) => c.id === id).occupations)),
      ])],
      people: kept.map((p) => p.id),
    });
  }

  // Guess-only people: categories with a guessPool also let players type
  // anyone with one of their occupations, most viewed first, up to guessPool
  // people in all. They are never picked as the mystery person.
  for (const cat of CATEGORIES) {
    if (!cat.guessPool) continue;
    const c = categories.find((x) => x.id === cat.id);
    const answers = new Set(c.people);
    // Broad categories (Musicians, Sports) also take the jobs of the
    // narrower ones they include: a guitarist can be typed in Musicians.
    const jobs = new Set([
      ...Object.values(cat.occupations),
      ...(cat.includes ?? []).flatMap((id) => Object.values(CATEGORIES.find((x) => x.id === id).occupations)),
    ]);
    const extra = [...people.values()]
      .filter((p) => !answers.has(p.id) && p.occupations.some((o) => jobs.has(o)))
      .filter((p) => measure !== "pageviews" || p.views >= MIN_VIEWS)
      .sort((a, b) => score(b) - score(a))
      .slice(0, Math.max(0, cat.guessPool - c.people.length));
    extra.forEach((p) => used.add(p.id));
    c.alsoGuessable = extra.map((p) => p.id);
  }

  // Difficulty: categories are ranked by the median popularity of their
  // people. The most popular third is easy, the next third medium, the rest
  // hard. (Later, with many more categories, this can use fixed thresholds.)
  const ranked = [...categories].sort(
    (a, b) => b.medianPopularity - a.medianPopularity,
  );
  ranked.forEach((c, i) => {
    c.tier = TIER_NAMES[Math.min(2, Math.floor((i * 3) / ranked.length))];
    c.multiplier = MULTIPLIER[c.tier];
  });
  // Each possible answer also gets its own tier, from how they rank among
  // all possible answers in the game: the day's puzzle labels and scores a
  // category by its answer, so a Hard category can still serve an Easy pick
  // (see daily.js). Easy is the top ANSWER_TIERS.easy, and so on.
  // The cut-offs come from each category's first MAX_PER_CATEGORY people
  // only, so a category that keeps more (Movie stars, maxPeople) gets more
  // Medium and Hard answers without making everyone else's tiers harder.
  const answerIds = new Set(categories.flatMap((c) => c.people));
  const base = [...new Set(categories.flatMap((c) => c.people.slice(0, MAX_PER_CATEGORY)))]
    .map((id) => score(people.get(id)))
    .sort((a, b) => b - a);
  const easyCut = base[Math.floor(base.length * ANSWER_TIERS.easy)];
  const mediumCut = base[Math.floor(base.length * (ANSWER_TIERS.easy + ANSWER_TIERS.medium))];
  for (const id of answerIds) {
    const p = people.get(id);
    p.tier = score(p) > easyCut ? "easy" : score(p) > mediumCut ? "medium" : "hard";
  }
  console.log(`  Answer tiers: Easy above ${easyCut}, Medium above ${mediumCut}, Hard below.`);
  for (const p of people.values()) if (!answerIds.has(p.id)) delete p.tier;
  for (const c of categories) {
    console.log(
      `  ${c.name}: kept ${c.people.length} of ${raw.candidateCount[c.id]}, median ${c.medianPopularity} ${measure} → ${c.tier}` +
        (c.alsoGuessable ? `, plus ${c.alsoGuessable.length} guess-only` : ""),
    );
  }

  // In the news: who spiked over the last 7 days. People who died in the
  // last two months are left out (a death is a spike nobody wants to guess).
  // The weekly refresh runs on Sunday, so the weekend round uses the week
  // before: a week behind, but needing no extra job.
  const news = [];
  if (measure === "pageviews") {
    const recentDeathYear = new Date(viewsEnd - 60 * DAY).getUTCFullYear();
    news.push(...[...people.values()]
      .filter((p) => !p.botTraffic)
      .filter((p) => p.weekViews >= NEWS_MIN_VIEWS && p.weekViews >= NEWS_RATIO * Math.max(1, p.views))
      .filter((p) => p.died == null || p.died < recentDeathYear)
      .sort((a, b) => b.weekViews - a.weekViews)
      .slice(0, NEWS_MAX));
    news.forEach((p) => used.add(p.id));
    console.log(`  In the news: ${news.length} people (${news.slice(0, 5).map((p) => p.name).join(", ")}…)`);
  }
  for (const p of people.values()) {
    delete p.weekViews;
    delete p.botTraffic;
    delete p.fetched;
  }

  const out = {
    builtAt: new Date().toISOString(),
    popularityMeasure: measure,
    source: "Wikidata (CC0) and Wikimedia Pageviews",
    categories,
    // The weekend bonus round's people, from the 7 days up to `to`.
    news: news.length >= NEWS_MIN
      ? {
          from: new Date(viewsEnd - 6 * DAY).toISOString().slice(0, 10),
          to: viewsEnd.toISOString().slice(0, 10),
          people: news.map((p) => p.id),
        }
      : null,
    people: [...people.values()].filter((p) => used.has(p.id)),
  };
  const usedCountries = new Set(out.people.flatMap((p) => p.countries));
  out.countryContinents = Object.fromEntries(
    Object.entries(raw.countryContinents ?? {}).filter(([name]) => usedCountries.has(name)),
  );
  const previous = await readFile(OUT, "utf8").then(JSON.parse).catch(() => null);
  keepRetiredCategories(out, previous);
  widenRetiredGuesses(out);
  // What each person is best known for now (the job the game shows).
  addKnownFor(out);
  // Paid clues about who each person is (a film, a team, an album…). If
  // Wikidata fails here, keep last week's clues rather than stop the refresh.
  try {
    await addClues(out, sparql);
  } catch (err) {
    console.warn(`  Couldn't fetch clues (${err.message}); keeping the previous ones.`);
    const old = new Map((previous?.people ?? []).map((p) => [p.id, p.clues]));
    for (const p of out.people) if (old.get(p.id)) p.clues = old.get(p.id);
  }
  // Birthdays, for "Born on this day" and holiday bonus rounds.
  await addBirthdays(out, previous);
  // Height and award counts to compare guesses with (issue #26). Same
  // fallback: keep last week's values if Wikidata fails.
  try {
    await addAttributes(out, sparql);
  } catch (err) {
    console.warn(`  Couldn't fetch height/awards (${err.message}); keeping the previous ones.`);
    const old = new Map((previous?.people ?? []).map((p) => [p.id, p]));
    for (const p of out.people) {
      const o = old.get(p.id);
      if (o?.height) p.height = o.height;
      if (o?.awards) p.awards = o.awards;
    }
  }
  // Keep the day-by-day answer schedule from the previous data, so this
  // refresh can't change any day that is already scheduled.
  addSchedule(out, previous);
  await mkdir(new URL(".", OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out));
  console.log(`Wrote ${out.people.length} people to public/data/people.json`);
}

// Run only when started directly (not when another script imports it).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
