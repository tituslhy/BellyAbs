// The one place the app reads and saves the diary. It lives online, with a view-only copy on this device.
import { OfflineError, SignInNeeded, type Added, type Cloud, type SignInResult } from './cloud'
import { changeCopy, clearCopy, readCopy, writeCopy } from './device-copy'
import { withFeelings, withMoney, type Diary, type Entry, type Feeling, type Preferences } from './diary'
import type { Bill, Card, Expense } from './money'
import { moveIn, noteRemoved } from './move-in'
import { Reminders } from './reminders'

let cloud: Cloud
export let reminders: Reminders
export function useCloud(connection: Cloud): void {
  cloud = connection
  reminders = new Reminders(connection)
}

// Counts changes, so a slow read can tell that what it fetched is already out of date.
let changes = 0

// Whose diary the app last read. Another tab may have signed in as someone else since.
let shownTo: string | undefined

export async function readTraining(signal: AbortSignal) {
  const person = shownTo
  if (!person || person !== cloud.savedOwner()) throw new SignInNeeded()
  const result = await cloud.readTraining(person, signal)
  if (person !== shownTo || person !== cloud.savedOwner()) throw new SignInNeeded()
  return result
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const result = await cloud.signIn(email, password)
  if (result === 'ok') {
    changes++
    shownTo = cloud.savedOwner()
    // The login worked, even in a browser that can't keep a copy. A copy is only ever shown to its owner.
    const copy = await readCopy().catch(() => undefined)
    if (copy?.owner !== shownTo) await clearCopy().catch(() => {})
  }
  return result
}

export async function signOut(): Promise<void> {
  await reminders.off() // before the login goes, or the address can't be removed
  await cloud.signOut()
  shownTo = undefined
  changes++ // after the login is gone, so no read that starts now can bring the copy back
  await clearCopy()
}

let moving: Promise<unknown> = Promise.resolve()

/** Copies the old browser diary online, once. Returns null when there is nothing to do. */
export function moveBrowserDiary(): Promise<Added | null> {
  const move = moveIn(cloud, localStorage)
  moving = move.catch(() => {})
  return move
}

/** An unfinished move must not bring back what is deleted now. */
async function keepRemoved(id: string, owner: string): Promise<void> {
  await moving
  noteRemoved(localStorage, id, owner)
}

/** What a read couldn't get stays in the copy as it was, so one bad read doesn't wipe it. */
async function keepCopy(owner: string, diary: Diary): Promise<void> {
  const complete = diary.feelings && diary.doctorLines && diary.kowLines && diary.coachLines && diary.money?.rates
  const last = complete ? undefined : await readCopy()
  // A part the read left out has no key at all, so the spread keeps the copy's.
  const { feelings, doctorLines, kowLines, coachLines, money, newerThanCoach } = (last?.owner === owner && last.diary) || {}
  const kept = Object.fromEntries(
    Object.entries({
      feelings, doctorLines, kowLines, coachLines, money,
      // Worked out from both, so the old answer only stands while one of them is the old one too.
      ...((!diary.feelings || !diary.coachLines) && { newerThanCoach }),
    }).filter(([, part]) => part),
  ) as Partial<Diary>
  await writeCopy({
    owner,
    savedAt: new Date().toISOString(),
    diary: {
      ...kept, ...diary,
      ...(diary.money && !diary.money.rates && money?.rates && { money: { ...diary.money, rates: money.rates } }),
    },
  })
}

/** `copySavedAt` is there only when this is the device copy, which can be viewed but not changed. */
export async function readDiary(): Promise<Diary & { copySavedAt?: string }> {
  const fromCopy = async () => {
    const copy = await readCopy().catch(() => undefined)
    if (copy && copy.owner === cloud.savedOwner()) {
      shownTo = copy.owner
      return { ...copy.diary, copySavedAt: copy.savedAt }
    }
  }
  // Renewing a login can take a while to give up, so don't try when the device knows it is offline.
  if (globalThis.navigator?.onLine === false) {
    const copy = await fromCopy()
    if (copy) return copy
  }
  const before = changes
  try {
    const owner = await cloud.owner()
    const diary = await cloud.read()
    if (owner !== cloud.savedOwner()) throw new SignInNeeded()
    shownTo = owner
    if (before === changes) {
      await keepCopy(owner, diary).catch(() => {})
    }
    return diary
  } catch (error) {
    const copy = error instanceof OfflineError ? await fromCopy() : undefined
    if (copy) return copy
    throw error
  }
}

