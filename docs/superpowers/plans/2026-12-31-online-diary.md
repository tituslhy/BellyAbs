# Online diary implementation plan

> For agentic workers, use superpowers:subagent-driven-development or superpowers:executing-plans to implement the tasks below.

**Status** — In progress. Titus confirmed Supabase on 31 December 2026.

**Goal** — Sign in and see the same diary on any device, with existing meals moved across and a way to restore from a backup.

**Architecture** — Supabase holds the diary and enforces who can see it. `src/store.ts` stays the app's only way in, backed by a small cloud module and a view-only copy on the device. The connector, Bao's lines, hosting and reminders are later milestones.

**Tech stack** — Existing React, TypeScript, `idb` and Node test runner. Add `@supabase/supabase-js`, and `@electric-sql/pglite` for testing the database rules without an online project.

**Spec** — [Keeping the diary through the Claude app](../../design/claude-and-bao.md) and [the product brief](../../PRODUCT.md).

## Global constraints

- The repository is public. Commit no keys, project addresses, emails or real meals. Fixtures are fictional.
- The build reads `BELLYABS_SUPABASE_URL` and `BELLYABS_SUPABASE_PUBLISHABLE_KEY` from the environment. Only the publishable key ever reaches the app. Agents leave `.env` unopened.
- Never write to or delete the existing `bellyabs` browser database.
- Unknown values stay `null`. Cents stay separate from portion.
- Keep the current look. Check every new screen at 390 px wide.
- Run `npm test` and `npm run check` before each commit. Work on a feature branch.

## Review focus

- Weak signal: a request that hangs falls back to the device copy after 8 seconds.
- Returning to the app while a meal is half typed keeps the draft, even if the refresh fails.
- A save whose reply is lost can be repeated without creating a second meal.
- More than 1,000 meals: every one is read, so totals stay right.
- An expired login while offline still shows the device copy. Once online, it asks for sign-in.

## Files

| File | Responsibility |
| --- | --- |
| `supabase/migrations/<timestamp>_create_diary.sql` | Tables, rules, `save_meal` |
| `src/cloud.ts` | All calls to Supabase, including login |
| `src/device-copy.ts` | The view-only copy, in a new `bellyabs-copy` database |
| `src/browser-diary.ts` | Read-only access to the original `bellyabs` database |
| `src/store.ts` | What the app calls; chooses online or device copy |
| `src/move-in.ts` | One-time move |
| `src/backup.ts` | Checks a backup file |
| `src/SignIn.tsx` | Sign-in screen |

## Tasks

Do these in order. The app is not usable between tasks 3 and 4.

### 1. Tables and rules — Claude

**Files:** the migration, `tests/rules.test.mjs`, `package.json`

**Produces:** `public.entries`, `public.favourites` (`user_id`, `id text`, `details jsonb`), `public.preferences` (`user_id`, `details jsonb`), and `public.save_meal(meal jsonb, favourite_id text default null)`.

- [ ] Write failing tests that load the migration into PGlite with a stand-in `auth` schema, `auth.uid()` and the `anon` and `authenticated` roles. Assert:
  - A can add, read, change and delete their own entry, favourite and preferences.
  - B reads zero of A's rows. B's update and delete change zero rows. B inserting with A's `user_id` is refused.
  - `anon` is refused on all three tables and on `save_meal`.
  - `save_meal` twice with the same ID leaves one row holding the second version.
  - `save_meal` with an invalid favourite saves neither row.
  - Refused: details over 8,192 bytes, a missing or badly formed `date`, and `details.id` that differs from `id`.
- [ ] Run `npm test`. Expect failures because the migration is missing.
- [ ] Write the migration. Follow Dad Band's pattern: `user_id` defaults to `auth.uid()` and cascades from `auth.users`, row level security is on, everything is revoked, then only what is needed is granted to `authenticated`. Differences from Dad Band:
  - Primary key is `(user_id, id)` with `id text`, 1 to 200 characters.
  - Entries and favourites also need update rules.
  - `entries.day` is `text generated always as (details->>'date') stored`, indexed with `user_id`.
  - `save_meal` is `security invoker` with an empty `search_path`, and writes the entry and optional favourite together.
  - Leave out the `rls_auto_enable` line. That function may not exist in a new project.
- [ ] Run `npm test`. Expect a pass, then commit.

### 2. Cloud calls and login — Claude

