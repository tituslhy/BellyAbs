import { useEffect, useState } from 'react'
import type { Training } from '../supabase/functions/dadband/handler'
import { baoPicture } from './bao'
import { COACH_TURNS } from './device-copy'
import { shiftDate, type Diary, type Feeling } from './diary'
import { daysBetween, isGoing } from './feelings'
import { readTraining } from './store'

export type TrainingState = 'loading' | 'offline' | 'setup' | 'error' | Training
export const trainingStatus = {
  loading: 'Checking Dad Band…',
  offline: 'Workouts will show when you’re online.',
  setup: 'Dad Band isn’t connected yet.',
  error: 'Dad Band couldn’t answer. Try again later.',
}
export const workoutTypes = {
  gym: 'Gym', home: 'Home', girls: 'With kids', walk: 'Walk', bike: 'Bike', unknown: 'Unknown',
}

export type Move = Training['workouts'][number]['moves'][number]
type Set = NonNullable<Move['sets']>[number]

/** One set in a few characters: “8 × 13 kg”, “8 a side × 13 kg”, “25 s × 17.5 kg each hand”. */
export function setText({ reps, reps_per_side, seconds, kg, kg_per_hand, cut_short }: Set) {
  let count = '?'
  if (seconds !== undefined) count = seconds + ' s'
  else if (reps_per_side !== undefined) count = reps_per_side + ' a side'
  else if (reps !== undefined) count = String(reps)
  let weight = ''
  if (kg_per_hand !== undefined) weight = ` × ${kg_per_hand} kg each hand`
  else if (kg !== undefined) weight = ` × ${kg} kg`
  else if (seconds === undefined && reps_per_side === undefined) count += ' reps'
  return count + weight + (cut_short ? ' (cut short)' : '')
}

/** Every set Dad Band kept. Older workouts kept only the best one, and that has to be said. */
export function setsText({ sets, best_set_only }: Move) {
  if (sets?.length) return sets.map(setText).join(', ')
  return best_set_only ? 'Best set: ' + setText(best_set_only) : ''
}

/** Dad Band’s own words for a range. Always a range: one number would sound surer than it is. */
export const aboutKcal = ([low, high]: [low: number, high: number]) =>
  `about ${low.toLocaleString('en-SG')} to ${high.toLocaleString('en-SG')} kcal`

/** His pose in the basket. Three take turns, one day each, and the proud one is earned by training today. */
export function coachPicture(today: string, training: TrainingState) {
  if (typeof training !== 'string' && training.days === 0) return '/cheong-fun-proud.webp'
  const poses = ['', '-folded', '-whistle']
  return `/cheong-fun${poses[(Date.parse(today) / 86_400_000) % poses.length]}.webp`
}

/** Today where Dad Band and Claude keep their dates. Singapore never changes its clocks. */
export const singaporeDay = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10)

const STILL_LIFTING = 3 * 3_600_000

/**
 * Whether Bao is still at the barbell on his own page: from a workout's time until 3 hours after it ends.
 * Feeling unwell doesn't stop him, and Home never shows it. His pyjamas do.
 */
export function baoIsLifting(training: TrainingState, now: Date) {
  if (typeof training === 'string' || baoPicture(now) === '/bao-night.webp') return false
  return training.workouts.some(({ date, time, minutes_actual }) => {
    if (!time) return false
    const began = Date.parse(`${date}T${time}+08:00`)
    const since = now.getTime() - began
    return since >= 0 && since < (minutes_actual ?? 0) * 60_000 + STILL_LIFTING
  })
}

