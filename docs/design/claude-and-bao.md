# Keeping the diary through the Claude app

**Stage** — 31 December 2026. The online diary and the connector are built. Meal reminders are built too. Photos and the ideas for bad days are not. This note adds to [the product brief](../PRODUCT.md). The first milestone has [an implementation plan](../superpowers/plans/2026-12-31-online-diary.md).

Each part says who made the call. **Decided** means Titus chose it. **Proposed** means Claude suggested it and it can still change.

## Why

Logging should happen in an app that is already open every day. The person tells Claude what they ate, and Claude reads or updates the BellyAbs diary. That means one less app to open often, and no separate API key just to chat with Bao.

## Decided

- **Claude can read and update the diary.** This needs a connector, which gives the Claude app access to BellyAbs, and a skill, which tells Claude how to log a meal well. Both run on the person's existing Claude subscription.
- **There are two front ends to one diary.** Claude is the main way in, because it can reason about a meal and send the right details. BellyAbs is the second, where the person can still log, edit and add photos.
- **The connector takes photos too.** This suits meals eaten alone.
- **Claude asks specific questions about shared meals**, such as which dishes, how many helpings and how much rice. The person wants an honest log. The tone stays kind and never scolds.
- **Spending on food matters as much as the food itself.** Every cost belongs to a meal or a drink. Groceries are left out.
- **Claude can write lines for Bao.** They appear in Bao's speech bubble in the app.
- **The diary lives online behind the person's login.** This includes spending. It replaces the earlier preference for keeping the diary on the device.
- **With no internet, BellyAbs is view only.** The person can look back through the diary. Logging waits until there is a connection.
- **The diary lives in Supabase**, in its own free project, separate from Dad Band's.
- **Bao follows the time of day**, with an outfit for each part of it, listed under [Bao's day](#baos-day). There is no weather, so no weather service.
- **Bao reminds the person to log**, with a phone notification every day, about 2 hours after a meal time, if that meal isn't logged. Proposed details: usual times of 8 am, 1 pm and 7 pm that can be changed or switched off one by one, one reminder per meal, a day off on birthdays, and no food or numbers on the lock screen.
- **Claude can write Bao's notifications**, without an app update. That covers one sent straight away when the person asks, and lines for each meal's reminder.
- **The current look stays.** That means the purple theme, Bao and the food pictures, based on [the Bao concept](home/companion.png).

## Bao's day

Decided. Times are in Singapore. The lavender headband stays on in every picture.

| Time | Bao | Picture |
| --- | --- | --- |
| 5 am to 11 am | Just up and sleepy, in a rumpled T-shirt, with a cup of kopi | [bao-morning.png](../../public/bao-morning.png) |
| 11 am to 2 pm | The original Bao with fish soup | [bao.png](../../public/bao.png) |
| 2 pm to 6 pm | Polo shirt and a tiny cap, with a teh peng | [bao-afternoon.png](../../public/bao-afternoon.png) |
| 6 pm to 10 pm | Loud batik shirt, chopsticks ready | [bao-dinner.png](../../public/bao-dinner.png) |
| 10 pm to 5 am | Pyjamas and a blanket | [bao-night.png](../../public/bao-night.png) |

Two more Baos don't follow the clock:

- **Trends:** Bao with a little dashboard, [bao-dashboard.png](../../public/bao-dashboard.png).
- **Journal:** quiet company Bao, [bao-company.png](../../public/bao-company.png). He is bigger when the Journal is empty.

Titus approved all the pictures. The Today page changes Bao by itself, and the pictures work without internet.

## How it fits together

```text
Claude app ── connector ──┐
                          ├── Supabase ── private diary
BellyAbs app ── login ────┘
     └── copy on the device, for viewing without internet
```

## Where the diary lives

**Decided: Supabase, in its own free project.** Dad Band already uses Supabase, so its login and row rules are a tested starting point.

The free plan has three limits to know about:

- **It has no automatic backups.** The JSON download stays, and a restore is added.
- **It pauses a project after about a week with little activity.** The data is kept, and the project can be woken from the Supabase dashboard. Until then BellyAbs is view only.
- **It allows two active projects.** Dad Band and BellyAbs take both.

### What is stored (proposed)

| Table | One row per | Arrives with |
| --- | --- | --- |
| `entries` | meal or drink | First milestone |
| `favourites` | saved favourite | First milestone |
| `preferences` | person | First milestone |
| `bao_lines` | line Claude leaves for Bao | Connector |
| `reminders` | person: their device's push address and keys, and meal times | Meal reminders |
| `nudge_lines` | line Claude writes for a meal's reminder | Claude's notifications |
| `push_key` | the public key that signs reminders, one for the project | Meal reminders |
| `diary_helpers` | login that may work on someone else's diary | Connector |
| `diary_keys` | fingerprint of the key a helper may use instead of signing in | Connector |

- **Each login sees only its own rows**, plus the diary it is linked to if it is a helper. The database enforces this, whatever the app asks for. Signed-out visitors get nothing without a helper's key, which opens only the diary that helper is linked to.
- **New sign-ups are closed.** Titus creates both logins, a personal one and the connector's, in the Supabase dashboard.
- **IDs stay as they are.** BellyAbs entry IDs are plain text, unlike Dad Band's, so existing meals keep theirs when they move.

## The app (proposed, except view only)

- **`src/store.ts` stays the one place the app reads and saves.** The screens keep calling the same functions.
- **Every full read refreshes a copy on the device.** Without internet, the app shows that copy and says when it was saved. The copy is replaced whole, so a meal deleted elsewhere disappears here too. A successful save or delete updates the copy as well.
- **A save counts only once the online diary has it.** If a save fails, the form stays open with everything typed. Saving again is safe because the meal keeps its ID.
- **An expired login asks the person to sign in.** It never shows an empty diary.
- **The last save wins** if the same meal is changed in two places.
- **Signing out removes the device copy.**

### Moving in

Meals already saved in the browser are copied over once, after the first login. The copy adds what is missing and never replaces anything online. Name, birthday and quiet mode move only if none are saved online. The browser's own records are left untouched. If a meal can't be moved, the app says which one, and the diary still opens.

A browser keeps its records per web address. The move therefore has to happen at the address used today, `http://127.0.0.1:4173`, in the same browser. Anywhere else, use the JSON download and restore.

### Restore

Restoring reads a downloaded file, checks all of it, then adds missing meals and favourites. It never deletes or replaces anything, so running it twice is safe. A meal deleted after the download will come back.

## The Claude connector

The connector is a remote MCP server running as a Supabase function. MCP is the standard way Claude talks to other apps. It is deployed, and BellyAbs shows Bao's lines. Photos are still to come.

### Tools

| Tool | What it does |
| --- | --- |
| Log a meal | Saves one meal and returns it with the day's totals |
| Find meals | Looks up by date or name |
| Correct a meal | Changes only the fields given |
| Delete a meal | Removes one meal by ID and returns it, so it can be logged again |
| Totals | Adds up any dates with the same sums as the app, with gaps shown |
| Favourites | Lists saved favourites |
| Leave a line for Bao | Saves a line of up to 160 characters for one date |

### Photos and shared meals

- **A photo tool** lets Claude send a picture with a meal. If Claude can't send one directly, the fallback is a private upload link that expires quickly.
- **Test this early**, on the phone too, because it isn't known whether the Claude app can pass a picture to a connector.
- **Questions about shared meals belong in the Claude skill**, not in BellyAbs. A photo of shared dishes doesn't show who ate what. The entry counts only the person's own portion, marked as an estimate. The cost is what the person paid.

### Safety

- **A secret key opens the connector.** Claude sends it as `Authorization: Bearer …`. [Claude's custom connectors support this](https://claude.com/docs/connectors/building/authentication) on every plan.
- **It fails closed.** A missing or wrong key gets nothing. So does a connector with no key set up.
- **The function checks the key itself.** Supabase's built-in token check has to be off for this function because the key isn't a Supabase login.
- **The key works for one person's diary.** The function has its own login, which the database links to that one diary, so it never holds Titus's password. It signs in once to register a fingerprint of its key, and then uses the key. Removing the link cuts it off at once. It never reads Supabase's all-access key, which skips them.
- **Logs never contain the key or meal text.**
- **The key can be replaced** without changing the app login.

### Keeping the diary right

- **One set of sums.** Totals come from `summarise` in `src/diary.ts`. Claude gives the dates to add up, and the tool tells it that weeks run from Monday to Sunday.
- **Singapore time.** Supabase's servers may use a different clock, so “today” is worked out in Singapore time. Otherwise breakfast could land on yesterday.
- **No double entries.** Each log request carries an ID, and repeating it returns the meal already saved. If the ID is new but the date, time and name match an existing meal, the connector returns that meal and asks before adding another.
- **Claude's numbers are marked as estimates** in the entry's source. Values it doesn't know stay unknown. Cost stays separate from portion.
- **Bao's manners still apply.** Claude's lines follow Keep Bao quiet and birthday mode. Bao uses his own lines when Claude hasn't left one.
- **Voice goes to Claude.** BellyAbs needs no voice feature of its own for now.

## What this replaces

- **Browser-only storage**, in the first milestone. Logging without internet goes with it.
- **Ask Bao online**, the paid OpenAI lookup, along with its server code and API key. This goes when the connector works.

Bao's quick questions stay, because they are worked out from the diary without AI.

## Ideas for bad days

These follow the brief's goal of a comforting place to open on a bad day. Titus likes the first four, and the details are open. The last is only an idea.

- **A “rough day” button** that hides the numbers.
- **Happy meals from the diary**, brought back by Bao as a small good memory.
- **One-tap logging.**
- **Bao never tells the person off.**
- **More Bao moods and scenes**, so there is something new to see without logging anything.

## Order of work (proposed)

1. **Online diary:** login, the app switched over, the one-time move and restore.
2. **Connector and Claude skill**, built together, along with Bao's lines.
3. **Later:** hosting the app so it opens on a phone, photos added in BellyAbs, Bao's expressions and the weekly review.

Photos added in BellyAbs need private storage that only the owner can open. Without an AI key, the app can keep a photo but not estimate from it.

## Still open

- **Does the connector work in the Claude phone app?** The documentation found so far doesn't say whether connectors that use a secret key do. Test this first once the connector is deployed.
- **What does the skill say?** For example, when Claude should ask a follow-up question before saving.
