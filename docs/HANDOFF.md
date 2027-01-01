# Handoff: BellyAbs v0.1.8, food and feelings in the app

Read `AGENTS.md`, `docs/PRODUCT.md` and [the plan](superpowers/specs/2027-01-01-food-and-feelings-design.md) first. The approved clinic design is [docs/design/body/index.html](design/body/index.html).

## Rules

- Work only on the branch `claude/project-thread-oyk03e`. Don't open or merge a pull request. No force-push.
- The app only: change nothing in `connector/` or `supabase/`. No deploys and no migrations. If `npm run build:connector` changes its output, undo what caused it.
- Never read `.env` files or secrets. Don't write to `dist/` or use port 4173. Build with `npm run build -- --out <temporary folder>`.
- The repository is public: made-up ailments, people and amounts only, in code, tests, commits and screenshots.
- Medical spending never goes into food spending, Food trends or Bao's lines. Bao comforts and never teases. Doctor Siu Mai never diagnoses or advises on medicine.
- `diary.feelings` is left out when it couldn't be read, and `[]` means none. Never treat the two alike.
- Write tests with each part. Commit and push in small steps, staging files by name, and keep this file up to date. If your sandbox blocks a commit or a push, leave the changes in the folder and say so here.

## Done

1. **Data.** `src/cloud.ts`, `store.ts`, `backup.ts` and `diary.ts` read, save, delete, download and restore feelings, and read `doctor_lines` as `diary.doctorLines`. Tested.
2. **Today and Journal.** Rules in `src/feelings.ts`, rows in `src/FeelingList.tsx` (`Ongoing`, `DayList`, `TypeMark`), form in `src/FeelingForm.tsx`, styles in `src/feelings.css`. Tested, and looked at in Chrome at 320, 390 and 1280 px.
3. **Medical bill.** `Feeling.cents` is optional, and missing or null means unknown, never 0. It is in the form, the rows and the backup.
4. **Pictures.** All approved and committed. The four extra poses are for later: don't ship or use them.

## Half done: Bao

`src/bao.ts`, `src/Views.tsx` (`baoMessage`), `src/App.tsx`, `scripts/build.mjs` and `tests/bao.test.ts` are written, and their tests and the type check pass. He asks once a day, and `bao-unwell` replaces his usual picture while something is going on, except on a birthday. The preview server gave a 404 for `/bao-unwell.webp`, so it was added to the list in `scripts/serve.mjs`. That fix hasn't been run, and nobody has seen the picture on Today yet. Look at it at 320, 390 and 1280 px.

## Left for v0.1.8

1. **Clinic**, in Trends behind a Food | Clinic switch, following the design with these corrections:
   - Keep the app's real navigation and header. Make the Show all button wide enough.
   - Colour every day of a bout up to `last_day` on the year map, not just the first. Clip bouts to the year shown, and test one that crosses New Year.
   - Put the glow on her real orange dot: centre about 50% across and 25% down `doctor-siu-mai`, about 16% wide. Redder from mild to awful.
   - Never rely on colour alone. Reuse `TypeMark`, and `Ongoing` for Still there and Better.
   - Mention a weekday only from 10 bouts of a type, when at least half began on it. Leave out check-ups. Counts, never conclusions.
   - “What came before” for head, tummy and skin: meals and drinks from the 24 hours before, or that day and the day before when there is no start time. “Suspects, not proof”.
   - If feelings couldn't be read, say so. She must not say that nobody is complaining.
   - One quiet line for the year's medical bills and how many entries have one. Hide it when there are none. A bill counts on the doctor's date if there is one, otherwise on the day the bout began.
   - Add `doctor-siu-mai` to the lists in `scripts/build.mjs` and `scripts/serve.mjs`.
2. **Her lines.** Her defaults are in the plan. The line in `diary.doctorLines` for the day comes first. Keep Bao quiet quietens her too.
3. **Docs and version.** Update `README.md`, the boundaries in `docs/PRODUCT.md` (check-ins on the body are in now, and a cost can be a medical bill, apart from food) and the plan (doctor's fees no longer stay out). Then `npm version --no-git-tag-version 0.1.8`.
4. **Browser test.** `tests/smoke.mjs` hasn't been run since these changes. Add a separate made-up person for feelings, because an ongoing one on `sam` would change his Bao checks. Cover the form, Still there, Better, a restore with feelings, view-only offline, and that an edit keeps fields it doesn't know.

## Check at the end

`npm test`, `npm run check`, a build to a temporary folder, and `npm run smoke` at 320, 390 and 1280 px. Report what you checked and any gaps here.

## For the connector later, not now

`find_feelings` would return a bill as raw `cents`. Meals return dollars as `paid_sgd`.
