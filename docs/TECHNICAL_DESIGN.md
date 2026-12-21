# Technical Design

This document covers how the tracker is put together, what each workflow does and writes, the patterns that keep it running without supervision, and the decisions (and bugs) that shaped it. For the overview, setup steps and the story behind the project, see the [README](../README.md).

## Architecture

```mermaid
flowchart LR
  subgraph Phone["Phone or PC"]
    F1[Food photo form]
    F5[Food manual form]
    F2[BP photo form]
    F3[Glucose CSV form]
    F4[Weight form]
  end
  subgraph n8n["n8n (homelab)"]
    FU[Food - photo to log]
    FA[Food - analyse entry]
    FF[Food - fix entry]
    FM[Food - manual entry]
    BU[BP - photo to Readings]
    BA[BP - analyse reading]
    BF[BP - fix reading]
    G[Glucose - import mySugr CSV]
    W[Weight - log entry]
  end
  P[(Photo folders<br/>NAS share)]
  DB[(Postgres<br/>health-db)]
  O[Ollama<br/>qwen3-vl:8b-instruct]
  DC[Discord]
  DV[DBeaver<br/>queries and reports]

  F1 --> FU --> FA
  F5 --> FM --> FA
  F2 --> BU --> BA
  F3 --> G
  F4 --> W
  FU & BU --> P
  FA & BA -.-> O
  FU & FA & FF & FM & BU & BA & BF & G & W --> DB
  FA & FM & BA & BF & G --> DC
  DC -- fix link --> FF & BF
  FF --> FA
  DB --> DV
```

Food and blood pressure each use three workflows:

- an **upload** workflow behind the form: it saves the photo and a *pending* row, hands the row's ID to the analyse workflow, and finishes, so the form closes straight away
- an **analyse** workflow: it reads the photo with the vision model, saves the result over the pending row, and posts it to Discord
- a **fix** workflow behind the link in each Discord message

Food also has a **manual entry** form for the times a photo never got taken. It writes a pending row the same way the upload workflow does and hands it to the same analyse workflow.

Glucose and weight have no photos and no model, so each is a single workflow.

The database lives in its own Postgres container, separate from n8n's own database, and holds only raw readings. Daily blood pressure averages and categories are worked out by a view and a SQL function when they're asked for.

## The workflows

### Food - photo to log (`workflows/food-photo-to-log.json`)

1. **Food photo form:** one photo, plus an optional note.
2. **Prepare entry:**
   - reads the photo's EXIF "date taken" (with its time-zone offset, if the camera wrote one). With no date, the upload time is used and the entry says so.
   - reads the GPS position, if the photo has one
   - fingerprints the file (cyrb53, a fast 53-bit hash) for duplicate checks
   - names the saved file after the time it was taken, like `2026-12-08_123000_ab12.jpg`
3. **Find duplicate:** an earlier entry with the same fingerprint, or with the same photo time to the second. A duplicate gets a Discord message and goes no further.
4. **Resize photo:** at most 1600 px on the long side, JPEG quality 85. **Save photo** writes it to the food-log `photos` folder.
5. **Insert pending row:** time, time source, photo path, fingerprint, location and note, with status `pending`.
6. **Analyse entry:** starts the analyse workflow without waiting for it.

### Food - analyse entry (`workflows/food-analyse-entry.json`)

1. **Load entry** and **Read photo.** A photo that can't be read back isn't fatal; the estimate is made from the note and defaults alone, and flagged. An entry that never had a photo (a manual entry, with no `photo_path`) isn't flagged: the model is told there is no photo and to work from the note and defaults.
2. **Read defaults:** `food-log/defaults.txt`, if it exists.
3. **Build Ollama request.** The prompt sets the order of trust:
   1. the note, which decides *what* the food is and, when it gives a number or amount ("2 sandwiches", "a large bowl"), *how much*
   2. what the photo clearly shows (an extra item, restaurant packaging)
   3. the defaults, for what a photo can't show. When the note or photo names an item that has a default ("iced tea" and an ICED TEA default), the default's details apply unless the note says otherwise
   4. the model's judgement, for amounts the note doesn't give

   If a home location is set, a **WHERE** line says whether the photo was taken at home or how far away. Away from home, home-made defaults (bagels, breakfast sandwich) don't apply, but drinks in my own mug still do. The model must answer in a fixed JSON shape: a name, a type (meal, snack or drink), whether it saw food at all, its confidence, and a list of items. Each item is described like a nutrition label, and the code does the arithmetic (decision 19):
   - **unit:** one whole standard measure or piece, singular ("cup", "tbsp", "oz", "slice", "egg"). Half a cup is unit "cup" with count 0.5, never a fraction in the unit. "Slice" is only for thinly sliced things (bread, cheese, deli meat); steak, chicken, fish and other meat are measured in oz.
   - **count:** how many of that unit in the whole entry, with repeats multiplied out (2 sandwiches with 2 slices of bread each is 4 slices)
   - **grams_per_unit:** the weight of one whole unit, as eaten
   - **nine nutrients per 100 g,** as eaten

   The prompt also says to break built dishes into their parts (a sandwich is 2 slices of bread unless the note or photo says otherwise) and to include the cooking oil or butter you'd expect. The model is told not to answer zero just because it's unsure, but that zero is right for things that really have none, like water, tea or sugar-free drinks.
