import { feelingTypes, type Diary, type Entry, type Feeling } from './diary'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function realDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  // Dates such as 31 April can roll into the following month.
  const day = new Date(value + 'T00:00:00Z')
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value
}

function nonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function realTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

/** Checks what every record has, and leaves the rest to `read`. */
function readList<T>(
  items: unknown[],
  label: string,
  read: (item: Record<string, unknown>, shared: { id: string; name: string; date: string }, where: string) => T,
): T[] {
  const ids = new Set<string>()
  return items.map((item, index) => {
    const where = `${label} ${index + 1}`
    if (!isObject(item)) throw new Error(`${where} is unreadable.`)
    const { id, name, date } = item
    if (typeof id !== 'string' || !id.trim() || [...id].length > 200)
      throw new Error(`${where} needs an ID of up to 200 characters.`)
    if (ids.has(id)) throw new Error(`${where} repeats an earlier ID.`)
    ids.add(id)
    if (typeof name !== 'string' || !name.trim()) throw new Error(`${where} needs a name.`)
    if (!realDay(date)) throw new Error(`${where} needs a valid date (YYYY-MM-DD).`)
    return read(item, { id, name, date }, where)
  })
}

function readFeelings(items: unknown[]): Feeling[] {
  return readList(items, 'Feeling', (item, { id, name, date }, where) => {
    const { time, last_day, over, medicine, doctor, mc_days, note } = item
    const type = feelingTypes.find((known) => known === item.type)
    const level = ([null, 'mild', 'meh', 'awful'] as const).find((known) => known === item.level)
    if (!type) throw new Error(`${where} needs a type, such as head or tummy.`)
    if (level === undefined) throw new Error(`${where} must be mild, meh, awful or unknown.`)
    if (time !== null && !realTime(time)) throw new Error(`${where} needs a valid time (HH:MM) or none.`)
    if (!realDay(last_day) || last_day < date) throw new Error(`${where} needs a last day on or after its first.`)
    if (typeof over !== 'boolean') throw new Error(`${where} must say whether it is over.`)
    if (doctor !== null && !realDay(doctor)) throw new Error(`${where} needs a valid date for the doctor, or none.`)
    if (mc_days !== null && !(nonNegative(mc_days) && Number.isInteger(mc_days)))
      throw new Error(`${where} needs whole days of medical leave, or none.`)
    if (typeof medicine !== 'string' || typeof note !== 'string')
      throw new Error(`${where} needs text for the medicine and notes.`)
    const cents = item.cents ?? null // not in every file
    if (cents !== null && !(nonNegative(cents) && Number.isInteger(cents)))
      throw new Error(`${where} needs a bill in whole cents, or none.`)
    return { id, name, type, level, date, time, last_day, over, medicine, doctor, mc_days, cents, note }
  })
}

function readMeals(items: unknown[], label: string): Entry[] {
  return readList(items, label, (item, { id, name, date }, where) => {
    const { kind, time, portion, source, note } = item
    if (kind !== 'food' && kind !== 'drink') throw new Error(`${where} must be food or drink.`)
    if (!realTime(time)) throw new Error(`${where} needs a valid time (HH:MM).`)
    if (!nonNegative(portion)) throw new Error(`${where} needs a portion of zero or more.`)
    if (typeof source !== 'string' || typeof note !== 'string')
      throw new Error(`${where} needs text for the source and notes.`)

    function amount(value: unknown, field: string) {
      if (value === null || nonNegative(value)) return value
      throw new Error(`${where} has an invalid value for ${field}.`)
    }
    const cents = amount(item.cents, 'cost')
    if (cents !== null && !Number.isInteger(cents))
      throw new Error(`${where} needs a cost in whole cents.`)
    return {
      id, name, kind, date, time, portion, cents,
      kcal: amount(item.kcal, 'energy'),
      protein: amount(item.protein, 'protein'),
      carbs: amount(item.carbs, 'carbs'),
      fat: amount(item.fat, 'fat'),
      // Older files don't have this one or cholesterol.
      saturated_fat: amount(item.saturated_fat ?? null, 'saturated fat'),
      caffeine: amount(item.caffeine, 'caffeine'),
      fibre: amount(item.fibre, 'fibre'),
      sugar: amount(item.sugar, 'sugar'),
      sodium: amount(item.sodium, 'sodium'),
      cholesterol: amount(item.cholesterol ?? null, 'cholesterol'),
      source, note,
    }
  })
}

export function parseBackup(text: string): Diary {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('Couldn’t read this file. Choose a JSON file downloaded from BellyAbs.')
  }
  if (!isObject(file) || !Array.isArray(file.entries) || !Array.isArray(file.favourites) || !isObject(file.preferences))
    throw new Error('This file needs meals, favourites and preferences. Choose a BellyAbs download.')

  // Files from before feelings were tracked don't have any.
  if ('feelings' in file && !Array.isArray(file.feelings))
    throw new Error('The feelings in this file are unreadable. Choose a BellyAbs download.')

  const { name, birthday, quiet } = file.preferences
  if (typeof name !== 'string' || typeof quiet !== 'boolean')
    throw new Error('Check the name and quiet setting in your preferences.')
  if (typeof birthday !== 'string' || (birthday !== '' && !realDay('2000-' + birthday)))
    throw new Error('The birthday needs a month and day (MM-DD) or a blank value.')

  return {
    entries: readMeals(file.entries, 'Meal'),
    favourites: readMeals(file.favourites, 'Favourite'),
    preferences: { name, birthday, quiet },
    ...(Array.isArray(file.feelings) && { feelings: readFeelings(file.feelings) }),
  }
}
