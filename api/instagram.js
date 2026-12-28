// Vercel serverless function: the pictures for the daily Instagram post.
//
//   GET /instagram/2026-12-29-1.jpg   slide 1, 2 or 3 of that day's post (see vercel.json)
//
// Instagram only takes JPEGs from a public address, so they are served here.
// "Not found" until the day before is over everywhere on Earth (noon UTC), so
// nobody can look up an answer that is still being played.

import { dailyPost, draw } from './_slides.js';

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const n = Number(q.get('slide'));
  const { post } = [1, 2, 3].includes(n) ? dailyPost(q.get('day') ?? '') : {};
  if (!post) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const { jpeg, failed } = await draw(post, n);
  return new Response(jpeg, { headers: {
    'Content-Type': 'image/jpeg',
    'Cache-Control': failed ? 'no-store' : 'public, max-age=3600, s-maxage=86400', // no-store: the portrait may work next time
    'X-Robots-Tag': 'noindex',
  } });
}
