# Instructions for Claude in this repository

## Merging

- **Never merge a pull request.** Francisco merges every PR himself. Open the
  PR, share the Vercel preview link, and wait. This also applies to automated
  jobs: they open PRs, they don't push to `main`.
- Never push directly to `main`.

## Pull requests

- One topic per PR. Label it with one of: `data` (Wikidata/pageviews build,
  `people.json`), `gameplay` (rules, scoring, categories), `design` (look,
  layout, wording).
- Say in the PR description what changed, how it was tested, and anything not
  yet tested.

## Project layout

- `public/` is the static site (no build step). `api/report.js` is the only
  server code (Vercel function, Upstash Redis).
- `scripts/build-people.mjs` builds `public/data/people.json` from Wikidata and
  Wikimedia Pageviews. A GitHub Action runs it weekly and opens a PR.
- Send a descriptive User-Agent to Wikimedia APIs. Never use Wikipedia's name
  or logo as the game's branding.
