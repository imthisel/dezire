/**
 * Changes not yet in the cloud, kept on this device (IndexedDB) until they are: if the tab is closed, the phone is
 * offline or a save fails, they're merged into the account the next time it opens here, instead of being lost.
 *
 * One record per open tab (`uid:clientId`), so two tabs never write over each other's. Each holds `local` (that tab's
 * data) together with `base` (the cloud version it was built on), always written as a pair, so a merge never takes the
 * gap between them for something deleted.
 *
 * `seen: true`: `base` is the cloud version as the app that wrote the record saw it (see seenData in store.ts), so `local`
 * and `base` hold the same kinds of things, and anything newer that app didn't know is kept from the cloud. Records from
 * before (no `seen`) are merged without a base: nothing is removed, so nothing can be lost.
 */

export type PendingRecord = { uid: string; base: unknown; local: unknown; at: number; seen?: boolean; app?: string }

const DB = 'dizayr-pending'
const STORE = 'changes'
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

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const req = fn(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(req ? (req.result as T) : undefined)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

/** Keeps this tab's unsaved changes. Resolves false when the device wouldn't store them. */
export function keepPending(key: string, rec: PendingRecord): Promise<boolean> {
  return run('readwrite', (s) => s.put(rec, key)).then(
    () => true,
    (e) => {
      console.error('Could not keep unsaved changes on this device', e)
      return false
    },
  )
}

/** Forgets a tab's record once its changes are in the cloud. */
export function dropPending(key: string): Promise<void> {
  return run('readwrite', (s) => s.delete(key)).then(
    () => undefined,
    () => undefined,
  )
}

/** Every record of this account's unsaved changes on this device (from any tab, this time or before), oldest first. */
export async function pendingFor(uid: string): Promise<[string, PendingRecord][]> {
  const out: [string, PendingRecord][] = []
  try {
    // One pass in one transaction, so each key stays with its own record.
    await run('readonly', (s) => {
      const req = s.openCursor()
      req.onsuccess = () => {
        const c = req.result
        if (!c) return
        const r = c.value as PendingRecord | undefined
        if (typeof c.key === 'string' && r && r.uid === uid) out.push([c.key, r])
        c.continue()
      }
    })
  } catch {
    return []
  }
  return out.sort((a, b) => a[1].at - b[1].at)
}
