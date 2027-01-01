import { useEffect, useState } from 'react'
import type { Training } from '../supabase/functions/dadband/handler'
import type { Diary } from './diary'
import { covers, isGoing } from './feelings'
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

export function coachLine(diary: Diary, today: string, days: number | null) {
  if (diary.preferences.quiet || diary.preferences.birthday === today.slice(5)) return ''
  if (!diary.feelings) return ''
  if (diary.feelings.some(f => f.type !== 'checkup' && f.date <= today && (isGoing(f, today) || covers(f, today))))
    return 'Rest up. My whistle can wait.'
  if (days === null) return 'I’m here when you’re ready.'
  if (days === 0) return 'Good to see you today!'
  if (days < 3) return 'I’ve saved your spot.'
  return 'Sigh. I miss our little workouts.'
}

/** His pose in the basket. Three take turns, one day each, and the proud one is earned by training today. */
export function coachPicture(today: string, training: TrainingState) {
  if (typeof training !== 'string' && training.days === 0) return '/cheong-fun-proud.webp'
  const poses = ['', '-folded', '-whistle']
  return `/cheong-fun${poses[(Date.parse(today) / 86_400_000) % poses.length]}.webp`
}

/** What the Coach says from the basket when tapped. */
export function coachSays(diary: Diary, today: string, training: TrainingState) {
  // Claude's line for the day wins, unless the friends are being kept quiet or it's a birthday.
  const { quiet, birthday } = diary.preferences
  const left = diary.coachLines?.[today]
  if (left && !quiet && birthday !== today.slice(5)) return left
  if (typeof training === 'string') return trainingStatus[training]
  return coachLine(diary, today, training.days) || 'I’m here when you’re ready.'
}

// Only the open Home screen, its week sheet and the Journal share this read. Never put it in a Diary.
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
