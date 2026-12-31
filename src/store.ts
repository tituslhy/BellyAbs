// The one place the app reads and saves the diary. It lives online, with a view-only copy on this device.
import { OfflineError, type Added, type Cloud, type SignInResult } from './cloud'
import { changeCopy, clearCopy, readCopy, writeCopy } from './device-copy'
import type { Diary, Entry, Preferences } from './diary'
import { moveIn } from './move-in'

let cloud: Cloud
export function useCloud(connection: Cloud): void {
  cloud = connection
}

// Counts changes, so a slow read can tell that what it fetched is already out of date.
let changes = 0

/** The copy is a convenience. A full disk must never make a meal that was saved online look unsaved. */
async function updateCopy(owner: string | undefined, change: (diary: Diary) => Diary): Promise<void> {
  changes++
  await changeCopy(owner, change).catch(() => {})
}

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const result = await cloud.signIn(email, password)
  if (result === 'ok') {
    changes++
    if ((await readCopy())?.owner !== cloud.savedOwner()) await clearCopy()
  }
  return result
}

export async function signOut(): Promise<void> {
  await cloud.signOut()
  changes++ // after the login is gone, so no read that starts now can bring the copy back
  await clearCopy()
}

/** Copies the old browser diary online, once. Returns null when there is nothing to do. */
export function moveBrowserDiary(): Promise<Added | null> {
  return moveIn(cloud, localStorage)
}

/** `copySavedAt` is there only when this is the device copy, which can be viewed but not changed. */
export async function readDiary(): Promise<Diary & { copySavedAt?: string }> {
  const fromCopy = async () => {
    const copy = await readCopy().catch(() => undefined)
    if (copy && copy.owner === cloud.savedOwner()) return { ...copy.diary, copySavedAt: copy.savedAt }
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
    if (before === changes && owner === cloud.savedOwner()) {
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
  const owner = cloud.savedOwner()
  await cloud.saveMeal(entry, id)
  await updateCopy(owner, (diary) => ({
    ...diary,
    entries: [...without(diary.entries, entry.id), entry],
    favourites: id ? [...without(diary.favourites, id), { ...entry, id }] : diary.favourites,
  }))
}

export async function removeEntry(id: string): Promise<void> {
  const owner = cloud.savedOwner()
  await cloud.removeEntry(id)
  await updateCopy(owner, (diary) => ({ ...diary, entries: without(diary.entries, id) }))
}

export async function removeFavourite(id: string): Promise<void> {
  const owner = cloud.savedOwner()
  await cloud.removeFavourite(id)
  await updateCopy(owner, (diary) => ({ ...diary, favourites: without(diary.favourites, id) }))
}

export async function putPreferences(preferences: Preferences): Promise<void> {
  const owner = cloud.savedOwner()
  await cloud.savePreferences(preferences)
  await updateCopy(owner, (diary) => ({ ...diary, preferences }))
}
