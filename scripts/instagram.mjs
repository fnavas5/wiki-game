// Queues the daily Instagram posts in Buffer, which publishes each one at 10:30 AM
// Eastern. Run once a day by .github/workflows/instagram-post.yml.
//
//   node scripts/instagram.mjs            queue today's and the next three days' posts, unless they're there
//   node scripts/instagram.mjs --dry-run  draw today's into preview/ and check the Buffer key, without posting
//
// Buffer does the timing because GitHub starts timed runs hours late or skips them.
// With three days queued, a late or skipped run doesn't matter.
//
// Most days have an extra post from extras.mjs (trivia, a quote to finish, on this
// day, two truths and a lie). The other days show the last puzzle's answer.
//
// Francisco said posts can go out without his approval (28 December 2026), so the
// checks are done here instead: slide-words.mjs holds a post back if it would
// name an answer people can still play for or if the facts don't add up, and
// slides.mjs uses a portrait only if Wikimedia Commons marks it public domain.
//
// It posts through Buffer (developers.buffer.com), because Meta's own route
// needs a Facebook login and Buffer signs in with Instagram.
//
// BUFFER_API_KEY: a key from Buffer → Settings → API.

import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { addDays, canShow } from './slide-words.mjs';
import { instagramPostFor, instagramSlides } from './extra-slides.mjs';

const ACCOUNT = 'dailypeoplepuzzle'; // never post to any other account
const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAYS_AHEAD = 3; // Buffer's free plan holds 10 posts
const base64 = (s) => Buffer.from(s).toString('base64');

// 10:30 AM Eastern on that day, in summer and winter time.
export function dueAt(day) {
  const winter = Date.parse(`${day}T15:30:00Z`);
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(winter);
  return winter - (Number(hour) - 10) * 3600000;
}

// Our Instagram account in Buffer: its recent posts, and how to upload and post.
export async function connect(key, wait = sleep) {
  const refused = 'Buffer no longer accepts the key. Make a new one and save it as BUFFER_API_KEY (see README)';
  const api = async (query, variables = {}) => {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401) throw new Error(refused);
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.errors?.length) throw new Error(`Buffer said: ${body.errors?.[0]?.message ?? res.status}`);
    return body.data;
  };

  const { account } = await api('query { account { organizations { id } } }');
  let channel, organizationId;
  for (const org of account.organizations) {
    const { channels } = await api('query ($input: ChannelsInput!) { channels(input: $input) { id name service isDisconnected } }', { input: { organizationId: org.id } });
    channel = channels.find((c) => c.service === 'instagram' && c.name?.replace(/^@/, '').toLowerCase() === ACCOUNT);
    if (channel) { organizationId = org.id; break; }
  }
  if (!channel) throw new Error(`Buffer has no Instagram account named @${ACCOUNT}. Connect it on Buffer's Channels page`);
  if (channel.isDisconnected) throw new Error('Buffer has lost its connection to Instagram. Reconnect it on Buffer\'s Channels page');

  // Buffer lists nothing if asked for several statuses at once, so ask for every post.
  const { posts } = await api(`query ($input: PostsInput!) { posts(first: 40, input: $input) { edges { node { text status } } } }`, {
    input: {
      organizationId,
      filter: { channelIds: [channel.id] },
      sort: [{ field: 'createdAt', direction: 'desc' }],
    },
  });
  const statuses = (number) => (posts.edges ?? []).filter(({ node }) => node.text?.includes(`(puzzle #${number})`)).map(({ node }) => node.status);
  const isUp = (number) => statuses(number).some((status) => !['error', 'draft'].includes(status));
  const failed = (number) => !isUp(number) && statuses(number).includes('error');

  async function upload(day, slides) {
    const assets = [];
    for (const [i, { jpeg, alt }] of slides.entries()) {
      const res = await fetch(UPLOADS, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Tus-Resumable': '1.0.0',
          'Content-Type': 'application/offset+octet-stream',
          'Upload-Length': String(jpeg.length),
          'Upload-Metadata': `filename ${base64(`${day}-${i + 1}.jpg`)},organizationId ${base64(organizationId)}`,
        },
        body: jpeg,
      });
      if (res.status === 401) throw new Error(refused);
      if (res.status === 403) throw new Error('the Buffer key may not upload pictures. Make one that can write assets (see README)');
      const asset = await res.json().catch(() => ({}));
      if (!res.ok || !asset.id) throw new Error(`Buffer didn't take picture ${i + 1} (${res.status})`);
      // Usually ready at once. If not, wait: a post can't use a picture that's still being processed.
      let { status } = asset;
      for (let t = 5000; status !== 'ready'; t = Math.min(t * 2, 60000)) {
        if (status === 'failed' || t === 60000) throw new Error(`Buffer couldn't prepare picture ${i + 1} (${status})`);
        await wait(t);
        const { assets: found } = await api(`query { assets(input: { organizationId: ${JSON.stringify(organizationId)}, ids: [${JSON.stringify(asset.id)}] }) { edges { node { status } } } }`);
        status = found.edges?.[0]?.node.status;
      }
      assets.push({ image: { id: asset.id, metadata: { altText: alt } } });
    }
    return assets;
  }

  // Several pictures in one Instagram "post" make a carousel.
  async function create({ caption, assets, due }) {
    const { createPost } = await api(`mutation ($input: CreatePostInput!) { createPost(input: $input) {
      ... on PostActionSuccess { post { id } }
      ... on MutationError { message }
    } }`, {
      input: {
        channelId: channel.id, text: caption, assets, schedulingType: 'automatic', needsApproval: false,
        ...(due ? { mode: 'customScheduled', dueAt: new Date(due).toISOString() } : { mode: 'shareNow' }),
        metadata: { instagram: { type: 'post', shouldShareToFeed: true } },
      },
    });
    if (!createPost.post) throw new Error(`Buffer refused the post: ${createPost.message}`);
    return createPost.post.id;
  }

  // Buffer accepts first and sends after, so wait for Instagram's answer.
  async function confirm(id) {
    for (let i = 0; i < 40; i++) { // 10 minutes: the first real one took nearly 5
      await wait(15000);
      const { post } = await api('query ($input: PostInput!) { post(input: $input) { status externalLink error { message } } }', { input: { id } });
      if (post.status === 'sent') return post.externalLink ?? `https://www.instagram.com/${ACCOUNT}/`;
      if (post.status === 'error') throw new Error(`Instagram refused the post: ${post.error?.message ?? 'no reason given'}`);
    }
    throw new Error('Buffer took the post but hasn\'t confirmed it went out');
  }

  return { isUp, failed, upload, create, confirm };
}

