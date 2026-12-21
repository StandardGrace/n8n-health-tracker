## Project Name
n8n Health Tracker

## Project Description
Since my diabetes diagnosis, the question I most want answered is a simple one: what does what I eat actually do to my numbers? Answering it needs a record of meals, blood sugar, blood pressure and weight, all in one place, with honest timestamps. Every food-logging app I looked at wanted me to search a database, pick a portion and confirm it, for every snack and every coffee. I know myself: anything that takes more than a photo stops happening after a week.

So I built a tracker where logging is one step. I take a photo, and later I upload it to a web form that closes the moment the upload finishes. A set of [n8n](https://n8n.io) workflows on my homelab does the rest:

- **Food:** a local vision model works out what's in the photo and estimates calories, carbs, fibre, sugars, protein, fats, cholesterol and sodium, item by item. A short note ("sugar-free chocolate milk") always outranks what the model thinks it sees.
- **Blood pressure:** a photo of the monitor's display becomes a reading, timed from the photo itself.
- **Glucose:** a CSV export from the [mySugr](https://www.mysugr.com) app is imported, skipping any reading already saved.
- **Weight:** a one-box form.

Everything lands in a Postgres database I query myself, and each result is posted to Discord with a link to fix it if the model got it wrong. Nothing depends on me checking it, so ignoring a message is harmless.

The photos, the AI and the data all stay at home. The models run on my own graphics card through [Ollama](https://ollama.com), and the only thing that leaves the house is the Discord message.

The nutrition and readings are estimates, not medical advice.

**How this was built:** I built this with Claude as a coding partner. I set the goals and the rules: capture is a photo and nothing more, the form never waits on the AI, my notes outrank the model, the database holds raw readings only, and anything carried over from my earlier blood pressure workflow behaves exactly as before. I made the design calls, like Postgres over Google Sheets, a database view instead of a nightly summary job, and splitting each log into upload, analyse and fix workflows. I tested every version with real meals and readings and caught the bugs: a WebP photo the model couldn't open, the same shepherd's pie logged twice, a "no food seen" warning on a drink I'd already described, and changes that never went live because they were saved but not published. Claude wrote most of the code. For the architecture, the full decision log and the lessons learned, see [TECHNICAL_DESIGN.md](docs/TECHNICAL_DESIGN.md).

## Technologies
- [n8n](https://n8n.io) (2.x), workflow automation ([GitHub](https://github.com/n8n-io/n8n))
- [Ollama](https://ollama.com), running a local vision model ([GitHub](https://github.com/ollama/ollama)):
  - [`qwen3-vl:8b-instruct`](https://ollama.com/library/qwen3-vl) for reading food photos and the blood pressure display
- [PostgreSQL](https://www.postgresql.org) (18), in its own Docker container
- [mySugr](https://www.mysugr.com) CSV export, for glucose readings from the meter
- [Discord webhooks](https://discord.com/developers/docs/resources/webhook)
- [GraphicsMagick](http://www.graphicsmagick.org), through n8n's [Edit Image](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.editimage/) node
- [Uptime Kuma](https://github.com/louislam/uptime-kuma), watching the nightly backup
- [DBeaver](https://dbeaver.io), for queries and reports
- [Docker](https://www.docker.com)
- [JavaScript](https://developer.mozilla.org/en-US/docs/Web/JavaScript) (n8n Code nodes)
- [Python](https://www.python.org) (build scripts that generate the workflow files)
- [Node.js](https://nodejs.org) with [Luxon](https://moment.github.io/luxon/) (offline tests)

The whole thing runs on a single homelab box with an 8 GB GTX 1080 and 16 GB of RAM.

## How to Run
**Requirements:** a server running Docker with [n8n](https://docs.n8n.io) and [Ollama](https://ollama.com), and a Discord channel with a webhook. A GPU with about 8 GB of memory is enough for the model; slower is fine too, since nothing waits on it.

1. **Start the database:**
   - Copy [`docker/health-db/`](docker/health-db) to your server, copy `.env.example` to `.env` and set a password, change `/path/to/health-db` to a folder on your server, then run `docker compose up -d`.
   - In [`sql/schema.sql`](sql/schema.sql), change `America/Toronto` in the `bp_daily` view to your time zone. Then create the tables: `docker exec -i health-db psql -U health -d health < sql/schema.sql`.
2. **Pull the model:** `docker exec -it ollama ollama pull qwen3-vl:8b-instruct`.
3. **Give n8n somewhere to keep photos:** add the two volumes in [`docker/n8n/docker-compose.excerpt.yml`](docker/n8n/docker-compose.excerpt.yml) to your n8n service (NAS shares, or plain folders on the server), and restart n8n. Inside the food-log folder, create a `photos` folder.
4. **Write your defaults (optional):** copy [`examples/defaults.txt`](examples/defaults.txt) into the food-log folder and rewrite it for how *you* usually have your coffee, tea, bread and so on. The model uses it to fill in what a photo can't show. You can edit it any time; the next entry picks up the change.
5. **Fill in your own details:** the workflow files in [`workflows/`](workflows) use placeholders. Find and replace:
   - `your-server` with your server's address (Ollama and n8n)
   - `YOUR_WEBHOOK_ID/YOUR_WEBHOOK_TOKEN`, the end of the Discord webhook URL, with your own (in all the "Send to Discord" and "Tell Discord" nodes)
   - `your-nas` paths in **Prepare entry** (food) and **Normalize upload** (BP) with the photo folders as your PC sees them. They only appear in messages and the database, so you can open a photo from your PC.
   - `America/Toronto` with your time zone, in the Code nodes that format dates
   - **Home location (optional):** in **Food - analyse entry → Build Ollama request**, set `HOME_LAT` and `HOME_LON` to your home's coordinates. Food photographed away from home then isn't assumed to be homemade. Left as `null`, the check is off.
6. **Import the workflows into n8n:**
   - Import the three **analyse** and **fix** workflows first, then the upload ones and **Food - manual entry**, then glucose and weight.
   - On every Postgres node, pick an n8n **Postgres** credential for the health database (host: your server, port 5433, database and user `health`).
   - On each **Analyse entry**, **Analyse reading** and **Re-analyse entry** node, pick the matching analyse workflow from the list.
   - **Publish** every workflow. In n8n 2.x, Save only keeps a draft; forms and sub-workflows run the published version.
7. **Bookmark the forms:** each form's production URL (shown on its form node) is what you open on your phone or PC. The fix forms are opened from the links in Discord.
8. **Back up the database (recommended):** [`scripts/health-db-backup.sh`](scripts/health-db-backup.sh) makes a nightly compressed dump, checks it, keeps 14 days and checks in with Uptime Kuma. Fill in its settings and add it to cron.
9. **Moving over from a Google Sheet (optional):** [`workflows/one-time/bp-migrate-from-sheets.json`](workflows/one-time) is the workflow I used once to copy my old blood pressure sheet into the database. It refuses to run if the table already has readings.

**Working on the code:** each workflow's code lives in [`src/`](src) as plain JavaScript, one file per Code node. A Python script in each folder builds the workflow file, and offline tests run the code with a small n8n emulator. Run `npm install` once, then `npm test` for the tests and `npm run build` to rebuild every workflow file.

## Features
**Food log**
- One photo per upload, with an optional note for anything the photo can't show
- The upload form closes as soon as the photo is saved; the estimate arrives in Discord a minute or so later
- Itemised estimates (main food, sides, sauces, drinks, add-ins like cream). The model gives nutrition-label values per 100 g and a unit and count for each item; the amounts and totals are worked out in code, not by the model
- Ounces and pounds always use their real weight, and a cup or spoon that weighs more than any food could is flagged for a look
- Who to believe, in order: your note, what the photo clearly shows, your defaults file, then the model's judgement for portions
- Takes the time from the photo itself, so a lunch uploaded at night is logged at lunchtime
- Uses the photo's GPS position to tell meals at home from meals out, without sending the location anywhere
- Catches the same photo uploaded twice
- Tags each entry meal, snack or drink, and flags low-confidence guesses for a second look
- A fix link in every message: type what it actually was, and the entry is re-estimated
- An "oops" form for food that never got a photo: say what you had, pick the date and the time (24-hour, in half-hour steps), and it's estimated from your description and your defaults

**Blood pressure**
- Several photos in one upload, one reading each, sorted by the time they were taken
- Each reading posted to Discord with its photo, its category and a fix link with the numbers already filled in
- Readings outside sensible ranges, or a display the model says it can't read, are flagged instead of trusted
- Duplicate photos caught by fingerprint and by photo time
- Daily averages worked out by a database view using the same rules as my old spreadsheet: with three or more readings in a day, the first is dropped

**Glucose**
- Upload a mySugr CSV export of any date range; only readings not already saved are added
- Uses only the time and the glucose value; everything else in the export is ignored
- Handles daylight saving time from each row's own time zone

**Weight**
- One number in pounds, timed when you submit, with kilograms shown on the confirmation page

**Built to run unattended**
- Every entry is saved as "pending" before the model is asked, so a crash never loses a photo
- A failed or doubtful reading is saved and flagged, never thrown away
- Nothing waits for a reply from me; a fix link is there if I want it
- Nightly database backup with an Uptime Kuma check-in

## The Journey
This started as "log what I eat with the least possible effort" and grew from there, one decision at a time.

**Finding the laziest possible capture.** I considered an app, a home-made phone app, emailing photos to myself and food-photo apps. Each one added steps I knew I wouldn't keep doing. What I already did without thinking was take photos. So capture became exactly that: take the photo, upload it later to a form, and let the workflow do the rest. I already had a blood pressure workflow working this way, which proved the pattern.

**A database instead of a spreadsheet.** My blood pressure readings lived in a Google Sheet, and that was fine until photos and several kinds of readings came along. I wanted one place for all of it that I could query myself, partly to practise SQL. Postgres in its own container, with n8n's built-in Postgres node, made that easy. The rule from the start: the database stores raw readings, and anything worked out from them (averages, categories, kilograms) is calculated when I ask.

**Teaching the model to listen.** The first food version identified a shepherd's pie with ketchup as something else entirely. Two fixes came out of that. A note now outranks the model, so I can just say what something is. And every Discord message has a fix link, so a wrong guess costs a few seconds instead of a bad record. Later the model got some judgement of its own: a defaults file for how I usually take my coffee, permission to include bacon it can plainly see even if I didn't mention it, and a "home or away" hint from the photo's GPS, so a restaurant meal isn't assumed to be homemade. My Contigo travel mug, front and centre, now means coffee the way I take it.

**An oops button.** One morning I had a piece of toast and forgot to photograph it. Logging it that evening would have stamped it with the evening's time, and with no photo there was no EXIF date to fall back on. I still mean to take a photo every time, so instead of loosening the photo form I added a separate manual form for the misses: what I had, the date, and the time from a 24-hour dropdown. It saves a pending row like a photo would and goes through the same analysis, so the result and its fix link arrive in Discord the usual way, marked "entered manually".

**Upload and go for blood pressure.** My old blood pressure workflow showed each reading on a review page before saving, because one misread number can badly skew an average. Moving it to the database, I went further: the form closes on upload, each reading is posted to Discord with its photo, and the fix link comes with the numbers filled in. The model's prompt, which I'd tuned against my monitor over time, came across word for word. The nightly job that wrote daily averages to the sheet became a database view, and its results matched the old sheet exactly for every day I'd recorded.

**The bug that taught me a rule.** When I asked for photos to be stored smaller, the new version compressed them to WebP *before* the model read them. Ollama can't open WebP, and every reading failed. The fix was simple: JPEG, like before. The lesson stuck: when something is being carried over, it gets checked against the original before anything changes.

**Glucose and weight.** My meter syncs to the mySugr app, which I don't want to use beyond that. Its CSV export holds a lot, but I only need the time and the reading. Exports overlap, so the import skips what's already saved, and the database refuses a second reading at the same moment anyway. Weight got the simplest form of all.

**Not having to check on it.** The database is backed up every night with an integrity check, and Uptime Kuma tells me if a backup doesn't happen. Reports are whatever SQL I want to write in DBeaver.

## Author
Patrick Grace — [patrickmgrace.com](https://www.patrickmgrace.com/) — GitHub: [StandardGrace](https://github.com/StandardGrace)

## Where it's headed
All four logs are running day to day. Next I'll watch how accurate the food and blood pressure readings are in practice, and if misreads are common, try a second, slower pass with the model's thinking turned on. Then comes the part this was all for: putting meals next to glucose readings and seeing what they show.
