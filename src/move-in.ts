// Copies the diary that used to live only in this browser to its owner's online diary, once.
import { readBrowserDiary } from './browser-diary'
import type { Added, Cloud } from './cloud'
import type { Entry } from './diary'

const MARKER = 'bellyabs.moved'
type Marker = { owner: string; done: boolean; removed?: string[] } // removed: deleted online before the move was done

const readMarker = (storage: Storage): Marker | null => JSON.parse(storage.getItem(MARKER) ?? 'null')
const writeMarker = (storage: Storage, marker: Marker) => storage.setItem(MARKER, JSON.stringify(marker))

/** Remembers a meal or favourite deleted while the move is unfinished, so that trying again leaves it out. */
export function noteRemoved(storage: Storage, id: string, owner: string): void {
  const marker = readMarker(storage)
  if (!marker || marker.done || marker.owner !== owner) return
  writeMarker(storage, { ...marker, removed: [...(marker.removed ?? []), id] })
}

/** Returns null when there is nothing to do. The browser's own records are never changed. */
export async function moveIn(cloud: Cloud, storage: Storage): Promise<Added | null> {
  if (readMarker(storage)?.done) return null
  const diary = await readBrowserDiary()
  const { name, birthday, quiet } = diary.preferences
  if (!diary.entries.length && !diary.favourites.length && !name && !birthday && !quiet) return null

  const owner = await cloud.owner()
  const marker = readMarker(storage)
  // Whoever starts the move is the only one these meals can go to.
  if (marker && marker.owner !== owner) return null
  const removed = marker?.removed ?? []
  writeMarker(storage, { owner, done: false, removed })
  const kept = (list: Entry[]) => list.filter((item) => !removed.includes(item.id))
  const added = await cloud.addMissing(
    { ...diary, entries: kept(diary.entries), favourites: kept(diary.favourites) },
    owner,
  )
  // Refused meals would be refused again. Trying later could also bring back meals deleted since.
  writeMarker(storage, { owner, done: true })
  return added
}
