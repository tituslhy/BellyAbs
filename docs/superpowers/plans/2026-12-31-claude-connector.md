# Claude Connector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Claude app log, find, correct and delete meals in the online diary, read totals and leave a line for Bao.

**Architecture:** A remote MCP server that runs as one Supabase Edge Function called `diary`. The source lives in `connector/` as a plain function from a request to a response, so it can be tested without a server. A small build step bundles it with `summarise` from `src/diary.ts` into the one file that gets deployed.

**Tech Stack:** `@modelcontextprotocol/server` 2.6.0, `zod` 4.6.7, `@supabase/supabase-js`, esbuild, Node's test runner, PGlite, Deno for one check of the built file.

**Spec:** [docs/design/claude-and-bao.md](../../design/claude-and-bao.md)

## Decisions

- **The function has its own login.** It uses the public key and that login's email and password, held as function secrets. A row in `diary_helpers`, which only the database's owner can write, links it to one diary. The row rules let a linked helper read, add, change and delete meals, read favourites and preferences, and add or change Bao's lines. Titus's own password is never stored, and removing the link or the login cuts Claude off without touching Titus's login.
- **Ruled out:** Supabase's secret key and database address are never read, because they skip the row rules. Whoever holds a signing key can make an all-access login. OAuth would need a hosted consent page, which BellyAbs doesn't have.
- **`save_meal` stays as it is.** The connector adds meals straight to `entries` and names the owner, which the row rules check.
- **Titus's connector key** is a separate random value. Claude sends it as `Authorization: Bearer …`. Changing it doesn't affect the app login.
- **Meal IDs come from the request.** The ID is a hash of `request_id`, so a repeat finds the same row and nothing about the meal ends up in a web address.
- **Photos wait** for a later milestone.
- **BellyAbs doesn't show Claude's lines yet.** This plan only stores them.

## Global Constraints

- Nothing is deployed. No project address, key, email or real meal goes into the repository. Fixtures are fictional.
- Fail closed: a missing, short or wrong key gets a 401 before the body is read or Supabase is called.
- Logs hold only a tool's name and an error code. Never the key, meal text or a database message.
- Meal names never go into a web address, because those can be logged. Fetch by date, then match names in code.
- Nutrition is per full serving times `portion`. `paid_sgd` is never scaled. `null` is unknown and `0` is a treat.
- Totals use `summarise`. “Today” is the date in Singapore.
- Limits match the app: name 200, source 300 and note 1500 characters; portion 0.01 to 1.

## Review Focus

- A retry after a lost reply reports `already_saved`, not `possible_duplicate`, and never undoes a later edit.
- Changing only the note leaves a half portion and unknown values alone.
- Totals over more than 1,000 meals are complete.
- A login that ended mid-use is renewed once, without the person noticing.
- A meal that was saved is reported as saved even if the day's totals can't be read.

---

### Task 1: A table for Bao's lines

**Files:** create `supabase/migrations/20261231210000_create_bao_lines.sql`; modify `tests/rules.test.mjs`.

**Interfaces — produces:** `public.bao_lines (user_id uuid, day text, line text, updated_at timestamptz)`, primary key `(user_id, day)`.

- [x] Write failing tests: a person can add, read, change and delete their own line; someone else can't; a signed-out visitor gets nothing; a second line for a day is refused by a plain insert and replaces the first by upsert; an empty line, one over 160 characters and a day that isn't `YYYY-MM-DD` are refused.
- [x] Run `node --test tests/rules.test.mjs`. Expected: the new tests fail because the table doesn't exist.
- [x] Write the migration with the same revokes, grants and four own-row policies as the other tables.
- [x] Run again. Expected: all pass. Commit.

### Task 2: The door and the login

**Files:** create `connector/diary-login.ts`, `connector/server.ts`, `tests/connector.test.ts`; modify `tests/fake-supabase.ts`, `tsconfig.json`.

