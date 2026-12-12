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
//
// It needs Node 18 or newer and no packages. The live game never calls
// Wikipedia or Wikidata; it only reads the JSON file this script writes.

import { writeFile, readFile, mkdir } from "node:fs/promises";
import { CATEGORIES } from "./categories.mjs";
import { addSchedule } from "./schedule.mjs";
import { addKnownFor } from "./known-for.mjs";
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

// ---- Settings you may want to tweak ----------------------------------------
const MIN_SITELINKS = Number(process.env.MIN_SITELINKS ?? 40); // first, rough popularity cut
const KEEP_TOP_FRACTION = Number(process.env.KEEP_TOP_FRACTION ?? 0.25); // keep top 25%
const MIN_PER_CATEGORY = 60; // never keep fewer than this (if available)
const MAX_PER_CATEGORY = 250; // never keep more than this
const PRESELECT = 1000; // most-linked people per category to look at closely
const PAGEVIEWS = process.env.PAGEVIEWS !== "off"; // PAGEVIEWS=off skips the API
const TIER_NAMES = ["easy", "medium", "hard"];
const MULTIPLIER = { easy: 1, medium: 2, hard: 3 };
// ----------------------------------------------------------------------------

const USER_AGENT =
  "WikiPeopleGuessGame/0.1 (https://github.com/fnavas5/wiki-game; data build script)";
const SPARQL = "https://query.wikidata.org/sparql";
const OUT = new URL("../public/data/people.json", import.meta.url);
const CACHE = new URL("../.cache/wikidata-people.json", import.meta.url);
const VIEWS_CACHE = new URL("../.cache/pageviews.json", import.meta.url);
// Saved pageviews are only reused for the same 365-day window.
const viewsWindowKey = () => viewsEnd.toISOString().slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);

export async function sparql(query, attempt = 1) {
  let res;
  try {
    res = await fetch(SPARQL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ query }),
    });
  } catch (err) {
    if (attempt < 4) {
      console.warn(`  Wikidata connection dropped (${err.message}), retrying…`);
      await sleep(5000 * attempt);
      return sparql(query, attempt + 1);
    }
    throw err;
  }
  if (!res.ok) {
    if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
      const wait =
        Number(res.headers.get("retry-after")) * 1000 || 5000 * attempt;
      console.warn(
        `  Wikidata said ${res.status}, retrying in ${wait / 1000}s`,
      );
      await sleep(wait);
      return sparql(query, attempt + 1);
    }
    throw new Error(`Wikidata query failed: ${res.status} ${await res.text()}`);
  }
  try {
    const json = await res.json();
    return json.results.bindings;
  } catch (err) {
    // Wikidata sometimes cuts off a long answer midway; ask again.
    if (attempt < 4) {
      console.warn(`  Wikidata answer was cut off (${err.message}), retrying…`);
      await sleep(5000 * attempt);
      return sparql(query, attempt + 1);
    }
    throw err;
  }
}

// Step 1: candidates, one occupation at a time (small queries stay fast).
// Returns [qid, number of language editions] pairs.
async function candidates(occupationQid) {
  const rows = await sparql(`
    SELECT ?p ?sl WHERE {
      ?p wdt:P106 wd:${occupationQid};
         wdt:P31 wd:Q5;
         wikibase:sitelinks ?sl .
      FILTER(?sl >= ${MIN_SITELINKS})
    }`);
  return rows.map((r) => [qid(r.p.value), Number(r.sl.value)]);
}

