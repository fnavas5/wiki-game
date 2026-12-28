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
  Green is a match, yellow is close (birth or death year within 5 years), and
  arrows point toward the answer: ← earlier / → later for years, ↑ more / ↓
  fewer for languages.
- **Hints**, only when the player asks. After **3** wrong guesses **Reveal
  hint 1** unlocks (it flashes a few times) and shows the first line of the
  person's Wikipedia article with the name, dates and bracketed parts blacked
  out. It is fetched from Wikipedia's page-summary API when revealed (with an
  `Api-User-Agent` header) and saved; if that fails, the short description is
  shown instead. After **5** wrong guesses **Reveal hint 2**, the last one,
  shows a blurred photo. The photo stays blurred until the game ends.
- **This is too hard. I quit:** pressed twice ("Are you sure?" first) it reveals the answer. After
  90 seconds without a new guess the game asks "Is this one too hard?".
  Quitting scores 0 points, ends the win streak, and opens the report form
  pre-filled with "This was too hard" (report kind `too-hard`).
- **Bonus round** (`?bonus=1`): an optional extra puzzle every day, linked
  under the categories and from the result. 10 guesses, points `11 − guesses`
  times the multiplier. Weekdays have a theme (Musicians Monday, Sports
  Tuesday, Writers' Wednesday, Thinkers' Thursday, Film Friday) using that
  category's people and multiplier. Saturday and Sunday have the **Weekend
  challenge**: the least-viewed quarter of all people, ×4. Bonus points add to
  the total, but bonus games aren't daily wins and don't touch the streak. The
  answer comes from the formula in `daily.js` (not the locked schedule yet) and
  is never one of that day's three regular answers.
- **Points** for a win are `8 − guesses used` (7 down to 1), multiplied by the
  category's difficulty: easy ×1, medium ×2, hard ×3.
- A **Leaderboard** tab shows **made-up placeholder players** for now, with
  the player's own points slotted in. There are no accounts or shared scores
  yet; rethink identity and score collection before making it real.
- **Badges** (12, listed in `BADGES` in `game.js`) are earned for things like
  a first-guess win, a win without hints, a Hard category win, all three of a
  day's categories, or 3/7/30-day streaks. They show on the Your stats tab, and
  new ones appear in the result box. Past-puzzle games don't count.
- Progress, points, streaks and badges are saved in the player's browser
  (`localStorage`). Nothing is sent to a server.

## What's in the repository

| Path | What it is |
| --- | --- |
| `public/` | The whole website. These files are what gets hosted. |
| `public/index.html`, `style.css`, `game.js` | The page, its wiki-style look, and the game logic. |
| `api/preview.js`, `api/og.js` | Link previews for shared links: the tags and the picture (see below). |
| `public/data/people.json` | The people and categories the game uses. Made by the build script. |
| `scripts/categories.mjs` | The list of categories and which Wikidata occupations belong to each. |
| `scripts/build-people.mjs` | Downloads people from Wikidata, ranks them by popularity, and writes `people.json`. |
| `api/report.js` | Saves "Report a problem" messages from players, and shows them to you. Runs on Vercel. |
| `api/stats.js` | Counts anonymous play stats (time between guesses, guesses before quitting) and shows medians and modes to you. Runs on Vercel. |
| `scripts/weekly-stats.mjs` | Writes the weekly play-stats summary (run by `.github/workflows/weekly-stats.yml`). |
| `scripts/instagram.mjs`, `scripts/slides.mjs`, `scripts/slide-words.mjs` | The daily Instagram post: sends it, draws its pictures, and picks the words (see "Instagram"). |
| `scripts/social.mjs`, `scripts/same-year.mjs` | Writes, checks and sends the Bluesky posts (see "Bluesky posts"). |
| `public/widget.html`, `public/embed.html`, `api/today.js` | The small card other sites can paste in (`/widget`), the page that gives them the code (`/embed`), and the tiny list of today's categories the card reads. |
| `vercel.json` | Tells Vercel to serve the `public/` folder. |

