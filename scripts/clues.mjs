#!/usr/bin/env node
// Extra clues about WHO each person is, for the game's paid hints: a film for
// an actor, a team for an athlete, an album for a singer, an office for a
// leader, a book for a writer.
//
//   node scripts/clues.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addClues() every time it writes new data.
//
// Each person gets `clues`: up to 3 [label, value] pairs, best clue first, for
// example [["A film they were in", "Black Swan"], ["An award they won", ...]].
// Which kinds of clue, and in what order, depends on the person's category
// (CATEGORY_CLUES below). Where a person has several values (many films), the
// one linked from the most Wikipedia language editions wins, so it's usually
// the famous one. A value that contains part of the person's name ("Ford
// Motor Company" for Henry Ford) is skipped: it would give the answer away.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CATEGORIES } from "./categories.mjs";

// Kinds of clue. `where` finds values ?v for person ?p.
const FILM_TYPES = "wd:Q11424 wd:Q202866 wd:Q24869 wd:Q229390";
export const KINDS = {
  film: {
    label: "A film they were in",
    where: `?v wdt:P161 ?p . VALUES ?t { ${FILM_TYPES} } ?v wdt:P31 ?t .`,
  },
  tv: {
    label: "A TV show they were in",
    where: `{ ?v wdt:P161 ?p } UNION { ?v wdt:P371 ?p } UNION { ?v wdt:P725 ?p }
            VALUES ?t { wd:Q5398426 wd:Q15416 wd:Q1366112 } ?v wdt:P31 ?t .`,
  },
  directed: {
    label: "A film they directed",
    where: `?v wdt:P57 ?p . VALUES ?t { ${FILM_TYPES} } ?v wdt:P31 ?t .`,
  },
  album: {
    label: "An album of theirs",
    where: `?v wdt:P175 ?p ; wdt:P31 wd:Q482994 .`,
  },
  song: {
    label: "A song of theirs",
    where: `?v wdt:P175 ?p . VALUES ?t { wd:Q7366 wd:Q134556 } ?v wdt:P31 ?t .`,
  },
  band: {
    label: "A band they were in",
    where: `?p wdt:P463 ?v . VALUES ?t { wd:Q215380 wd:Q5741069 wd:Q2088357 } ?v wdt:P31 ?t .`,
  },
  team: {
    label: "A team they played for",
    // Clubs, not national teams: the country is already a column.
    where: `?p wdt:P54 ?v . FILTER NOT EXISTS { ?v wdt:P1532 [] }`,
    skip: /national|olympic/i,
  },
  position: {
    label: "An office they held",
    where: `?p wdt:P39 ?v .`,
    anyCase: true, // "pharaoh" is fine
    // Too vague to help.
    skip: /^(member of|minister|ambassador|deputy|senator|governor)\b/i,
  },
  party: {
    label: "Their political party",
    where: `?p wdt:P102 ?v .`,
    skip: /^independent/i,
  },
  founded: {
    label: "A company they founded",
    where: `?v wdt:P112 ?p .`,
  },
  employer: {
    label: "A company they worked for",
    where: `?p wdt:P108 ?v .`,
  },
  work: {
    label: "A famous work of theirs",
    where: `?p wdt:P800 ?v .`,
  },
  book: {
    label: "A book they wrote",
    where: `?v wdt:P50 ?p .`,
  },
  created: {
    label: "Another famous work",
    where: `{ ?v wdt:P170 ?p } UNION { ?v wdt:P86 ?p } UNION { ?v wdt:P84 ?p }`,
  },
  award: {
    label: "An award they won",
    where: `?p wdt:P166 ?v .`,
  },
  mission: {
    label: "A space mission they flew",
    where: `?p wdt:P450 ?v .`,
  },
  event: {
    label: "Something they took part in",
    where: `{ ?p wdt:P793 ?v } UNION { ?p wdt:P607 ?v } UNION { ?p wdt:P1344 ?v }`,
    skip: /wedding|funeral|conference|summit|lawsuit|trial|ceremony|avalanche/i,
  },
  movement: {
    label: "A movement they belonged to",
    where: `?p wdt:P135 ?v .`,
  },
  spouse: {
    label: "Their spouse",
    where: `?p wdt:P26 ?v .`,
  },
  school: {
    label: "Where they studied",
    where: `?p wdt:P69 ?v .`,
    skip: /high school|secondary|grammar school|primary|elementary|gymnasium/i,
  },
  birthplace: {
    label: "Where they were born",
    where: `?p wdt:P19 ?v .`,
    skip: /hospital|clinic|maternity|infirmary/i,
  },
};

// Kinds tried for each category, best first. The first 3 found are kept.
// Everyone also falls back to FALLBACK, in order.
export const CATEGORY_CLUES = {
  movies: ["film", "tv", "award"],
  tv: ["tv", "film", "award"],
  comedy: ["film", "tv", "award"],
  directors: ["directed", "award", "film"],
  pop: ["song", "album", "award"],
  rap: ["album", "song", "award"],
  rock: ["band", "album", "song"],
  musicians: ["album", "song", "band"],
  internet: ["work", "tv", "award"],
  football: ["team", "award"],
  "us-sports": ["team", "award"],
  sports: ["team", "event", "award"],
  "world-leaders": ["position", "party", "spouse"],
  rulers: ["position", "spouse", "event"],
  business: ["founded", "employer", "school"],
  scientists: ["work", "award", "school"],
  writers: ["work", "book", "award"],
  artists: ["work", "created", "movement"],
  thinkers: ["work", "movement", "school"],
  explorers: ["mission", "event", "work"],
  figures: ["spouse", "work", "event"],
  // Retired categories: still in the data for days already scheduled.
  screen: ["film", "directed", "tv"],
  music: ["album", "song", "band"],
  sport: ["team", "award"],
  leaders: ["position", "party", "spouse"],
  science: ["work", "award", "school"],
  arts: ["work", "created", "award"],
};
// Lower-case labels are general ideas ("lawsuit", "atheism"), not names of a
// film, team or book, so they make poor clues (except offices: "pharaoh").
const properName = (label) => !/^[a-z]/.test(label);

