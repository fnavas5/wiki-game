# Daily people puzzle

A free daily game: guess the mystery person in seven tries. It's built with
Wikidata and Wikipedia data. English only, no accounts, no ads.

- **Play:** <https://wiki-game-swart.vercel.app>
- **Follow:** [Bluesky](https://bsky.app/profile/peoplepuzzle.bsky.social) and
  [Instagram](https://www.instagram.com/dailypeoplepuzzle/)
- **Contact:** puzzlepeople9@gmail.com

## How the game works

- Every day has **three categories** of people (for example "Movie stars" or
  "Scientists and inventors"): one Easy, one Medium and one Hard. The player
  picks **one**, and that first pick is the one that counts for the streak. Once
  it's finished, they can play the other two for more points. There are 21
  categories in all.
- They have **7 guesses**. Each guess is compared with the answer on birth year,
  gender, main citizenship, occupation, living or dead, number of awards, and
  how many Wikipedia language editions have an article. Sports categories also
  compare height when the answer's is known.
- **Green** is a match and **yellow** is close, such as a birth year within 5
  years or a citizenship on the same continent. Tapping a yellow tile says how
  close. Arrows point toward the answer: ← earlier / → later for years, ↑ more /
  ↓ fewer for numbers.
- **Clues** are only shown when the player buys one. After **3** wrong guesses
  they can buy the first line of the person's Wikipedia article with the name
  blacked out, or facts that depend on the category, such as a film, a team or an
  album. After **5** they can also buy a blurred photo.
- **Points** for a win are `8 − guesses used`, minus 1 for each clue, but never
  less than 1. That is multiplied by the difficulty: Easy ×1, Medium ×2, Hard ×3.
- **This is too hard. I quit:** pressed twice, it reveals the answer. After 90
  seconds without a new guess the game asks "Is this one too hard?". Quitting
  scores 0 points, ends the win streak if it was the first pick, and opens the
  report form pre-filled with "This was too hard".
- **Bonus rounds** are optional extra puzzles with 10 guesses, so points start
  from `11 − guesses used`. They add to the total but don't touch the streak.
  - The **themed round** (`?bonus=1`) is Musicians Monday, Sports Tuesday,
    Writers' Wednesday, Thinkers' Thursday or Film Friday. Weekends have **In the
    news** (×2): people whose Wikipedia pages got far more visits than usual the
    week before. Some holidays swap in their own theme (`public/themes.js`).
  - **Born on this day** (`?bonus=born`, ×2) has a mystery person born on today's
    date.
- **Past puzzles** can be replayed for fun, without points or streaks.
- **Challenge a friend** makes a link to the same puzzle and compares who needed
  fewer guesses. The result travels in the link, so no account is needed.
- **Badges** (12, listed in `BADGES` in `game.js`) are earned for things like a
  first-guess win, a Hard category win, or 3/7/30-day streaks.
- New players get a short tour, and the game can be added to a phone's home
  screen.
- Guesses, points, streaks and badges are saved only in the player's browser
  (`localStorage`). What does reach a server is anonymous play counts (see "Play
  stats"), problem reports, and reminder sign-ups.
- The **leaderboard is hidden**. Its code is still there, but its players and
  numbers are made-up placeholders. With no accounts there are no shared scores,
  so the approach needs rethinking first
  ([issue 16](https://github.com/fnavas5/wiki-game/issues/16)).

## What's in the repository

| Path | What it is |
| --- | --- |
| `public/` | The whole website. These files are what gets hosted. |
| `public/index.html`, `style.css`, `game.js` | The page, its wiki-style look, and the game logic. |
| `public/daily.js`, `public/themes.js` | Which puzzle belongs to which day, and the holiday and birthday bonus rounds. |
| `public/tour.js`, `public/sw.js` | The tour for new players, and the service worker (home screen, offline, reminders). |
| `api/preview.js`, `api/og.js`, `middleware.js` | Link previews for shared links: the tags and the picture (see below). |
| `api/pages.js` | Plain pages for search engines and sharing: past answers (`/puzzles`, `/puzzle/<date>`), `/category/<id>` and the sitemap. A day's answers appear only once that day is over everywhere. |
| `public/data/people.json` | The people and categories the game uses. Made by the build script. |
| `scripts/categories.mjs` | The list of categories and which Wikidata occupations belong to each. |
| `scripts/build-people.mjs` | Downloads people from Wikidata, ranks them by popularity, and writes `people.json`. It uses most of the other files in `scripts/`. |
| `scripts/schedule.mjs`, `scripts/holidays.mjs` | Pick each day's answers ahead of time, and keep politicians and controversial people off big holidays. |
| `api/report.js` | Saves "Report a problem" messages from players, and shows them to you. Runs on Vercel. |
| `api/push.js` | Daily reminder sign-ups and sending (not working yet, see "Daily reminders"). Runs on Vercel. |
| `api/stats.js` | Counts anonymous play stats (time between guesses, guesses before quitting) and shows medians and modes to you. Runs on Vercel. |
| `scripts/weekly-stats.mjs` | Writes the weekly play-stats summary (run by `.github/workflows/weekly-stats.yml`). |
| `scripts/instagram.mjs`, `scripts/slides.mjs`, `scripts/slide-words.mjs` | The daily Instagram post: sends it, draws its pictures, and picks the words (see "Instagram"). |
| `scripts/social.mjs`, `scripts/same-year.mjs`, `scripts/calendar.mjs` | Writes, checks and sends the Bluesky posts (see "Bluesky posts"). |
| `public/widget.html`, `public/embed.html`, `api/today.js` | The small card other sites can paste in (`/widget`), the page that gives them the code (`/embed`), and the tiny list of today's categories the card reads. |
| `vercel.json` | Tells Vercel to serve the `public/` folder, and which addresses `api/pages.js` answers. |
| `.github/workflows/` | The timed jobs (next section). |

During a game the live site only calls Wikipedia if the player buys the first-line
clue. Photos are loaded from Wikimedia Commons, and once a game ends the "Did you
know?" fact is fetched from Wikipedia's public page-summary API (with an
`Api-User-Agent` header naming the game).

## Timed jobs

These run on GitHub Actions. GitHub often starts them late, sometimes by hours.

| Job | Planned time (UTC) | What it does |
| --- | --- | --- |
| `weekly-data.yml` | Sundays 07:00 | Rebuilds `people.json` and commits it to `main`. The only job that changes the live game. |
| `weekly-stats.yml` | Sundays 23:41 | Opens an issue with the week's play stats. |
| `reports-storage-check.yml` | Mondays 13:00 | Opens an issue if report storage is 80% full. |
| `social-post.yml` | Daily 11:47 | Queues the next Bluesky posts in Buffer and adds answers. |
| `instagram-post.yml` | Daily 15:23 | Posts to Instagram. |
| `daily-reminders.yml` | Every hour | Sends the reminders that are due (none yet, see "Daily reminders"). |

## Refreshing the data

You need [Node.js](https://nodejs.org/) 18 or newer (download the "LTS" installer).
Then, in a terminal, inside this folder:

```sh
npm run build-data
```

A full build looks at about 20,000 people and takes hours, so the weekly job
below normally does it for you. What it does:

1. Asks Wikidata for people (`P31 = Q5`) with each occupation listed in
   `scripts/categories.mjs` who have articles in enough Wikipedia language
   editions (10 to 40, depending on the category).
2. Fetches the facts the game compares, plus a photo, a description and clues.
3. Ranks people by English Wikipedia page views on a typical day (the median of
   the last 365 days, so a week in the news doesn't make someone look famous). If
   the page views API refuses, it ranks by the number of language editions
   instead. `people.json` records which was used in `popularityMeasure`.
4. Keeps the most viewed people in each category as possible answers: the top 25%
   (between 60 and 250 people), or more where `scripts/categories.mjs` sets its
   own number. Many categories also list extra people who can be typed as guesses
   but are never the answer.
5. Gives each possible answer a difficulty, Easy, Medium or Hard, from how much
   they are looked up. A category's label for the day comes from that day's
   answer.
6. Adds new days to the answer schedule.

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

### Rebuilding on your own computer

Only needed if the weekly job keeps failing.

1. Install Node.js from <https://nodejs.org/> (the **LTS** installer).
2. In a terminal, get the code and start a branch:
   ```sh
   git clone https://github.com/fnavas5/wiki-game.git
   cd wiki-game
   git checkout -b data-rebuild
   ```
3. Run `REQUIRE_PAGEVIEWS=1 npm run build-data`. It asks for pageviews slowly on
   purpose and can take several hours. If it stops, run it again: saved pageviews
   are reused. With `REQUIRE_PAGEVIEWS=1` it writes nothing unless it got real
   pageviews.
4. Save it to GitHub, then open a pull request from the branch:
   ```sh
   git add public/data/people.json
   git commit -m "Rebuild people data"
   git push -u origin data-rebuild
   ```

If you are re-running only to tune settings, `USE_CACHE=1 npm run build-data`
reuses the last Wikidata download (saved in `.cache/`) and only redoes the
ranking.

## Daily reminders (push notifications)

**Built, but not working yet:** the two keys in step 1 haven't been added in
Vercel, so nobody can sign up.

After a finished daily game, players will be able to turn on a reminder at an
hour they pick. On iPhone and iPad this only works once the game is on the home screen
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
The hourly job has also been starting hours late on GitHub, so reminders could
arrive late even with the keys in place.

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
week's games, win rates, hardest and easiest puzzle, where players quit, and, if a
puzzle was really hard, a spoiler-free line that Monday's Bluesky post uses. It closes the previous week's issue. It uses
the same `SITE_URL` and `REPORTS_KEY` repository secrets as the reports check,
and never changes code or data.

## Bluesky posts

`.github/workflows/social-post.yml` runs `scripts/social.mjs` once a day. It
queues posts in [Buffer](https://publish.buffer.com) up to two days ahead, and
Buffer publishes three a day to [@peoplepuzzle.bsky.social](https://bsky.app/profile/peoplepuzzle.bsky.social):

| Eastern | Post |
| --- | --- |
| 9:30 AM | Today's three categories, with a link. |
| 1:00 PM | The day's extra from `scripts/extras.mjs`, the same one as on Instagram: trivia, a quote to finish, on this day, two truths and a lie, or two lives. On days without one, yesterday's mystery person as a puzzle. |
| 5:30 PM | Three famous people born in the same year. On Mondays, last week's hardest puzzle instead, if fewer than 60% solved it. On holidays and famous round birthdays, a question about that instead. |

Buffer does the timing because GitHub starts timed runs hours late or skips them.
Its free plan can't queue several posts with replies, so the next day's run adds
the answers as replies, straight on Bluesky. An extra's answer links the Wikipedia
article it comes from. The question only says that the source follows, because the
article's name can give the answer away.

The pictures come from `scripts/slides.mjs`, shared with Instagram. "Same year"
picks its people in `scripts/same-year.mjs`, and special dates come from
`scripts/calendar.mjs`, which uses the game's own list of holidays. Neither
changes the game or names a bonus round's answer.

Nobody reviews posts first, so the script checks each one and skips it if it
names one of today's answers, reveals a puzzle that's still being played, has
facts that disagree, or is too long. Portraits are only used when Wikimedia
Commons marks them public domain. A post that Buffer already has for that time is
never queued again. If someone's data changes after their post was queued, delete
that post in Buffer and run the workflow again.

It needs three repository secrets: `BUFFER_API_KEY` (see "Instagram"),
`BLUESKY_HANDLE`, and `BLUESKY_APP_PASSWORD` (an app password made in Bluesky's
settings, not your real password). Bluesky must be connected on Buffer's
[Channels page](https://publish.buffer.com/settings/channels).

To stop posting, disable the workflow under **Actions → Bluesky: daily posts → ⋯**
and delete the queued posts in Buffer. To see today's posts without sending
anything, run the workflow by hand with "Preview today's posts".

## Instagram

Buffer posts to @dailypeoplepuzzle once a day at 10:30 AM Eastern. Once a day,
`.github/workflows/instagram-post.yml` fills its queue for the next three days, so
it doesn't matter when GitHub starts a run late or skips one. There are two
sorts of post:

- **The puzzle post** (Mondays, Thursdays and any day without an extra): three
  pictures. One of yesterday's mystery people as a puzzle (a game board or
  their clues), who it was, and today's three categories with the decade each
  person was born in.
- **Extras** (most other days): two pictures, a question and its answer. Trivia,
  a quote to finish, on this day, two truths and a lie, or "were they ever
  alive at the same time?". They are written by hand in `scripts/extras.mjs`, one
  per date, checked against the Wikipedia article they credit, and drawn by
  `scripts/extra-slides.mjs`. The list runs to 21 February 2027; after that every
  day gets the puzzle post until more are added. An extra that names a coming
  answer is skipped for the puzzle post.

Nobody approves each post. Instead, a post
is held back, and the run fails so GitHub emails you, if:

- the post would name one of that day's answers, or an answer that's coming up;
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
- **Changing a queued post:** delete it in Buffer, and the next run makes it again.
  Do that if you correct a person's data after their post was queued.
- **Preview, or fill the queue by hand:** Actions → "Instagram: daily post" → Run workflow.
  Preview draws today's post and checks the key without posting. Filling the queue
  skips days that are already queued or posted.
- **Stop:** Actions → "Instagram: daily post" → ⋯ → Disable workflow, then
  delete the queued posts in Buffer.

## Putting the puzzle on other sites

`/embed` (linked in the footer as "Put the puzzle on your site") gives bloggers
an `<iframe>` code for `/widget`, a small card with today's three categories
(light or dark) that opens the game in a new tab. Newsletters can't run
iframes, so the same page also gives a plain HTML or text link with that day's
categories. The card reads `/api/today` (category names only, never answers;
cached for an hour) instead of the full `people.json` (about 7.5 MB). Links carry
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

- Working daily reminders (built, waiting for keys).
- Accounts and a real leaderboard ([issue 16](https://github.com/fnavas5/wiki-game/issues/16)).
- Advertising ([issue 7](https://github.com/fnavas5/wiki-game/issues/7)).
- Other languages.