4. **Ask Ollama:** temperature 0, an 8192-token context (`CONTEXT_TOKENS`, decision 22), and a 5-minute timeout.
5. **Parse & check:**
   - works out each item's weight (weight of one unit × count) and its nutrients (per-100 g value × weight ÷ 100). Weight units (g, kg, oz, lb) use their real weight, whatever the model said (decision 20). The saved items hold the full amounts and a portion like "0.5 cups", so reports don't need to know about units.
   - adds up each nutrient across the items and rounds it
   - marks the entry `failed` if there was no usable answer, `check` if something looks off, otherwise `ok`. An answer cut off because the model ran out of room says so, and points to `CONTEXT_TOKENS`.
   - "Something looks off" means: low confidence, no items, an item with no carb estimate, an item with no count (counted as 1) or no weight, a volume unit heavier than any food could be (decision 21), more than 300 g of carbs or 3000 kcal, no entry type, or "no food seen" when there's no note to say what it was
   - builds the Discord message: name, type, carbs (and net carbs), the other nutrients, the item list, any reason to check, and the fix link
6. **Save results** over the pending row, and **Send to Discord**. An entry re-analysed after a fix is labelled "Updated entry", and the heading says "(entered manually)" for manual entries, the way it says "(upload time; the photo had no date)" for photos without a date.

If the model gives no usable answer, the ❌ message ends with "The photo and time are saved." Manual entries get the same line even though they have no photo. That's deliberate: the line is there to say the failure was in the model, not in saving the entry, and a generic wording does that job.

### Food - fix entry (`workflows/food-fix-entry.json`)

The fix link opens a form with the entry number filled in. Typing what it actually was saves that as the note and re-runs the analyse workflow, so the new estimate arrives in Discord like the first one did.

### Food - manual entry (`workflows/food-manual-entry.json`)

The "oops" form, for food that never got a photo. Its URL ends in `/form/food-manual`.

1. **Manual entry form:** what you had, the date and the time, all required. n8n forms have a date picker but no time picker, so the time is a 24-hour dropdown in half-hour steps (`00:00` to `23:30`). The date field can't default to today, so it's picked every time.
2. **Prepare manual entry:** turns the date and time into a local timestamp (`America/Toronto` in its settings block), with summer and winter time handled. A time more than 10 minutes in the future is refused, the same allowance the photo workflow gives a camera clock.
3. **Valid?** A problem (no description, an unreadable date or time, a future time) means nothing is saved, and Discord gets "Manual entry not saved" with the reason, so it can't fail silently.
4. **Insert pending row:** time, `time_source = manual` and the description as the note, with status `pending`. No photo, fingerprint or location.
5. **Analyse entry:** starts the analyse workflow without waiting for it, exactly as the upload workflow does.

There's no duplicate check: with no photo there's nothing reliable to match on, so submitting the same thing twice makes two entries. The fix link works the same as for a photo entry.

**Upgrading an existing database:** the `time_source` check has to allow `manual`. In a transaction, drop `food_log_time_source_check` and add it back as `CHECK (time_source IN ('photo', 'upload', 'manual'))`. `sql/schema.sql` already has it for new setups.

### BP - photo to Readings (`workflows/bp-photo-to-readings.json`)

1. **BP photo form:** one or more photos, one reading each.
2. **Normalize upload:** splits the upload into one item per photo, reads each photo's EXIF time (falling back to the upload time, noted on the reading), fingerprints it, and sorts the photos oldest first.
3. **Load existing readings** and **Sort uploads** mark duplicates: the same file as an earlier reading, the same photo time to the second, or the same photo twice in one upload. Readings timed by upload are only matched by fingerprint, since two different readings can share an upload time.
4. **Compress photo:** JPEG quality 90, at most 1600 px. It has to be JPEG: this saved copy is what the model reads (see the bug table).
5. **Insert pending reading,** then **Analyse reading,** once per photo, without waiting.

