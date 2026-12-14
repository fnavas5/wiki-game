// Picks the citizenship and gender a person is best known by, when Wikidata
// lists more than one. build-people.mjs uses it.
//
// Citizenship: Wikidata lists every passport someone has held, in no
// particular order (Ronaldinho: Brazil and Spain; Lionel Messi: Argentina,
// Spain and Italy). The game compares one "main" citizenship, and keeps the
// others so they can be shown on request. The main one is, in this order:
//   1. a nationality named in the person's English Wikidata description
//      ("Brazilian association football player" → Brazil), matched by the
//      country's demonym or name ("German-born" and "France born" are
//      skipped). When the description names more than one ("Turkish-German
//      association football player"), the country they represent in sport
//      wins (Mesut Özil played for Germany), otherwise the first one named;
//   2. the country they represent in sport (Wikidata P1532);
//   3. the country they were born in;
//   4. a sovereign state rather than a historical or partial one;
//   5. otherwise the first one Wikidata gave.
// "Statelessness" (listed like a country for Einstein, Karl Marx and a few
// others) always comes last.
//
// Gender: most people have one value. A few have more than one (Elliot Page:
// trans man and non-binary). The main one is a man/woman value when there is
// exactly one of those, otherwise the first; the rest are kept as "others".

// Values on P21 that describe animals, not people (sometimes added by mistake).
const NOT_HUMAN_GENDERS = new Set(["Q43445", "Q44148"]); // female/male organism

export function keepGender(genderQid) {
  return !NOT_HUMAN_GENDERS.has(genderQid);
}

// The group a gender value is compared by: "man", "woman" or "non-binary"
// (every other value, such as genderfluid, genderqueer or agender).
export function genderGroup(label) {
  if (label === "male" || label === "trans man") return "man";
  if (label === "female" || label === "trans woman") return "woman";
  return "non-binary";
}

// labels: gender labels in any order. Returns them with the main one first.
export function orderGenders(labels) {
  const list = [...new Set(labels)];
  const binary = list.filter((g) => genderGroup(g) !== "non-binary");
  const main = binary.length === 1 ? binary[0] : list[0];
  return main == null ? [] : [main, ...list.filter((g) => g !== main)];
}

const STATELESS = "Q223050"; // statelessness

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Demonyms Wikidata doesn't list for a country but descriptions often use:
// "English actress" (Millie Bobby Brown), "Scottish", "Welsh" for the United
// Kingdom; "Hong Kong actor" (Jackie Chan) for the People's Republic of China.
const EXTRA_DEMONYMS = new Map([
  ["Q145", ["English", "Scottish", "Welsh", "Northern Irish"]], // United Kingdom
  ["Q148", ["Hong Kong"]], // People's Republic of China
]);

// countries: [{ id, name, sovereign }]; facts: { description, sport, born }
// where sport and born are country qids (or null/undefined).
// demonyms: Map country qid -> ["Brazilian", ...].
// Returns the countries with the main one first.
export function orderCountries(countries, facts, demonyms) {
  const desc = facts.description ?? "";
  const position = (c) => {
    let best = Infinity;
    for (const word of [c.name, ...(demonyms.get(c.id) ?? []), ...(EXTRA_DEMONYMS.get(c.id) ?? [])]) {
      // Whole words only, so "Indian" does not match "Indiana", and not
      // "German-born" or "France born", which say where someone was born,
      // not who they are (any kind of hyphen: "Nepali‑born").
      const m = new RegExp(`(?<![\\p{L}])${escape(word)}(?![\\p{L}]|[-‐‑–\\s]born)`, "u").exec(desc);
      if (m && m.index < best) best = m.index;
    }
    return best;
  };
  const scored = countries.map((c, i) => ({
    c,
    i,
    // "Statelessness" is listed like a country on Wikidata (Einstein, Karl
    // Marx). It is never the main one unless it is the only value.
    stateless: c.id === STATELESS ? 1 : 0,
    pos: position(c),
    named: position(c) === Infinity ? 1 : 0,
    sport: c.id === facts.sport ? 0 : 1,
    born: c.id === facts.born ? 0 : 1,
    sovereign: c.sovereign ? 0 : 1,
  }));
  scored.sort(
    (a, b) =>
      a.stateless - b.stateless ||
      a.named - b.named ||
      a.sport - b.sport ||
      a.pos - b.pos ||
      a.born - b.born ||
      a.sovereign - b.sovereign ||
      a.i - b.i,
  );
  return scored.map((s) => s.c);
}

