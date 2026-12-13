#!/usr/bin/env node
// Works out what each person is best known for NOW, so the game shows the job
// players think of (José Mourinho: football manager, not football player).
//
//   node scripts/known-for.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addKnownFor() every time it writes new data.
//
// Wikidata lists a person's jobs (occupations) with no order and no dates, so
// "association football player" and "association football coach" look equally
// important. The one-line Wikidata description says which matters now:
// "Portuguese association football manager and former player".
//
// Rules, in order:
//   1. FIXES below: a short hand-made list for famous people the rules get wrong.
//   2. Jobs named in the description, in the order they appear there.
//      A job only mentioned as "former ..." or "ex-..." doesn't count.
//   3. A title named in the description (King of ..., Pope, First Lady,
//      President of ...) goes first, before the jobs: Charles III is known as
//      a monarch, not as a writer. Titles aren't Wikidata occupations, so
//      they're the only entries in `known` a person may not have as a job.
//   4. Nobody matched: no "known" field, and the game falls back to the
//      category's job list, as before.
//
// Each person gets `known`: up to 4 entries (titles, then their own Wikidata
// occupations), main one first. The game shows known[0] and treats all of `known` as the
// person's main jobs when deciding a green (match) occupation tile.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Hand-made fixes: Wikidata ID -> occupations (as Wikidata labels them),
// main one first. Keep this short; prefer fixing Wikidata itself.
export const FIXES = {
  Q79983: ["association football coach"], // José Mourinho
  Q317521: ["entrepreneur"], // Elon Musk
  Q1317: ["terrorist"], // Osama bin Laden
};

// Titles: words in a description -> the title the game shows. Checked in
// this order; a person gets at most one. A title only mentioned as "former"
// doesn't count (but a dead king is still a king). Titles that need the
// person to be a politician say so, so "president of FIFA" isn't a head of state.
const TITLES = [
  { title: "pope", re: /\bpope\b/ },
  { title: "first lady", re: /\bfirst lady\b/ },
  { title: "supreme leader", re: /\bsupreme leader\b/ },
  { title: "dictator", re: /\bdictator\b/ },
  { title: "royal consort", re: /\b(queen |prince |princess |royal )?consort of\b/ },
  { title: "monarch", re: /\b(king|queen|emperor|empress|sultan|tsar|czar|pharaoh|shah|emir|khan|caliph)( regnant)? of\b/ },
  { title: "communist party leader", re: /\b(general secretary|chairman) of the [a-z ]*communist party\b/ },
  { title: "president", re: /\bpresident of\b/, politician: true },
  { title: "prime minister", re: /\bprime minister of\b/, politician: true },
  { title: "chancellor", re: /\bchancellor of\b/, politician: true },
  { title: "royal", re: /\b(prince|princess|duke|duchess|heir apparent|royal family)\b/ },
];

const POLITICIAN_JOBS = new Set(["politician", "statesperson", "head of state", "head of government", "diplomat"]);

// The title a person is known by now, as { title, at } (at = where the
// description names it), or null. The earliest title in the description wins.
export function titleOf(p) {
  const desc = (p.description ?? "").toLowerCase();
  if (!desc) return null;
  const politician = p.occupations.some((o) => POLITICIAN_JOBS.has(o));
  let best = null;
  for (const t of TITLES) {
    if (t.politician && !politician) continue;
    for (const m of desc.matchAll(new RegExp(t.re, "g"))) {
      // "former President", "Vice President": not the title they hold.
      if (/\b(former|ex-|retired|vice|deputy)[\s-]*$/.test(desc.slice(Math.max(0, m.index - 9), m.index))) continue;
      if (!best || m.index < best.at) best = { title: t.title, at: m.index };
      break;
    }
  }
  return best;
}


