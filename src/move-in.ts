// Copies the diary that used to live only in this browser to its owner's online diary, once.
import { readBrowserDiary } from './browser-diary'
import type { Added, Cloud } from './cloud'

const MARKER = 'bellyabs.moved'
type Marker = { owner: string; done: boolean }

/** Returns null when there is nothing to do. The browser's own records are never changed. */
export async function moveIn(cloud: Cloud, storage: Storage): Promise<Added | null> {
  const marker: Marker | null = JSON.parse(storage.getItem(MARKER) ?? 'null')
  if (marker?.done) return null
  const diary = await readBrowserDiary()
  const { name, birthday, quiet } = diary.preferences
  if (!diary.entries.length && !diary.favourites.length && !name && !birthday && !quiet) return null

  const owner = await cloud.owner()
  // Whoever starts the move is the only one these meals can go to.
  if (marker && marker.owner !== owner) return null
  const note = (done: boolean) => storage.setItem(MARKER, JSON.stringify({ owner, done } satisfies Marker))
  note(false)
  const added = await cloud.addMissing(diary, owner)
  // Refused meals would be refused again. Trying later could also bring back meals deleted since.
  note(true)
  return added
}