const without = <T extends { id: string }>(list: T[], id: string) => list.filter((item) => item.id !== id)

/** Saves online, then updates the copy, but only for the person whose diary is on screen. */
async function save(online: (owner: string) => Promise<void>, change: (diary: Diary) => Diary): Promise<void> {
  const owner = cloud.savedOwner()
  if (!owner || owner !== shownTo) throw new SignInNeeded()
  await online(owner)
  changes++
  // The copy is a convenience. A full disk must never make a meal that was saved online look unsaved.
  await changeCopy(owner, change).catch(() => {})
}

export async function putEntry(entry: Entry, favourite: boolean): Promise<void> {
  const id = favourite ? entry.name.trim().replace(/\s+/g, ' ').toLowerCase() : undefined
  await save(
    (owner) => cloud.saveMeal(entry, id, owner),
    (diary) => ({
      ...diary,
      entries: [...without(diary.entries, entry.id), entry],
      favourites: id ? [...without(diary.favourites, id), { ...entry, id }] : diary.favourites,
    }),
  )
}

export async function removeEntry(id: string): Promise<void> {
  await save(
    async (owner) => {
      await keepRemoved(id, owner)
      await cloud.removeEntry(id, owner)
    },
    (diary) => ({ ...diary, entries: without(diary.entries, id) }),
  )
}

export async function removeFavourite(id: string): Promise<void> {
  await save(
    async (owner) => {
      await keepRemoved(id, owner)
      await cloud.removeFavourite(id, owner)
    },
    (diary) => ({ ...diary, favourites: without(diary.favourites, id) }),
  )
}

export async function putFeeling(feeling: Feeling): Promise<void> {
  await save(
    (owner) => cloud.saveFeeling(feeling, owner),
    (diary) => withFeelings(diary, (list) => [...without(list, feeling.id), feeling]),
  )
}

export async function removeFeeling(id: string): Promise<void> {
  await save(
    (owner) => cloud.removeFeeling(id, owner),
    (diary) => withFeelings(diary, (list) => without(list, id)),
  )
}

export async function putExpense(expense: Expense): Promise<void> {
  await save(
    (owner) => cloud.saveExpense(expense, owner),
    (diary) => withMoney(diary, ({ expenses }) => ({ expenses: [...without(expenses, expense.id), expense] })),
  )
}

export async function removeExpense(id: string): Promise<void> {
  await save(
    (owner) => cloud.removeExpense(id, owner),
    (diary) => withMoney(diary, ({ expenses }) => ({ expenses: without(expenses, id) })),
  )
}

export async function putBill(bill: Bill, editing = false): Promise<void> {
  await save(
    (owner) => cloud.saveBill(bill, owner, editing),
    (diary) => withMoney(diary, ({ bills }) => ({ bills: [...without(bills, bill.id), bill] })),
  )
}

export async function removeBill(id: string): Promise<void> {
  await save(
    (owner) => cloud.removeBill(id, owner),
    (diary) => withMoney(diary, ({ bills }) => ({ bills: without(bills, id) })),
  )
}

export async function putCard(card: Card): Promise<void> {
  await save(
    (owner) => cloud.saveCard(card, owner),
    (diary) => withMoney(diary, ({ cards }) => ({ cards: [...without(cards, card.id), card] })),
  )
}

export async function putMileValue(cardId: string, value: number): Promise<void> {
  await save(
    (owner) => cloud.saveMileValue(cardId, value, owner),
    (diary) => withMoney(diary, ({ rates }) => ({
      ...(rates && { rates: rates.map((r) => (r.id === cardId ? { ...r, mileValue: value } : r)) }),
    })),
  )
}

export async function putPreferences(preferences: Preferences): Promise<void> {
  await save(
    (owner) => cloud.savePreferences(preferences, owner),
    (diary) => ({ ...diary, preferences }),
  )
}

export async function restoreDiary(diary: Diary): Promise<Added> {
  const owner = cloud.savedOwner()
  if (!owner || owner !== shownTo) throw new SignInNeeded()
  try {
    return await cloud.addMissing(diary, owner)
  } finally {
    // Even a failed restore may have added an earlier batch.
    changes++
  }
}