// Step 2: details for a batch of people.
export async function details(ids) {
  const values = ids.map((id) => `wd:${id}`).join(" ");
  const rows = await sparql(`
    SELECT ?p ?label ?desc ?title ?sl ?birth ?death ?gender ?genderLabel
           ?country ?countryLabel ?sovereign ?continentLabel ?occ ?occLabel ?image
    WHERE {
      VALUES ?p { ${values} }
      ?p rdfs:label ?label FILTER(lang(?label) = "en")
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
      OPTIONAL { ?p wdt:P106 ?occ . ?occ rdfs:label ?occLabel FILTER(lang(?occLabel) = "en") }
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
    if (r.occ && r.occLabel)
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
// Returns average views per day, or null if this one article kept failing.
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
      const total = json.items.reduce((sum, m) => sum + m.views, 0);
      const days = (end - start) / DAY + 1;
      return Math.round(total / days);
    }
    if (res?.status === 404) return 0; // no views recorded
    if (res && res.status !== 429 && res.status < 500) return null;
    if (attempt < 6) {
      const retryAfter = Number(res?.headers.get("retry-after")) * 1000;
      await sleep(retryAfter || 2000 * 2 ** (attempt - 1));
    }
  }
  return null;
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
      const ids = await candidates(occ);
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
    const top = [...members].sort((a, b) => b[1] - a[1]).slice(0, PRESELECT);
    categoryMembers.set(catId, new Set(top.map(([id]) => id)));
  }
  const allIds = [
    ...new Set([...categoryMembers.values()].flatMap((s) => [...s])),
  ];
  console.log(`Fetching details for ${allIds.length} people…`);
  for (let i = 0; i < allIds.length; i += 150) {
    for (const p of await details(allIds.slice(i, i + 150))) byId.set(p.id, p);
    process.stdout.write(
      `  ${Math.min(i + 150, allIds.length)}/${allIds.length}\r`,
    );
    await sleep(500);
  }
  console.log("");
  console.log("Fetching sport and birth countries, to pick each main citizenship…");
  const { facts, demonyms, successors } = await countryFacts([...byId.values()]);

  // Turn raw rows into the compact shape the game uses; drop incomplete people.
  const people = new Map();
  // Country name -> its continents, so the game can tell which continent a
  // person's main citizenship is on (a person's "continents" covers all of
  // their citizenships).
  const countryContinents = {};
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
      sitelinks: p.sitelinks,
      image: thumb(p.image),
    });
  }
  return {
    people: [...people.values()],
    candidateCount: Object.fromEntries(candidateCount),
    countryContinents,
  };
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
  if (measure === "pageviews") {
    let cache = {};
    try {
      cache = JSON.parse(await readFile(VIEWS_CACHE, "utf8"));
      if (cache.window !== viewsWindowKey()) cache = {};
    } catch {}
    cache.window = viewsWindowKey();
    cache.views ??= {};
    const todo = [...people.values()].filter((p) => !(p.wiki in cache.views));
    console.log(
      `Getting pageviews for ${todo.length} people (${people.size - todo.length} already saved). This takes a while…`,
    );
    let n = 0;
    let failedInARow = 0;
    for (const p of todo) {
      const views = await pageviews(p.wiki);
      if (views === null) {
        failedInARow++;
        console.warn(`\n  No pageviews for "${p.wiki}", skipping.`);
        if (failedInARow >= 10) {
          console.warn(
            "  The Pageviews API failed 10 times in a row. Saved progress; run the script again later to carry on.",
          );
          break;
        }
      } else {
        failedInARow = 0;
        cache.views[p.wiki] = views;
      }
      if (++n % 50 === 0) {
        process.stdout.write(`  ${n}/${todo.length}\r`);
        await writeFile(VIEWS_CACHE, JSON.stringify(cache));
      }
      await sleep(150); // stay well under the API's rate limit
    }
    await mkdir(new URL(".", VIEWS_CACHE), { recursive: true });
    await writeFile(VIEWS_CACHE, JSON.stringify(cache));
    console.log("");
    let missing = 0;
    for (const p of people.values()) {
      if (p.wiki in cache.views) p.views = cache.views[p.wiki];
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
        if (!(p.wiki in cache.views)) people.delete(p.id);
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
  if (measure === "sitelinks") for (const p of people.values()) delete p.views;
  const score = (p) => (measure === "pageviews" ? p.views : p.sitelinks);

  // Categories. Many people have several occupations (an actor who became a
  // president, a scientist who played football as a teenager), so each person
  // goes into the ONE category that fits best: first by words in their
  // Wikidata description, then by how many of their occupations match.
  const fit = (p, cat) => {
    const desc = p.description.toLowerCase();
    const words = cat.keywords.filter((k) =>
      new RegExp(`\\b${k}\\b`).test(desc),
    ).length;
    const occs = p.occupations.filter((o) =>
      Object.values(cat.occupations).includes(o),
    ).length;
    return words * 100 + occs;
  };
  const assigned = new Map(CATEGORIES.map((c) => [c.id, []]));
  for (const p of people.values()) {
    let best = null;
    let bestFit = 0;
    for (const cat of CATEGORIES) {
      const f = fit(p, cat);
      if (f > bestFit) [best, bestFit] = [cat, f];
    }
    if (best) assigned.get(best.id).push(p);
  }

  const categories = [];
  const used = new Set();
  for (const cat of CATEGORIES) {
    const members = assigned.get(cat.id).sort((a, b) => score(b) - score(a));
    const keep = Math.min(
      MAX_PER_CATEGORY,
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
      medianPopularity: median(kept.map(score)),
      // The occupation shown for a guess is the first one in this list it has.
      mainOccupations: Object.values(cat.occupations),
      people: kept.map((p) => p.id),
    });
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
  for (const c of categories) {
    console.log(
      `  ${c.name}: kept ${c.people.length} of ${raw.candidateCount[c.id]}, median ${c.medianPopularity} ${measure} → ${c.tier}`,
    );
  }

  const out = {
    builtAt: new Date().toISOString(),
    popularityMeasure: measure,
    source: "Wikidata (CC0) and Wikimedia Pageviews",
    categories,
    people: [...people.values()].filter((p) => used.has(p.id)),
  };
  const usedCountries = new Set(out.people.flatMap((p) => p.countries));
  out.countryContinents = Object.fromEntries(
    Object.entries(raw.countryContinents ?? {}).filter(([name]) => usedCountries.has(name)),
  );
  // What each person is best known for now (the job the game shows).
  addKnownFor(out);
  // Keep the day-by-day answer schedule from the previous data, so this
  // refresh can't change any day that is already scheduled.
  const previous = await readFile(OUT, "utf8").then(JSON.parse).catch(() => null);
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
