# Home page (v0.2.0)

The approved design is `hub.html` beside this file: warm bamboo and cream, three dim sum friends in a steamer, three doors and one shared week. Follow its layout, colours, type and spacing. Its numbers are made up; the app shows real ones. `kow.svg` is a stand-in for Har Kow until a drawn picture is approved.

## Moving about
- Home is where the app opens. Bottom bar: Home, Trends, Log (+), Journal, You. The brand button goes Home.
- The old Today page is Bao's food page, reached from the Food card. Its look stays purple, and its calendar and everything else keep working.
- Food card opens the food page. Body card opens Trends on the Clinic side. Money card opens a small "Opening soon" screen with the mock's three bullets. Do not build any finance tracking.
- On Home, + asks "What happened?" with three choices: I ate something (the meal form), I feel something (the same add sheet, already on the feeling side), I spent something (says Har Kow isn't open yet). Elsewhere + behaves as it does now.

## Theme
- Home is warm, not purple, including its header, bottom bar, the browser theme colour and the launch colours in the manifest. Other pages keep their colours.
- Phone first. On a wide screen, keep Home a centred column about 480px wide.
- Under the name, show the version number as the app does now (not "Home page mock-up").

## The steamer
- Bao wears the outfit for the hour (`baoPicture(now)`, never the poorly picture, which has the doctor in it). Doctor Siu Mai is `doctor-siu-mai.webp`. Tapping a friend makes them speak; Bao speaks first.
- Bao says `baoMessage(...)` for today. The doctor says `doctorMessage(...)`, or "I'm here if you need me." when it returns nothing. Har Kow says "I open soon. Keep your receipts. All of them."
- Use the app's spelling, Doctor Siu Mai.

## Cards
- Food: today's kcal, with the same rules as the food page (unknown is not zero). Below it, "Caffeine N mg, last at h:mm am" when there is some, otherwise how many entries are logged today.
- Body: if something is going on (`ongoing`), the big number is its day number and the line names it. Otherwise the big number is the days since the last bout's last day, "days clear", with "Last <name> on <weekday>" (a date when older than six days). Check-ups are not bouts. No bouts yet: no number, "Nothing to report". Feelings that couldn't load must say so, never look clear.
- Money: "Opening soon", "Will use the food spending Bao already has".

## Your week, all together
- The seven days ending today.
- Food: kcal bars. A day with nothing logged has a stub and no number, never "0". A day with meals but no known kcal shows "?". The daily average uses earlier days that have a known figure, so today's half day doesn't drag it down.
- Body: a big dot for each day a bout covers, and the count of sick days. The line under the heading sums it up from the data, for example "One headache, on Wednesday." or "No sick days this week."
- Money: food spending per day and its total. Medical bills are their own total and are never counted here.
- If feelings couldn't load, the body row says so.

## Also
- Keep the calculations in a small pure module with unit tests, and update the smoke test for the new start page.
- Reduced motion switches off the hops. Buttons have real names for screen readers.
- Feelings never go in notifications.
- Update `docs/PRODUCT.md` briefly, and raise the version to 0.2.0.
