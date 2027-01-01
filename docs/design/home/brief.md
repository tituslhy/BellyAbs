# Home page (v0.2.0)

The approved look is `astra-home.png` beside this file (with `astra-add.png` and `astra-money.png`): Astra’s warm bamboo and cream page, with three dim sum friends in a steamer, three doors and one shared week, drawn from Titus’s mock-up. Take only the design from the pictures. Their numbers and lines are made up; the app shows real ones. Har Kow, CPA was drawn by Terra and is `public/har-kow.png`. The design is built in `src/HomeView.tsx` and `src/home.css`.

## Moving about

- Home is where the app opens. Bottom bar: Home, Log (+), Journal, You, in four equal columns, with the + inside the bar. The brand button goes Home. The Astra pictures show the earlier five-item bar.
- Food card opens Bao’s food page, the old Today page. Its look stays purple, and its calendar and everything else keep working.
- Body card opens Dr. Siew Mai’s own page, the clinic. Her page is white like a clinic.
- Trends is the other side of Bao’s page, with a Today | Trends switch at the top. It is about food only. Tapping a day there shows it on the Today side.
- Money card opens Har Kow’s page (see [the money pictures](../harkow/) and [the product brief](../../PRODUCT.md)). His pages are warm, like Home.
- On Home, + asks “What happened?” with three choices: I ate something (the meal form), I feel something (the same add sheet, already on the feeling side) and I spent something (opens Har Kow’s page). Elsewhere + behaves as it did before.

## Theme

- Home is warm, not purple, including its header, bottom bar, the browser theme colour and the launch colours in the manifest. The clinic is white. Other pages keep their colours.
- Phone first. On a wide screen, Home is a centred column about 480px wide.
- Under the name, show the version number.

## The steamer

- Bao and Dr. Siew Mai look and speak exactly as they do on their own pages, so the two places always agree. Both pages share one choice (`baoNow`, `doctorMessage`). That covers Bao’s outfit for the hour, a line Claude left, quiet and the birthday.
- Her pose follows how the person is, even beside a line Claude left: arms crossed once something has gone on for seven days, soup while something is going on, celebrating when it has just cleared up (today or yesterday), and otherwise her usual pose and her clipboard on alternate days. If feelings couldn’t be loaded, she stands as usual. Home, the log choices and her page share one choice (`doctorPicture`).
- When Bao is poorly, his picture already has the doctor in it. It takes both places, so she isn’t drawn twice, and tapping either side still hears that friend.
- When the doctor has nothing to say, including when Bao is kept quiet, she says “I’m here if you need me.”
- Har Kow sums up last week, and keeps to quiet and birthdays. His name badge stays above the steamer’s rim.
- Tapping a friend makes them speak. Bao speaks first.

## Cards

- Food: today’s kcal, with the same rules as the food page (unknown is not zero). Below it, the caffeine and the last time when there is some, otherwise how many entries are logged today.
- Body: if something is going on, the big number is its day number and the line names it. Otherwise it is the days clear since the last bout ended, with its name and day (a date when older than six days). A bout nobody marked as gone gets no clear days once it stops counting as going on, only “No news on the cough since 18 Dec”. Check-ups are not bouts. With no bouts there is no number, only “Nothing to report”. Feelings that couldn’t be loaded say so, and never look clear.
- Money: this month’s total, with food and medical bills under it. Unreadable books say so, and never look like zero.

## Your week, all together

- The seven days ending today.
- Food: kcal bars. A day with nothing logged has a stub and no number, never “0”. A day with meals but no known kcal shows “?”, and a partly known day is marked with “*”. The daily average uses earlier days with a known figure, so today’s half day doesn’t drag it down.
- Body: a big dot for each day a bout covers, and the count of sick days. The line under the heading sums it up from the data, for example “One headache, on Wednesday.” or “No sick days this week.” It doesn’t claim a well week while the latest bout hasn’t been marked as gone, however long ago that was.
- Money: food spending per day and its total. Medical bills are their own total and are never counted in this row. Har Kow’s pages count everything.
- The expand button opens the same seven days as a table.
- If feelings couldn’t be loaded, the body row says so.

## Also

- Keep the calculations in a small pure module with unit tests, and keep the smoke test starting from Home.
- Reduced motion switches off the hops. Buttons have real names for screen readers.
- Feelings never go in notifications.
