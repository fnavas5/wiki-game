// Vercel Routing Middleware: sends link-preview fetchers to api/preview.js.
//
// A rewrite in vercel.json can't do this, because Vercel serves the static
// index.html for "/" before it looks at rewrites. Middleware runs first.
// It only runs for "/" (see config below), only reads the User-Agent, and lets
// every other visitor (all players) through to the static page untouched.

const PREVIEW_BOTS = /facebookexternalhit|Facebot|Twitterbot|WhatsApp|Slackbot|Discordbot|TelegramBot|LinkedInBot|Pinterest|redditbot|SkypeUriPreview|Iframely|Embedly|Bluesky|Mastodon|vkShare/i;

export const config = { matcher: '/' };

export default function middleware(request) {
  if (!PREVIEW_BOTS.test(request.headers.get('user-agent') ?? '')) return; // carry on to the static page
  const url = new URL(request.url);
  url.pathname = '/api/preview';
  // Vercel's documented rewrite signal (what @vercel/functions' rewrite() sends),
  // used directly so no extra package is needed. The query string is kept.
  return new Response(null, { headers: { 'x-middleware-rewrite': url.toString() } });
}
