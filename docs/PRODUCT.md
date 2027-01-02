# BellyAbs

**Stage** — Product discovery. This brief describes the intended first release.

BellyAbs is a mobile-first progressive web app for someone who loves food, has little time to log it, and wants to lose body fat while understanding how much they spend on meals. A day might include kopi on the way to work, a hawker lunch and dinner shared with family. Logging should fit around those moments.

**BellyAbs should be a comforting place to open on a bad day, even with nothing to log.** Bao is company first and a coach second. He never tells the person off.

Alongside that, the goal is to make patterns visible and offer a gentle nudge when it helps. A person should be able to enjoy a favourite drink, see the numbers and move on with their day.

There are two ways into one diary. The Claude app is the main one, because Claude can reason about a meal and send the right details. BellyAbs is the second, where the person can still log, edit and add photos.

Spending on food matters as much as the food itself. Food spending covers meals and drinks, and Bao’s pages count only that. Medical bills belong to physical check-ins and have a separate total in Clinic. Har Kow, CPA keeps the whole picture: food, medical bills and everything else, including groceries. Groceries are money, never meals.

## What the first release should do

### Open on Home

The app opens on a warm home page with four friends in a steamer: Bao for food, Dr. Siew Mai for the body, Har Kow, CPA for money and Coach Cheong Fun for training. Three cards lead to Bao’s page, the doctor’s page and Har Kow’s page. A fourth card, Training, opens Dad Band. Below the cards, one week shows food, aches, food spending and training together. Bao’s page has two sides, Today and Trends. The bottom bar holds Home, Log, Journal and You. Bao and the doctor look and speak as they do on their own pages, except just after a workout, when only Bao’s page shows him lifting. From 10 pm to 5 am, Singapore time, one picture takes the steamer’s place: everyone asleep under a quilt beneath a night sky, two baby buns included. Tapping a friend still gives their line. The picture is the same when Bao is poorly, and their own pages don’t change. On festival days one picture of everyone takes the steamer’s place from 5 am to 10 pm, Singapore time, even when Bao is poorly, and they sleep as usual after that. Every festival picture keeps each one’s emblem, whatever they wear: Dr. Siew Mai’s stethoscope, Har Kow’s name tag and Coach Cheong Fun’s name. The festivals are New Year (1 and 2 January), Chinese New Year (its eve and both days), Hari Raya Puasa, Good Friday, Labour Day, Hari Raya Haji, Vesak Day, National Day, Children’s Day, Deepavali and Christmas. The dates that move come from Singapore’s Ministry of Manpower and, for Children’s Day, Ministry of Education, and are added once a year. A year that hasn’t been added shows only the fixed ones. Tapping a friend still gives their line, and outfits and the other pages don’t change. Har Kow changes outfit at the same hours as Bao: kopi and the paper from 5 am, economy rice from 11 am, the office shirt from 2 pm, batik from 6 pm and pyjamas from 10 pm, Singapore time, on Home and on his pages. Dr. Siew Mai’s pose follows how the person is, as her lines do. With no news to show, she wears her white coat only from 11 am to 6 pm, has her kopi from 5 am and is in her nightie from 6 pm, Singapore time. See [the design brief](design/home/brief.md).

### See training from Dad Band

Follow and record workouts in Dad Band. On Home, the Training card shows how long ago the last workout was, using Dad Band’s count even when the workout was months ago. A workout today says “today”. With no history, say “No workouts in Dad Band yet”.

Coach Cheong Fun stands tall, like a rolled chee cheong fun. He wears a tracksuit with his name, “coach chee cheong fun”, when relaxed and when proud of a workout. Tap him in the steamer to hear from him: gruff face, soft heart, a little Singlish. He teases meetings, sofas and dumbbells, never the person for resting, and never their body, weight or food. His own lines are fixed in the app, with no AI calls. A line Claude left for today wins, unless something physical is logged, or confirmed as still there, after it. Otherwise the first of these that fits chooses the line: unwell now or in the last 2 days (no mention of the gap), trained today, trained in the last 3 days, 4 to 9 days since, 10 days or more (warm, no guilt, no number) and no workouts yet. A line stays for the day, and none repeats until the others in its group have had a turn, as remembered on that device. Keep him quiet on birthdays, when the person asks for quiet or when feelings are unavailable. Days are counted by the date in Singapore.

Training counts workouts on each of the seven days, including multiple sessions on one day, and names the body parts worked on the most days that week. If Dad Band’s date today differs from the phone’s, say so and leave the daily counts out.

Under the week, a grid shows the last 2 weeks and can go further back. Rows are Dad Band’s focus groups (legs, arms, chest, shoulders, back, core), with walks and bike rides together in a row of their own. A filled dot means that group was trained that day, counting every area Dad Band lists for a workout. The groups trained on the most days in view come first. Each row shows that count and how long since it was last trained, or “not yet”. Tapping a day shows its workouts with the date, type, whole minutes, how the knee felt and every move with its sets. A walk with no knee rating says “Knee unknown”. Older workouts kept only the best set of a move, and are labelled that way. No scores, streaks, targets or red warnings. Empty days are just empty.