/** The Coach's own lines, by situation. The first situation that fits is the one he speaks to. */
export const builtInLines = {
  unwell: [
    'Rest up. My whistle can wait.',
    'Today’s workout: blanket. Three sets.',
    'Even noodles need to lie flat sometimes.',
    'Get better first. The dumbbells aren’t going anywhere. I checked.',
  ],
  trained: [
    'Good work. I almost smiled.',
    'Done already? Fine. I’m proud. Don’t tell Bao.',
    'You did the thing. Now go sit like a king.',
    'The dumbbells asked for a break. You win.',
  ],
  resting: [
    'Rest day also counts. I’m the coach, I decide.',
    'Muscles are cooking. Don’t open the lid.',
    'The little one thinks you can carry a house. Sounds about right.',
  ],
  nudge: [
    'That meeting could have been an email. Not your workout.',
    'Ten minutes. I’ll hold the whistle, you hold the dumbbell.',
    'Your sofa called. I told it you’re busy.',
    'Small one today? Small one still counts.',
  ],
  welcome: [
    'Oh good, you’re here. I saved your spot.',
    'Life happened. Come, we start light.',
    'No speech. Just one set, and we see how.',
  ],
  first: ['First one’s the hardest. After that, only the stairs are.'],
}
export type Group = keyof typeof builtInLines
/** Which line of each group came up last, and on what day. */
export type Turns = Partial<Record<Group, { day: string; at: number }>>

/** Something wrong now, or within the last 2 days. A check-up isn't. */
const unwellBy = (f: Feeling, day: string) =>
  f.type !== 'checkup' && f.date <= day && (isGoing(f, day) || f.last_day >= shiftDate(day, -2))

function situation(diary: Diary, day: string, training: TrainingState): Group | undefined {
  // Feelings that can't be read might be hiding a cold, so then he says nothing of his own.
  if (!diary.feelings) return
  if (diary.feelings.some((f) => unwellBy(f, day))) return 'unwell'
  if (typeof training === 'string') return
  if (training.days === null) return 'first'
  // Dad Band's count is as of its own today, which may have been just before midnight.
  const days = training.days + daysBetween(training.today, day)
  if (days <= 0) return 'trained'
  if (days <= 3) return 'resting'
  return days <= 9 ? 'nudge' : 'welcome'
}

/** What the Coach says from the basket when tapped, and whose turn that was if the line is his own. */
export function coachSays(diary: Diary, day: string, training: TrainingState, turns: Turns = {}) {
  const { quiet, birthday } = diary.preferences
  const idle: { line: string; turn?: { group: Group; at: number } } = {
    line: typeof training === 'string' ? trainingStatus[training] : 'I’m here when you’re ready.',
  }
  if (quiet || birthday === day.slice(5)) return idle
  // Claude's line for the day wins, unless something physical was logged after it.
  const left = diary.coachLines?.[day]
  const news = diary.newerThanCoach?.[day]
  if (left && !diary.feelings?.some((f) => news?.includes(f.id) && unwellBy(f, day))) return { line: left }
  const group = situation(diary, day, training)
  if (!group) return idle
  const last = turns[group]
  // The same line all day, then the next one along, so none comes back before the others have had a go.
  let at = 0
  if (last) at = (last.day === day ? last.at : last.at + 1) % builtInLines[group].length
  return { line: builtInLines[group][at], turn: { group, at } }
}

// Whose turn it is stays on this device. It is only which joke came up, not what was done.
type Store = Pick<Storage, 'getItem' | 'setItem'>

export function readTurns(storage?: Store): Turns {
  try {
    const kept = JSON.parse((storage ?? localStorage).getItem(COACH_TURNS) ?? '{}')
    return kept && typeof kept === 'object' ? kept : {}
  } catch {
    return {}
  }
}

export function keepTurn(day: string, { group, at }: { group: Group; at: number }, storage?: Store) {
  try {
    const store = storage ?? localStorage
    store.setItem(COACH_TURNS, JSON.stringify({ ...readTurns(store), [group]: { day, at } }))
  } catch {
    // A full or blocked store only means he may repeat himself.
  }
}

/** Dad Band's own focus groups, in its order. */
export const areas = ['legs', 'arms', 'chest', 'shoulders', 'back', 'core'] as const
export type Area = (typeof areas)[number]

