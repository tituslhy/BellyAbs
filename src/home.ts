// What the home page works out from the diary. Only dates, counts and sums, never a diagnosis.
import { shiftDate, summarise, type Entry, type Feeling } from './diary'
import { dayNumber, midSentence, ongoing } from './feelings'

const noon = (day: string) => Date.parse(day + 'T12:00:00Z')
const label = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })
const weekday = (day: string) => label(day, { weekday: 'long' })

/** Check-ups are visits with nothing wrong, and a bout can't be known before it starts. */
const bouts = (feelings: Feeling[], today: string) =>
  feelings.filter((f) => f.type !== 'checkup' && f.date <= today)

/** Today's food, by the same sums as the food page. */
export function foodToday(entries: Entry[], today: string) {
  const items = entries.filter((e) => e.date === today)
  const totals = summarise(items)
  const last = items
    .filter((e) => e.caffeine && e.caffeine > 0)
    .sort((a, b) => b.time.localeCompare(a.time))[0]
  return { count: items.length, totals, lastCaffeine: last?.time }
}

/** The bout with the latest news. The body card and the week both go by it. */
const latest = (feelings: Feeling[], today: string) =>
  bouts(feelings, today).sort((a, b) => b.last_day.localeCompare(a.last_day))[0]

export type Body =
  | { state: 'unreadable' }
  | { state: 'none' }
  | { state: 'going'; day: number; name: string; others: number }
  | { state: 'clear'; days: number; name: string; when: string }
  | { state: 'quiet'; name: string; since: string }

/** Left-out feelings couldn't be read. That must never look like being well. */
export function bodyNow(feelings: Feeling[] | undefined, today: string): Body {
  if (!feelings) return { state: 'unreadable' }
  const going = ongoing(feelings, today).filter((f) => f.date <= today)
  if (going.length)
    return { state: 'going', day: dayNumber(going[0], today), name: going[0].name, others: going.length - 1 }
  const last = latest(feelings, today)
  if (!last) return { state: 'none' }
  const end = last.last_day > today ? today : last.last_day
  // Nobody said it had gone. It only stopped counting as going on, so don't claim any clear days.
  if (!last.over) return { state: 'quiet', name: midSentence(last.name), since: label(end, { day: 'numeric', month: 'short' }) }
  const days = Math.round((noon(today) - noon(end)) / 86_400_000)
  const when =
    days === 0 ? 'today' : days <= 6 ? 'on ' + weekday(end) : 'on ' + label(end, { day: 'numeric', month: 'short' })
  return { state: 'clear', days, name: midSentence(last.name), when }
}

/** The seven days ending today. Medical bills belong to feelings, so they never reach the money here. */
export function week(entries: Entry[], feelings: Feeling[] | undefined, today: string) {
  const known = bouts(feelings ?? [], today)
  const last = latest(feelings ?? [], today)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(today, i - 6)
    const items = entries.filter((e) => e.date === date)
    const totals = summarise(items)
    return {
      date,
      logged: items.length,
      kcal: totals.kcal.value,
      kcalMissing: totals.kcal.missing, // a partly known day must not look complete
      cents: totals.cents.value,
      centsMissing: totals.cents.missing,
      bouts: known.filter((f) => f.date <= date && date <= f.last_day),
    }
  })
  // Today is only half a day, so it stays out of the average.
  const eaten = days.slice(0, 6).flatMap((d) => (d.kcal === null ? [] : [d.kcal]))
  return {
    days,
    average: eaten.length ? eaten.reduce((a, b) => a + b, 0) / eaten.length : null,
    averageMissing: days.slice(0, 6).some((d) => d.kcalMissing > 0),
    spent: summarise(entries.filter((e) => e.date >= days[0].date && e.date <= today)).cents,
    // Counted by the bout: a tummy ache over two days is one ache, and no “sick days”.
    aches: feelings ? new Set(days.flatMap((d) => d.bouts.map((f) => f.id))).size : null,
    // Going on, or never marked as gone. Either way, a week with no day marked isn't known to be well.
    unsettled: ongoing(feelings, today).find((f) => f.date <= today) ?? (last && !last.over ? last : undefined),
  }
}

/** The line under the week's heading. */
export function sickLine({ days, aches, unsettled }: ReturnType<typeof week>, today: string) {
  if (aches === null) return 'Your feelings couldn’t be loaded.'
  if (!aches) return unsettled ? `No news on the ${midSentence(unsettled.name)} this week.` : 'No aches this week.'
  const ached = days.filter((d) => d.bouts.length)
  if (ached.length === 1 && aches === 1) {
    const [{ date, bouts }] = ached
    return `One ${midSentence(bouts[0].name)}, ${date === today ? 'today' : 'on ' + weekday(date)}.`
  }
  return `${aches} ${aches === 1 ? 'ache' : 'aches'} this week.`
}
