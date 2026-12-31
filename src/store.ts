// The one place the app reads and saves the diary. It lives online, with a view-only copy on this device.
import { OfflineError, type Cloud, type SignInResult } from './cloud'
import { changeCopy, clearCopy, readCopy, writeCopy } from './device-copy'
import type { Diary, Entry, Preferences } from './diary'

let cloud: Cloud
export function useCloud(connection: Cloud): void {
  cloud = connection
}

// Counts changes, so a slow read can tell that what it fetched is already out of date.
let changes = 0

/** The copy is a convenience. A full disk must never make a meal that was saved online look unsaved. */
async function updateCopy(change: (diary: Diary) => Diary): Promise<void> {
  changes++
  await changeCopy(change).catch(() => {})
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const result = await cloud.signIn(email, password)
  if (result === 'ok') {
    changes++
    const owner = await cloud.owner().catch(() => undefined)
    if ((await readCopy())?.owner !== owner) await clearCopy()
  }
  return result
}

export async function signOut(): Promise<void> {
  changes++
  await clearCopy()
  await cloud.signOut()
}

/** `copySavedAt` is there only when this is the device copy, which can be viewed but not changed. */
export async function readDiary(): Promise<Diary & { copySavedAt?: string }> {
  const fromCopy = async () => {
    const copy = await readCopy().catch(() => undefined)
    return copy && { ...copy.diary, copySavedAt: copy.savedAt }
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
    if (before === changes) {
      await writeCopy({ owner, savedAt: new Date().toISOString(), diary }).catch(() => {})
    }
    return diary
  } catch (error) {
    const copy = error instanceof OfflineError ? await fromCopy() : undefined
    if (copy) return copy
    throw error
  }
}

const without = (list: Entry[], id: string) => list.filter((item) => item.id !== id)

export async function putEntry(entry: Entry, favourite: boolean): Promise<void> {
  const id = favourite ? entry.name.trim().replace(/\s+/g, ' ').toLowerCase() : undefined
  await cloud.saveMeal(entry, id)
  await updateCopy((diary) => ({
    ...diary,
    entries: [...without(diary.entries, entry.id), entry],
    favourites: id ? [...without(diary.favourites, id), { ...entry, id }] : diary.favourites,
  }))
}

export async function removeEntry(id: string): Promise<void> {
  await cloud.removeEntry(id)
  await updateCopy((diary) => ({ ...diary, entries: without(diary.entries, id) }))
}

export async function removeFavourite(id: string): Promise<void> {
  await cloud.removeFavourite(id)
  await updateCopy((diary) => ({ ...diary, favourites: without(diary.favourites, id) }))
}

export async function putPreferences(preferences: Preferences): Promise<void> {
  await cloud.savePreferences(preferences)
  await updateCopy((diary) => ({ ...diary, preferences }))
}
