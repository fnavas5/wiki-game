// Vercel serverless function for the embeddable widget (public/widget.html).
//
//   GET /api/today    the day's three categories for yesterday, today and the
//                     next two days (players are in different time zones, so
//                     the widget picks the date that is "today" for its reader)
//
// Only category names, tiers and points are returned, never the answers.
// The full people.json is about 3.5 MB, far too big for a small widget on
// someone else's page, so this reads it once and hands out a few hundred bytes.
// Vercel's CDN keeps the answer for an hour.

import { dailyPuzzle, puzzleNumber } from '../public/daily.js';

const dateKey = (d) => d.toISOString().slice(0, 10);

export async function GET(request) {
  const origin = new URL(request.url).origin;
  let data;
  try {
    const res = await fetch(`${origin}/data/people.json`);
    if (!res.ok) throw new Error(`people.json ${res.status}`);
    data = await res.json();
  } catch {
    return Response.json({ error: 'Not available' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const days = {};
  for (let i = -1; i <= 2; i++) {
    const key = dateKey(new Date(Date.now() + i * 86400000));
    days[key] = {
      number: puzzleNumber(key),
      categories: dailyPuzzle(data, key).map(({ category: c }) => ({ id: c.id, name: c.name, tier: c.tier, multiplier: c.multiplier })),
    };
  }
  return Response.json({ days }, {
    headers: {
      'Cache-Control': 'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