### BP - analyse reading (`workflows/bp-analyse-reading.json`)

1. **Load reading,** **Read photo,** **Encode image.**
2. **Build Ollama request:** the prompt I tuned against my monitor, unchanged from the original workflow. It asks for the top, middle and bottom numbers on the display and whether they're readable.
3. **Parse reading:**
   - `ok` if all three numbers are in range: systolic 60–279, diastolic 40–200, pulse 40–180
   - `check` if any number is missing or out of range, or the model says the display is hard to read
   - `failed` if the photo couldn't be loaded or there was no usable answer
   - adds the category (WHO/ISH bands, the same as `bp_category()` in the database) and a fix link with the numbers already filled in
4. **Save results,** then post to Discord with the photo attached (or without it, if it couldn't be read back).

### BP - fix reading (`workflows/bp-fix-reading.json`)

The fix form shows the reading number and the model's three numbers, ready to correct. **Apply fix** saves the corrected numbers as `ok` (or `check` if they still don't make sense) and replaces the model's notes with "Corrected by hand (model read …)". Notes about the reading's *time*, like "used upload time", are kept, because a fix doesn't change when the reading was taken.

### Glucose - import mySugr CSV (`workflows/glucose-import-mysugr.json`)

1. **Read CSV:** a small built-in CSV reader (quoted fields with commas in them are common in the export).
   - keeps only rows with a blood sugar value, using the Date, Time, Blood Sugar Measurement (mmol/L) and Timezone columns
   - reads mySugr's "7:43:54 p.m." times and its "GMT-04:00" zones, so summer and winter readings get the right UTC time
   - refuses a file that isn't a mySugr export
2. **Find new readings:** compares against every saved timestamp.
3. **Save new readings,** with *skip on conflict* as a second guard against duplicates.
4. **Build summary:** readings in the file, how many were new, the date range, and any rows it couldn't read. Posted to Discord.

### Weight - log entry (`workflows/weight-log-entry.json`)

One number in pounds. **Check weight** accepts a comma or a point as the decimal and refuses anything outside 50–600 lb (a typo like "2124" or "21"). The confirmation page shows the weight in pounds and kilograms and the time it was recorded.

### BP - one-time migration from Sheets (`workflows/one-time/bp-migrate-from-sheets.json`)

Copies my old Google Sheet of readings into `bp_readings`. It first counts the rows in the table and stops if there are any, so it can't import everything twice. It needs a Google service account credential, and the sheet's URL in place of `YOUR_SHEET_ID`.

## What gets written

| Table / view | What | Written by |
|---|---|---|
| `food_log` | One row per entry: time and where it came from (`photo`, `upload` or `manual`), photo path and fingerprint, GPS position, note, the model's items and totals, status and reason, model name | Food upload and manual entry (pending row), analyse (results), fix (note) |
| `bp_readings` | One row per photo: time and source, systolic, diastolic, pulse, status, notes, photo path and fingerprint, original file name, model name | BP upload, analyse, fix; one-time migration |
| `glucose_readings` | Time and mmol/L; the time is unique | Glucose import |
| `weight_readings` | Time and pounds | Weight form |
| `bp_category(sys, dia)` | WHO/ISH category; the higher of the two bands wins | (function) |
| `bp_daily` (view) | Per day: average systolic, diastolic and pulse, category, readings used, a flag and a note | (calculated on demand) |

`bp_daily` follows the rules of my old spreadsheet. With three or more readings in a day, the first is dropped and the rest are averaged. With fewer, all are averaged and the day is flagged. Only `ok` readings count, and a day where a `check` reading was left out is flagged too. Days are split in local time (`America/Toronto` in the schema; change it to yours).

Statuses are the same in both photo tables:

| Status | Meaning |
|---|---|
| `pending` | Saved, waiting for the model |
| `ok` | Read and passed every check |
| `check` | Saved, but something needs a look (the reason is stored) |
| `failed` | No usable answer; the photo is kept so it can be fixed |

## Patterns for running unattended