**Files:** `src/cloud.ts`, `scripts/build.mjs`, `tests/cloud.test.ts`

**Produces:**

```ts
export class OfflineError extends Error {}
export class SignInNeeded extends Error {}
export type SignInResult = 'ok' | 'wrong' | 'offline' | 'wait' | 'error'
export type Cloud = {
  signIn(email: string, password: string): Promise<SignInResult>
  signOut(): Promise<void>
  owner(): Promise<string> // user ID; throws SignInNeeded or OfflineError
  savedOwner(): string | undefined // who is signed in on this device, without asking the server
  read(): Promise<Diary>
  saveMeal(entry: Entry, favouriteId?: string): Promise<void>
  removeEntry(id: string): Promise<void>
  removeFavourite(id: string): Promise<void>
  savePreferences(prefs: Preferences): Promise<void>
  addMissing(diary: Diary, owner: string): Promise<Added> // refused unless owner is still signed in
}
export type Added = { entries: number; favourites: number; skipped: string[] } // skipped: names
export function createCloud(client: SupabaseClient, storage: Pick<Storage, 'getItem' | 'removeItem'>, timeoutMs = 8000): Cloud
```

- [ ] Write failing tests with a fake client:
  - 1,001 entries across pages of 500 are all returned.
  - A failure on the second page rejects the whole read.
  - A network error or an 8-second timeout becomes `OfflineError`. No session, without a network error, becomes `SignInNeeded`.
  - `addMissing` leaves existing rows and preferences unchanged, and returns the number actually added.
  - `addMissing` with one refused meal among 100 adds the other 99 and names the skipped one. A network error still rejects.
  - `addMissing` adds preferences only when none exist online, and never uploads blank ones.
  - Wrong password returns `'wrong'`.
- [ ] Implement it. Page by ID, as Dad Band's `js/account.js` does. `addMissing` uses upserts that ignore duplicates, in batches of 100. If the database refuses a batch, send its rows one at a time. Sign out with `scope: 'local'`.
- [ ] Pass the two settings through esbuild's `define`. The build stops with a message naming the missing variable.
- [ ] Run `npm test` and `npm run check`. Expect a pass, then commit.

### 3. Device copy and store — Claude

**Files:** `src/device-copy.ts`, `src/browser-diary.ts`, `src/store.ts`, `src/main.tsx`, `tests/store.test.ts`; move the storage tests out of `tests/diary.test.ts`

**Consumes:** `Cloud`, `OfflineError`, `SignInNeeded` from task 2.

**Produces:** `readDiary(): Promise<Diary & { copySavedAt?: string }>`, where `copySavedAt` means this is the device copy. `putEntry`, `removeEntry`, `removeFavourite` and `putPreferences` keep their signatures. New: `signIn`, `signOut`, `useCloud(cloud: Cloud): void`, and `readBrowserDiary(): Promise<Diary>`.

- [ ] Write failing tests:
  - An online read returns the diary without `copySavedAt` and replaces the copy, so an entry deleted elsewhere is gone from it.
  - An offline read returns the copy with `copySavedAt`. With no copy, it throws `OfflineError`.
  - `SignInNeeded` passes through and never returns the copy.
  - An incomplete read leaves the previous copy unchanged.
  - A successful save or delete also updates the copy. If the next read fails, the copy it returns has the change.
  - A save while offline throws `OfflineError` and changes nothing on the device.
  - Signing out, or signing in as someone else, clears the copy. The `bellyabs` database is unchanged.
- [ ] Implement it. `src/main.tsx` calls Supabase's `createClient` with the two build settings and passes `createCloud(client)` to `useCloud` before the first render. Store one record, `{ owner, savedAt, diary }`. Keep the current favourite ID rule: trimmed name, single spaces, lower case.
- [ ] Run `npm test` and `npm run check`. Expect a pass, then commit.

### 4. Sign-in and view only — Astra

**Files:** `src/SignIn.tsx`, `src/App.tsx`, `src/EntryForm.tsx`, `src/Views.tsx`, `src/styles.css`, `tests/smoke.mjs`, `scripts/build.mjs`, `scripts/serve.mjs`

**Consumes:** the store from task 3.

