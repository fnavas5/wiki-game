#!/usr/bin/env node
// Keeps a fixed day-by-day schedule of categories and answers in people.json,
// so the weekly data refresh never changes a day's mystery person.
//
//   node scripts/schedule.mjs     (updates public/data/people.json in place)
//
// build-people.mjs also calls addSchedule() every time it writes new data.
//
// Rules:
//   - A date that is already scheduled is never changed.
//   - New dates are filled from today (UTC) minus 2 days to AHEAD days ahead,
//     so every time zone is covered even if a weekly refresh is missed.
//     Days from puzzle #1 that were never scheduled are filled in too.
//   - Past dates are kept forever, so the past-puzzles archive and the answer
//     pages (/puzzle/<date>) always show the person who was really the answer.
//   - A person isn't an answer again in the same category within REPEAT_GAP days.
//   - Every scheduled answer stays in the data and in its category's people,
//     even if new pageviews would have pushed them out.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pickCategories, pickAnswer, EPOCH } from "../public/daily.js";

const AHEAD = 28; // days scheduled ahead
const REPEAT_GAP = 90; // days before someone can be an answer again

const DAY = 86400000;
const dateKey = (ms) => new Date(ms).toISOString().slice(0, 10);

export function addSchedule(out, previous = null, now = Date.now()) {
  const old = { ...(previous?.schedule ?? {}), ...(out.schedule ?? {}) };
  const today = Date.parse(dateKey(now)); // midnight UTC
  const schedule = {};

  // Keep every date that is already scheduled, unchanged.
  for (const [key, entry] of Object.entries(old)) schedule[key] = entry;

  // Fill in new dates, from puzzle #1 on.
  for (let t = EPOCH; t <= today + AHEAD * DAY; t += DAY) {
    const key = dateKey(t);
    if (schedule[key]) continue;
    // Past days that were never scheduled keep the answer the game already
    // showed for them (the formula with nothing skipped).
    const since = dateKey(t - REPEAT_GAP * DAY);
    const recent = t < today - 2 * DAY ? new Set() : new Set(
      Object.entries(schedule)
        .filter(([k]) => k >= since && k !== key)
        .flatMap(([, e]) => e.map((x) => x.answer)),
    );
    schedule[key] = pickCategories(out.categories, key).map((c) => ({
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
