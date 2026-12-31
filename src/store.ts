// The one place the app reads and saves the diary. It lives online, with a view-only copy on this device.
import { OfflineError, SignInNeeded, type Added, type Cloud, type SignInResult } from './cloud'
import { changeCopy, clearCopy, readCopy, writeCopy } from './device-copy'
import type { Diary, Entry, Preferences } from './diary'
import { moveIn } from './move-in'

let cloud: Cloud
export function useCloud(connection: Cloud): void {
  cloud = connection
}

// Counts changes, so a slow read can tell that what it fetched is already out of date.
let changes = 0

// Whose diary the app last read. Another tab may have signed in as someone else since.
let shownTo: string | undefined

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const result = await cloud.signIn(email, password)
  if (result === 'ok') {
    changes++
    shownTo = cloud.savedOwner()
    if ((await readCopy())?.owner !== cloud.savedOwner()) await clearCopy()
  }
  return result
}

export async function signOut(): Promise<void> {
  await cloud.signOut()
  shownTo = undefined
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

/** Saves online, then updates the copy, but only for the person whose diary is on screen. */
async function save(online: () => Promise<void>, change: (diary: Diary) => Diary): Promise<void> {
  const owner = cloud.savedOwner()
  if (!owner || owner !== shownTo) throw new SignInNeeded()
  await online()
  changes++
  // The copy is a convenience. A full disk must never make a meal that was saved online look unsaved.
  await changeCopy(owner, change).catch(() => {})
}

export async function putEntry(entry: Entry, favourite: boolean): Promise<void> {
  const id = favourite ? entry.name.trim().replace(/\s+/g, ' ').toLowerCase() : undefined
  await save(
    () => cloud.saveMeal(entry, id),
    (diary) => ({
      ...diary,
      entries: [...without(diary.entries, entry.id), entry],
      favourites: id ? [...without(diary.favourites, id), { ...entry, id }] : diary.favourites,
    }),
  )
}

export async function removeEntry(id: string): Promise<void> {
  await save(
    () => cloud.removeEntry(id),
    (diary) => ({ ...diary, entries: without(diary.entries, id) }),
  )
}

export async function removeFavourite(id: string): Promise<void> {
  await save(
    () => cloud.removeFavourite(id),
    (diary) => ({ ...diary, favourites: without(diary.favourites, id) }),
  )
}

export async function putPreferences(preferences: Preferences): Promise<void> {
  await save(
    () => cloud.savePreferences(preferences),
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
