# BellyAbs

**Stage** — Product discovery. This brief describes the intended first release.

BellyAbs is a mobile-first progressive web app for someone who loves food, has little time to log it, and wants to lose body fat while understanding how much they spend on meals. A day might include kopi on the way to work, a hawker lunch and dinner shared with family. Logging should fit around those moments.

**BellyAbs should be a comforting place to open on a bad day, even with nothing to log.** Bao is company first and a coach second. He never tells the person off.

Alongside that, the goal is to make patterns visible and offer a gentle nudge when it helps. A person should be able to enjoy a favourite drink, see the numbers and move on with their day.

There are two ways into one diary. The Claude app is the main one, because Claude can reason about a meal and send the right details. BellyAbs is the second, where the person can still log, edit and add photos.

Spending on food matters as much as the food itself. Food spending covers meals and drinks. Medical bills belong to physical check-ins and have a separate total in Clinic. Groceries stay out of the diary.

## What the first release should do

### Open on Home

The app opens on a warm home page with three friends in a steamer: Bao for food, Dr. Siew Mai for the body and Har Kow, CPA for money. Three cards lead to Bao’s page, the doctor’s page and, for now, an “Opening soon” note for money. A fourth card introduces Coach Cheong Fun and opens Dad Band. Below the cards, one week shows food, sick days, food spending and training together. Bao’s page has two sides, Today and Trends. The bottom bar holds Home, Log, Journal and You. Bao and the doctor look and speak as they do on their own pages. Dr. Siew Mai’s pose follows how the person is, as her lines do. Har Kow tracks nothing yet. See [the design brief](design/home/brief.md).

### See training from Dad Band

Follow and record workouts in Dad Band. On Home, Coach Cheong Fun shows how long ago the last workout was, using Dad Band’s count even when the workout was months ago. A workout today says “today”. With no history, say “No workouts in Dad Band yet”. Coach misses the person after a few days away. When they feel unwell his whistle can wait. Keep him quiet on birthdays, when the person asks for quiet or when feelings are unavailable.

Training counts workouts on each of the seven days, including multiple sessions on one day. If Dad Band’s date today differs from the phone’s, say so and leave the daily counts out. Under the week, show the last 30 days newest first. Each workout gets one line with the date, type, actual minutes and how the knee felt. A walk with no knee rating says “Knee unknown”.

Only the signed-in owner can see these details, and only online. Keep workouts out of the diary, device storage, caches and backups. While waiting, offline, disconnected or unable to reach Dad Band, explain what’s happening and leave the counts out. The rest of Home stays usable. See the [phone mock](design/coach/design.html).

### Log a meal once

Accept a photo, typed description, voice entry or saved favourite. The person can log in BellyAbs or by telling the Claude app, which updates the same diary. See [the design note](design/claude-and-bao.md). Recognise Singaporean dishes, drinks and common customisations. Show an editable summary before saving. Ask a short follow-up when the answer would materially improve the estimate. Let the person skip it.

Shared meals need more specific questions, such as which dishes, how many helpings and how much rice, because the person wants an honest log. Keep the tone kind. Count only the person's own portion and mark it as an estimate.

Record what the person consumed and what they paid independently. Use Singapore dollars by default. A treat from a friend costs S$0 out of pocket. A missing price stays unknown.

| Example entry | Expected result |
| --- | --- |
| “Chicken rice, extra egg, left half the rice. S$6.80.” | Adjust the rice portion, keep the egg and record the full price. |
| “I paid S$120 for family dinner. One bowl of rice, a little fish and lots of veg for me.” | Count S$120 in spending. Estimate only the person's portions and flag the uncertainty. |
| “Grande caramel Frappuccino, half finished, S$8.50.” | Scale nutrition and caffeine to the portion consumed. Keep the full cost and the time of the drink. |
| “My usual kopi, friend bought it.” | Recall the saved preparation, show it for confirmation and record S$0. |

### Record how the body feels

Bao’s food page and Journal bring meals, drinks and physical check-ins together. The log button offers **Ate something** and **Feeling something**. On Home it asks what happened and also offers money, which isn’t open yet. A check-in can be a headache, a cold, a small ache or a routine check-up. It can include severity, timing, medicine taken, a doctor’s visit, medical leave, notes and an out-of-pocket bill. Count a zero bill as known and leave an unknown bill blank. Feelings never count as meals or silence meal reminders.

Treat one bout as one entry. **Still there** confirms it through today. **Better** keeps the last confirmed date and asks when it ended if that date was more than a day ago. Bao can gently ask once a day for up to a week without an answer. Birthday greetings, quiet and a line left for Bao take priority.