**Interfaces — produces:**
- `createLogin(settings: { url: string; publicKey: string; email: string; password: string }, send: typeof fetch): <T>(work: (db: SupabaseClient) => PromiseLike<Reply<T>>) => Promise<T>` runs a database call with the connector's own login. It signs in when needed, shares one sign-in between simultaneous calls, and tries once more after a 401. It throws `DiaryError` with a `problem`, such as `offline`, `login`, `unlinked` or `refused`.
- `createConnector(env: (name: string) => string | undefined, send?: typeof fetch, now?: () => Date): (request: Request) => Promise<Response>`.
- Settings read: `BELLYABS_CONNECTOR_KEY` (at least 32 characters), `BELLYABS_CONNECTOR_EMAIL`, `BELLYABS_CONNECTOR_PASSWORD`, and Supabase's own `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEYS` (its `default`).

- [x] Write failing tests, using the official MCP client with a custom `fetch`: no key, a wrong key, a key in the address, an unset key and a short key each give 401, with no Supabase request and the body unread; the right key lists the seven tools; missing login settings give a clear tool error; two calls share one sign-in; an ended login is renewed once; a wrong password isn't retried; the all-access key and database address are never read.
- [x] Implement. Compare SHA-256 digests of the keys without stopping early.
- [x] Run `node --import tsx --test tests/connector.test.ts`. Expected: all pass. Commit with task 3.

### Task 3: The tools

**Files:** create `connector/tools.ts`; modify `connector/server.ts`, `tests/connector.test.ts`.

**Interfaces — produces:** `registerTools(server: McpServer, run: Login, now: () => Date): void` with these tools. Every reply is one JSON text block.

| Tool | Takes | Returns |
| --- | --- | --- |
| `log_meal` | `request_id`, `name`, `kind`, `date`, `time`, `portion`, `paid_sgd`, `kcal`, `protein`, `carbs`, `fat`, `fibre`, `sugar`, `sodium`, `caffeine`, `source`, `note`, `allow_duplicate` | `status`, `meal`, `day_totals` |
| `find_meals` | `from`, `to`, `name` | `meals`, newest first, at most 100, and `more` |
| `update_meal` | `id` and the changed fields | `meal`, `day_totals` |
| `delete_meal` | `id` | `deleted`, `day_totals` |
| `get_totals` | `from`, `to` | `meals`, `totals` |
| `list_favourites` | nothing | `favourites` |
| `set_bao_line` | `text` of up to 160 characters, `date` | `date`, `text` |

- [x] Write failing tests for the Review Focus list and for: the three statuses; `allow_duplicate`; a second meal with a different time; unknown and free costs; cents rounding; a half portion not changing the cost; dates and times that don't exist; “today” when Singapore is a day ahead of UTC; `update_meal` and `delete_meal` with an unknown ID; `null` clearing a value; no meal name in any address; no key, meal text or database message in the logs after a refused save.
- [x] Implement. `log_meal` looks up the request's ID first, then looks for a duplicate, then inserts while ignoring an existing row, then reads the row back. `update_meal` updates and treats no rows as not found. Reads are paged by ID.
- [x] Run the connector tests. Expected: all pass.
- [x] Break the retry order, the paging and the update defaults one at a time and check that a test fails each time. Commit and push.

### Task 4: The file to deploy

**Files:** create `connector/index.ts`, `scripts/build-connector.mjs`, `supabase/functions/diary/index.js` (built), `supabase/config.toml`; modify `package.json`, `README.md`, the design note, `tests/connector.test.ts`.

- [x] Write a failing test that builds in memory and compares the result with the committed file.
- [x] Bundle local code only. Packages stay as `npm:name@version` imports, with versions read from `node_modules`, so the file is small and the versions are pinned.
- [x] Turn off Supabase's own token check for this function in `supabase/config.toml`, because the connector's key isn't a Supabase login.
- [x] Load the built file once in Deno with `Deno.serve` replaced, so no port opens. Expected: 401 without the key, seven tools with it.
- [x] Add the setup steps to the README and mark the design note's connector section as built, apart from photos and showing Bao's lines.
- [x] Run the full set once: `npm test`, `npm run check`, `npm run smoke`. Check that `dist/` is unchanged. Commit and push.

## Left for later

Deploying, the real Claude phone app, photos, showing Claude's lines in BellyAbs, and removing the paid Ask Bao online lookup.
