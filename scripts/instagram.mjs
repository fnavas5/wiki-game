// The daily Instagram post, sent once a day by .github/workflows/instagram-post.yml.
//
//   node scripts/instagram.mjs            post today's, unless it's already up
//   node scripts/instagram.mjs --dry-run  only print what would go out
//
// Francisco said posts can go out without his approval (28 December 2026), so the
// checks are done here instead: api/_instagram.js holds a post back if it
// would name an answer people can still play for or if the facts don't add up,
// and portraits are used only if Wikimedia Commons marks them public domain.
//
// INSTAGRAM_TOKEN: an access token for the account, with permission to publish.

import { fileURLToPath } from 'node:url';
import { altTexts, captionFor, SLIDES } from '../api/_instagram.js';
import { dailyPost } from '../api/_slides.js';

const SITE = 'https://wiki-game-swart.vercel.app';
const ACCOUNT = 'dailypeoplepuzzle'; // never post to any other account
const VERSION = 'v26.0';

// ---- Instagram -------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The pictures must be live before Instagram is asked to fetch them. Slide 2 is
// tried again if Wikimedia was too busy to give the portrait; after that it
// goes out with the name only.
async function pictures(day, wait) {
  const urls = Array.from({ length: SLIDES }, (_, i) => `${SITE}/instagram/${day}-${i + 1}.jpg`);
  for (const url of urls) {
    for (let i = 0; i < 4; i++) {
      const res = await fetch(url);
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/jpeg')) throw new Error(`the picture ${url} isn't available (${res.status})`);
      if (!res.headers.get('cache-control')?.includes('no-store')) break;
      if (i < 3) await wait(20000);
    }
  }
  return urls;
}

// Returns the post's link, or null if that day's post is already on the account.
export async function publish({ day, number, caption, alts, token, wait = sleep }) {
  // Tokens starting with "IG" come from Instagram's own login, the others from Meta's.
  const own = token.startsWith('IG');
  const host = `https://graph.${own ? 'instagram' : 'facebook'}.com/${VERSION}`;
  const api = async (path, params, method = 'POST') => {
    const q = new URLSearchParams(params);
    const res = await fetch(method === 'GET' ? `${host}/${path}?${q}` : `${host}/${path}`, {
      method, headers: { Authorization: `Bearer ${token}` }, body: method === 'GET' ? undefined : q,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
      const e = body.error ?? {};
      throw new Error(e.code === 190 ? 'Instagram no longer accepts the key. Make a new one and save it as INSTAGRAM_TOKEN (see README).'
        : `Instagram said: ${e.error_user_msg ?? e.message ?? res.status} (code ${e.code ?? res.status})`);
    }
    return body;
  };
  const accounts = own
    ? [await api('me', { fields: 'user_id,username' }, 'GET')].map((a) => ({ id: a.user_id, username: a.username }))
    : (await api('me/assigned_instagram_accounts', { fields: 'id,username' }, 'GET')).data;
  const account = accounts.find((a) => a.username === ACCOUNT);
  if (!account) throw new Error(`the key isn't for @${ACCOUNT}`);

  const { data: recent } = await api(`${account.id}/media`, { fields: 'caption', limit: '10' }, 'GET');
  if (recent.some((m) => m.caption?.includes(`(puzzle #${number})`))) return null;

  const urls = await pictures(day, wait);
  const ready = async (id) => {
    for (let i = 0; i < 20; i++) {
      const { status_code: status } = await api(id, { fields: 'status_code' }, 'GET');
      if (status === 'FINISHED') return;
      if (status !== 'IN_PROGRESS') throw new Error(`Instagram couldn't use a picture (${status})`);
      await wait(6000);
    }
    throw new Error('Instagram took too long to prepare the pictures');
  };
  const children = [];
  for (const [i, url] of urls.entries()) {
    children.push((await api(`${account.id}/media`, { image_url: url, is_carousel_item: 'true', alt_text: alts[i] })).id);
  }
  for (const id of children) await ready(id);
  const { id: creation } = await api(`${account.id}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption });
  await ready(creation);
  const { id } = await api(`${account.id}/media_publish`, { creation_id: creation });
  // The post is out. Not getting its link must not look like a failure.
  return api(id, { fields: 'permalink' }, 'GET').then((r) => r.permalink, () => `https://www.instagram.com/${ACCOUNT}/`);
}

// ---- Command line ---------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const day = process.env.TODAY || new Date().toISOString().slice(0, 10);
  const token = process.env.INSTAGRAM_TOKEN?.trim();
  const { post, problem } = dailyPost(day);
  if (problem) {
    console.log(`::error::Instagram: not posted, ${problem}.`);
    process.exitCode = 1;
  } else if (process.argv.includes('--dry-run')) {
    console.log(`Would post ${SLIDES} pictures (${SITE}/instagram/${day}-1.jpg and on) with:\n\n${captionFor(post)}`);
  } else if (!token) {
    console.log('::notice::The secret INSTAGRAM_TOKEN is not set: nothing posted.');
  } else {
    try {
      const link = await publish({ day, number: post.number, caption: captionFor(post), alts: altTexts(post), token });
      console.log(link ? `Posted: ${link}` : 'Today\'s post is already up.');
    } catch (e) {
      console.log(`::error::Instagram: ${e.message}. Check the account before running this again.`);
      process.exitCode = 1;
    }
  }
}
