# Instructions for Claude in this repository

## Merging

- **Never merge a pull request.** Francisco merges every PR himself. Open the
  PR, share the Vercel preview link, and wait.
- Never push directly to `main`.
- **Automated jobs:** the only exception is a deep data job the game needs to
  run on its own, and only after asking Francisco about that specific job.
  Never decide this yourself; ask each time a new automated job is proposed.
- Approved exceptions so far:
  - `.github/workflows/weekly-data.yml` (weekly pageviews refresh) commits
    `public/data/people.json` straight to `main`. Approved 2026-12-10.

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
  Wikimedia Pageviews. A GitHub Action runs it weekly and commits the result (approved exception).
- Send a descriptive User-Agent to Wikimedia APIs. Never use Wikipedia's name
  or logo as the game's branding.
