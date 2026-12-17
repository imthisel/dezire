/**
 * The journal's copy on this device (IndexedDB), so it opens at once, works without the cloud, and keeps every edit
 * until the cloud has it. Keys:
 * - `{uid}:d:{YYYY-MM-DD}` a day (with which parts aren't in the cloud yet)
 * - `{uid}:t` the format
 * - `{uid}:m:{YYYY-MM}` a month's calendar summary
 * - `{uid}:f:{YYYY-MM-DD}` the format the days before that day had (kept when the format was changed that day)
 * Keys sort by date, so the last day written before another is one quick look-up.
 */

const DB = 'dizayr-journal'
const STORE = 'items'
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

export async function localGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await open()
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return undefined
  }
}

/** Writes are gathered and made together, a moment later (or at once with `localFlush`). */
const queue = new Map<string, unknown>()
let timer: ReturnType<typeof setTimeout> | undefined

export function localPut(key: string, value: unknown) {
  queue.set(key, value)
  clearTimeout(timer)
  timer = setTimeout(() => void localFlush(), 120)
}

export async function localFlush(): Promise<void> {
  clearTimeout(timer)
  if (!queue.size) return
  const items = [...queue]
  queue.clear()
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const s = tx.objectStore(STORE)
      for (const [k, v] of items) s.put(v, k)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } catch (e) {
    console.error('Journal: could not keep a copy on this device', e)
  }
}

/** Whatever hasn't been written to the device yet (still waiting in the queue), for reading before it's flushed. */
export const queued = <T,>(key: string): T | undefined => queue.get(key) as T | undefined

/** The last day before `day` kept on this device: [key, record], or null. */
export async function localPrevDay<T>(uid: string, day: string): Promise<[string, T] | null> {
  const lo = `${uid}:d:0000-00-00`
  const hi = `${uid}:d:${day}`
  // One waiting in the queue may be newer than what's stored.
  let best: [string, T] | null = null
  for (const [k, v] of queue) if (k > lo && k < hi && (!best || k > best[0])) best = [k, v as T]
  try {
    const db = await open()
    const found = await new Promise<[string, T] | null>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor(IDBKeyRange.bound(lo, hi, false, true), 'prev')
      req.onsuccess = () => resolve(req.result ? [String(req.result.key), req.result.value as T] : null)
      req.onerror = () => reject(req.error)
    })
    if (found && (!best || found[0] > best[0])) best = found
  } catch {
    // Nothing on this device.
  }
  return best ? [best[0].slice(`${uid}:d:`.length), best[1]] : null
}

/** The first format kept after `day` (the one `day` had, if the format changed since): [day it changed, record], or null. */
export async function localNextFormat<T>(uid: string, day: string): Promise<[string, T] | null> {
  const lo = `${uid}:f:${day}`
  const hi = `${uid}:f:9999-99-99`
  let best: [string, T] | null = null
  for (const [k, v] of queue) if (k > lo && k <= hi && (!best || k < best[0])) best = [k, v as T]
  try {
    const db = await open()
    const found = await new Promise<[string, T] | null>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor(IDBKeyRange.bound(lo, hi, true, false), 'next')
      req.onsuccess = () => resolve(req.result ? [String(req.result.key), req.result.value as T] : null)
      req.onerror = () => reject(req.error)
    })
    if (found && (!best || found[0] < best[0])) best = found
  } catch {
    // Nothing on this device.
  }
  return best ? [best[0].slice(`${uid}:f:`.length), best[1]] : null
}

/** Every day kept on this device for this account, as [day, record]. */
export const localDays = <T,>(uid: string) => localScan<T>(uid, 'd')

/** Every record of one kind (`d` days, `f` formats) kept on this device for this account, as [day, record]. */
export async function localScan<T>(uid: string, kind: 'd' | 'f'): Promise<[string, T][]> {
  const prefix = `${uid}:${kind}:`
  try {
    const db = await open()
    return await new Promise<[string, T][]>((resolve, reject) => {
      const out: [string, T][] = []
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor(IDBKeyRange.bound(`${prefix}0`, `${prefix}9999-99-99`))
      req.onsuccess = () => {
        const c = req.result
        if (!c) return resolve(out)
        out.push([String(c.key).slice(prefix.length), c.value as T])
        c.continue()
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return []
  }
}
