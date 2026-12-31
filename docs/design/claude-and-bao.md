# Keeping the diary through the Claude app

**Stage** — Design discussion, 31 December 2026. Nothing here is built yet. This note adds to [the product brief](../PRODUCT.md).

## Why

Logging should happen in an app that is already open every day. The person tells Claude what they ate, and Claude reads or updates the BellyAbs diary. That means one less app to open often, and no separate API key just to chat with Bao.

## Decided

- **Claude can read and update the diary.** This needs a connector, which gives the Claude app access to BellyAbs, and a skill, which tells Claude how to log a meal well. Both run on the person's existing Claude subscription.
- **Typing entries into BellyAbs stays.** Claude is a second way in.
- **Claude can write lines for Bao.** They appear in Bao's speech bubble in the app.
- **The diary lives online behind the person's login.** This includes spending. It replaces the earlier preference for keeping the diary on the device.
- **The current look stays.** That means the purple theme, Bao and the food pictures, based on [the Bao concept](home/companion.png).

## How it could fit together

```text
Claude app ── connector ──┐
                          ├── BellyAbs backend ── private diary
BellyAbs app ── login ────┘
```

The rest of this section is a proposal.

- **What Claude can do:** log, read, correct and delete a meal, look up favourites and totals, and leave a line for Bao.
- **One set of sums:** the backend uses the same calculations as the app, so Claude and the dashboard always agree.
- **The existing rules still apply:** cost stays separate from portion, unknown values stay unknown, and Claude's figures are marked as estimates.
- **No double entries:** if Claude sends the same meal twice after a dropped connection, it is saved once.
- **Bao's manners still apply:** Claude's lines follow Keep Bao quiet and birthday mode. Bao keeps his own lines for when Claude hasn't left one.
- **Photos and voice:** the person sends these to Claude, which logs the result. BellyAbs then needs no photo or voice feature of its own for now.
- **Moving in:** meals already saved in the browser are copied across once.

## What this would replace

- **Ask Bao online**, the paid OpenAI lookup, along with its server code and API key.
- **Browser-only storage.** The app reads and saves through `src/store.ts`, so the change starts there.

Bao's quick questions can stay, because they are worked out from the diary without AI.

## Still open

- **With no internet connection, is viewing the diary enough, or must logging work too?** The suggestion is viewing only. Offline logging has to be merged with anything Claude changed in the meantime. Today's version can log offline, so this would remove something.
- **Who sends a reminder when a meal hasn't been logged?** The suggestion is BellyAbs itself, using phone notifications.
- **Where do the backend and diary live, and how do the app and Claude each sign in?**
- **What does the skill say?** For example, when Claude should ask a follow-up question before saving.
