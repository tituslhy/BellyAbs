import { openDB, unwrap, type DBSchema, type IDBPDatabase } from 'idb'
import type { Diary, Entry, Preferences } from './diary'

interface DiaryDB extends DBSchema {
  entries: { key: string; value: Entry }
  favourites: { key: string; value: Entry }
  preferences: { key: 'profile'; value: Preferences }
}

async function withDiary<T>(run: (db: IDBPDatabase<DiaryDB>) => Promise<T>): Promise<T> {
  const db = await openDB<DiaryDB>('bellyabs', 1, {
    upgrade(db) {
      db.createObjectStore('entries', { keyPath: 'id' })
      db.createObjectStore('favourites', { keyPath: 'id' })
      db.createObjectStore('preferences')
    },
  })
  try {
    return await run(db)
  } finally {
    db.close()
  }
}

export async function readDiary(): Promise<Diary> {
  return withDiary(async (db) => {
    const tx = db.transaction(['entries', 'favourites', 'preferences'])
    const [entries, favourites, preferences] = await Promise.all([
      tx.objectStore('entries').getAll(),
      tx.objectStore('favourites').getAll(),
      tx.objectStore('preferences').get('profile'),
      tx.done,
    ])
    return {
      entries,
      favourites,
      preferences: preferences ?? { name: '', birthday: '', quiet: false },
    }
  })
}

export async function putEntry(entry: Entry, favourite: boolean): Promise<void> {
  await withDiary(async (db) => {
    if (!favourite) {
      await db.put('entries', entry)
      return
    }
    const id = entry.name.trim().replace(/\s+/g, ' ').toLowerCase()
    const tx = db.transaction(['entries', 'favourites'], 'readwrite')
    // Queue both writes synchronously. A thrown request needs an explicit rollback.
    const raw = unwrap(tx)
    try {
      raw.objectStore('entries').put(entry)
      raw.objectStore('favourites').put({ ...entry, id })
    } catch (error) {
      tx.abort()
      await tx.done.catch(() => {})
      throw error
    }
    await tx.done
  })
}

export async function removeEntry(id: string): Promise<void> {
  await withDiary((db) => db.delete('entries', id))
}

export async function removeFavourite(id: string): Promise<void> {
  await withDiary((db) => db.delete('favourites', id))
}

export async function putPreferences(prefs: Preferences): Promise<void> {
  await withDiary((db) => db.put('preferences', prefs, 'profile'))
}