// Words in a description that point to an occupation, beyond the
// occupation's own name.
const SYNONYMS = {
  "association football coach": ["football manager", "manager", "head coach", "coach"],
  "association football manager": ["football manager", "manager"],
  "association football player": ["footballer", "football player", "soccer player", "player"],
  "basketball player": ["basketball player"],
  "baseball player": ["baseball player"],
  "tennis player": ["tennis player"],
  "cricketer": ["cricketer"],
  "racing driver": ["racing driver", "driver"],
  "Formula One driver": ["racing driver", "formula one driver", "formula 1 driver"],
  "political pundit": ["political commentator", "commentator", "pundit"],
  "pundit": ["commentator", "pundit"],
  "athletics competitor": ["sprinter", "runner", "athlete", "hurdler", "jumper"],
  "politician": ["politician", "president", "prime minister", "minister", "senator", "chancellor", "governor", "mayor", "congressman", "congresswoman", "statesman", "stateswoman", "chairman of the chinese communist party", "premier"],
  "statesperson": ["statesman", "stateswoman"],
  "monarch": ["king", "queen", "emperor", "empress", "pharaoh", "sultan", "tsar", "czar", "monarch", "shah", "caliph"],
  "emperor": ["emperor"],
  "sovereign": ["king", "queen", "monarch"],
  "military leader": ["military leader", "general"],
  "military officer": ["military officer", "general", "officer"],
  "entrepreneur": ["entrepreneur", "businessman", "businesswoman", "business magnate", "founder", "industrialist"],
  "business magnate": ["business magnate"],
  "businessperson": ["businessman", "businesswoman", "businessperson", "mogul", "media mogul", "tycoon"],
  "actor": ["actor", "actress"],
  "film actor": ["actor", "actress"],
  "television actor": ["television actor", "television actress"],
  "film director": ["film director", "director", "filmmaker"],
  "film producer": ["film producer", "producer"],
  "television presenter": ["television presenter", "presenter", "talk show host", "host"],
  "singer": ["singer"],
  "singer-songwriter": ["singer-songwriter"],
  "rapper": ["rapper"],
  "musician": ["musician"],
  "composer": ["composer"],
  "writer": ["writer", "author"],
  "novelist": ["novelist"],
  "poet": ["poet"],
  "playwright": ["playwright", "dramatist"],
  "painter": ["painter"],
  "sculptor": ["sculptor"],
  "architect": ["architect"],
  "philosopher": ["philosopher"],
  "physicist": ["physicist"],
  "theoretical physicist": ["theoretical physicist"],
  "chemist": ["chemist"],
  "biologist": ["biologist"],
  "mathematician": ["mathematician"],
  "astronomer": ["astronomer"],
  "inventor": ["inventor"],
  "computer scientist": ["computer scientist"],
  "physician": ["physician", "doctor"],
  "revolutionary": ["revolutionary"],
  "diplomat": ["diplomat"],
  "activist": ["activist"],
  "civil rights advocate": ["activist", "civil rights leader", "rights activist"],
  "political activist": ["activist", "political activist"],
  "peace activist": ["peace activist", "activist"],
  "sports executive": ["administrator", "sports executive"],
  "sports official": ["administrator"],
  "terrorist": ["terrorist", "jihadist"],
  "media personality": ["media personality"],
  "model": ["model"],
  "comedian": ["comedian"],
  "polymath": ["polymath"],
};

// Other words that are an occupation's own name, not a looser synonym
// (so "actress" picks "actor" over "film actor").
const OWN_NAME = {
  actor: ["actress"],
  "television actor": ["television actress"],
  entrepreneur: ["businessman", "businesswoman"],
  businessperson: ["businessman", "businesswoman"],
};

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Every phrase that names this occupation in a description.
function phrases(label) {
  const list = new Set([label, label.replace(/^association /, ""), ...(SYNONYMS[label] ?? [])]);
  return [...list].map((s) => s.toLowerCase());
}

// Where the occupation is first named as a current job ({ at: -1 } if never),
// and whether the words there are the occupation's own name ("actor" names
// "actor" exactly, but "film actor" only through a synonym).
function firstMention(desc, label) {
  let best = -1, exact = false;
  const own = new Set([label.toLowerCase(), label.toLowerCase().replace(/^association /, ""), ...(OWN_NAME[label] ?? [])]);
  for (const phrase of phrases(label)) {
    const re = new RegExp(`(^|[^a-z-])(${escape(phrase)})(?![a-z])`, "g");
    for (const m of desc.matchAll(re)) {
      const at = m.index + m[1].length;
      // "former player", "ex-footballer": not what they're known for now.
      if (/\b(former|ex-|retired)\s*$/.test(desc.slice(Math.max(0, at - 9), at))) continue;
      if (best === -1 || at < best || (at === best && own.has(phrase))) {
        if (at !== best) exact = false;
        best = at;
        exact = exact || own.has(phrase);
      }
      break;
    }
  }
  return { at: best, exact };
}

// A person's main title and occupations now, best first (at most 4), or []
// if the description names none of them.
export function knownFor(p) {
  if (FIXES[p.id]) return FIXES[p.id].slice(0, 4);
  const desc = (p.description ?? "").toLowerCase();
  if (!desc) return [];
  const title = titleOf(p);
  const found = p.occupations
    .map((o, i) => ({ o, i, ...firstMention(desc, o) }))
    .filter((x) => x.at >= 0);
  // A title counts like a job named at its place in the description, and
  // wins ties: "King of Spain" beats "king" pointing at monarch.
  if (title) found.push({ o: title.title, i: -1, at: title.at, exact: 2 });
  const seen = new Set();
  return found
    // Earliest in the description first; on a tie, the occupation named
    // exactly there, then the longer (more specific) name, then Wikidata's order.
    .sort((a, b) => a.at - b.at || b.exact - a.exact || b.o.length - a.o.length || a.i - b.i)
    .map((x) => x.o)
    // A title and the same word as a Wikidata job ("pope", "Pope"): keep one.
    .filter((o) => !seen.has(o.toLowerCase()) && seen.add(o.toLowerCase()))
    .slice(0, 4);
}

export function addKnownFor(out) {
  for (const p of out.people) {
    const known = knownFor(p);
    if (known.length) p.known = known;
    else delete p.known;
  }
  return out;
}

// Run on its own: update people.json in place (no network needed).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../public/data/people.json", import.meta.url);
  const data = JSON.parse(await readFile(file, "utf8"));
  addKnownFor(data);
  await writeFile(file, JSON.stringify(data));
  const n = data.people.filter((p) => p.known).length;
  console.log(`Set "known" for ${n} of ${data.people.length} people.`);
}
