/**
 * The last whole version of the account's data this device had from the cloud (IndexedDB): the main document together with
 * every month of expenses. It opens the app offline, and saves reading every month again each time it opens.
 */
import type { MonthIndex } from './expenseMonths'

/** `data` is put together (see joinData); `months` = the revision of each month in it. */
export type PlanCopy = { uid: string; rev: number; data: unknown; months: MonthIndex }

const DB = 'dizayr-plan'
const STORE = 'copy'
let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'))
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('IndexedDB blocked'))
    })
    opening.catch(() => (opening = null))
  }
  return opening
}

/** Keeps `c`, unless another tab already kept a newer one. Resolves once it's written (or couldn't be). */
export async function keepCopy(c: PlanCopy): Promise<void> {
  try {
    const tx = (await open()).transaction(STORE, 'readwrite')
    const s = tx.objectStore(STORE)
    const req = s.get(c.uid)
    req.onsuccess = () => {
      const had = req.result as PlanCopy | undefined
      if (!had || !(had.rev > c.rev)) s.put(c, c.uid)
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
  } catch (e) {
    console.error('Could not keep the offline copy', e)
  }
}

export async function readCopy(uid: string): Promise<PlanCopy | null> {
  try {
    const s = (await open()).transaction(STORE, 'readonly').objectStore(STORE)
    return await new Promise((resolve) => {
      const req = s.get(uid)
      req.onsuccess = () => resolve((req.result as PlanCopy | undefined) ?? null)
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

/** Forgets it (signed out). */
export async function dropCopy(uid: string): Promise<void> {
  try {
    ;(await open()).transaction(STORE, 'readwrite').objectStore(STORE).delete(uid)
  } catch {
    // Nothing kept.
  }
}
