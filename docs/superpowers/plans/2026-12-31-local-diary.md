# BellyAbs local diary implementation plan

> For agentic workers, use superpowers:subagent-driven-development or superpowers:executing-plans to implement the tasks below.

**Goal** — Save breakfast in a few taps, correct it, come back after a reload and see trustworthy day and week totals. This is the first usable milestone of [the product brief](../../PRODUCT.md).

**Architecture** — Build a client-side React and TypeScript app with a small static build and a local preview. Store diary records in IndexedDB. Use one calculation module for the dashboard, weekly view and Bao. Ship the mascot, fonts and icons locally.

## Global constraints

Keep the diary on the device. Leave environment files unopened. Use fictional test data in isolated browser profiles. A fresh installation starts empty. Store cents independently from the portion. Mark estimates and gaps. Make Bao optional and honour birthday mode.

## Review focus

- Half a drink counts half the caffeine and all the money paid.
- Unknown amounts stay distinct from a gift costing S$0.
- Editing the time across midnight moves the record between local dates.
- Favourites save a reusable recipe. Editing a later meal preserves past entries.
- Saving and reopening offline preserves the diary. A failed save keeps the draft.

## Tasks

### 1. Diary calculations and storage

- [x] Write failing tests in `tests/diary.test.ts` for partial portions, cents, unknown amounts, copying entries and day boundaries. Check with `npm test`.
- [x] Define `Entry`, `summarise(entries: Entry[])` and local date handling in `src/diary.ts`. Carry both known sums and counts of missing values. Store original serving amounts separately from the portion consumed.
- [x] Add a small IndexedDB store for entries, favourites and preferences. Test updated, removed and copied records before wiring the views.

### 2. Daily use

- [x] Check an empty Today screen, add a drink, edit its portion, save a favourite, repeat it, delete an entry and reload using an isolated browser. Capture these steps in `tests/smoke.mjs`.
- [x] Build the mobile navigation in `src/App.tsx`. Follow the [Bao concept](../../design/home/companion.png) with Journal in place of Chat. Include an editable entry sheet, date navigation, reusable favourites and clear save errors.
- [x] Connect weekly Trends, Journal, You and Bao's quick questions to the same diary. Check partial days, an empty week and a birthday using the browser tests.

### 3. Install and review

- [x] Scope the static server to generated public assets. Add the manifest and offline cache, then check a cold offline reload.
- [x] Run tests and a production build. Review keyboard use, phone and desktop layouts, offline durability, and all user-visible totals. Document the local preview and limitations in the README.

## Follow-up

Add verified local nutrition references and optional remote estimation for text, voice and photos in a later milestone. Keep the manual path usable when offline. Review recovery and backup before relying on this diary long term.
