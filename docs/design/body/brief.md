# Brief: Doctor Siu Mai's clinic

For Astra. One screen, one HTML file.

BellyAbs is a mobile-first diary of food, caffeine and food spending, with Bao, a cheerful little dumpling. It now records how the body feels too. The person logs by talking to Claude, so this screen is for **looking back**: what is going on now, and what the year has looked like. They may open it while feeling ill, in bed, on a phone.

## Deliver

`docs/design/body/index.html`: plain HTML and CSS, with only the script needed to switch between states. Claude will wire it into React afterwards, so keep the markup simple and name classes by what they are.

Show the phone at 390 px wide first, then how it sits on a laptop at 1120 px. Label the states so they can be compared on one page.

## Read only these

- `src/styles.css` for the type, panels, buttons and Bao's speech bubble. Link to it and reuse its classes.
- `docs/design/home/companion.png` for the look of the rest of the app.

## The look

**A little clinic: white, clean and calm, with a soft mint accent.** It doesn't use the purple background. It must still feel like the same app, so keep the fonts, the rounded panels and buttons, the speech bubble, and a small touch of BellyAbs purple, such as on links and the current tab. The navigation at the top stays as it is. Avoid anything that looks like a real hospital or a medical chart.

## The screen

It sits in Trends, behind a **Food | Clinic** switch. From the top:

1. **Doctor Siu Mai and her speech bubble**, arranged as Bao and his are on Today. A line can be up to 160 characters, so show a short one and a full one.
2. **What is going on now**, one row each: “Cough, day 3 · meh”, with **Still there** and **Better**. Show it with one, with two, and with none.
3. **The year map.** A whole year on one phone screen, without sideways scrolling.
   - **A day's colour is its type.** Two in one day split the cell. A small mark shows a doctor's visit or check-up.
   - **A whole year makes the days too small to tap.** Tapping a month opens it larger, with days at least 44 px.
   - **Empty means nothing was logged**, not “well”. Days still to come look different from empty ones.
4. **The count for each type**, which also filters the map. With one type chosen, light to dark shows mild to awful.
5. **The list**, newest first: “Headache · Tue 9 Mar · meh”. Opening one shows its details, and for head, tummy and skin, the meals from the 24 hours before it under “What came before”, with “Suspects, not proof” beside it.

States to show: nine days into the first year with two entries, a full year, and a full year with Head chosen and one entry open. The first is what the person will see for months, so make it charming and not empty.

### Colours for the types

People with the common kinds of colour blindness can tell these five apart on white, so keep them: Head `#802694`, Tummy `#eda100`, Aches `#128a6e`, Cold & flu `#4f95f5`, Skin `#dc3d4e`. Something else is a grey that suits the theme. Keep the mint accent pale, so it isn't taken for Aches. Never rely on colour alone. Put words in the theme's ink, not in these colours.

## Doctor Siu Mai

She's a siu mai in a tiny white coat with a stethoscope, gruff but kind. The orange dot on top of her head is worn like an old-fashioned doctor's head mirror, and it gets redder from mild to awful. She isn't drawn yet. Leave a plain labelled slot for a square picture with a transparent background, about the size of Bao on Today. Her coat is white too, so give the slot a pale mint backdrop. Show where the red dot's glow goes, as a layer over the picture. **Don't draw her or make any pictures.**

## Words

Short, warm and plain, in British spelling. She may grumble, but she never scolds, diagnoses or gives medical advice. Her lines to start from:

- First days of the year: “Nothing much to see yet. That's the good kind of boring.”
- Something meh: “I've seen worse. I've been steamed.”
- Something going on for a week: “A week is long enough. Go see a real doctor. I am a dumpling.”

## Rules

- Made-up entries only.
- Tap targets of at least 44 px, visible focus, real buttons and labels, and it must still work at 320 px and with large text.
- No new fonts, libraries or pictures.
- Change only `docs/design/body/index.html`. Don't touch `src/`, write to `dist/`, use port 4173, read any `.env` file, commit or push.
- Make one design, not options. Check it once in a browser at 390 px, fix what's broken, and stop.
