# Coach Cheong Fun on Home

[Open the phone mock](design.html) in a browser. The fonts, picture and fictional examples are inside the file. The expand button shows the daily table.

## What changed

Coach has a fourth card below Money. The whole card opens [Dad Band](https://dad-band.vercel.app/). The three friends in the steamer, Log and the bottom bar stay as they were. The headband gives Training its teal. The supplied PNG is copied into `public/` and built as a small WebP like the other characters.

The fourth week row counts sessions, including two on the same day. The expanded table uses the same counts. The list sits below the week so a long history never pushes the chart down. It uses Dad Band’s default 30 days, newest first, including additional pages. Each line shows the date in Dad Band, workout type, actual minutes and knee rating. Unknown minutes show as “? min” and missing knee ratings as “Knee unknown”.

Coach uses `get_stats.right_now.days_since_last_workout` even beyond the list window. Zero reads “today”. Null means no history. After three days he misses the workouts. A current bout or a feeling covering today gets “Rest up. My whistle can wait.” Check-ups don’t count. Quiet, birthdays and unavailable feelings suppress his remarks. Loading, offline, missing setup and errors leave the numbers out.

## Data path

Home makes an authenticated POST to BellyAbs’s `dadband` function. The function checks the bearer token with BellyAbs Auth and compares the returned user ID with a configured owner UUID. Missing or invalid owner settings deny access. The body can’t select a user, tool, destination or arguments. Only `get_stats` and `get_workouts` are called. The response contains the day count, Dad Band’s date for today and the four display fields per session. Titles, movements, targets and upstream errors stay out of replies and logs.

The response is marked `private, no-store`. The existing service worker handles only listed same-origin GET assets, including Coach’s picture. The POST bypasses it. Training lives in memory while Home is open, separate from the diary, device copy and download. Leaving Home, going offline or hiding the page clears the view. Returning refreshes it. There’s no database change.

## Setup left

Do these in order, **before merging into `main`**, because Vercel publishes the app from it.

1. In the **BellyAbs** Supabase project, find the owner’s UUID under Authentication → Users. Use the person’s BellyAbs login, never the helper account or the ID from Dad Band.
2. Have the Dad Band connector key ready. **Dad Band keeps one key per person and shows it only once.** Making a new one stops the old one working, including in Claude’s Dad Band connector. So use the key Claude already has, or make a new one and update Claude and BellyAbs together. The key can also add workouts, so treat it as write-capable.
3. In that project’s Edge Function secrets, set `DADBAND_OWNER_ID` to the UUID, `DADBAND_URL` to the address Dad Band gives under “Copy address”, and `DADBAND_KEY` to the key without the Bearer prefix. Keep the key out of browser settings, build variables, files and logs.
4. Deploy the `dadband` function to BellyAbs with JWT verification on. Until it is deployed, the app can only say that Dad Band couldn’t answer.
5. Check that the owner can read, that a second signed-in account and a signed-out request are refused, and that the card matches Dad Band. Then merge, and check it on a phone.

## Checks and gaps

- TypeScript, the Deno entry point against installed packages, the Node suite, and a build with fictional public settings and a temporary `--out` directory passed. The tests use an in-memory MCP server and fake Supabase. They cover identity checks, missing setup, paging, field selection, error handling, day counts, knee labels, the week boundary, multiple workouts, Coach’s tone and the device copy.
- The phone mock uses the rendered Home components. Checked that image and font resources are embedded. Measured the bundled fonts at 320, 360, 365, 375, 390, 430 and 480 px. The title, link and sample fields fit after adjusting narrow layouts.
- The Chrome smoke test passed on a second run outside the build sandbox, including the Coach card, the training row, the list, offline, error states and the backup download. It still needs a look on a real phone.
- `dad-band.vercel.app` is the verified domain of the Dad Band project on Vercel.
- The mock and tests use made-up workouts. The integration has not been tried against either hosted project.
- The Coach picture is awaiting the owner’s approval.
