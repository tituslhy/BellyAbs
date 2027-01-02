import { singaporeDay } from './training'

/** A friend's place to tap in a shared picture, in percent: left edge, top edge, width, and where the face is across. */
export type Place = readonly [left: number, top: number, width: number, face: number]

/** One picture of everyone, in the steamer's place on Home. */
export type Scene = Readonly<{
  picture: string
  alt: string
  /** Where Bao, Dr. Siew Mai, Har Kow and Coach Cheong Fun are, in that order. */
  places: readonly [Place, Place, Place, Place]
}>

// 'MM-DD' is the same day every year.
type Festival = Scene & Readonly<{ days: readonly string[] }>

export const festivals: readonly Festival[] = [
  {
    picture: 'new-year',
    alt: 'New Year’s Day: everyone on a rooftop garden among streamers and confetti',
    days: ['01-01', '01-02'],
    places: [[34, 22, 25, 45], [4, 28, 29, 19], [71, 38, 25, 84], [60, 2, 16, 69]],
  },
]

/** The festival being kept on this day in Singapore, if any. */
export function festivalOn(now: Date): Scene | undefined {
  const monthDay = singaporeDay(now).slice(5)
  return festivals.find((festival) => festival.days.includes(monthDay))
}
