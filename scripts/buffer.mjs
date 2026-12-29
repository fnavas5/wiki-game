// Hands posts to Buffer (developers.buffer.com), which publishes each at its set
// time. Used by social.mjs, because GitHub starts timed runs hours late.
//
// BUFFER_API_KEY: a key from Buffer → Settings → API.

const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
const REFUSED = 'Buffer no longer accepts the key. Make a new one and save it as BUFFER_API_KEY (see README)';
const base64 = (s) => Buffer.from(s).toString('base64');

// One account in Buffer, found by its profile address because Buffer may list it by
// display name, which can change. `posts` are its newest, whatever their status.
export async function connect(key, service, profile, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const api = async (query, variables = {}) => {
    const res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401) throw new Error(REFUSED);
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.errors?.length) throw new Error(`Buffer said: ${body.errors?.[0]?.message ?? res.status}`);
    return body.data;
  };

  const { account } = await api('query { account { organizations { id } } }');
  let channel, organizationId;
  for (const org of account.organizations) {
    const { channels } = await api('query ($input: ChannelsInput!) { channels(input: $input) { id service externalLink isDisconnected } }', { input: { organizationId: org.id } });
    channel = channels.find((c) => c.service === service && c.externalLink === profile);
    if (channel) { organizationId = org.id; break; }
  }
  if (!channel) throw new Error(`Buffer has no ${service} account at ${profile}. Connect it on Buffer's Channels page`);
  if (channel.isDisconnected) throw new Error(`Buffer has lost its connection to ${service}. Reconnect it on Buffer's Channels page`);

  // Buffer lists nothing if asked for several statuses at once, so ask for every post.
  const listed = await api('query ($input: PostsInput!) { posts(first: 40, input: $input) { edges { node { status dueAt externalLink } } } }', {
    input: { organizationId, filter: { channelIds: [channel.id] }, sort: [{ field: 'createdAt', direction: 'desc' }] },
  });

  async function upload(name, bytes) {
    const res = await fetch(UPLOADS, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key.trim()}`,
        'Tus-Resumable': '1.0.0',
        'Content-Type': 'application/offset+octet-stream',
        'Upload-Length': String(bytes.length),
        'Upload-Metadata': `filename ${base64(name)},organizationId ${base64(organizationId)}`,
      },
      body: bytes,
    });
    if (res.status === 401) throw new Error(REFUSED);
    if (res.status === 403) throw new Error('the Buffer key may not upload pictures. Make one that can write assets (see README)');
    const asset = await res.json().catch(() => ({}));
    if (!res.ok || !asset.id) throw new Error(`Buffer didn't take a picture (${res.status})`);
    // Usually ready at once. If not, wait: a post can't use a picture that's still being processed.
    let { status } = asset;
    for (let t = 5000; status !== 'ready'; t *= 2) {
      if (status === 'failed' || t > 40000) throw new Error(`Buffer couldn't prepare a picture (${status})`);
      await wait(t);
      const { assets } = await api(`query { assets(input: { organizationId: ${JSON.stringify(organizationId)}, ids: [${JSON.stringify(asset.id)}] }) { edges { node { status } } } }`);
      status = assets.edges?.[0]?.node.status;
    }
    return asset.id;
  }

  async function schedule({ text, assets = [], metadata, due }) {
    const { createPost } = await api(`mutation ($input: CreatePostInput!) { createPost(input: $input) {
      ... on PostActionSuccess { post { id } }
      ... on MutationError { message }
    } }`, {
      input: {
        channelId: channel.id, text, assets, schedulingType: 'automatic', needsApproval: false,
        mode: 'customScheduled', dueAt: new Date(due).toISOString(), ...(metadata && { metadata }),
      },
    });
    if (!createPost.post) throw new Error(`Buffer refused the post: ${createPost.message}`);
  }

  return { posts: (listed.posts.edges ?? []).map((e) => e.node), upload, schedule };
}