- **Upload and go.** The form workflow does only fast, local work: save the photo, save a pending row, start the analysis. The slow model call happens in another workflow, so the form never waits on it.
- **Pending row first.** The row exists before the model is asked. If the model, Discord or n8n fails partway through, the photo and the entry are still there.
- **Make ignoring harmless.** Nothing waits for my reply. A result I never look at stays as it is, flagged if it needs it, and the fix link in Discord is there if I want it.
- **Flag, don't discard.** A doubtful reading is saved with status `check` and the reason, never dropped. Daily averages leave out `check` readings and say so.
- **Times from the photo.** EXIF time first, upload time as a labelled fallback, and the source is stored on every row. Uploading a day's photos in the evening logs them at the right times. With no photo at all, the manual form's time is stored with the source `manual`.
- **Two layers against duplicates.** Fingerprint and photo time for photos; a unique timestamp plus "skip what's already there" for glucose.
- **The model chooses, code counts.** The model lists items, their units and their per-100 g nutrients; every multiplication, total, rounding and range check happens in code, where it can be tested. Anything that never changes, like the weight of an ounce, is never asked of the model.
- **Settings at the top.** Every Code node that has something to change (addresses, folders, time zone, home location) has a marked settings block at the top.

## Decision log

1. **Photo-only capture.** Every alternative (apps, a home-made phone app, emailing myself, typing notes) added steps I knew I'd stop doing. Photos are what I already take. A note is optional, for what a photo can't show.
2. **A database, not a spreadsheet.** Photos and four kinds of readings outgrew a Google Sheet. A database can be queried directly, which I also wanted for SQL practice. A CSV export from DBeaver is still there if I need one.
3. **Postgres, in its own container.** n8n has a built-in Postgres node, so no extra software was needed. Keeping it separate from n8n's own database means either can be upgraded, restored or moved without touching the other.
4. **Raw data in, derived data on query.** Averages, categories and kilograms are calculated by views and functions, so a corrected reading fixes every average that uses it, and a rule change needs no data migration. This replaced my old nightly job that wrote averages into the sheet.
5. **Upload and go, with results in Discord.** The form closes on upload, and results arrive in a channel I already watch. For blood pressure this replaced a review page. Instead of checking each reading before it's saved, I can check any of them afterwards, with the photo in front of me.
6. **A fix link in every message.** A wrong guess costs a few seconds to correct. The BP link comes with the model's numbers filled in, so a fix is usually one changed number.
7. **Three workflows per photo log.** Upload, analyse and fix, the same split as in my recipe system. The analyse workflow is shared, so a fixed entry is re-estimated exactly the way a new one is.
8. **My note outranks the model.** When I say what something is, the model's own identification doesn't matter. It still adds what it can plainly see, like bacon I didn't mention.
9. **A defaults file outside the workflow.** How I take my coffee changes more often than the workflow should. A plain text file in the photo folder can be edited from my PC, and the next entry picks it up. The prompt spells out that a note naming an item ("iced tea") means that item's default applies: an 8B model didn't make that link reliably on its own.
10. **Home or away from GPS, worked out locally.** Distance from home is calculated in the workflow, and only "at home" or "about 12 km away" goes into the prompt. Coordinates never leave the server. Away from home, home-made defaults don't apply.
11. **One photo, one entry.** Food is one photo per upload, so an entry always maps to one photo. Blood pressure takes several at once, since a session is usually three readings.
12. **JPEG to the model.** Ollama can't open WebP. The saved photo is what the model reads, so it's always JPEG.
13. **The BP prompt carried over unchanged.** It was tuned against my monitor over time. When behaviour is being replicated, it's copied and checked against the original, not rewritten.
14. **Glucose: unique timestamps and skip what exists.** mySugr exports overlap, so importing any range must be safe. The import skips saved readings, and the database refuses a second reading at the same moment anyway. Only the time and the value are used.
15. **Weight in pounds.** It's what my scale shows. Kilograms are shown on the confirmation page and can be calculated in any query.
16. **Local AI only.** Photos of my meals and my health readings stay at home, there's no cost per photo, and the GPU was already there. One vision model (`qwen3-vl:8b-instruct`) handles both food and the BP display.
17. **Built from source files.** Each workflow is generated by a Python script from one JavaScript file per Code node, the same as my recipe system. That keeps the code readable, diffable and testable outside n8n.
18. **A separate form for missed photos.** I still mean to photograph everything, so the photo form stays photo-only, and the misses go through their own manual form. It reuses the analyse workflow, so a manual entry is estimated, flagged, posted and fixed exactly like a photo entry with a note and no picture.
19. **The model answers like a nutrition label; code does the arithmetic.** The model gives per-100 g values, the weight of one unit and a count, and the workflow multiplies them out. Asked for the nutrition of an amount directly, the 8B model was unreliable at the maths: asked for "one unit" of a half cup, it gave the values for the half cup, so the half got applied twice.
20. **Weight units use their real weight.** An ounce is 28.35 g whatever the food, so for g, kg, oz and lb the code uses the real figure and ignores the model's. The prompt already said "one oz is 28", and the model still gave the weight of all 8 oz of a roast beef as the weight of one, which made the beef 1,816 g and the meal 3,097 kcal. A rule the code can enforce is better enforced than asked for.
21. **An impossible-weight check for volume units.** For cups, spoons, ml and fl oz the weight really does depend on the food, so the model still estimates it. But no food is much denser than honey (about 1.4 g/ml), so anything over 1.5 g per ml (375 g per cup) is flagged for a look instead of trusted. A flat limit on an item's weight wouldn't work: 2 cups of rice counted twice is still under 1 kg, while a large drink can rightly be over it.
22. **A bigger context for the model.** Ollama's default context is 4,096 tokens, and a photo alone takes about 2,500, so a meal's answer got cut off partway through its JSON. The request sets 8,192.

