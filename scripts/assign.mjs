// Picks each person's ONE main category, and which categories they're in.
// Used by build-people.mjs.
//
// Many people have several careers (an actor who became a president, a
// scientist who played football as a teenager). The main category is chosen:
//   1. by CATEGORY_FIXES in categories.mjs, if the person is listed there;
//   2. otherwise by the category whose keywords appear in their Wikidata
//      description (each keyword 100 points), plus music genres for pop, rap
//      and rock (60 points each). On a tie, the category named EARLIEST in the
//      description wins ("singer and actress" is a singer), then the one with
//      more matching occupations;
//      Genres then pick between the music categories only. Someone whose
//      description names no category at all is a Figure in history;
//   3. then World leaders and Rulers of history are split by era: anyone born
//      before 1870 or dead before 1945, and monarchs of any era, are Rulers.
//
// Broad categories (Musicians, Sports) also take everyone whose main category
// is one they `include`.

import { CATEGORIES, CATEGORY_FIXES } from "./categories.mjs";

const byId = new Map(CATEGORIES.map((c) => [c.id, c]));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = new Map();
const re = (k) => {
  if (!wordRe.has(k)) wordRe.set(k, new RegExp(`(^|[^a-z0-9&-])${escape(k)}(?![a-z0-9])`));
  return wordRe.get(k);
};

// How well a person fits a category: { score, at, occs } (at = earliest
// keyword position in the description, Infinity if none; occs = matching
// occupations).
const MUSIC = new Set(["musicians", "pop", "rap", "rock"]);

const GENERIC_MUSIC_WORDS = new Set(["singer", "songwriter", "singer-songwriter", "vocalist", "musician"]);

// Which music category a genre points to, checking the most specific first:
// "pop rap" is rap, "pop rock" is pop, "hard rock" is rock.
function genreCategory(genre) {
  for (const id of ["rap", "pop", "rock"]) {
    if (byId.get(id).genres.some((w) => genre.includes(w))) return id;
  }
  return null;
}

// "martial artist" and "con artist" aren't artists.
function normalise(desc) {
  return desc.toLowerCase().replace(/martial artist/g, "martial-artist").replace(/con artist/g, "con-artist");
}

export function fit(p, cat, { withGenres = false } = {}) {
  const desc = normalise(p.description ?? "");
  let words = 0;
  let at = Infinity;
  for (const k of cat.keywords) {
    // Between music categories, "singer" says nothing about pop vs rock.
    if (withGenres && GENERIC_MUSIC_WORDS.has(k)) continue;
    const m = re(k).exec(desc);
    if (!m) continue;
    words++;
    at = Math.min(at, m.index + m[1].length);
  }
  const genres = withGenres && cat.genres
    ? (p.genres ?? []).filter((g) => genreCategory(g) === cat.id).length
    : 0;
  const labels = Object.values(cat.occupations);
  const occs = p.occupations.filter((o) => labels.includes(o)).length;
  return { score: words * 100 + genres * 60, at, occs };
}

const RULER_JOBS = new Set(["monarch", "ruler", "pharaoh", "emperor", "sovereign"]);

// The id of a person's main category, or null if none fits.
export function mainCategory(p) {
  const fixed = CATEGORY_FIXES[p.id];
  if (fixed) return fixed === "none" ? null : fixed;
  let best = null;
  let bestFit = { score: 0, at: Infinity, occs: 0 };
  const better = (f, b) =>
    f.score !== b.score ? f.score > b.score
    : f.at !== b.at ? f.at < b.at
    : f.occs > b.occs;
  for (const cat of CATEGORIES) {
    const f = fit(p, cat);
    if (f.score + f.occs > 0 && better(f, bestFit)) {
      best = cat;
      bestFit = f;
    }
  }
  if (!best) return null;
  // Music genres only choose between the music categories: a singing actor
  // stays a Movie star, but a singer with rock genres is a rock musician.
  if (MUSIC.has(best.id)) {
    let bestMusic = { score: -1, at: Infinity, occs: 0 };
    for (const cat of CATEGORIES.filter((c) => MUSIC.has(c.id))) {
      const f = fit(p, cat, { withGenres: true });
      if (better(f, bestMusic)) { best = cat; bestMusic = f; }
    }
  }
  // No category's words in the description at all: a famous person whose
  // fame isn't a job category (a photographer, a heiress) is a Figure in history.
  if (bestFit.score === 0) best = byId.get("figures");
  // Era split between World leaders and Rulers of history.
  const old = p.born < 1870 || (p.died != null && p.died < 1945);
  const ruler = p.occupations.some((o) => RULER_JOBS.has(o)) ||
    /\b(king|queen|emperor|empress|sultan|monarch|shah|emir|tsar|pharaoh)\b/.test(normalise(p.description ?? ""));
  if (best.id === "world-leaders" && (old || ruler)) return "rulers";
  // Military commanders stay in Rulers of history whatever their era:
  // Rommel isn't a world leader.
  const military = /\b(general(?! secretary)|field marshal|marshal|admiral|commander|warlord|military)\b/.test(normalise(p.description ?? ""));
  if (best.id === "rulers" && !old && !ruler && !military) return "world-leaders";
  return best.id;
}

// Every category a person is in: their main one, plus broad categories that
// include it.
export function categoriesOf(mainId) {
  if (!mainId) return [];
  return [mainId, ...CATEGORIES.filter((c) => c.includes?.includes(mainId)).map((c) => c.id)];
}

export { byId as categoryById };