- [ ] Add an output folder option to the build and a matching option to the server, so browser tests never overwrite the real build. Give the smoke test a made-up project address and answer its requests with an in-memory diary.
- [ ] Extend the smoke test and watch it fail:
  - Signed out, the sign-in screen shows and no diary does. A wrong password says so.
  - After sign-in, log a meal, reload and see it.
  - Offline after a reload, the diary shows with “No internet. You can look back, and log again once you’re online.” and the time of the copy. Add, save and delete are disabled.
  - Going offline while typing, then saving, keeps the form open with every field intact.
  - Returning to the app during a failed refresh keeps the open form.
  - If a save works but the refresh after it fails, the form closes and the new meal is on screen.
  - Back online, the message goes and saving works without a reload.
- [ ] Build it. A failed refresh must not replace a diary already on screen, except for `SignInNeeded`. Refresh on the browser's `online` event, on focus, and from a Try again button. Decide offline from the failed request, not only `navigator.onLine`.
- [ ] Add Sign out under You. Replace “Saved in this browser on this device…” with “Your diary is saved online behind your login. Download a copy now and then.”
- [ ] Run `npm test`, `npm run check` and `npm run smoke`. Check phone and desktop screenshots, then commit.

### 5. One-time move — Claude

**Files:** `src/move-in.ts`, `src/store.ts`, `src/App.tsx`, `tests/move-in.test.ts`

**Consumes:** `readBrowserDiary`, `Cloud.owner`, `Cloud.addMissing`.

**Produces:** `moveIn(cloud: Cloud, storage: Storage): Promise<Added | null>`, where `null` means there was nothing to do. The app calls it through `moveBrowserDiary(): Promise<Added | null>` in the store.

- [ ] Write failing tests:
  - Three meals and one favourite move once. A second run returns `null`.
  - A failure halfway doesn't count as done, and the next run finishes without duplicates.
  - Online preferences and an online version of the same meal are kept.
  - One refused meal: the rest move and its name is returned once. It isn't retried, because retrying could bring back meals deleted since. It stays in the browser.
  - Once a move to account A has started, signing in as B moves nothing.
  - The `bellyabs` database is identical before and after.
- [ ] Implement it with a `bellyabs.moved` marker holding the owner's ID and whether the move is done. Run it whenever the app opens signed in and the move isn't done, before the first read. Show “Moved 3 meals and 1 favourite from this browser.” A failed move shows Try again and doesn't block the diary. Skipped meals are named.
- [ ] Run all checks, then commit.

### 6. Restore from a backup — Astra

**Files:** `src/backup.ts`, `src/store.ts`, `src/Views.tsx`, `tests/backup.test.ts`, `tests/smoke.mjs`

**Consumes:** `Cloud.addMissing`.

**Produces:** `parseBackup(text: string): Diary`, which throws an error with a readable message, and `restoreDiary(diary: Diary): Promise<Added>` in the store.

- [ ] Write failing tests:
  - A file from today's Download diary button survives a round trip, including `null` and S$0.
  - Refused with no request sent: broken JSON, a missing `entries` list, a bad date, a negative portion, text where a number belongs, and two meals with the same ID.
  - An extra `copySavedAt` field is ignored.
  - Restoring twice adds nothing the second time.
- [ ] Add Restore from a file under You. After the check, show “This file has 12 meals and 3 favourites. Missing ones will be added. Nothing is replaced.” with Restore and Cancel. Then show how many were added and name any skipped. Disable it while offline.
- [ ] Leave `copySavedAt` out of the download.
- [ ] Run all checks, including the smoke test, then commit.

### 7. Go online — Claude, with Titus

**Titus first:** create the one login in its dashboard, and put the two settings in a local `.env.local`. Agents never handle the password.

- [ ] Create the project, separate from Dad Band. Apply the migration and close sign-ups.
- [ ] Repeat the A and B rule tests on the real database in a transaction that is rolled back. Check that a sign-up attempt is refused. Run Supabase's security check.
- [x] Make the build script alone load `.env.local` if it exists. Nothing but `npm run start:ai` reads `.env`, because it may hold `OPENAI_API_KEY`, and loading it would switch on the paid lookup. That stays with `npm run start:ai`.
- [ ] Before the move, Titus downloads a JSON copy at `http://127.0.0.1:4173`. Then Titus signs in at that address in the same browser. Compare meal counts and one week's totals before and after.
- [ ] Update the README: setup, login, view only without internet, restore, and the free plan's pausing and lack of backups. Remove the outdated browser storage text.
- [ ] Run all checks, then commit. Merging to `main` waits for Titus.
