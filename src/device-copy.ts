// A copy of the online diary, for looking back without a connection.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Diary } from './diary'

export type DeviceCopy = { owner: string; savedAt: string; diary: Diary }
interface CopyDB extends DBSchema {
  copy: { key: 'latest'; value: DeviceCopy }
}

async function withCopy<T>(run: (db: IDBPDatabase<CopyDB>) => Promise<T>): Promise<T> {
  const db = await openDB<CopyDB>('bellyabs-copy', 1, {
    upgrade(db) {
      db.createObjectStore('copy')
    },
  })
  try {
    return await run(db)
  } finally {
    db.close()
  }
}

export const readCopy = () => withCopy((db) => db.get('copy', 'latest'))
export const writeCopy = (copy: DeviceCopy) => withCopy((db) => db.put('copy', copy, 'latest'))
/** Which of the Coach’s lines came up last. Kept here because it goes when the copy goes. */
export const COACH_TURNS = 'bellyabs.coach-turns'

export const clearCopy = () => {
  try {
    localStorage.removeItem(COACH_TURNS)
  } catch {
    // Nothing to forget if it can't be reached either.
  }
  return withCopy((db) => db.clear('copy'))
}

/** Applies a change that is already saved online. Does nothing when this person has no copy yet. */
export const changeCopy = (owner: string | undefined, change: (diary: Diary) => Diary) =>
  withCopy(async (db) => {
    const tx = db.transaction('copy', 'readwrite')
    const copy = await tx.store.get('latest')
    if (copy && copy.owner === owner) await tx.store.put({ ...copy, diary: change(copy.diary) }, 'latest')
    await tx.done
  })
