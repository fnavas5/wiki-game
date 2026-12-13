#!/usr/bin/env node
// Keeps a fixed day-by-day schedule of categories and answers in people.json,
// so the weekly data refresh never changes a day's mystery person.
//
//   node scripts/schedule.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addSchedule() every time it writes new data.
//
// Rules:
//   - A date that is already scheduled is never changed (except by a one-off
//     REPICK_FROM run, see below, and never for today or earlier).
//   - Each day has one Easy, one Medium and one Hard answer, in three
//     categories; the tier is saved with each entry.
//   - New dates are filled from today (UTC) minus 2 days to AHEAD days ahead,
//     so every time zone is covered even if a weekly refresh is missed.
//   - A person isn't an answer again in the same category within REPEAT_GAP days.
//   - Every scheduled answer stays in the data and in its category's people,
//     even if new pageviews would have pushed them out.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pickCategories, pickAnswer, pickDay } from "../public/daily.js";

const AHEAD = 28; // days scheduled ahead
const KEEP_PAST = 90; // days of past schedule kept (for the repeat check)
const REPEAT_GAP = 90; // days before someone can be an answer again

const DAY = 86400000;
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);

export function addSchedule(out, previous = null, now = Date.now()) {
  const old = { ...(previous?.schedule ?? {}), ...(out.schedule ?? {}) };
  const today = Date.parse(dateKey(now)); // midnight UTC
  const schedule = {};

  // Keep recent and future dates that are already scheduled, unchanged.
  // REPICK_FROM=YYYY-MM-DD (one-off, set by hand) drops scheduled dates from
  // that day on so they are picked again, e.g. after a rule change. Never use
  // a date that players may already have played.
  const repickFrom = process.env.REPICK_FROM;
  for (const [key, entry] of Object.entries(old)) {
    if (repickFrom && key >= repickFrom && key > dateKey(today)) continue;
    if (key >= dateKey(today - KEEP_PAST * DAY)) schedule[key] = entry;
  }

  // Fill in new dates.
  for (let t = today - 2 * DAY; t <= today + AHEAD * DAY; t += DAY) {
    const key = dateKey(t);
    if (schedule[key]) continue;
    const since = dateKey(t - REPEAT_GAP * DAY);
    const recent = new Set(
      Object.entries(schedule)
        .filter(([k]) => k >= since && k !== key)
        .flatMap(([, e]) => e.map((x) => x.answer)),
    );
    // Each answer has its own tier: the day gets one Easy, one Medium and
    // one Hard answer (see pickDay in daily.js). Data without tiers (an old
    // file, or a build without pageviews) falls back to category tiers.
    const tiers = new Map(out.people.map((p) => [p.id, p.tier]));
    const picks = out.people.some((p) => p.tier) ? pickDay(out.categories, (id) => tiers.get(id), key, recent) : [];
    schedule[key] = picks.length === 3
      ? picks.map((x) => ({ category: x.category.id, answer: x.answer, tier: x.tier }))
      : pickCategories(out.categories, key).map((c) => ({
          category: c.id,
          answer: pickAnswer(c, key, recent),
        }));
  }

  // Make sure every scheduled answer can still be guessed.
  const byId = new Map(out.people.map((p) => [p.id, p]));
  const prevById = new Map((previous?.people ?? []).map((p) => [p.id, p]));
  for (const entry of Object.values(schedule)) {
    for (const { category, answer } of entry) {
      const cat = out.categories.find((c) => c.id === category);
      if (!cat) continue;
      if (!byId.has(answer) && prevById.has(answer)) {
        byId.set(answer, prevById.get(answer));
        out.people.push(prevById.get(answer));
      }
      if (byId.has(answer) && !cat.people.includes(answer)) cat.people.push(answer);
    }
  }

  out.schedule = Object.fromEntries(Object.entries(schedule).sort(([a], [b]) => a.localeCompare(b)));
  return out;
}

// Run on its own: update the schedule in the existing people.json.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../public/data/people.json", import.meta.url);
  const data = JSON.parse(await readFile(file, "utf8"));
  addSchedule(data, data);
  await writeFile(file, JSON.stringify(data));
  const keys = Object.keys(data.schedule);
  console.log(`Schedule covers ${keys[0]} to ${keys.at(-1)} (${keys.length} days).`);
}