type Workout = Exclude<TrainingState, string>['workouts'][number]
const isOuting = (w: Workout) => w.type === 'walk' || w.type === 'bike'
/** Walks and rides have a row of their own, so a ride's “legs” doesn't count as training them. */
const trained = (area: Area) => (w: Workout) => !isOuting(w) && w.areas.includes(area)
const daysOf = (workouts: Workout[]) => new Set(workouts.map((w) => w.date))

/** The body parts with the most days among these workouts, or nothing if none was trained. */
export function mostWorked(workouts: Workout[]) {
  const counts = areas.map((area) => ({ area, days: daysOf(workouts.filter(trained(area))).size }))
  const days = Math.max(...counts.map((c) => c.days))
  return days ? { areas: counts.filter((c) => c.days === days).map((c) => c.area), days } : null
}

/** What these workouts took together, and how many of them that covers. Nothing if none has an estimate. */
function moving(workouts: Workout[]) {
  const known = workouts.flatMap((w) => (w.estimated_calories ? [w.estimated_calories] : []))
  if (!known.length) return null
  const sum = (end: 0 | 1) => known.reduce((total, range) => total + range[end], 0)
  return { range: [sum(0), sum(1)] as [low: number, high: number], known: known.length, of: workouts.length }
}

const SHOWN = 14

/** Two weeks of training, `page` two-week steps back from Dad Band's today. */
export function grid(training: Exclude<TrainingState, string>, page: number) {
  const { today, workouts, earlier } = training
  const history = earlier ? [...workouts, ...earlier] : workouts
  const end = shiftDate(today, -SHOWN * page)
  const days = Array.from({ length: SHOWN }, (_, i) => shiftDate(end, i + 1 - SHOWN))
  const row = (match: (w: Workout) => boolean) => {
    const dates = [...daysOf(history.filter(match))].filter((d) => d <= today).sort((a, b) => a.localeCompare(b))
    const shown = new Set(dates.filter((d) => d >= days[0] && d <= end))
    const last = dates.at(-1)
    // null is “not yet”. undefined is not knowing, when only the last 30 days came.
    let since: number | null | undefined = earlier || training.days === null ? null : undefined
    if (last) since = daysBetween(last, today)
    return { days: shown, count: shown.size, since }
  }
  const rows = areas.map((area) => ({ area, ...row(trained(area)) }))
  // Most days first, then the more recently trained.
  rows.sort((a, b) => b.count - a.count || (a.since ?? Infinity) - (b.since ?? Infinity))
  return {
    days,
    rows,
    outings: row(isOuting),
    moving: moving(history.filter((w) => w.date >= days[0] && w.date <= end)),
    // Without the older ones, don't step back past the 30 days that came.
    older: history.some((w) => w.date < days[0]) && (!!earlier || shiftDate(days[0], -SHOWN) >= shiftDate(today, -29)),
  }
}

/**
 * The last answer, held while Dad Band is asked again, so Bao doesn't put the barbell down each time the app
 * comes back. It stays in memory only, and is dropped when `keep` is false.
 */
export function useLastAnswer(state: TrainingState, keep: boolean) {
  const [last, setLast] = useState(state)
  let held = state === 'loading' ? last : state
  if (!keep) held = 'loading'
  if (held !== last) setLast(held)
  return held
}

// Only the open Home screen, its week sheet, Bao's page and the Journal share this read. Never put it in a Diary.
export function useTraining(active: boolean, today: string, copy: boolean): TrainingState {
  const [state, setState] = useState<TrainingState>('loading')
  useEffect(() => {
    if (!active || copy) {
      setState('loading')
      return
    }
    let current: AbortController | undefined
    function refresh() {
      current?.abort()
      if (!navigator.onLine) return setState('offline')
      setState('loading')
      if (document.hidden) return
      current = new AbortController()
      const { signal } = current
      void readTraining(signal).then(
        result => { if (!signal.aborted) setState(result) },
        () => { if (!signal.aborted) setState(navigator.onLine ? 'error' : 'offline') },
      )
    }
    refresh()
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      current?.abort()
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, today, copy])
  return copy ? 'offline' : state
}
