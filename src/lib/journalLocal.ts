/**
 * The journal's copy on this device (IndexedDB), so it opens at once, works without the cloud, and keeps every edit
 * until the cloud has it. Keys:
 * - `{uid}:d:{YYYY-MM-DD}` a day (with which parts aren't in the cloud yet)
 * - `{uid}:t` the format
 * - `{uid}:m:{YYYY-MM}` a month's calendar summary
 * - `{uid}:f:{YYYY-MM-DD}` the format the days before that day had (kept when the format was changed that day)
 * - `{uid}:h:{ms}-{…}` an earlier version of a part of a day, replaced by a newer edit (kept for good, see journalCloud.ts)
 * If IndexedDB refuses a write (storage full, private mode, a browser bug), it's kept in memory and tried again, and a
 * copy goes to localStorage (`dz-jfb:{key}`) so it outlives the tab; it's moved back into IndexedDB once that works.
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

// ---- Fallback copy (localStorage), for when IndexedDB won't take a write ----

const FB = 'dz-jfb:'

function fbPut(key: string, value: unknown) {
  try {
    localStorage.setItem(FB + key, JSON.stringify(value))
  } catch {
    // localStorage full too: it's still kept in memory and tried again.
  }
}

function fbGet<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(FB + key)
    return raw == null ? undefined : (JSON.parse(raw) as T)
  } catch {
    return undefined
  }
}

function fbKeys(prefix = ''): string[] {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(FB + prefix))
      .map((k) => k.slice(FB.length))
  } catch {
    return []
  }
}

function fbDrop(key: string) {
  try {
    localStorage.removeItem(FB + key)
  } catch {
    // Nothing to do.
  }
}

export async function localGet<T>(key: string): Promise<T | undefined> {
  const fb = fbGet<T>(key)
  if (fb !== undefined) return fb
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

let retry: ReturnType<typeof setTimeout> | undefined

export async function localFlush(): Promise<void> {
  clearTimeout(timer)
  // Copies left in localStorage by a write that failed before: back into IndexedDB with this one.
  for (const k of fbKeys()) if (!queue.has(k)) queue.set(k, fbGet(k))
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
    for (const [k] of items) fbDrop(k)
  } catch (e) {
    console.error('Journal: could not keep a copy on this device', e)
    // Never dropped: kept in memory (newer writes to the same key win), copied to localStorage, and tried again.
    for (const [k, v] of items)
      if (!queue.has(k)) {
        queue.set(k, v)
        fbPut(k, v)
      }
    clearTimeout(retry)
    retry = setTimeout(() => void localFlush(), 5000)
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

/** Every record of one kind (`d` days, `f` formats, `h` earlier versions) kept on this device for this account, as [day, record]. */
export async function localScan<T>(uid: string, kind: 'd' | 'f' | 'h'): Promise<[string, T][]> {
  const prefix = `${uid}:${kind}:`
  const found = new Map<string, T>(await idbScan<T>(prefix))
  // Newer copies waiting to be written (in memory or in the fallback) win over what IndexedDB has.
  for (const k of fbKeys(prefix)) found.set(k.slice(prefix.length), fbGet<T>(k) as T)
  for (const [k, v] of queue) if (k.startsWith(prefix)) found.set(k.slice(prefix.length), v as T)
  return [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

async function idbScan<T>(prefix: string): Promise<[string, T][]> {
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
