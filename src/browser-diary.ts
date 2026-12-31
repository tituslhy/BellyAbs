// The diary as it was kept before it went online. Read only: it stays in this browser as it was.
import { openDB } from 'idb'
import type { Diary } from './diary'

export async function readBrowserDiary(): Promise<Diary> {
  let missing = false
  const db = await openDB('bellyabs', 1, {
    upgrade(_db, _from, _to, tx) {
      missing = true
      tx.done.catch(() => {})
      tx.abort() // there was never a diary here, so don't leave an empty one behind
    },
  }).catch((error) => {
    if (!missing) throw error
  })
  const blank = { name: '', birthday: '', quiet: false }
  if (!db) return { entries: [], favourites: [], preferences: blank }
  try {
    const tx = db.transaction(['entries', 'favourites', 'preferences'])
    const [entries, favourites, preferences] = await Promise.all([
      tx.objectStore('entries').getAll(),
      tx.objectStore('favourites').getAll(),
      tx.objectStore('preferences').get('profile'),
      tx.done,
    ])
    return { entries, favourites, preferences: preferences ?? blank }
  } finally {
    db.close()
  }
}
