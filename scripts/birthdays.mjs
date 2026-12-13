#!/usr/bin/env node
// Adds each person's birthday ("bday": "MM-DD") to people.json, for the
// "Born on this day" bonus round and holiday themes (public/themes.js).
//
//   node scripts/birthdays.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addBirthdays() every time it writes new data.
//
// Only birth dates Wikidata knows to the day are used (precision 11), never
// a year-only date stored as 1 January. Only dates entered in the Gregorian
// calendar, from 1583 on: Wikidata converts old Julian dates, which would
// put Nero's birthday on 13 December when Wikipedia says 15 December.
// If day-precise dates disagree, the "preferred" one wins; if they still
// disagree, the person gets no birthday rather than a wrong one.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { sparql } from "./sparql.mjs";

const BATCH = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Map of person id -> "MM-DD".
export async function fetchBirthdays(ids) {
  const found = new Map(); // id -> { preferred: Set, normal: Set }
  for (let i = 0; i < ids.length; i += BATCH) {
    const values = ids.slice(i, i + BATCH).map((id) => `wd:${id}`).join(" ");
    const rows = await sparql(`
      SELECT ?p ?t ?rank WHERE {
        VALUES ?p { ${values} }
        ?p p:P569 ?st .
        ?st wikibase:rank ?rank FILTER(?rank != wikibase:DeprecatedRank)
        ?st psv:P569 [ wikibase:timeValue ?t; wikibase:timePrecision 11;
                       wikibase:timeCalendarModel wd:Q1985727 ] .
      }`);
    for (const r of rows) {
      const id = r.p.value.split("/").pop();
      const m = /^-?\d+-(\d\d-\d\d)T/.exec(r.t.value);
      if (!m || parseInt(r.t.value, 10) < 1583) continue;
      const f = found.get(id) ?? { preferred: new Set(), normal: new Set() };
      (r.rank.value.endsWith("PreferredRank") ? f.preferred : f.normal).add(m[1]);
      found.set(id, f);
    }
    if (i + BATCH < ids.length) await sleep(500);
  }
  const out = new Map();
  for (const [id, f] of found) {
    const days = f.preferred.size ? f.preferred : f.normal;
    if (days.size === 1) out.set(id, [...days][0]);
  }
  return out;
}

// Sets p.bday on every person. If Wikidata fails, keeps the previous ones.
export async function addBirthdays(out, previous = null) {
  try {
    const days = await fetchBirthdays(out.people.map((p) => p.id));
    for (const p of out.people) {
      if (days.has(p.id)) p.bday = days.get(p.id);
      else delete p.bday;
    }
  } catch (err) {
    console.warn(`  Couldn't fetch birthdays (${err.message}); keeping the previous ones.`);
    const old = new Map((previous?.people ?? []).map((p) => [p.id, p.bday]));
    for (const p of out.people) if (old.get(p.id)) p.bday = old.get(p.id);
  }
  return out;
}

// Run on its own: add birthdays to the existing people.json.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../public/data/people.json", import.meta.url);
  const data = JSON.parse(await readFile(file, "utf8"));
  await addBirthdays(data, data);
  await writeFile(file, JSON.stringify(data));
  const n = data.people.filter((p) => p.bday).length;
  console.log(`Birthdays for ${n} of ${data.people.length} people.`);
}
