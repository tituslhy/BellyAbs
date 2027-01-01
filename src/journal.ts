// What the Journal lists, day by day: meals and feelings from the diary, spending that isn't already one of
// those two, and workouts read live from Dad Band. Nothing here is copied or saved.
import type { Training } from '../supabase/functions/dadband/handler'
import type { Entry, Feeling } from './diary'
import { typeNames } from './feelings'
import { categories, type Expense } from './money'
import { workoutTypes } from './training'

export const journalFilters = { all: 'All', food: 'Food', body: 'Body', training: 'Training', money: 'Money' } as const
export type JournalFilter = keyof typeof journalFilters

export type Workout = Training['workouts'][number]

export type Books = { entries: Entry[]; feelings?: Feeling[]; expenses?: Expense[]; workouts?: Workout[] }

export type JournalDay = {
  date: string
  meals: Entry[]
  feelings: Feeling[]
  workouts: Workout[]
  expenses: Expense[]
}

/** Newest day first. A bout is listed once, on the day it began. */
export function journalDays(books: Books, filter: JournalFilter, search: string): JournalDay[] {
  const words = search.trim().toLowerCase()
  const found = (...text: string[]) => text.join(' ').toLowerCase().includes(words)
  const only = <T>(kind: JournalFilter, list: T[] = []) => (filter === 'all' || filter === kind ? list : [])
  const meals = only('food', books.entries).filter((e) => found(e.name, e.note))
  const feelings = only('body', books.feelings).filter((f) => found(f.name, f.note, f.medicine, typeNames[f.type]))
  const workouts = only('training', books.workouts).filter((w) =>
    found(workoutTypes[w.type], ...w.areas, ...w.moves.map((m) => m.name)))
  // Meals and medical bills already have their own rows, so money adds only what was spent on other things.
  const expenses = only('money', books.expenses).filter((e) => found(e.name, e.note, categories[e.category]))
  const dates = new Set([...meals, ...feelings, ...workouts, ...expenses].map((item) => item.date))
  return [...dates].sort((a, b) => b.localeCompare(a)).map((date) => ({
    date,
    meals: meals.filter((e) => e.date === date),
    feelings: feelings.filter((f) => f.date === date),
    workouts: workouts.filter((w) => w.date === date),
    expenses: expenses.filter((e) => e.date === date),
  }))
}
