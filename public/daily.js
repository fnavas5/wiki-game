// Which categories and mystery people belong to which day.
// Shared by the game (public/game.js) and the data build (scripts/schedule.mjs).
//
// The build writes a fixed "schedule" into people.json: for each date, the
// three categories and each one's answer. Entries are never changed once
// written, so a weekly data refresh can't swap today's answer mid-day.
// The formula below is only used to fill in new dates (and as a fallback if a
// date is missing from the schedule).

export const EPOCH = Date.UTC(2026, 11, 1); // puzzle #1 is 1 December 2026

export function puzzleNumber(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - EPOCH) / 86400000) + 1;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rng(seed) {
  let a = hash(seed);
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Three categories per day, aiming for one of each difficulty, from three
// different families (so a day isn't all sport, and Musicians never appears
// beside Pop singers). Retired categories are never picked.
export function pickCategories(categories, key) {
  const rand = rng(`cats:${key}`);
  const mixed = shuffle(categories.filter((c) => !c.retired), rand);
  const picks = [];
  const fresh = (x) => !picks.includes(x) && !picks.some((p) => p.family && p.family === x.family);
  for (const tier of ['easy', 'medium', 'hard']) {
    const c = mixed.find((x) => x.tier === tier && fresh(x)) ?? mixed.find((x) => x.tier === tier && !picks.includes(x));
    if (c) picks.push(c);
  }
  for (const c of mixed) if (picks.length < 3 && fresh(c)) picks.push(c);
  for (const c of mixed) if (picks.length < 3 && !picks.includes(c)) picks.push(c);
  const order = { easy: 0, medium: 1, hard: 2 };
  return picks.sort((a, b) => order[a.tier] - order[b.tier]);
}

// The formula's answer order for a category: a fixed shuffle walked by puzzle
// number. `skip` lists people to pass over (recent answers).
export function pickAnswer(category, key, skip = new Set()) {
  const order = shuffle(category.people, rng(`answers:${category.id}`));
  const n = puzzleNumber(key);
  for (let k = 0; k < order.length; k++) {
    const id = order[(((n + k) % order.length) + order.length) % order.length];
    if (!skip.has(id)) return id;
  }
  return order[0];
}

// ---- Difficulty follows the answer ---------------------------------------------
// Each possible answer has its own tier (people.json: person.tier, from how
// many people look them up on a typical day). A day still offers one Easy,
// one Medium and one Hard pick, but which category gets which changes: on
// some days Scientists is the Easy pick (Einstein), on others the Hard one.
export const MULTIPLIER = { easy: 1, medium: 2, hard: 3 };
const MIN_IN_TIER = 5; // a category needs this many people in a tier to serve it

// The day's three picks: [{ category, answer, tier }], easiest first.
// `tierOf(id)` gives a person's tier; `skip` lists recent answers.
export function pickDay(categories, tierOf, key, skip = new Set()) {
  const rand = rng(`day:${key}`);
  const mixed = shuffle(categories.filter((c) => !c.retired), rand);
  const inTier = (c, tier) => c.people.filter((id) => tierOf(id) === tier && !skip.has(id));
  const picks = [];
  const taken = (c) => picks.some((p) => p.category === c);
  const sameFamily = (c) => picks.some((p) => p.category.family && p.category.family === c.family);
  // Hard and Easy first: fewer categories can serve them.
  for (const tier of ['hard', 'easy', 'medium']) {
    const fits = (c) => !taken(c) && inTier(c, tier).length >= MIN_IN_TIER;
    const c = mixed.find((x) => fits(x) && !sameFamily(x)) ?? mixed.find(fits);
    if (!c) continue;
    const answer = pickAnswer({ ...c, people: inTier(c, tier) }, key);
    picks.push({ category: c, answer, tier });
  }
  const order = { easy: 0, medium: 1, hard: 2 };
  return picks.sort((a, b) => order[a.tier] - order[b.tier]);
}

// A category as played on one day: labelled and scored by that day's answer.
export function asPlayed(category, tier) {
  return tier ? { ...category, tier, multiplier: MULTIPLIER[tier] } : category;
}

// Today's puzzle: [{ category, answer }] from the schedule, or the formula.
// Days scheduled before answers had tiers keep their category's tier.
export function dailyPuzzle(data, key) {
  const fixed = data.schedule?.[key];
  if (fixed) {
    const out = fixed
      .map(({ category, answer, tier }) => ({ category: data.categories.find((c) => c.id === category), answer, tier }))
      .filter((x) => x.category)
      .map((x) => ({ ...x, category: asPlayed(x.category, x.tier) }));
    if (out.length) return out;
  }
  if (data.people?.some((p) => p.tier)) {
    const tiers = new Map(data.people.map((p) => [p.id, p.tier]));
    const picks = pickDay(data.categories, (id) => tiers.get(id), key);
    if (picks.length === 3) return picks.map((x) => ({ ...x, category: asPlayed(x.category, x.tier) }));
  }
  return pickCategories(data.categories, key).map((c) => ({ category: c, answer: pickAnswer(c, key) }));
}
