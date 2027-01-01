# Food and feelings in one diary

**Stage** — 1 January 2027. Design, not built. It adds to [the product brief](../../PRODUCT.md) and [the note on Claude and Bao](../../design/claude-and-bao.md). **Decided** means Titus chose it. **Proposed** means Claude suggested it and it can still change. All examples are made up.

## Why

The diary knows what went in. It doesn't know how the body took it. Recording both in one place lets the person look back and see whether they have patterns, such as headaches that bunch up or a season for colds.

## Decided

- **One diary, not an app inside an app.** Food and feelings share one timeline, one log button and one Claude skill.
- **Anything physical counts**, however small: a stomachache, a headache, a blocked nose. A doctor or a medical certificate isn't needed.
- **Moods don't count.** “Today sucks” isn't an entry.
- **Claude logs a feeling when it's mentioned**, even with no food in the message.
- **Claude uses feelings in its food advice**, and may tease about a meal that doesn't suit them. It logs first and doesn't keep teasing.
- **Bao never tells the person off.** He comforts.
- **The second mascot is Doctor Siu Mai.**
- **One person only**, starting now. Old records aren't needed.
- **Design by Astra, pictures by Terra, the rest by Claude.** Titus sees the screens before the rest is built.

## Approaches

| Way | For | Against |
| --- | --- | --- |
| A. A third kind of entry, beside food and drink | Least new code | A headache would be counted as a meal with its calories and price missing. It would also silence the breakfast reminder, and an older copy of the app would draw it as food. A five-day cough has nowhere to put its end. |
| **B. Its own table, joined on screen and in Claude's replies** (proposed) | Meal totals, reminders and favourites stay exactly as they are. A cough can last. | Two lists to read, and one function to join them |
| C. One general table for everything | Tidy on paper | Moves a live diary for no gain the person would see |

## What is stored (proposed)

A new table, `feelings`, built like `entries`: a text ID per person, a `details` object and `updated_at`. Its rules match too. Signed-in people reach only their own rows, and the connector's key opens only the diary it is linked to.

One row is **one bout, from start to finish**, so a five-day cough is one cough.

| Field | Meaning |
| --- | --- |
| `name` | The person's own words, such as “Sore throat” |
| `type` | `head`, `tummy`, `cold`, `ache`, `skin`, `other` or `checkup` |
| `level` | `mild`, `meh` or `awful`, at its worst. Empty for a check-up or if unknown. |
| `date`, `time` | When it started, in Singapore. The time can be unknown. |
| `last_day` | The last day it was known to be there. Starts the same as `date`. |
| `over` | Whether it has gone |
| `medicine`, `note` | Optional text |
| `doctor` | The date of a visit, if any |
| `mc_days` | Days of medical leave, if any |

**`last_day` keeps the diary honest.** If the person forgets to say a cold is gone, the year map doesn't colour in weeks that nobody confirmed. It colours only up to the last day they said it was there.

**`checkup` is for visits with nothing wrong**, such as a dentist or a health screening. Doctor's fees stay out, because the diary's spending is food and drink.

## The shared timeline

- **Today** and **Journal** show meals and feelings in one list, by time. Journal's search finds both.
- **The log button opens one sheet** with two choices at the top: “Ate something” and “Feeling something”.
- **Ongoing things sit above the list**, such as “Cough, day 3”, with two buttons: **Still there** and **Better**.
  - Still there moves `last_day` to today.
  - Better sets `over` and leaves `last_day` alone. If more than a day has passed, it asks when it last bothered them.
- **Bao asks about it once a day**, in his bubble. Keep Bao quiet, birthdays and a line from Claude all come first. After seven days without an answer he stops asking, and the buttons stay.
- **Trends gets two views**, “Food” and “Body”. Body is the year map.
- **Meal counts and totals ignore feelings.** So do meal reminders.

### The year map

- Each day takes the colour of what was there. An empty day means nothing was logged, not that the person was well.
- Choosing one type shows how bad it was, from light to dark.
- Under the map: how many bouts of each type, then the list of them.
- **Patterns are counts, never conclusions.** A weekday is mentioned only after 10 bouts, when at least half started on it: “5 of your 10 headaches started on a Monday.” With fewer, chance does it too often. In a simulation, at least half of 6 random bouts landed on one weekday 29% of the time, against 5% for 10.
- Seasons need two or three years. Until then the map says it is still learning.

### What came before

A bout of `head`, `tummy` or `skin` lists the meals and drinks from the 24 hours before it. With no start time, it lists that day and the day before. The heading says it's a list of suspects, not proof.

## The connector (proposed)

| Tool | What it does |
| --- | --- |
| `log_feeling` | Saves one bout. If the same type is still going, it saves nothing and returns that one, so Claude can update it or ask. A new request ID with `allow_another` saves a second. |
| `update_feeling` | Changes only the fields given. This covers still there, better, worse and a doctor's visit. |
| `find_feelings` | Lists bouts by date, type or name |
| `delete_feeling` | Removes one by ID and returns it |

**`log_meal`, `find_meals` and `get_totals` also return `feeling_now`**, the bouts still going. That is what makes it one diary for Claude: it sees the sore throat as it logs the ice cream, without having to remember to look. If feelings can't be read, `feeling_now` is null and the meal still saves.

Logs hold the tool's name and a code, never what was felt. Feelings are never sent to “Ask Bao online”.

## The skill (proposed)

- **Log a physical complaint straight away**, guess the type, and ask at most one question. Plain tiredness isn't logged unless the person asks.
- **Food advice weighs the feeling and the day's numbers together.** What the person likes comes first.
- **Log, then tease, once.** One tease per bout in a chat, in Doctor Siu Mai's voice: gruff but kind. None when it's awful or the day is rough.
- **Old wives' tales are labelled.** If a food rule has no evidence behind it, say so. Check a health claim before making it.
- **Serious signs end the jokes.** Neither Claude nor Doctor Siu Mai diagnoses or advises on doses. Her line is “Go see a real doctor. I am a dumpling.” In an emergency, Claude says to call 995.

## Who speaks where (proposed)

| | Where | Job |
| --- | --- | --- |
| Bao | Today, his bubble | Comfort, and the daily “Still got that cough?” |
| Doctor Siu Mai | The feelings form and the year map | Hosts them. The orange dot on her head, worn like an old-fashioned head mirror, gets redder from mild to awful. |
| Claude, in the doctor's voice | Claude app | The one tease |

She doesn't tease in BellyAbs in this version. The app can't judge a meal by itself, and Bao's rule stays safe.

## Privacy

- The repository is public. Examples, tests and screenshots use made-up people and ailments.
- Lock screens never name a feeling. This version adds no new notification.
- Feelings are in the JSON download and restore. Files from before this still restore.

## Order of work

1. Astra designs the two screens, from [the brief](../../design/body/brief.md). Terra draws Doctor Siu Mai, from [her brief](../../design/body/doctor-siu-mai.md).
2. Titus approves them.
3. Database, then connector, then app. The app and connector read the new table, so it has to exist first.
4. The skill, once the tools are live.
5. Update the product brief, whose boundaries still leave body check-ins out.

## Left out for now

Photos of medicine or certificates, sleep and stress, other people in the family, a notification asking how the person is, and pausing meal reminders on an awful day.
