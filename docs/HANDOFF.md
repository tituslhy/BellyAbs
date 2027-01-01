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
5. **Clinic rules.** `src/clinic.ts` and `tests/clinic.test.ts` cover the map, bills, visits, weekday counts, meals and drinks, and Doctor Siu Mai’s lines. Five tests and the type check pass.
6. **Trends and Clinic.** Food and Clinic share a switch. `src/ClinicView.tsx` and `src/clinic.css` implement the approved design, including the month dialog, filters, levels, doctor’s lines, bills, ongoing controls and expandable entries. Journal also reports missing feelings. Static React rendering checks cover the map, empty and unreadable states, quiet, offline controls and separation from Food.
7. **Pictures and preview.** The temporary build includes poorly Bao and Doctor Siu Mai in the offline cache. Both preview routes returned 200 and the correct WebP bytes when tested with the server’s request handler in memory. The spare poses aren’t shipped. The built artwork was inspected separately. Browser layout checks remain open.
8. **Browser scenarios.** `tests/smoke.mjs` uses a separate fictional diary for the feeling form, an edit preserving an extra field, Still there, Better, offline view, download and restore, Food totals, filters, an enlarged month, the doctor’s line and a failed feelings read. It builds with fictional settings and skips the local settings file. The form test targets “Medicine, doctor and notes” because the hidden meal form also has a summary.
9. **Version and docs.** The package and lockfile are at v0.1.8. README, product brief and design plan cover physical check-ins and separate medical bills.

## Verification on v0.1.8

- `npm test` passed all 252 tests, including the connector bundle comparison. `npm run check`, `node --check tests/smoke.mjs`, `git diff --check` and the temporary build passed. The build used fictional public settings and `--env /dev/null`.
- A temporary jsdom exercise of the built app with the fake diary passed sign-in, poorly Bao’s image path, preservation of unfamiliar fields on edit, the form, Food totals, Clinic, picking a month, Still there, filtering, meals before a headache, read-only offline controls, Better, download, delete and restore. Dialog methods were simulated. This checks behaviour only.
- No changes to `connector/` or `supabase/`, migrations, deployments or pull requests.

## Still open

1. **Browser checks.** `npm run smoke` stops at `listen EPERM` on loopback before any browser assertions. This sandbox also blocks launching Chrome. Rerun with local server and Chrome access. Inspect Today with poorly Bao, the feeling form, Clinic, its long line, filters and month dialog at 320, 390 and 1280 px. Actual layout, service worker caching and offline reload are unverified here.
2. **Push.** The original checkout cannot stage files because the sandbox denies `.git/index.lock`. Shell Git cannot resolve GitHub, and automatic approval review denied creating the Git tree via the GitHub connection. The workspace edits are intact. The local and remote branch were both at `ff0fecf` at the last check. Small commits were made by name on the same branch in a temporary copy for the incremental `bellyabs-v0.1.8.bundle`. No push succeeded. Compare the branch and working files before importing the commits, and avoid committing the same edits twice.

## For the connector later, not now

`find_feelings` would return a bill as raw `cents`. Meals return dollars as `paid_sgd`.
