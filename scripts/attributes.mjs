#!/usr/bin/env node
// Extra facts to compare each guess with the answer (issue #26):
//
//   height  Height in cm (Wikidata P2048), rounded. Well filled in for
//           athletes (97-100% in the sports categories), patchy elsewhere,
//           so the game only shows it for sports.
//   awards  How many different awards Wikidata lists (P166, best-ranked
//           statements). Left out when none are listed: Wikidata can't tell
//           "won nothing" from "nobody added them", so the game shows
//           "None listed" rather than a firm 0.
//
//   node scripts/attributes.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addAttributes() every time it writes new data.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
// Anything outside this is a data entry mistake (a height in feet, say).
const MIN_CM = 120;
const MAX_CM = 250;

export async function addAttributes(out, sparql) {
  const ids = out.people.map((p) => p.id);
  const height = new Map();
  const awards = new Map();
  for (let i = 0; i < ids.length; i += 300) {
    const values = ids.slice(i, i + 300).map((id) => `wd:${id}`).join(" ");
    // Normalised to metres (psn:), skipping deprecated statements. Where
    // there are several (a listed height at 18, another at 30), take the
    // largest.
    const h = await sparql(`
      SELECT ?p (MAX(?m) AS ?h) WHERE {
        VALUES ?p { ${values} }
        ?p p:P2048 ?st . ?st wikibase:rank ?r FILTER(?r != wikibase:DeprecatedRank)
        ?st psn:P2048/wikibase:quantityAmount ?m .
      } GROUP BY ?p`);
    for (const r of h) {
      const cm = Math.round(Number(r.h.value) * 100);
      if (cm >= MIN_CM && cm <= MAX_CM) height.set(qid(r.p.value), cm);
    }
    await sleep(300);
    const a = await sparql(`
      SELECT ?p (COUNT(DISTINCT ?a) AS ?n) WHERE {
        VALUES ?p { ${values} }
        ?p wdt:P166 ?a .
      } GROUP BY ?p`);
    for (const r of a) awards.set(qid(r.p.value), Number(r.n.value));
    await sleep(300);
  }
  for (const p of out.people) {
    if (height.has(p.id)) p.height = height.get(p.id); else delete p.height;
    if (awards.get(p.id)) p.awards = awards.get(p.id); else delete p.awards;
  }
  console.log(`  Height for ${height.size}, awards for ${awards.size} of ${ids.length} people.`);
  return out;
}

// Run on its own: update people.json in place.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { sparql } = await import("./sparql.mjs");
  const file = new URL("../public/data/people.json", import.meta.url);
  const data = JSON.parse(await readFile(file, "utf8"));
  await addAttributes(data, sparql);
  await writeFile(file, JSON.stringify(data));
}