**Calories burnt stay with the training.** Dad Band estimates a range for each workout, and BellyAbs shows that range as it comes, such as “about 60 to 90 kcal”. It never works one out itself or asks for a weight. Under the grid, one line adds up the two weeks in view: “Moving, last 14 days: about 270 to 390 kcal”. When some workouts have no estimate, it says how many do, such as “from 3 of 4 workouts”, and when none has, nothing is shown. Always a range, never one figure. Keep it away from food: never beside food totals, never taken off them, and no net calories, goals or food to “earn”.

**On Bao’s page he lifts too.** From a workout’s time until 3 hours after it ends, deadlifting Bao, with two baby buns on the bar and Coach watching, takes the place of his usual picture on Today. Feeling unwell doesn’t stop it, so Home can show him poorly while his page shows him at the barbell. Home never shows this picture. His pyjamas still win from 10 pm, and a workout with no time, or workouts that can’t be read, leave him as usual.

Only the signed-in owner can see these details, and only online. Keep workouts out of the diary, device storage, caches and backups. While waiting, offline, disconnected or unable to reach Dad Band, explain what’s happening and leave the counts out. The rest of Home stays usable. See the [phone mock](design/coach/home.png).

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

Bao’s food page and Journal bring meals, drinks and physical check-ins together. The log button offers **Ate something** and **Feeling something**. On Home it asks what happened and also offers **I spent something**, which opens Har Kow’s page. A check-in can be a headache, a cold, a small ache or a routine check-up. It can include severity, timing, medicine taken, a doctor’s visit, medical leave, notes and an out-of-pocket bill. Count a zero bill as known and leave an unknown bill blank. Feelings never count as meals or silence meal reminders.

Treat one bout as one entry. **Still there** confirms it through today. **Better** keeps the last confirmed date and asks when it ended if that date was more than a day ago. Bao can gently ask once a day for up to a week without an answer. Birthday greetings, quiet and a line left for Bao take priority.

Dr. Siew Mai has her own page, reached from **Body** on Home, with ongoing bouts and the year map. It isn’t part of Trends, which covers food only. Colour only confirmed days. Empty days mean nothing was logged. Report an unavailable diary section clearly. Show medical spending for the year of the visit, or of the start if there was no visit, and count only entries with a known bill. Leave the line out while the total is zero. Keep bills out of Bao’s lines and Food trends. Tapping her there makes her shake. She says what she was saying, and has no questions yet.

For example, a cough from 30 December to 2 January is one bout. The new year shows 1 and 2 January. A S$24 visit on 2 January counts towards that year’s medical bills. A S$4 lunch that day still adds just S$4 to food spending.

Clinic reports counts without inferring causes. Mention a weekday only when at least half of ten or more bouts of the same type started on it. Exclude check-ups. For head, tummy and skin entries, show meals and drinks from the preceding 24 hours, or that day and the day before if the time is unknown. Label them “Suspects, not proof”. Dr. Siew Mai never diagnoses or advises on medicine. A daily line left for her takes precedence over her own, and **Keep Bao quiet** silences her too.

### Look back in the Journal

The Journal shows what kind of day it was, newest first: meals and drinks, physical check-ins, workouts and other spending. **All, Food, Body, Training** and **Money** filter the list, and search works within the filter.

- A workout is one line, such as “Gym, 15 min, about 60 to 90 kcal, knee good”. The calories are left out when Dad Band has no estimate. Tap it for the moves. Workouts are read live from Dad Band under the same rules as on Home, so they are never saved. If only the last 30 days could be read, the page says so.
- Money lists only what isn’t already there as a meal or a medical bill, including regular bills. Nothing is listed twice. Tap a row to change it.
- A part that can’t be read says so and is never shown as empty.

### Keep the money straight

Har Kow’s page shows this month so far, last week’s three biggest (with the rest and the total), recent spending, regular bills and a way to add by hand. A month page shows where the money went and how it was paid, and moves between months. The approved look is in [the money pictures](design/harkow/). Take only the design from them. Their numbers are made up.

Tapping Har Kow on his page (not the month page) makes him shake and offers three questions, answered for the month so far: **food**, **each saved card** and **where it went by category**. The figures are worked out like the page’s own. Card lines follow **Include regular bills**, and show what bills put on a card when they are left out. The category answer always lists everyday spending and regular bills apart. The questions are fixed in the app, with no AI calls.

