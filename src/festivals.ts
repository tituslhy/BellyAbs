import dated from './festival-dates.json'
import list from './festivals.json'
import { singaporeDay } from './training'

/** A friend's place to tap in a shared picture, in percent: left edge, top edge, width, height, and where the face is across. */
export type Place = readonly [left: number, top: number, width: number, height: number, face: number]

/** One picture of everyone, in the steamer's place on Home. */
export type Scene = Readonly<{
  picture: string
  alt: string
  /** Where Bao, Dr. Siew Mai, Har Kow and Coach Cheong Fun are, in that order. */
  places: readonly Place[]
}>

// A festival that keeps its day lists it as 'MM-DD'. One that moves has no days here: the yearly
// skill, .claude/skills/festival-dates, writes them from Singapore's official lists.
type Festival = Readonly<{ id: string; alt: string; days?: string[]; places: number[][] }>
const dates: Record<string, Record<string, string[]>> = dated

/** The festival being kept on this day in Singapore, if any. A year with no dates yet has only the fixed ones. */
export function festivalOn(now: Date): Scene | undefined {
  const day = singaporeDay(now)
  const moving = dates[day.slice(0, 4)] ?? {}
  const festivals: readonly Festival[] = list
  // A festival that moves wins if it lands on one that doesn't.
  const found = festivals.find((f) => moving[f.id]?.includes(day)) ?? festivals.find((f) => f.days?.includes(day.slice(5)))
  return found && { picture: found.id, alt: found.alt, places: found.places as unknown as Place[] }
}
