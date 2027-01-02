# BellyAbs

A mobile-first diary for food and how your body feels. Log meals, caffeine and food spending with Bao, a xiao long bao who loves a good meal, and keep the rest of the money with Har Kow, CPA. The app opens on Home. Review your day on Bao’s page, search the Journal or, on the Trends side of Bao’s page, tap a bar to revisit a day.

## Set up

You need Node.js 22, npm and a free [Supabase](https://supabase.com) project of your own.

1. Run `npm ci`.
2. Apply the files in `supabase/migrations`, in order, to the project. They create the tables and the rules that keep each diary private.
3. In the Supabase dashboard, turn off **Allow new users to sign up**. Leave the email provider on, because it is what lets you sign in. Then add yourself as a user, with a password.
4. Create a file called `.env.local` with the two public settings. Git ignores it. Use the publishable key, never a secret one.

   ```text
   BELLYABS_SUPABASE_URL=https://<project-ref>.supabase.co
   BELLYABS_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

5. Run `npm run dev` and sign in to [BellyAbs on this computer](http://127.0.0.1:4173/).

If this computer already runs an older BellyAbs, finish steps 1 to 4 first. `npm run dev` and `npm run build` replace that version, and the new one opens only after you sign in.

`npm run dev` builds once and serves the app on this computer only. Run `npm run build` after edits. Press **Update now** in the app to move to a downloaded update, or close all BellyAbs tabs and reopen one. Only the build reads `.env.local`. The preview server doesn't.

Tap **Food** on Home for Bao’s page, which switches between **Today** and **Trends**. Try a Quick add tile, enter the full price, choose a portion and save. Tap a meal to edit or delete it. You can also enter your own foods with the plus button. Save frequent orders as favourites. Tap Bao for quick questions about your logs. Set a birthday under You to get a birthday greeting.

## Food and feelings

Tap **+** and choose **I feel something** on Home, or **Feeling something** elsewhere, to log a physical complaint or a check-up. You can leave the time and severity blank. Under **Medicine, doctor and notes**, add a visit, medical leave or the bill you paid after subsidies and claims. Leave a missing bill blank. Enter 0 for a visit that cost you nothing.

Bao’s page and Journal show feelings alongside meals. Tap **Still there** to confirm a bout through today. **Better** closes it and asks for the last day if it’s been more than a day since you checked in. Bao can ask how you’re doing for up to a week without an answer.

Tap **Body** on Home for Dr. Siew Mai’s page, which shows the current year. Tap a month for individual days, or a type to see severity. A blank day means nothing was recorded. Open a head, tummy or skin entry to see meals and drinks around the start. These are clues only. Medical bills have their own total on her page and stay out of food spending. **Keep Bao quiet** silences Dr. Siew Mai too.

## Money

Tap **Money** on Home, or **+** and then **I spent something**, for Har Kow’s page. Food and medical bills are already there, read from your meals and check-ins. Add anything else with **add one by hand**, or set up a regular bill such as rent, which then adds itself each month. Tap **See the whole month** for categories and how you paid. His totals leave regular bills out, so you see everyday spending first; switch on **Include regular bills** for the full figure.

Meals, medical bills and other spending can record PayNow, cash, NETS or a credit card. Save your cards’ nicknames under You, never their numbers.

**Card rewards:** tell Claude what each card gives back, and Money shows an estimate of the cashback or miles so far, progress to a minimum spend, bonus caps and which card to use next. Only what you log with that card counts. When you pick a card, noting the shop and whether you paid online makes the estimate better.

Card rewards also need `supabase/migrations/20270101200000_add_card_rates.sql` and the new connector. Without them the money pages work as before.

Money needs `supabase/migrations/20270101180000_add_money.sql`. Until it is applied, the rest of the app works as before and the money pages say they are unavailable. If you use the Claude connector, deploy the new `supabase/functions/diary/index.js` as well.

## Where the diary lives

The diary is online, behind your login. The database gives each login its own rows. It gives signed-out visitors nothing, unless they hold the connector's key (see below).

- **No internet:** BellyAbs shows the copy saved on the device, and when it was saved. You can look back but not log. Signing out clears that copy.
- **Meals from the older, browser-only version:** they are copied online once, the first time you sign in. This has to happen in the same browser, at the same address. The originals stay in that browser.
- **Backups:** the free Supabase plan has none. Under You, download a JSON copy now and then. It includes feelings, medical bills, expenses, regular bills, card nicknames and card rates when available. Keep it private. Older meal-only files still work. **Restore from a file** adds whatever is missing and never replaces or deletes anything.
- **Pausing:** the free plan pauses a project after about a week with little activity. Your meals are kept, and BellyAbs is view only until you wake the project from the Supabase dashboard.

## Put it online

The app is a set of static files, so [Vercel](https://vercel.com) can host it. `vercel.json` holds the build settings.

1. Finish steps 1 to 3 of the set-up, so that sign-ups are off before the app has a public address.
2. In Vercel, import this repository as a new project.
3. Add `BELLYABS_SUPABASE_URL` and `BELLYABS_SUPABASE_PUBLISHABLE_KEY` as environment variables, for both Production and Preview. They end up in the public app, so never use a secret key.
4. Deploy, then open the new address and sign in.

Each push to `main` then updates the app. The app shows **Update now** when it has the new version. Closing every BellyAbs tab and opening it again works too.

- **Older meals kept in a browser** don't follow you to the new address. Sign in once at the old address, in the same browser, and they move online.
- **Ask Bao online** is off there, because it only runs on your own computer. Never add its OpenAI key to Vercel.

## Meal reminders

Under You, **Remind me on this device** has Bao send a phone notification 2 hours after a usual meal time, if nothing was logged from 2 hours before it. Meals logged through Claude count. A drink alone counts as breakfast, but not as lunch or dinner. Each meal gets one reminder a day at most, and birthdays are a day off. Times are in Singapore. On an iPhone, BellyAbs has to be on the Home Screen.

Bao has funny lines built in, and the phone picks one. Claude can also write new ones for a meal, or send you one notification straight away when you ask for it. Claude's words travel sealed, so Apple and Google can't read them. Your account keeps the device's push address and the keys to seal words for it, your meal times, Claude's lines and the last day each reminder was sent.

The section stays hidden until the sender is set up:

1. Apply `supabase/migrations/20270101010000_add_meal_reminders.sql`, which checks every half hour whether a reminder is due, and `20270101080000_add_nudge_words.sql`.
2. Deploy `supabase/functions/reminders` (`index.ts` and `send.js`) as the function `reminders`, with **Verify JWT** off. It lets in only the database's own job, by a password, and the connector, by its key.
3. In the SQL Editor, save the project's address. Then wake the sender once, so that it makes its keys:

   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
   select private.ring_reminders();
   ```

## The Claude connector

The connector lets the Claude app log, find, correct and delete meals, add up spending and nutrition, list favourites, leave a line for Bao, send a notification and change the lines of Bao's reminders. It can also log and look up how the body feels, such as a headache or a cold, and leave a line for Dr. Siew Mai. For money it can log, find, correct and delete other spending, manage regular bills and card nicknames, sum up a month or a week, save what each card gives back and say which to use next. It can leave a line for Har Kow and for Coach Cheong Fun too. Dr. Siew Mai says her line on her page and on Home. Bao says his on his page and on Home, Har Kow on the money page and on Home, and the Coach from the basket. Keeping the friends quiet or a birthday wins over all of them. The connector doesn't take photos yet.

It runs as a Supabase function called `diary`. The source is in `connector/`, and `npm run build:connector` bundles it into the file that Supabase runs. Claude has signed in through it on a real Supabase project. It hasn't been tried in the Claude phone app yet.

It has its own login, so it never needs your password. A link in the database lets that login work on your diary and nobody else's. The connector signs in once, to store a fingerprint of its key, and after that the key opens the linked diary by itself. Supabase sometimes turns away sign-ins from its own servers with "too many requests", so signing in each time wasn't reliable.

1. Apply any files in `supabase/migrations` that you haven't applied yet, in order.
2. In the Supabase dashboard, open **Authentication > Users** and add a second user for Claude. Give it a long generated password. Use an email address that you own, such as your own with `+claude` before the `@`, because whoever receives its email can reset its password. Don't use this login in BellyAbs itself.
3. Open the **SQL Editor** and link the two logins, with your own two addresses:

   ```sql
   insert into public.diary_helpers (helper_id, owner_id)
   select helper.id, owner.id from auth.users helper, auth.users owner
   where helper.email = 'you+claude@example.com' and owner.email = 'you@example.com'
   returning helper_id, owner_id;
   ```

   It should show one row. If it shows none, check both addresses and run it again.
4. Make a long random key and keep it in a password manager.

   ```bash
   openssl rand -hex 32
   ```

5. Open **Edge Functions > Secrets** and add these three. Never put them in a file here.

   | Secret | Value |
   | --- | --- |
   | `BELLYABS_CONNECTOR_KEY` | The key from step 4. At least 32 characters. |
   | `BELLYABS_CONNECTOR_EMAIL` | The email of Claude's login |
   | `BELLYABS_CONNECTOR_PASSWORD` | The password of Claude's login |

6. Deploy `supabase/functions/diary/index.js` as the function `diary`, with **Verify JWT** off. The connector checks its own key, which Supabase's check would turn away.
7. In Claude, add a custom connector with the address `https://<project-ref>.supabase.co/functions/v1/diary`. For sign-in, choose **API key**, paste the key, and send it as **Authorization: Bearer**. If you see **Request headers** instead, add `authorization` with the value `Bearer`, a space, then the key.

**To cut Claude off**, run `delete from public.diary_helpers;` in the SQL Editor, or delete Claude's login. Either works at once and leaves your own login and meals alone. If the key may have leaked, cut Claude off first, because a copy of the function that is already running may accept the old key for a while. Then change `BELLYABS_CONNECTOR_KEY`, update it in Claude and link the logins again.

### Estimate from text

Tap **+**, type a description with an optional price in **Name**, then tap **Estimate from text**. Try “Doom 2 piece meal $12”. The app checks exact favourites and local recipes first, including the [KFC Singapore meals](https://www.kfc.com.sg/menu) with [third-party calorie estimates](https://halalcrowd.sg/menus/kfc/). Check the portion, adjust any values and tap **Save entry**. A manually entered amount takes priority over the description. Menu prices never determine your spending.

When a local match is missing, **Ask Bao online** is optional. It leaves feeling records out and sends the remaining meal description to OpenAI, where GPT-6 Luna can search the web. Charges may apply. The server uses `OPENAI_API_KEY` from its process environment. To explicitly load a local .env file yourself, stop the preview, run `npm run build` and then `npm run start:ai` on the same port. Keep this server on loopback.

Nutrition fields describe a full serving. The diary multiplies them by the fraction consumed. It keeps the entire amount paid, including S$0 for a gift. A dash indicates missing data and an asterisk flags an incomplete sum. Daily and weekly totals describe logged entries only.

### Quick add estimates

Adjust the figures to match your serving. The three example recipes use published nutrition tables as rough references.

- [Chicken rice](https://singaporecalorie.com/singapore/foods/hawker/hainanese-chicken-rice-sg) uses 323 g of edible steamed chicken rice.
- [Kaya toast](https://singaporecalorie.com/singapore/foods/hawker/kaya-toast-sg) uses a 94 g portion with butter.
- [Kopi C siu dai](https://singaporecalorie.com/singapore/foods/hawker/kopi-si-siu-dai) uses the table for a 200 ml serving. The caffeine estimate scales [SingHealth's generic brewed coffee reference](https://www.healthxchange.sg/food-nutrition/food-tips/caffeine-what-women-should-know) of 133 mg per 240 ml to roughly 110 mg. Local preparation and strength vary considerably. Clear the field to leave it unknown.

## Checks

Run `npm run check` and `npm test`. With Google Chrome installed, run `npm run smoke` to test a disposable browser profile on a temporary port. The test writes screenshots to the system temporary directory.

See the [product brief](docs/PRODUCT.md) for the first release and [AGENTS.md](AGENTS.md) for guidance on contributing with a coding agent.