During a game the live site only calls Wikipedia if the player reveals hint 1
(the article's first line). Photos are loaded from Wikimedia Commons, and once a
game ends the "Did you know?" fact is fetched from Wikipedia's public
page-summary API (with an `Api-User-Agent` header naming the game). The one server-side piece is `api/report.js`, for problem
reports.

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

### Automatic weekly refresh

`.github/workflows/weekly-data.yml` rebuilds the data every **Sunday at 07:00
UTC** (2 AM Eastern in winter, 3 AM in summer) on GitHub's servers, using
pageviews for the 365 days up to the day before. If the data changed, it commits
`people.json` to `main`, and Vercel redeploys the site a minute later.

- To run it now: on GitHub open **Actions → Weekly data refresh → Run workflow**.
- It looks at about 20,000 people and takes 2 to 2.5 hours. People under 1,000
  views a day (guess-only people and Hard answers) keep their Wikidata facts
  and pageviews for up to four weeks, and a quarter of them are fetched again
  each week, so a normal week stays under the time limit. The first run after
  GitHub's saved cache is lost fetches everyone and can run out of time; run it
  again and it carries on.
- If Wikipedia's pageviews service refuses GitHub's servers, the job stops
  without changing anything and GitHub emails you. Running it again resumes where
  it stopped. If it keeps failing, use the steps below on your own computer.
- Each day's categories and answers are fixed in advance in a `schedule` inside
  `people.json` (four weeks ahead). A refresh adds new days but never changes a
  day that is already scheduled, so everyone gets the same answer all day, even
  if the refresh lands mid-game. Someone is not an answer again in the same
  category for 90 days. `node scripts/schedule.mjs` tops up the schedule
  without a full rebuild.

### Getting real pageviews by hand (step by step, on a Mac)

The data file in the repository was built on a cloud server that the Wikimedia
Pageviews API turned away, so it ranks people by language-edition count. Your
own computer's internet connection should be allowed. To rebuild with real
pageviews:

1. Install Node.js: go to <https://nodejs.org/>, download the **LTS** installer
   for macOS, and run it.
2. Get the code. Open the **Terminal** app and run these lines one at a time:
   ```sh
   cd ~/dev
   git clone https://github.com/fnavas5/wiki-game.git
   cd wiki-game
   ```
   (To work on a pull request's branch before it's merged, also run
   `git checkout <branch-name>`.)
3. Build the data:
   ```sh
   npm run build-data
   ```
   Watch for the line `Getting pageviews for … people`. If it finishes without
   saying "Pageviews API is not answering", you have real pageviews. It takes
   about 15–25 minutes because it politely asks for one person at a time.
4. Check the result: `grep -o '"popularityMeasure":"[a-z]*"' public/data/people.json`
   should print `"popularityMeasure":"pageviews"`.
5. Save it to GitHub:
   ```sh
   git add public/data/people.json
   git commit -m "Rebuild people data with pageviews"
   git push
   ```
   Vercel picks up the change and updates the site.

If you are re-running only to tune settings, `USE_CACHE=1 npm run build-data`
reuses the last Wikidata download (saved in `.cache/`) and only redoes the
ranking.

## Daily reminders (push notifications)

After a finished daily game, players can turn on a reminder at an hour they
pick. On iPhone and iPad this only works once the game is on the home screen
(iOS 16.4 or later). `api/push.js` stores each device's push address, time
zone and hour in the same Upstash Redis database as reports;
`.github/workflows/daily-reminders.yml` calls it every hour to send the ones
that are due. The push has no content: `public/sw.js` writes the notification.

Setup, once:

1. In Vercel → Project → Settings → Environment Variables, add
   `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (a key pair from
   `npx web-push generate-vapid-keys`, or any P-256 key pair in base64url).
   Keep the private key secret, and don't change the pair later: existing
   reminders would stop working until players turn them on again.
2. The hourly job reuses the `SITE_URL` and `REPORTS_KEY` repository secrets
   from the reports storage check.

Until the keys are set, the reminder box shows an error and nothing is stored.

## Collecting problem reports

Every page has a **Report a problem** link. Players pick a type (wrong fact,
confusing, bug, idea, other) and write a message. The report also records the
puzzle number, category, the day's answer and their guesses, so you can see what
they saw. No names, emails or IP addresses are stored. Each connection can send
at most 5 reports an hour.

Players who want a reply can email puzzlepeople9@gmail.com. The address is in the site footer
(`public/index.html` and `api/pages.js`), the report box and `public/privacy.html`.

Reports are saved in a free Upstash Redis database that you add from Vercel. You
do this once, after the site is on Vercel:

1. In your Vercel project, open the **Storage** tab and click **Create Database**
   (or **Browse Marketplace**). Choose **Upstash → Redis**, pick the free plan
   and a region near you, and connect it to the **wiki-game** project. Vercel
   adds the database's address and token to the project for you.
2. Choose a long password for reading reports, at least 20 characters (a
   password manager's "generate" button is ideal). In **Settings → Environment
   Variables**, add `REPORTS_KEY` with that password as the value. Shorter
   passwords switch reading off.
3. Open **Deployments**, click the **⋯** menu on the newest one, and choose
   **Redeploy** so the new settings take effect.
4. To read reports, open `https://<your-site>.vercel.app/api/report` and type
   the password. That browser stays signed in for 30 days (a cookie only the
   reports page can see). You'll see a table of the newest 500 reports with
   links to the Wikidata items involved, and **Download all as CSV** for a
   spreadsheet of all of them. The password never goes in the web address,
   and after 10 wrong tries in an hour a connection has to wait. Keep it
   private: anyone with it can read the reports. Changing it signs everyone out.

What a report stores: the type, the message the player typed, the puzzle,
category, the day's answer and their guesses (Wikidata IDs), and when. No
names, emails, IP addresses or browser details. At most 1,000 reports a day are
accepted in total, so a flood of spam can't push out real ones.

**Storage warning.** Reports are kept until there are 50,000 (about 25 MB of
the free 256 MB). After that the oldest are deleted to make room. The reports
page shows how full storage is and warns you at 80%. When you create the Upstash
database, leave "evict entries when max data size is reached" **off**.

To also get an email: add two repository secrets on GitHub (**Settings → Secrets
and variables → Actions → New repository secret**): `SITE_URL` (your live site
address) and `REPORTS_KEY` (the same password as in Vercel). Every Monday a
GitHub job then checks storage and, at 80% or more, opens a GitHub issue,
which GitHub emails you about.

If the form says "Reports are not set up yet", step 1 or step 3 hasn't happened.
If the reports page says reading is switched off, `REPORTS_KEY` is missing or
shorter than 20 characters, or the site wasn't redeployed after changing it.

Until the database is connected, the form politely tells players that reports
aren't set up yet. The form doesn't work with `npm start` (that only serves the
files); it works on Vercel, including in pull request previews.

## Link previews (iMessage, WhatsApp, X...)

When someone pastes a link to the game into a chat, the app fetches the page to
build a preview card. Those preview fetchers (not players) are sent to
`api/preview.js` by `middleware.js`, which fills in the preview tags for
that puzzle: today's three categories for the plain address, or the category
and the friend's guess count for a challenge link (`?day=…&cat=…&friend=3`).
The picture comes from `api/og.js`. Previews never show the answer.

Players always get the plain page, so this can't slow the game down. Preview
fetchers don't know the reader's time zone, so "today" in a preview is the UTC
date; links shared from the game name their day, so those are exact. Pictures
are cached by Vercel, so the functions rarely run.

To look at a picture, open `/api/og?day=2026-12-13&cat=sport&friend=3` on the
site. To see the tags a chat app gets, run
`curl -A WhatsApp/2 https://<your site>/ | grep og:`.

## Play stats (time between guesses, guesses before quitting)

When a game ends (won, out of guesses, or quit), the page sends `/api/stats`
how it ended, how many guesses were made, the seconds from picking a category
to the first guess, and the seconds between guesses. The function only adds
1 to daily counters in the same Upstash database (for example "a 12-second
gap" or "quit after 3 guesses"); no row per game, puzzle, guess or IP address
is kept. Counters delete themselves after 400 days.

To see them, open `https://<your-site>.vercel.app/api/stats` and type the same
`REPORTS_KEY` password as for reports (it signs in separately). It shows the
median and mode of the time between guesses, time to first guess, guesses
before quitting and guesses to win, for today, 7, 30, 90 or 365 days, plus
won/lost/quit counts per mode (daily, extra, bonus, archive) and small
histograms. Add `&format=json` for the raw numbers. Days are UTC.

Each game also counts toward its puzzle (date and category, never the
answer or the player), so the page has a **Puzzles** table with how many
played each one, the share who won, quits and average guesses to win.
Archive replays aren't counted there.

**Weekly summary.** Every Sunday at 23:41 UTC, `.github/workflows/weekly-stats.yml`
runs `scripts/weekly-stats.mjs` and opens an issue "Weekly stats: …" with the
week's games, win rates, hardest and easiest puzzle, where players quit, and a
spoiler-free line ready to post. It closes the previous week's issue. It uses
the same `SITE_URL` and `REPORTS_KEY` repository secrets as the reports check,
and never changes code or data.

## Bluesky posts

`.github/workflows/social-post.yml` runs `scripts/social.mjs` three times a day
and posts to [@peoplepuzzle.bsky.social](https://bsky.app/profile/peoplepuzzle.bsky.social):

| When (UTC) | Post |
| --- | --- |
| 14:17 | Today's three categories, with a link. |
| 18:17 | One of yesterday's mystery people as a puzzle. The answer is in a reply. |
| 22:47 | Three famous people born in the same year. The year is in a reply. On Mondays, last week's hardest puzzle instead, if fewer than 60% solved it. On holidays and famous round birthdays, a question about that instead. |

The pictures come from `scripts/slides.mjs`, shared with Instagram. "Same year"
picks its people in `scripts/same-year.mjs`, and special dates come from
`scripts/calendar.mjs`, which uses the game's own list of holidays. Neither
changes the game or names a bonus round's answer.

Nobody reviews posts first, so the script checks each one and skips it if it
names one of today's answers, reveals a puzzle that's still being played, has
facts that disagree, or is too long. Portraits are only used when Wikimedia
Commons marks them public domain. Each post has a fixed id for its day and time,
so a re-run can't post it twice.

It needs two repository secrets: `BLUESKY_HANDLE`, and `BLUESKY_APP_PASSWORD`
(an app password made in Bluesky's settings, not your real password).

To stop posting, disable the workflow under **Actions → Bluesky: daily posts → ⋯**.
To see a post without sending it, run the workflow by hand and leave "Really
post it" unticked.

## Instagram

Once a day at 15:23 UTC, `.github/workflows/instagram-post.yml` posts three
pictures to @dailypeoplepuzzle: one of yesterday's mystery people as a puzzle
(a game board or their clues), who it was, and today's three categories with
the decade each person was born in. Nobody approves each post. Instead, a post
is held back, and the run fails so GitHub emails you, if:

- yesterday isn't over everywhere yet (noon UTC), or the post would name one of
  today's answers;
- the facts disagree with each other, such as a death year before the birth year;
- Buffer has no @dailypeoplepuzzle connected, or Instagram refuses the post.

Portraits are used only for people who have died, and only if Wikimedia Commons
marks the picture as public domain. Otherwise the slide shows just the name.
Porn actors, children and people known for crimes are never shown or named.

- **Key:** posts go through [Buffer](https://buffer.com), because Meta's own
  route needs a Facebook login. The repository secret `BUFFER_API_KEY` is a key
  from Buffer → Settings → API that can read the account, read and write posts,
  and read and write assets. Until it is set, nothing is posted.
  Keys expire (a year at most): make a new one and save it under the same name.
- **If Buffer loses the connection**, the run says so: reconnect Instagram on
  Buffer's Channels page.
- **Preview or post by hand:** Actions → "Instagram: daily post" → Run workflow.
  Preview draws the post and checks the key without posting. It never posts the
  same day twice.
- **Stop:** Actions → "Instagram: daily post" → ⋯ → Disable workflow.

## Putting the puzzle on other sites

`/embed` (linked in the footer as "Put the puzzle on your site") gives bloggers
an `<iframe>` code for `/widget`, a small card with today's three categories
(light or dark) that opens the game in a new tab. Newsletters can't run
iframes, so the same page also gives a plain HTML or text link with that day's
categories. The card reads `/api/today` (category names only, never answers;
cached for an hour) instead of the 3.5 MB `people.json`. Links carry
`?ref=embed` or `?ref=newsletter`, which the game ignores but Vercel Analytics
can count.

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
- Every page links to [donate to Wikipedia](https://donate.wikimedia.org/) and to
  learn to edit Wikipedia and Wikidata. After each puzzle, players get links to
  improve that person's article and fix their facts on Wikidata.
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
