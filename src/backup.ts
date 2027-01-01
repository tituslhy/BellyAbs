import { feelingTypes, type Diary, type Entry, type Feeling, type Payment } from './diary'
import { cardName, expenseCategories, isMethod, type Bill, type Card, type Expense, type Money } from './money'
import { readCardRates, type CardRates } from './rewards'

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

/** Not in every record, and unknown stays unknown. */
function paidBy(item: Record<string, unknown>, where: string): Payment {
  const kept: Payment = {}
  const { method, merchant, currency, online } = item
  const text = (value: unknown): value is string => typeof value === 'string' && value.length <= 200
  const code = (value: unknown): value is string => text(value) && /^[A-Z]{3}$/.test(value)
  const yesOrNo = (value: unknown): value is boolean => typeof value === 'boolean'
  /** Null is a fine answer too. */
  function checked<T>(value: unknown, fits: (value: unknown) => value is T, wrong: string): T | null {
    if (value === null || fits(value)) return value
    throw new Error(`${where} ${wrong}`)
  }
  if (method !== undefined) kept.method = checked(method, isMethod, 'has a payment method I don’t know.')
  if (merchant !== undefined) kept.merchant = checked(merchant, text, 'needs text for the shop, or none.')
  if (currency !== undefined) kept.currency = checked(currency, code, 'needs a currency such as USD, or none.')
  if (online !== undefined) kept.online = checked(online, yesOrNo, 'must say whether it was paid online, or not say.')
  return kept
}

const wholeCents = (value: unknown): value is number => nonNegative(value) && Number.isInteger(value) && value < 1e12
const month = (value: unknown): value is string => typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value)

function category(value: unknown, where: string) {
  const known = expenseCategories.find((id) => id === value)
  if (!known) throw new Error(`${where} needs a category, such as home or transport.`)
  return known
}

function readMoney(file: unknown): Money {
  if (!isObject(file) || !Array.isArray(file.expenses) || !Array.isArray(file.bills) || !Array.isArray(file.cards))
    throw new Error('The money records in this file are unreadable. Choose a BellyAbs download.')
  const expenses = readList(file.expenses, 'Expense', (item, { id, name, date }, where): Expense => {
    const { cents, note } = item
    if (!wholeCents(cents)) throw new Error(`${where} needs a cost in whole cents.`)
    if (typeof note !== 'string') throw new Error(`${where} needs text for the notes.`)
    return { id, name, category: category(item.category, where), date, cents, ...paidBy(item, where), note }
  })
  const ids = new Set<string>()
  const bills = file.bills.map((item, index): Bill => {
    const where = `Regular bill ${index + 1}`
    if (!isObject(item)) throw new Error(`${where} is unreadable.`)
    const { id, name, cents, day, from, added_through = null } = item
    if (typeof id !== 'string' || !id.trim() || [...id].length > 150 || ids.has(id)) throw new Error(`${where} needs its own ID.`)
    ids.add(id)
    if (typeof name !== 'string' || !name.trim()) throw new Error(`${where} needs a name.`)
    if (!wholeCents(cents)) throw new Error(`${where} needs a cost in whole cents.`)
    if (!(typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31))
      throw new Error(`${where} needs a day of the month.`)
    if (!month(from) || !(added_through === null || month(added_through)))
      throw new Error(`${where} needs its months (YYYY-MM).`)
    return { id, name, category: category(item.category, where), cents, day, from, ...paidBy(item, where), added_through }
  })
  const seen = new Set<string>()
  const cards = file.cards.map((item): Card => {
    const { id, name, removed } = isObject(item) ? item : {}
    const known = typeof name === 'string' ? cardName(name) : null
    if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id) || seen.has(id) || known === null)
      throw new Error('A card in this file can’t be used.')
    seen.add(id)
    return { id, name: known, ...(removed === true && { removed }) }
  })
  // Not in every file.
  if (file.rates === undefined) return { expenses, bills, cards }
  const rated = new Set<string>()
  const rates = Array.isArray(file.rates) ? file.rates.map((item): CardRates => {
    try {
      const read = readCardRates(item)
      if (rated.has(read.id)) throw new Error()
      rated.add(read.id)
      return read
    } catch {
      throw new Error('A card’s rates in this file can’t be used.')
    }
  }) : undefined
  if (!rates) throw new Error('The card rates in this file are unreadable. Choose a BellyAbs download.')
  return { expenses, bills, cards, rates }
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
    return { id, name, type, level, date, time, last_day, over, medicine, doctor, mc_days, cents, ...paidBy(item, where), note }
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
      id, name, kind, date, time, portion, cents, ...paidBy(item, where),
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
    ...('money' in file && { money: readMoney(file.money) }),
  }
}