// Queues what's missing. Returns a line about each day, and any problems. One bad
// day doesn't stop the others. Never says who a coming post is about: logs are public.
export async function fillQueue({ key, now = Date.now(), wait = sleep, draw = instagramSlides }) {
  const buffer = await connect(key, wait);
  const today = new Date(now).toISOString().slice(0, 10);
  const done = [], problems = [];
  for (let n = -1; n <= DAYS_AHEAD; n++) {
    const day = addDays(today, n);
    const due = dueAt(day);
    try {
      const { post, problem } = instagramPostFor(day, due);
      if (n < 0) {
        if (post && buffer.failed(post.number)) throw new Error('Instagram refused the post');
        continue;
      }
      if (problem) throw new Error(`held back, ${problem}`);
      if (buffer.isUp(post.number)) { done.push(`${day}: already posted or queued`); continue; }
      const late = due < now + 10 * 60000;
      if (late && !canShow(day, now)) continue;
      const { slides, caption } = await draw(day, { now: due, wait });
      const id = await buffer.create({ caption, assets: await buffer.upload(day, slides), due: late ? null : due });
      done.push(late ? `${day}: posted, ${await buffer.confirm(id)}` : `${day}: queued for ${new Date(due).toISOString()}`);
    } catch (e) {
      problems.push(`${day}: ${e.message}`);
    }
  }
  return { done, problems };
}

// ---- Command line ---------------------------------------------------------------------------

async function main() {
  const key = process.env.BUFFER_API_KEY?.trim();
  if (!process.argv.includes('--dry-run')) {
    if (!key) return console.log('::notice::The secret BUFFER_API_KEY is not set: nothing posted.');
    const { done, problems } = await fillQueue({ key });
    for (const line of done) console.log(line);
    if (problems.length) throw new Error(problems.join('; '));
    return;
  }
  const day = process.env.TODAY || new Date().toISOString().slice(0, 10);
  const { slides, caption, source, post, problem } = await instagramSlides(day);
  if (problem) throw new Error(`held back, ${problem}`);
  if (post.kind) console.log(`An extra post, kind: ${post.kind}`);
  else console.log(source ? `Portrait: ${source}` : 'No portrait: the reveal shows the name only.');
  await mkdir('preview', { recursive: true });
  for (const [i, { jpeg }] of slides.entries()) await writeFile(`preview/${day}-${i + 1}.jpg`, jpeg);
  console.log(`Would post ${slides.length} pictures (saved in preview/) with:\n\n${caption}\n`);
  if (!key) return console.log('::notice::The secret BUFFER_API_KEY is not set, so Buffer was not checked.');
  // Buffer deletes these test uploads after a week, because no post uses them.
  const buffer = await connect(key);
  await buffer.upload(day, slides);
  console.log(`Buffer: the key works, @${ACCOUNT} is connected and the pictures upload. Today's post is ${buffer.isUp(post.number) ? 'already posted or queued' : 'not there yet'}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.log(`::error::Instagram: ${e.message}. Check the account before running this again.`);
    process.exitCode = 1;
  });
}