Dr. Siew Mai has her own page, reached from **Body** on Home, with ongoing bouts and the year map. It isn’t part of Trends, which covers food only. Colour only confirmed days. Empty days mean nothing was logged. Report an unavailable diary section clearly. Show medical spending for the year of the visit, or of the start if there was no visit, and count only entries with a known bill. Leave the line out while the total is zero. Keep bills out of Bao’s lines and Food trends.

For example, a cough from 30 December to 2 January is one bout. The new year shows 1 and 2 January. A S$24 visit on 2 January counts towards that year’s medical bills. A S$4 lunch that day still adds just S$4 to food spending.

Clinic reports counts without inferring causes. Mention a weekday only when at least half of ten or more bouts of the same type started on it. Exclude check-ups. For head, tummy and skin entries, show meals and drinks from the preceding 24 hours, or that day and the day before if the time is unknown. Label them “Suspects, not proof”. Dr. Siew Mai never diagnoses or advises on medicine. A daily line left for her takes precedence over her own, and **Keep Bao quiet** silences her too.

### See the numbers and the patterns

Show today's meals, spending and nutrition alongside a brief companion message. Make the details easy to inspect.

- Track energy, protein, carbohydrates, fat, saturated fat, cholesterol, fibre, sugar, sodium, vitamins and minerals where data allows.
- Show estimated caffeine in milligrams, drink times and the time of the last known caffeinated drink. Include drinks in daily calories and spending.
- Show trends over time and a weekly retrospective covering food choices, variety, meal timing, nutrition and spending. Identify partial days so gaps in logging don't look like reduced intake.
- Prefer local published nutrition data that matches the serving and preparation. Show the source and flag estimates, including overseas recipe substitutions. Never guess blindly: when there is no sound estimate or official figure, the value stays “Not available”. Totals add up only known values and show how many entries they cover. Use the same calculations for the dashboard, summaries and chat.

### Meet Bao, the BellyAbs companion

[Bao](design/home/companion.png) is a little xiao long bao with rosy cheeks, a lavender gym headband and ambitions of getting abs. He loves food as much as the person keeping the diary. His personality comes through in small moments on the home screen, after a meal is saved and in the weekly retrospective.

Bao follows the time of day, waking up in the early morning and wearing pyjamas at night. Vary his expressions and keep jokes short and occasional. When someone logs xiao long bao, he might say “Eh… those are my cousins. 🥟” On a routine morning, a sleepy wave might be enough. Logging finishes as soon as the person saves. Any reaction can happen in the background.

Bao suggests realistic options based on familiar foods, prices and preferences. He remembers feedback, including favourites the person wants to keep. Make suggestions easy to dismiss.

> “Three fast-food lunches in a row. Fancy something soupy tomorrow? You liked the fish soup last week.”

Use a line like this only when the history supports it. If someone declines a suggestion, respect that choice. Avoid guilt, pressure to compensate for eating, and unsolicited comments on every entry.

**Chat is a small, optional feature.** Keep it focused on quick questions about meals, trends and suggestions, such as “How much did I spend on drinks this week?” Someone who never opens chat should still see Bao's humour, get useful recommendations and have full access to logging, totals and weekly insights.

Longer conversations happen in the Claude app, using the person's existing subscription. Claude can also leave a line for Bao to say in BellyAbs.

**Birthday mode** gives the person a day off from coaching. On the configured birthday, offer a warm greeting, keep logging and numbers available, and pause unsolicited nutrition and spending nudges. Resume gently the next day without a catch-up lecture.

For example, with a birthday of **14 July**, a drink logged that day still contributes to totals. Bao can put on a party hat, wish the person a happy birthday and leave it there.

## Boundaries

Keep the diary online behind the person's login, including spending. Without an internet connection, the person can view the diary, and logging waits until they are back online. Make it clear what leaves the device for AI processing and share only the context needed for the request. Include physical check-ins and bills in the private diary download and restore. Leave them out of online meal estimates and notifications. Meal costs come from entries. The app should work independently of bank connections and Apple Health.

Mood, sleep, stress and energy check-ins, weight logging and body fat measurements are outside the first release. Fat loss is a personal goal. Meal records alone cannot establish a change in body fat.

## Open decisions

- Which nutrition sources cover local portions and caffeine well enough for everyday use?
- When should Bao speak up, and how much control should the person have over timing? Reminders to log a meal are settled in [the note on Claude and Bao](design/claude-and-bao.md).
