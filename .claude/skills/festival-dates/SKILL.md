---
name: festival-dates
description: Use when Titus asks to update, recalculate or add the festival dates for a year, or when a festival picture didn't show on its day. Takes the moving dates from Singapore's Ministry of Manpower and Ministry of Education.
---

# Festival dates

On a festival, Home shows one picture of everyone from 5 am to 10 pm, Singapore time. Read [AGENTS.md](../../../AGENTS.md) and [the brief](../../../docs/PRODUCT.md) first.

- `src/festivals.json` is the list of festivals. One with `days` keeps the same date every year.
- Chinese New Year covers its eve and both days. The script adds the eve from the first official day.
- `src/festival-dates.json` holds the dates of the ones that move, by year. Never type a date into it from memory or work one out.

**When to run it:** each August, for the next year. By then the Ministry of Manpower (around June) and the Ministry of Education (around July) have published. A year that hasn't been added shows only the fixed festivals, and the usual steamer on the others.

## Steps

1. Find the Ministry of Education's release "School terms and holidays for <year>" on moe.gov.sg. Children's Day is a school holiday, so only that list has it.
2. Run:

   ```bash
   node scripts/festival-dates.mjs <year> <address of that release>
   ```

   If it says a year isn't published, tell Titus that and stop. Without the release, leave the address out: it writes the public holidays and says Children's Day is missing.
3. Compare what it wrote with the two official pages. If a page has changed its layout and the script finds nothing, read the page, fix the script and its test.
4. Run `npm test`, then raise the version and open a pull request, as AGENTS.md says. Tell Titus the dates, and any that land on the same day.

## Adding a festival

Put its picture at `public/<id>.png` (see the working-with-codex skill; keep a copy in `docs/design/art/`), and add it to `src/festivals.json` with an `alt` and four `places`: `[left, top, width, height, face]` in percent of the picture, for Bao, Dr. Siew Mai, Har Kow and the Coach in that order. If it moves, add its name to `moving` in `scripts/festival-dates.mjs`.
