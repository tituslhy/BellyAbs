# Brief: two screens for how the body feels

For Astra. One job, one HTML file.

BellyAbs is a mobile-first diary of food, caffeine and food spending, with Bao, a cheerful little dumpling. It is about to record how the body feels too, as part of the same diary. Design two screens that look as if they were always there. The person may open them while feeling ill, in bed, on a phone.

## Deliver

`docs/design/body/index.html`: plain HTML and CSS, with only the script needed to switch between states. Claude will wire it into React afterwards, so keep the markup simple and name classes by what they are.

Show the phone at 390 px wide first, then how each screen sits on a laptop at 1120 px. Label the states so they can be compared on one page.

## Read only these

- `src/styles.css` for the colours, type, panels and buttons. Link to it and reuse its classes.
- `src/entry.css` for how the meal form looks. The feelings form is its sibling.
- `docs/design/home/companion.png` for the overall look, which stays.
- `public/bao-company.png`, the Bao to use where he appears.

## Screen 1: “How's your body?”

It opens from the same button as logging a meal. The sheet starts with two choices, **Ate something** and **Feeling something**. Design the second one.

It has to be done in three taps on a bad day: what, how bad, save.

1. **What's complaining?** Head · Tummy · Cold & flu · Aches · Skin · Something else. A quieter seventh choice, Check-up, is for a visit with nothing wrong and hides the next question.
2. **How bad?** Mild · Meh · Awful. Each level reddens the dot on Doctor Siu Mai's head.
3. **In your own words**, one optional line, such as “Sore throat”.
4. **Since when?** Now by default, easy to change.
5. **More**, folded away: medicine, saw a doctor, days of MC, a note.

States to show: empty, filled in with Meh, and filled in with Awful and More open.

Also design the **row for something still going**, which sits above the meals on Today: “Cough, day 3”, with **Still there** and **Better**. Show it with one and with two.

## Screen 2: the body weather map

It sits in Trends, behind a **Food | Body** switch. It shows a whole year on one phone screen, without sideways scrolling.

- **A day's colour is its type.** Two in one day split the cell. A small mark shows a doctor's visit or check-up.
- **A whole year makes the days too small to tap.** Tapping a month opens it larger, with days at least 44 px.
- **Empty means nothing was logged**, not “well”. Days still to come look different from empty ones.
- **Under the map:** the count for each type, which also filters the map. With one type chosen, light to dark shows mild to awful.
- **Then the list**, newest first: “Headache · Tue 9 Mar · meh”. Opening one shows its details, and for head, tummy and skin, the meals from the 24 hours before it under “What came before”, with “Suspects, not proof” beside it.

States to show: nine days into the first year with two entries, a full year, and a full year with Head chosen and one entry open. The first is what the person will see for months, so make it charming and not empty.

### Colours

These five can be told apart by people with the common kinds of colour blindness, so keep them: Head `#802694`, Tummy `#eda100`, Aches `#128a6e`, Cold & flu `#4f95f5`, Skin `#dc3d4e`. Something else is a grey that suits the theme. Never rely on colour alone. Put words in the theme's ink, not in these colours.

## Doctor Siu Mai

The second mascot hosts both screens. She's a siu mai in a tiny white coat with a stethoscope, gruff but kind. The orange dot on top of her head is worn like an old-fashioned doctor's head mirror. She isn't drawn yet. Leave a plain labelled slot for a square picture with a transparent background, about 96 px on the form and 120 px on the map. Show where the red dot's glow goes, as a layer over the picture. **Don't draw her or make any pictures.**

## Words

Short, warm and plain, in British spelling. She and Bao never scold, and nothing here tells the person what they should have eaten. No diagnosis and no medical advice. If a line ever needs to send someone for help, hers is “Go see a real doctor. I am a dumpling.” These are starting lines and can be improved:

- Form: “Who's complaining today?”
- After saving an Awful one: “Noted. Go lie down, the diary can wait.”
- First-year map: “Nothing much to see yet. That's the good kind of boring.”

## Rules

- Made-up entries only.
- Tap targets of at least 44 px, visible focus, real buttons and labels, and it must still work at 320 px and with large text.
- No new fonts, libraries or pictures.
- Change only `docs/design/body/index.html`. Don't touch `src/`, write to `dist/`, use port 4173, read any `.env` file, commit or push.
- Make one design, not options. Check it once in a browser at 390 px, fix what's broken, and stop.
