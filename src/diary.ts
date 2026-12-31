export type Entry = {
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

export type Preferences = { name: string; birthday: string; quiet: boolean }
export type Diary = {
  entries: Entry[]
  favourites: Entry[]
  preferences: Preferences
  lines?: Record<string, string> // what Claude left for Bao to say, by day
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

function newRecord(day: string) {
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

export function repeatEntry(entry: Entry, day: string): Entry {
  return { ...entry, ...newRecord(day) }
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
