import type { Diary, Entry } from './diary'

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

function readList(items: unknown[], label: string): Entry[] {
  const ids = new Set<string>()
  return items.map((item, index): Entry => {
    const where = `${label} ${index + 1}`
    if (!isObject(item)) throw new Error(`${where} is unreadable.`)
    const { id, name, kind, date, time, portion, source, note } = item
    if (typeof id !== 'string' || !id.trim() || [...id].length > 200)
      throw new Error(`${where} needs an ID of up to 200 characters.`)
    if (ids.has(id)) throw new Error(`${where} repeats an earlier ID.`)
    ids.add(id)
    if (typeof name !== 'string' || !name.trim()) throw new Error(`${where} needs a name.`)
    if (kind !== 'food' && kind !== 'drink') throw new Error(`${where} must be food or drink.`)
    if (!realDay(date)) throw new Error(`${where} needs a valid date (YYYY-MM-DD).`)
    if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw new Error(`${where} needs a valid time (HH:MM).`)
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

  const { name, birthday, quiet } = file.preferences
  if (typeof name !== 'string' || typeof quiet !== 'boolean')
    throw new Error('Check the name and quiet setting in your preferences.')
  if (typeof birthday !== 'string' || (birthday !== '' && !realDay('2000-' + birthday)))
    throw new Error('The birthday needs a month and day (MM-DD) or a blank value.')

  return {
    entries: readList(file.entries, 'Meal'),
    favourites: readList(file.favourites, 'Favourite'),
    preferences: { name, birthday, quiet },
  }
}