## Bugs found along the way

| What happened | Cause | Fix |
|---|---|---|
| Every BP reading failed with "Failed to load image" | A new version compressed photos to WebP *before* the model read them; Ollama can't open WebP | Compress to JPEG instead (decision 12) |
| The same shepherd's pie logged twice | No duplicate check in the first version | Fingerprint and photo-time checks before anything is saved |
| A drink I'd described was flagged "no food seen" | The model's "is this food?" answer was trusted even with a note | The flag only applies when there's no note |
| Changes to a workflow didn't take effect | n8n 2.x keeps saved changes as a draft; forms run the published version | Publish after every change |
| GPS positions weren't being saved | The updated workflow was saved but not published | Same as above |
| Discord rejected the message body as invalid JSON | A leading `=` pasted into a field already in expression mode | Expression-mode fields take `{{ }}` without the `=` |
| "column photo_hash does not exist" on upload | The new version's columns weren't added to the existing table | `ALTER TABLE`; `sql/schema.sql` now has every column |
| A BP fix kept only part of the reading's time note | The notes were split on ";" and only one piece was kept | Keep every note about the time, whole |
| A note of "Iced tea" got 16 g of carbs, though the defaults said no sugar | The prompt never said to match the note to a default, and its "don't answer zero" rule pushed toward a sweetened guess | Tell the model to apply a default when the note names its item, and that true zeros are fine |
| Portions like "Soaked in a 10 oz glass jar" | The prompt asked for a portion without saying what one looks like | Portions must be a short amount, with no description (later replaced by units and counts, decision 19) |
| Half a cup counted as a quarter | Asked for the values of "one unit", the model gave them for the half cup it saw, and the count of 0.5 was applied on top | The model gives per-100 g values and the weight of one whole unit; the code multiplies (decision 19) |
| Answers for bigger meals cut off and saved as "not valid JSON" | Ollama's default 4,096-token context; the photo alone uses about 2,500 | An 8,192-token context, and a "cut off" message that names the setting (decision 22) |
| 8 oz of roast beef logged as 1,816 g and 2,996 kcal | The model gave the weight of all 8 oz as the weight of one oz, despite the prompt saying an oz is 28 g | Weight units use their real weight in code (decision 20), and volume units get an impossible-weight check (decision 21) |
| A note of "8 oz roast beef" with potatoes and vegetables gave 8 oz of each side too | Not yet known | **Open.** Correcting the amounts through the fix link works around it |

## Repository layout

```
workflows/            Ready-to-import n8n workflow files
  one-time/           The Google Sheets migration, used once
src/<workflow>/       One .js file per Code node, gen.py to build the workflow, test.js offline tests
src/lib/n8n.py        Shared helpers for the build scripts, and the Discord/Sheet placeholders
src/test-harness/     A tiny emulator for n8n Code nodes, and sample files for the tests
sql/schema.sql        Tables, the bp_category() function and the bp_daily view
docker/               The health-db container, and the photo volumes to add to n8n
scripts/              Nightly database backup
examples/defaults.txt An example defaults file for the food log
docs/                 This document
```

### Building and testing

```bash
npm install           # once: installs Luxon for the tests
npm test              # runs every workflow's tests
npm run build         # regenerates every file in workflows/

cd src/food-analyse-entry
python3 gen.py        # rebuilds one workflow
node test.js          # tests one workflow
```

The tests run the real Code-node files against sample inputs: made-up photos (one carries the GPS position of Parliament Hill in Ottawa), a sample mySugr export, and model answers including broken ones. They cover the decision logic: EXIF and GPS reading, duplicate detection, the order of trust and the home/away line, unit weights, totals and flags (including impossible weights and cut-off answers), entries with no photo, manual-entry times and the future-time check, BP ranges and fix links, time zones in the glucose import, and weight checks. Talking to Postgres, Ollama and Discord is tested by running the workflows in n8n.
