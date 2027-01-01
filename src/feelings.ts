// What the app works out from feelings. Nothing here is ever a diagnosis, only dates and counts.
import { shiftDate, type Entry, type Feeling } from './diary'

const STILL_GOING = 14 // days without news before a bout no longer counts as going on, as in the connector
const ASKING = 7 // days without an answer before Bao stops asking

export const typeNames: Record<Feeling['type'], string> = {
  head: 'Head',
  tummy: 'Tummy',
  ache: 'Aches',
  cold: 'Cold & flu',
  skin: 'Skin',
  other: 'Something else',
  checkup: 'Check-up',
}

const noon = (day: string) => Date.parse(day + 'T12:00:00Z')
export const daysBetween = (from: string, to: string) => Math.round((noon(to) - noon(from)) / 86_400_000)

export const isGoing = (feeling: Feeling, today: string) =>
  !feeling.over && feeling.type !== 'checkup' && feeling.last_day >= shiftDate(today, 1 - STILL_GOING)

const start = (feeling: Feeling) => feeling.date + (feeling.time ?? '')
export const newestFeeling = (a: Feeling, b: Feeling) => start(b).localeCompare(start(a))

/** What is bothering the person now, newest first. */
export const ongoing = (feelings: Feeling[] | undefined, today: string) =>
  (feelings ?? []).filter((feeling) => isGoing(feeling, today)).sort(newestFeeling)

/** Counts the first day as day 1. */
export const dayNumber = (feeling: Feeling, day: string) => daysBetween(feeling.date, day) + 1

/** Whether it was known to be there that day. */
export const covers = (feeling: Feeling, day: string) => feeling.date <= day && day <= feeling.last_day

/** Whether nobody can tell, without asking, when it last bothered the person. */
export const needsLastDay = (feeling: Feeling, today: string) => feeling.last_day < shiftDate(today, -1)

/** What Bao asks about today: the newest that has had no answer yet, for a week at most. */
export const toAskAbout = (feelings: Feeling[] | undefined, today: string) =>
  ongoing(feelings, today).find((f) => f.last_day < today && f.last_day >= shiftDate(today, -ASKING))

/** A name as it goes in the middle of a sentence. Names such as “IBS” keep their capitals. */
export const midSentence = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name)

export type Moment = { at: string; meal?: Entry; feeling?: Feeling }

/** One day's meals and feelings in one list, newest first. Without a time of its own, a feeling goes last. */
export function timeline(meals: Entry[], feelings: Feeling[], day: string): Moment[] {
  return [
    ...meals.map((meal) => ({ at: meal.time, meal })),
    ...feelings.map((feeling) => ({ at: (feeling.date === day && feeling.time) || '', feeling })),
  ].sort((a, b) => b.at.localeCompare(a.at))
}