- **Nothing is entered twice.** Food is read from the meals and medical bills from check-ins, as they are now. Changing or deleting one in the app or through Claude changes the money too. Neither is ever stored as a separate expense. A medical bill counts on the day of the visit, or the start if there was none. The money pages don’t say what was wrong.
- **Categories:** Food & drinks, Home & bills, Family & kids, Transport, Groceries, Shopping, Medical bills and Fun. They are listed in one place, `src/money.ts`. Food and medical bills can’t be picked by hand.
- **How it was paid:** PayNow, cash, NETS or a credit card, on meals, medical bills, other spending and regular bills. It is optional, and unknown stays unknown. The person can save card nicknames under You, never numbers. Renaming a card keeps what it paid for, and a removed one still names the past. A repeated meal or favourite doesn’t assume it was paid the same way.
- **Where it was paid:** any spend can also keep the shop, whether it was paid online and the original currency if it wasn’t Singapore dollars. Amounts stay what was charged in Singapore dollars. The app asks for the shop and online or in person once a card is picked, both optional, and unknown stays unknown. Claude passes these when told and never guesses. The app has no currency field yet.
- **Regular bills** are set up once and add themselves each month, on their day or the month’s last. Each month is added once, and a deleted month stays deleted. A new bill starts this month unless its day has passed. Logging by hand what a bill covers, or setting up a bill for what is already logged, gets a warning first. Restoring a file brings a bill back from the current month, so months since the file was made are never written as paid.
- **Regular bills are left out of Har Kow’s sums unless asked for**, so the first of a month doesn’t open on rent. This covers this month so far, last week’s biggest, the month page, his line and the Money card on Home. **Include regular bills** on the money pages adds them back, and it starts off again each time the app is opened. Nothing is hidden from recent entries, the list of regular bills or the Journal, and card rewards always count them. Only payments a regular bill added count as one: something logged by hand is everyday spending. A month with only bills says so rather than looking empty. Claude’s month and week totals still include them.
- **Shared bills** that aren’t meals are logged as the person’s share. Meals keep the food rule: record what was actually paid.
- **Har Kow** is cheeky and never scolding, says only what the books support and keeps to **Keep Bao quiet** and birthdays. He compares months only when the later one is over, something was logged in it and something was logged in the first week of the earlier one. Meals and regular bills don’t count as logging.
- A meal with no price makes a total a minimum, and the page says so. If the books can’t be read, it says they are unavailable, never S$0.

For example, July has a S$8 lunch, a S$45 clinic visit and S$1,000 rent: the month is S$1,053, of which food is S$8. Correct the lunch to S$9.50 and the month becomes S$1,054.50 with nothing else to change.

### Get more out of the cards

Har Kow estimates the cashback or miles each card gave in a month, how far it is from a minimum spend and how much of each bonus cap is used, and answers **Which card next?** for a kind of spend: eating out, food delivery, groceries, online shopping, rides, bus and MRT, petrol, overseas or anything else.

- **Every figure is an estimate** from what was logged, shown with the date the rates were checked. Banks go by how a shop is registered with them and by the day a purchase posts. Spending with an unnamed card, or with no way of paying noted, counts for no card, and the page says how much.
- **Rules live in the diary, not the code.** Each card’s rates, caps, minimums and exclusions are saved to the person’s own diary through Claude, with a month they start from, so a bank’s change doesn’t rewrite earlier months. Claude saves only rules the person gave or that were checked on the bank’s current terms. The app has one general way of reading them, and the repository holds made-up cards only.
- **Miles against cashback:** a mile counts as S$0.015 until the person changes it, per card, and the value used is shown. A foreign transaction fee comes off what a card is worth overseas.
- **No pushing to spend.** A card that earns more only after its minimum shows both figures and what is still needed. Har Kow’s tip says a cap is full or a minimum is reached, follows **Keep Bao quiet** and birthdays, and never asks anyone to spend more.
- If the rates can’t be read, rewards say they are unavailable and the money pages carry on.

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

Longer conversations happen in the Claude app, using the person's existing subscription. Claude can also leave a line for the day for Bao, Dr. Siew Mai, Har Kow or Coach Cheong Fun to say in BellyAbs. It replaces their own line, unless the friends are kept quiet or it’s a birthday. Har Kow’s carry no exact amounts, and the Coach’s never guilt-trip.

**Birthday mode** gives the person a day off from coaching. On the configured birthday, offer a warm greeting, keep logging and numbers available, and pause unsolicited nutrition and spending nudges. Resume gently the next day without a catch-up lecture.

For example, with a birthday of **14 July**, a drink logged that day still contributes to totals. Bao can put on a party hat, wish the person a happy birthday and leave it there.

## Boundaries

Keep the diary online behind the person's login, including spending. Without an internet connection, the person can view the diary, and logging waits until they are back online. The sign-in page shows the four friends in a studio portrait, hung slightly crooked like every one from the 90s. Make it clear what leaves the device for AI processing and share only the context needed for the request. Include physical check-ins, medical bills, expenses, regular bills and card nicknames and card rates in the private diary download and restore, and in the offline view. Leave them out of online meal estimates and notifications. Meal costs come from entries. The app should work independently of bank connections and Apple Health.

Mood, sleep, stress and energy check-ins, weight logging and body fat measurements are outside the first release. Fat loss is a personal goal. Meal records alone cannot establish a change in body fat.

## Open decisions

- A way to note the original currency in the app, for cards that pay differently on foreign spending. Claude can already record it.
- Which nutrition sources cover local portions and caffeine well enough for everyday use?
- When should Bao speak up, and how much control should the person have over timing? Reminders to log a meal are settled in [the note on Claude and Bao](design/claude-and-bao.md).
