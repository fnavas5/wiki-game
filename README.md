# wiki-game

A daily people-guessing puzzle built with Wikidata and Wikipedia data. This is a
**proof of concept**: one game mode (people), English only, no accounts, no ads.

## How the game works

- Every day the player sees **three categories** of people (for example
  "Athletes" or "Scientists and inventors") and picks **one**. That choice is
  final for the day.
- They have **7 guesses** to find the mystery person. Each guess is compared
  with the answer on six facts: birth year, gender, citizenship, occupation,
  living or dead, and how many Wikipedia language editions have an article.
  Green is a match, yellow is close, and arrows say whether the answer is higher
  or lower.
- After guess **5** a clue appears: the person's photo and short description.
- **Points** for a win are `8 − guesses used` (7 down to 1), multiplied by the
  category's difficulty: easy ×1, medium ×2, hard ×3.
- Progress, points and streaks are saved in the player's browser
  (`localStorage`). Nothing is sent to a server.

## What's in the repository

| Path | What it is |
| --- | --- |
| `public/` | The whole website. These files are what gets hosted. |
| `public/index.html`, `style.css`, `game.js` | The page, its wiki-style look, and the game logic. |
| `public/data/people.json` | The people and categories the game uses. Made by the build script. |
| `scripts/categories.mjs` | The list of categories and which Wikidata occupations belong to each. |
| `scripts/build-people.mjs` | Downloads people from Wikidata, ranks them by popularity, and writes `people.json`. |
| `vercel.json` | Tells Vercel to serve the `public/` folder. |

The live site never calls Wikipedia or Wikidata. Only photos are loaded from
Wikimedia Commons.

## Refreshing the data

You need [Node.js](https://nodejs.org/) 18 or newer (download the "LTS" installer).
Then, in a terminal, inside this folder:

```sh
npm run build-data
```

It takes about 5–15 minutes. What it does:

1. Asks Wikidata for people (`P31 = Q5`) with each occupation listed in
   `scripts/categories.mjs` who have articles in at least 40 Wikipedia language
   editions.
2. Fetches the facts the game compares, plus a photo and description.
3. Ranks people by English Wikipedia page views over the last 12 months. If the
   page views API refuses (it limits busy cloud servers), it ranks by the number
   of language editions instead. `people.json` records which was used in
   `popularityMeasure`.
4. Keeps the top 25% of each category (between 60 and 250 people) and sets each
   category's difficulty from its median popularity.

Settings such as the 25% cut and the difficulty thresholds are at the top of
`scripts/build-people.mjs`. To add or change a category, edit
`scripts/categories.mjs` and run the script again.

## Trying it on your computer

```sh
npm start
```

Then open the address it prints (usually http://localhost:3000).

## Putting it online with Vercel (free)

Vercel hosts static websites like this one for free and updates the site every
time the `main` branch on GitHub changes.

1. Go to <https://vercel.com/signup> and choose **Continue with GitHub**. Pick the
   free **Hobby** plan.
2. On your Vercel dashboard click **Add New… → Project**.
3. Find **wiki-game** in the list of your GitHub repositories and click **Import**.
   If it isn't listed, click **Adjust GitHub App Permissions** and give Vercel
   access to the repository.
4. Leave every setting as it is (Framework Preset: **Other**). `vercel.json`
   already tells Vercel what to do. Click **Deploy**.
5. After about a minute you get an address like `wiki-game-xxxx.vercel.app`.
   That's your live game.

From then on, merging a pull request into `main` updates the site
automatically, and every pull request gets its own preview address so you can
try changes before merging. You can add your own domain later under
**Project → Settings → Domains**.

## Data and credits

- People data: [Wikidata](https://www.wikidata.org/), CC0.
- Popularity: [Wikimedia Pageviews API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/).
- Photos: [Wikimedia Commons](https://commons.wikimedia.org/). Each photo links
  to its file page, which shows its author and license.
- Look and feel: colours and type follow the
  [Wikimedia Codex](https://doc.wikimedia.org/codex/) design tokens. The site
  does not use Wikipedia's name or logo as its own branding and says it is not
  affiliated with the Wikimedia Foundation.

## Not in this version yet

- Proper topic categories built from Wikidata classes (the "deeper category
  conversation" still to come), with difficulty from page views.
- Other languages.
- Accounts and server-side leaderboards.
- Advertising.
- A name for the game.