const FALLBACK = ["work", "award", "school", "birthplace"];
const MAX_CLUES = 3;

// A person's clue category: the first narrow (not broad) current category
// they're in, in CATEGORIES order; otherwise any category, retired ones too.
function clueCategory(person, membership) {
  const mine = membership.get(person.id) ?? new Set();
  const current = CATEGORIES.find((c) => !c.includes && mine.has(c.id)) ?? CATEGORIES.find((c) => mine.has(c.id));
  return current?.id ?? [...mine][0];
}

// Words of the name a clue must not contain (3+ letters, ignoring "the", etc).
function nameWords(person) {
  return person.name
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["the", "von", "van", "der", "del", "los", "las"].includes(w));
}
function givesAway(value, words) {
  const v = value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const tokens = new Set(v.split(/[^a-z0-9]+/));
  return words.some((w) => tokens.has(w) || tokens.has(`${w}s`));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);

// Up to `keep` values of one kind for each person, most-linked first.
async function fetchKind(kind, ids, sparql, keep = 5) {
  const out = new Map();
  const { where } = KINDS[kind];
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await sparql(`
      SELECT ?p ?v ?vl ?sl WHERE {
        VALUES ?p { ${ids.slice(i, i + 100).map((id) => `wd:${id}`).join(" ")} }
        ${where}
        ?v wikibase:sitelinks ?sl ; rdfs:label ?vl FILTER(lang(?vl) = "en")
      }`);
    for (const r of rows) {
      const id = qid(r.p.value);
      const list = out.get(id) ?? [];
      if (!list.some((x) => x.v === r.v.value)) list.push({ v: r.v.value, label: r.vl.value, sl: Number(r.sl.value) });
      out.set(id, list);
    }
    await sleep(300);
  }
  for (const list of out.values()) list.sort((a, b) => b.sl - a.sl).splice(keep);
  return out;
}

export async function addClues(out, sparql) {
  const membership = new Map();
  for (const c of out.categories) {
    for (const id of c.people) {
      if (!membership.has(id)) membership.set(id, new Set());
      membership.get(id).add(c.id);
    }
  }
  const people = out.people.filter((p) => membership.has(p.id));
  // Which kinds each person may need, and which people each kind is asked for.
  const plan = new Map();
  const askFor = new Map(Object.keys(KINDS).map((k) => [k, []]));
  for (const p of people) {
    const kinds = [...new Set([...(CATEGORY_CLUES[clueCategory(p, membership)] ?? []), ...FALLBACK])];
    plan.set(p.id, kinds);
    for (const k of kinds) askFor.get(k).push(p.id);
  }
  // USE_CACHE=1 reuses the last download (handy while tuning the filters).
  const cacheFile = new URL("../.cache/clues.json", import.meta.url);
  let found = null;
  if (process.env.USE_CACHE) {
    found = await readFile(cacheFile, "utf8")
      .then((t) => Object.fromEntries(Object.entries(JSON.parse(t)).map(([k, v]) => [k, new Map(v)])))
      .catch(() => null);
  }
  if (!found) {
    found = {};
    for (const [kind, ids] of askFor) {
      if (!ids.length) continue;
      process.stdout.write(`  Clues: ${kind} for ${ids.length} people…\n`);
      found[kind] = await fetchKind(kind, ids, sparql);
    }
    await mkdir(new URL(".", cacheFile), { recursive: true });
    await writeFile(cacheFile, JSON.stringify(Object.fromEntries(Object.entries(found).map(([k, m]) => [k, [...m]]))));
  }
  let withClues = 0;
  for (const p of out.people) {
    const kinds = plan.get(p.id);
    if (!kinds) { delete p.clues; continue; }
    const words = nameWords(p);
    const clues = [];
    const usedValues = new Set();
    for (const kind of kinds) {
      if (clues.length >= MAX_CLUES) break;
      const { label, skip, anyCase } = KINDS[kind];
      if (clues.some(([l]) => l === label)) continue;
      const best = (found[kind]?.get(p.id) ?? []).find(
        (x) => !usedValues.has(x.v) && !/^Q\d+$/.test(x.label) && !(skip && skip.test(x.label)) && (anyCase || properName(x.label)) && !givesAway(x.label, words),
      );
      if (!best) continue;
      usedValues.add(best.v);
      clues.push([label, best.label]);
    }
    if (clues.length) { p.clues = clues; withClues++; }
    else delete p.clues;
  }
  console.log(`  Clues for ${withClues} of ${people.length} people.`);
  return out;
}

// Run on its own: update people.json in place.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { sparql } = await import("./sparql.mjs");
  const file = new URL("../public/data/people.json", import.meta.url);
  const data = JSON.parse(await readFile(file, "utf8"));
  await addClues(data, sparql);
  await writeFile(file, JSON.stringify(data));
}