// Extra facts for a batch of people: the country they play sport for and the
// country of their birthplace.
export async function fetchCountryFacts(ids, sparql) {
  const values = ids.map((id) => `wd:${id}`).join(" ");
  const rows = await sparql(`
    SELECT ?p ?sport ?born WHERE {
      VALUES ?p { ${values} }
      OPTIONAL { ?p wdt:P1532 ?sport }
      OPTIONAL { ?p wdt:P19 ?place . ?place wdt:P17 ?born }
    }`);
  const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
  const out = new Map();
  for (const r of rows) {
    const id = qid(r.p.value);
    const f = out.get(id) ?? { sport: null, born: null };
    if (r.sport && !f.sport) f.sport = qid(r.sport.value);
    if (r.born && !f.born) f.born = qid(r.born.value);
    out.set(id, f);
  }
  return out;
}

// English demonyms ("Brazilian") for a list of country qids.
export async function fetchDemonyms(countryIds, sparql) {
  const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
  const out = new Map();
  for (let i = 0; i < countryIds.length; i += 300) {
    const values = countryIds.slice(i, i + 300).map((id) => `wd:${id}`).join(" ");
    const rows = await sparql(`
      SELECT ?c ?d WHERE {
        VALUES ?c { ${values} }
        ?c wdt:P1549 ?d FILTER(lang(?d) = "en")
      }`);
    for (const r of rows) {
      const id = qid(r.c.value);
      out.set(id, [...(out.get(id) ?? []), r.d.value]);
    }
  }
  return out;
}

// Historical states: Wikidata lists every state someone was a citizen of,
// so Einstein has Germany and also the Weimar Republic and the Kingdom of
// Württemberg. A country is dropped from a person's list when another one in
// that list is its successor (Wikidata "replaced by" P1366 or "followed by"
// P156, or the other way round "replaces" P1365 / "follows" P155, followed
// all the way; or, for a dissolved state, the country its capital is in
// today). The main citizenship is always kept.
// countries: [{ id, ... }] main first; successors: Map qid -> Set of qids.
export function foldHistorical(countries, successors) {
  const after = (c) => successors.get(c.id) ?? new Set();
  return countries.filter((c, i) => {
    if (i === 0) return true;
    return !countries.some(
      (k, j) =>
        j !== i &&
        after(c).has(k.id) &&
        // Two states that follow each other (a kingdom restored) keep the
        // one listed first.
        (!after(k).has(c.id) || j < i),
    );
  });
}

// Every later state for each country, following P1366/P156 transitively.
export async function fetchSuccessors(countryIds, sparql) {
  const qid = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
  const out = new Map();
  for (let i = 0; i < countryIds.length; i += 100) {
    const values = countryIds.slice(i, i + 100).map((id) => `wd:${id}`).join(" ");
    const rows = await sparql(`
      SELECT ?c ?s WHERE {
        VALUES ?c { ${values} }
        ?c (wdt:P1366|wdt:P156|^wdt:P1365|^wdt:P155)+ ?s .
      }`);
    // Wikidata's succession links have gaps (the Kingdom of Württemberg isn't
    // linked to Germany), so a dissolved state also counts as followed by
    // the country its capital is in today (Stuttgart is in Germany).
    const capitals = await sparql(`
      SELECT ?c ?s WHERE {
        VALUES ?c { ${values} }
        ?c wdt:P576 ?dissolved ; wdt:P36 ?capital .
        ?capital wdt:P17 ?s .
      }`);
    for (const r of [...rows, ...capitals]) {
      const id = qid(r.c.value);
      if (!out.has(id)) out.set(id, new Set());
      out.get(id).add(qid(r.s.value));
    }
  }
  return out;
}
