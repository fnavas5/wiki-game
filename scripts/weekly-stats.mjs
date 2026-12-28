// Writes a short weekly summary of the anonymous play stats, in Markdown:
// games played, win rates, the hardest and easiest puzzle of the week, where
// players give up, and a ready-to-post line for social media.
//
//   SITE_URL=https://wiki-game-swart.vercel.app REPORTS_KEY=... node scripts/weekly-stats.mjs
//
// Reads /api/stats?days=7&format=json (password sent in a header, never in the
// address) and the public people.json for category names and answers.
// Prints the summary; the weekly GitHub Action posts it as an issue.
// Running it with STATS_FILE=some.json reads saved stats instead (for testing).

import { readFile } from 'node:fs/promises';

const SITE = (process.env.SITE_URL || 'https://wiki-game-swart.vercel.app').replace(/\/$/, '');
const MIN_PLAYS = 5; // a puzzle needs this many finished games to be called hardest or easiest
const POST_BELOW = 0.6; // only offer the "only X% solved it" post when fewer than this share won

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': 'daily-people-puzzle-weekly-stats/1.0', ...headers } });
  if (!res.ok) throw new Error(`${url.split('?')[0]}: ${res.status}`);
  return res.json();
}

const stats = process.env.STATS_FILE
  ? JSON.parse(await readFile(process.env.STATS_FILE, 'utf8'))
  : await getJson(`${SITE}/api/stats?days=7&format=json`, { Authorization: `Bearer ${process.env.REPORTS_KEY}` });
const data = process.env.PEOPLE_FILE
  ? JSON.parse(await readFile(process.env.PEOPLE_FILE, 'utf8'))
  : await getJson(`${SITE}/data/people.json`);

const people = new Map(data.people.map((p) => [p.id, p]));
const categories = new Map(data.categories.map((c) => [c.id, c]));
const THEMES = { musicians: 'Musicians Monday', sports: 'Sports Tuesday', writers: "Writers' Wednesday", scientists: "Thinkers' Thursday", movies: 'Film Friday' };
const catName = (id) => {
  if (id === 'bonus-weekend') return 'Weekend challenge (bonus)';
  if (id.startsWith('bonus-')) return `${THEMES[id.slice(6)] ?? id.slice(6)} (bonus)`;
  return categories.get(id)?.name ?? id;
};
// The last day's puzzle is still being played in some time zones, so its answer stays hidden.
const answerOf = (date, cat) => {
  if (date >= stats.to) return null;
  const id = data.schedule?.[date]?.find((x) => x.category === cat)?.answer;
  return id ? people.get(id)?.name ?? id : null; // bonus answers aren't in the schedule
};
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const num = (n) => Number(n || 0).toLocaleString('en-US');
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const time = (s) => (s == null ? '–' : s >= 1800 ? '30 min or more' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);

const g = stats.games;
const modes = ['daily', 'extra', 'bonus', 'archive'].map((m) => {
  const won = +g[`${m}:won`] || 0, lost = +g[`${m}:lost`] || 0, quit = +g[`${m}:quit`] || 0;
  return { m, won, lost, quit, all: won + lost + quit };
}).filter((x) => x.all);
const total = modes.reduce((s, x) => s + x.all, 0);

// Puzzles of this week only (the stats also include tomorrow's date for early time zones).
const puzzles = Object.entries(stats.puzzles ?? {})
  .filter(([date]) => date >= stats.from && date <= stats.to)
  .flatMap(([date, cats]) => Object.entries(cats).map(([cat, c]) => {
    const played = c.won + c.lost + c.quit;
    return { date, cat, ...c, played, rate: played ? c.won / played : 0 };
  }));
const ranked = puzzles.filter((p) => p.played >= MIN_PLAYS).sort((a, b) => a.rate - b.rate || b.played - a.played);
const hardest = ranked[0];
const easiest = ranked.length > 1 ? ranked.at(-1) : null;

const out = [];
out.push(`## Weekly stats: ${day(stats.from)} to ${day(stats.to)}`, '');
if (!total) {
  out.push('No finished games were counted this week.');
} else {
  out.push(`**${num(total)} finished games.** ${modes.map((x) => `${x.m}: ${num(x.all)} (${pct(x.won, x.all)} won)`).join(' · ')}`, '');

  if (hardest) {
    const describe = (p) => {
      const ans = answerOf(p.date, p.cat);
      return `${day(p.date)}, ${catName(p.cat)}${ans ? ` (answer: ${ans})` : ''}: ${pct(p.won, p.played)} of ${num(p.played)} players got it`
        + `${p.won ? `, in ${(p.wonGuesses / p.won).toFixed(1)} guesses on average` : ''}; ${num(p.quit)} quit.`;
    };
    out.push(`**${ranked.length > 1 ? 'Hardest puzzle' : `Only puzzle with ${MIN_PLAYS}+ games`}:** ${describe(hardest)}`);
    if (easiest) out.push(`**Easiest puzzle:** ${describe(easiest)}`);
    out.push('');
  } else if (puzzles.length) {
    out.push(`No puzzle had ${MIN_PLAYS} or more finished games yet, so there's no hardest puzzle this week.`, '');
  } else {
    out.push('No per-puzzle numbers yet (they start with games finished after the per-puzzle counting went live).', '');
  }

  const won = stats.guessesToWin, quit = stats.guessesBeforeQuit;
  out.push('**Where players drop off**');
  out.push(`- Time to first guess: median ${time(stats.secondsToFirstGuess.median)}; between guesses: median ${time(stats.secondsBetweenGuesses.median)}.`);
  out.push(`- Winners needed ${won.median ?? '–'} guesses (median).`);
  if (quit.total) {
    const zero = quit.rows.find(([v]) => v === 0)?.[1] ?? 0;
    const top = [...quit.rows].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, n]) => `${v} ${v === 1 ? 'guess' : 'guesses'} (${num(n)})`).join(', ');
    out.push(`- ${num(quit.total)} ${quit.total === 1 ? "game was" : "games were"} quit (${pct(quit.total, total)} of all). Most often after: ${top}.`);
    if (zero) out.push(`- ${num(zero)} quit before making a single guess.`);
    if (+g['quit:idle']) out.push(`- ${num(g['quit:idle'])} quit from the "Is this one too hard?" prompt.`);
  } else {
    out.push('- Nobody pressed "I quit".');
  }
  const lost = modes.reduce((s, x) => s + x.lost, 0);
  if (lost) out.push(`- ${num(lost)} games ran out of guesses.`);
  out.push('');

  // "Only 100% solved it" makes no sense: skip the post when no puzzle was really hard.
  if (hardest && ranked.length > 1 && hardest.rate < POST_BELOW) {
    const link = `${SITE}/?day=${hardest.date}`;
    out.push('**Ready to post** (no spoiler):', '', '```',
      `This week's hardest Daily people puzzle: only ${pct(hardest.won, hardest.played)} of players solved ${day(hardest.date)}'s "${catName(hardest.cat)}" mystery person. Can you? 🧩 ${link}`,
      '```');
  }
}
out.push('', `<sub>From /api/stats (anonymous daily totals, UTC days). Puzzles with fewer than ${MIN_PLAYS} finished games aren't ranked.</sub>`);
console.log(out.join('\n'));
