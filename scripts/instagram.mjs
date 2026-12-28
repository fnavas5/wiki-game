// The daily Instagram post, sent once a day by .github/workflows/instagram-post.yml.
//
//   node scripts/instagram.mjs            post today's, unless it's already up
//   node scripts/instagram.mjs --dry-run  draw it into preview/ and check the Buffer key, without posting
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
import { dailySlides } from './slides.mjs';

const ACCOUNT = 'dailypeoplepuzzle'; // never post to any other account
const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base64 = (s) => Buffer.from(s).toString('base64');

// Returns the post's link, or null if that day's post is already up or on its way.
// With `check`, stops before posting and says what it found. The pictures it
// uploaded are deleted by Buffer after a week, because no post uses them.
export async function publish({ day, number, caption, slides, key, check = false, wait = sleep }) {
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

  // 1. Our Instagram account in Buffer
  const { account } = await api('query { account { organizations { id } } }');
  let channel, organizationId;
  for (const org of account.organizations) {
    const { channels } = await api('query ($input: ChannelsInput!) { channels(input: $input) { id name service isDisconnected } }', { input: { organizationId: org.id } });
    channel = channels.find((c) => c.service === 'instagram' && c.name?.replace(/^@/, '').toLowerCase() === ACCOUNT);
    if (channel) { organizationId = org.id; break; }
  }
  if (!channel) throw new Error(`Buffer has no Instagram account named @${ACCOUNT}. Connect it on Buffer's Channels page`);
  if (channel.isDisconnected) throw new Error('Buffer has lost its connection to Instagram. Reconnect it on Buffer\'s Channels page');

  // 2. Never the same day twice. Buffer lists nothing if asked for several
  // statuses at once, so ask for every post and skip the failed ones and drafts here.
  const { posts } = await api(`query ($input: PostsInput!) { posts(first: 20, input: $input) { edges { node { text status } } } }`, {
    input: {
      organizationId,
      filter: { channelIds: [channel.id] },
      sort: [{ field: 'createdAt', direction: 'desc' }],
    },
  });
  const already = !!posts.edges?.some(({ node }) => !['error', 'draft'].includes(node.status) && node.text?.includes(`(puzzle #${number})`));
  if (already && !check) return null;

  // 3. The pictures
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

  if (check) return { already };

  // 4. Post. Several pictures in one Instagram "post" make a carousel.
  const { createPost } = await api(`mutation ($input: CreatePostInput!) { createPost(input: $input) {
    ... on PostActionSuccess { post { id } }
    ... on MutationError { message }
  } }`, {
    input: {
      channelId: channel.id, text: caption, assets, mode: 'shareNow', schedulingType: 'automatic', needsApproval: false,
      metadata: { instagram: { type: 'post', shouldShareToFeed: true } },
    },
  });
  if (!createPost.post) throw new Error(`Buffer refused the post: ${createPost.message}`);

  // 5. Buffer accepts first and sends after, so wait for Instagram's answer.
  for (let i = 0; i < 20; i++) {
    await wait(15000);
    const { post } = await api('query ($input: PostInput!) { post(input: $input) { status externalLink error { message } } }', { input: { id: createPost.post.id } });
    if (post.status === 'sent') return post.externalLink ?? `https://www.instagram.com/${ACCOUNT}/`;
    if (post.status === 'error') throw new Error(`Instagram refused the post: ${post.error?.message ?? 'no reason given'}`);
  }
  throw new Error('Buffer took the post but hasn\'t confirmed it went out');
}

// ---- Command line ---------------------------------------------------------------------------

async function main() {
  const day = process.env.TODAY || new Date().toISOString().slice(0, 10);
  const key = process.env.BUFFER_API_KEY?.trim();
  const dryRun = process.argv.includes('--dry-run');
  if (!key && !dryRun) return console.log('::notice::The secret BUFFER_API_KEY is not set: nothing posted.');
  const { slides, caption, source, post, problem } = await dailySlides(day);
  if (problem) throw new Error(`not posted, ${problem}`);
  console.log(source ? `Portrait: ${source}` : 'No portrait: the reveal shows the name only.');
  if (dryRun) {
    await mkdir('preview', { recursive: true });
    for (const [i, { jpeg }] of slides.entries()) await writeFile(`preview/${day}-${i + 1}.jpg`, jpeg);
    console.log(`Would post ${slides.length} pictures (saved in preview/) with:\n\n${caption}\n`);
    if (!key) return console.log('::notice::The secret BUFFER_API_KEY is not set, so Buffer was not checked.');
    const { already } = await publish({ day, number: post.number, caption, slides, key, check: true });
    return console.log(`Buffer: the key works, @${ACCOUNT} is connected and the pictures upload. Today's post is ${already ? 'already up' : 'not up yet'}.`);
  }
  const link = await publish({ day, number: post.number, caption, slides, key });
  console.log(link ? `Posted: ${link}` : 'Today\'s post is already up.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.log(`::error::Instagram: ${e.message}. Check the account before running this again.`);
    process.exitCode = 1;
  });
}
