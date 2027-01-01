import type { Money } from './money'

/** How something was paid for. All optional, and unknown stays unknown. It is kept so rewards can be worked out later. */
export type Payment = {
  method?: string | null // PayNow, cash, NETS or a card
  merchant?: string | null
  currency?: string | null // the original one, when it wasn't Singapore dollars. Amounts stay what was charged in S$.
  online?: boolean | null // paid over the internet
}

/** The record without anything about how it was paid. A usual meal isn't always paid for the same way. */
export function unpaid<T extends Payment>({ method: _, merchant: __, currency: ___, online: ____, ...record }: T) {
  return record
}

export type Entry = Payment & {
  id: string
  name: string
  kind: 'food' | 'drink'
  date: string
  time: string
  portion: number
  cents: number | null
  kcal: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  saturated_fat?: number | null // not in meals saved before it was tracked
  caffeine: number | null
  fibre: number | null
  sugar: number | null
  sodium: number | null
  cholesterol?: number | null // likewise
  source: string
  note: string
}

export const feelingTypes = ['head', 'tummy', 'cold', 'ache', 'skin', 'other', 'checkup'] as const

/** One bout of something physical, from start to finish, so a five-day cough is one of these. */
export type Feeling = Payment & {
  id: string
  name: string
  type: (typeof feelingTypes)[number] // a check-up is a visit with nothing wrong
  level: 'mild' | 'meh' | 'awful' | null // at its worst
  date: string // when it started
  time: string | null
  last_day: string // the last day it was known to be there, so a forgotten cold doesn't go on for weeks
  over: boolean
  medicine: string
  doctor: string | null // the date of a visit
  mc_days: number | null // days of medical leave
  cents?: number | null // what the person paid for it in all. Never part of food spending, and not in what Claude logged before it was tracked.
  note: string
}

/** The day they saw someone about it, if they did. A check-up is its own visit. */
export const visitDay = (feeling: Feeling) => (feeling.type === 'checkup' ? feeling.date : feeling.doctor)

export type Preferences = { name: string; birthday: string; quiet: boolean }
export type Diary = {
  entries: Entry[]
  favourites: Entry[]
  preferences: Preferences
  lines?: Record<string, string> // what Claude left for Bao to say, by day
  // Left out when they couldn't be read. That must never look like having none.
  feelings?: Feeling[]
  doctorLines?: Record<string, string> // and for Doctor Siu Mai
  kowLines?: Record<string, string> // Har Kow
  coachLines?: Record<string, string> // and Coach Cheong Fun
  newerThanCoach?: Record<string, string[]> // feelings logged, or confirmed, after that day's line for him
  money?: Money // what Har Kow keeps. Food and medical bills aren't in it.
}

/** Changes the feelings, unless they couldn't be read. One new one must not look like all there are. */
export function withFeelings<T extends Diary>(diary: T, change: (list: Feeling[]) => Feeling[]): T {
  return diary.feelings ? { ...diary, feelings: change(diary.feelings) } : diary
}

export function withMoney<T extends Diary>(diary: T, change: (money: Money) => Partial<Money>): T {
  return diary.money ? { ...diary, money: { ...diary.money, ...change(diary.money) } } : diary
}

export function localDate(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${String(now.getFullYear()).padStart(4, '0')}-${month}-${day}`
}

export function shiftDate(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + days)
  return localDate(date)
}

export function newRecord(day: string) {
  return {
    id: crypto.getRandomValues(new Uint32Array(4)).join('-'),
    date: day,
    time: new Date().toTimeString().slice(0, 5),
  }
}

export function blankEntry(day: string): Entry {
  return {
    ...newRecord(day),
    name: '',
    kind: 'food',
    portion: 1,
    cents: null,
    kcal: null,
    protein: null,
    carbs: null,
    fat: null,
    saturated_fat: null,
    caffeine: null,
    fibre: null,
    sugar: null,
    sodium: null,
    cholesterol: null,
    source: '',
    note: '',
  }
}

/** A new feeling. Its type isn't known yet, and its time is left open, because it usually began before it was logged. */
export function blankFeeling(day: string): Omit<Feeling, 'type'> {
  return {
    id: newRecord(day).id,
    name: '',
    level: null,
    date: day,
    time: null,
    last_day: day,
    over: false,
    medicine: '',
    doctor: null,
    mc_days: null,
    cents: null,
    note: '',
  }
}

export function repeatEntry(entry: Entry, day: string): Entry {
  return { ...unpaid(entry), ...newRecord(day) }
}

const metrics = [
  'kcal',
  'protein',
  'carbs',
  'fat',
  'saturated_fat',
  'caffeine',
  'cents',
  'fibre',
  'sugar',
  'sodium',
  'cholesterol',
] as const
type Totals = Record<(typeof metrics)[number], { value: number | null; missing: number }>

export function summarise(entries: Entry[]): Totals {
  const totals = {} as Totals
  for (const metric of metrics) {
    let value: number | null = null
    let missing = 0
    for (const entry of entries) {
      const amount = entry[metric]
      if (amount == null) {
        missing++
      } else {
        // Only nutrition is expressed per full serving. Cents are the amount paid.
        value = (value ?? 0) + (metric === 'cents' ? amount : amount * entry.portion)
      }
    }
    totals[metric] = { value, missing }
  }
  return totals
}
