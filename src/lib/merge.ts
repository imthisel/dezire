/**
 * Three-way merge of saved data (the plain JSON the account is saved as).
 *
 * `base` is the version both sides started from, `local` is this device's version and `remote` the cloud's. Whatever
 * only one side changed is taken from that side, so changes made on two devices are both kept instead of one copy
 * replacing the other. Notes changed on both keep the lines of both. Only when both changed the very same value does one win:
 * this device's (the latest edit made here).
 *
 * Built to never lose data:
 * - Lists of things with an `id` (items, expenses, tasks, goals…) are merged item by item: something added on either side
 *   is kept, and something is only removed when one side deleted it and the other didn't touch it.
 * - Something deleted on one side but changed on the other is kept (with the change).
 * - With no base (it isn't known), nothing is ever removed: the result has everything from both sides.
 */

import { mergePlain } from './mergeText'

type Obj = Record<string, unknown>
/** Where free writing is kept: changed on both sides, the lines of both are kept (names, dates and amounts pick one). */
const WRITING = new Set(['notes', 'goalNotes', 'yearNotes', 'setupNotes'])

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
/** Keys that hold a value (`undefined` counts as missing, as it does once saved). */
const keysOf = (o: Obj) => Object.keys(o).filter((k) => o[k] !== undefined)

/** Deep equality of saved data. Key order doesn't matter, and an `undefined` value is the same as no key. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i]))
  if (isObj(a)) {
    if (!isObj(b)) return false
    const ka = keysOf(a)
    return ka.length === keysOf(b).length && ka.every((k) => b[k] !== undefined && sameData(a[k], b[k]))
  }
  return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)
}

/**
 * `base` undefined: not known (or the value didn't exist in it).
 *
 * `remoteSeen`: the cloud's copy in the same form as `base` and `local` (as this version of the app reads it, see
 * seenData in store.ts). Whether the cloud changed something is decided on it, so a difference that's only in form
 * (an empty note saved as '' that reads back as no note) never counts as a change made elsewhere: that would keep
 * a moved item in its old month too, or bring back a deleted one. Values still come from `remote`, so anything this
 * version doesn't know is kept. Leave it out when `remote` is already in that form.
 */
export function merge3(base: unknown, local: unknown, remote: unknown, remoteSeen: unknown = remote, writing = false): unknown {
  // Nothing changed here compared with the cloud: the cloud's copy, as it is.
  if (sameData(local, remoteSeen)) return remote
  if (base !== undefined) {
    if (sameData(base, local)) return remote
    if (sameData(base, remoteSeen)) {
      // Only changed here. Still merged inside, to keep what's in the cloud that this version doesn't know.
      if (isObj(local) && isObj(remote)) return mergeObjects(base as Obj, local, remote, isObj(remoteSeen) ? remoteSeen : {}, writing)
      if (Array.isArray(local) && Array.isArray(remote) && Array.isArray(base)) return mergeLists(base, local, remote, Array.isArray(remoteSeen) ? remoteSeen : remote)
      return local
    }
  }
  if (isObj(local) && isObj(remote)) return mergeObjects(isObj(base) ? base : undefined, local, remote, isObj(remoteSeen) ? remoteSeen : {}, writing)
  if (Array.isArray(local) && Array.isArray(remote)) return mergeLists(Array.isArray(base) ? base : undefined, local, remote, Array.isArray(remoteSeen) ? remoteSeen : remote)
  if (writing && typeof local === 'string' && typeof remote === 'string') return mergePlain(typeof base === 'string' ? base : undefined, local, remote)
  // Both changed one value (or one deleted what the other changed): keep what's there, this device's edit first.
  return local === undefined ? remote : local
}

function mergeObjects(base: Obj | undefined, local: Obj, remote: Obj, remoteSeen: Obj, writing: boolean): Obj {
  const out: Obj = {}
  const keys = new Set([...keysOf(local), ...keysOf(remote), ...(base ? keysOf(base) : [])])
  for (const k of keys) {
    const v = merge3(base?.[k], local[k], remote[k], remoteSeen[k], writing || WRITING.has(k))
    if (v !== undefined) out[k] = v
  }
  return out
}

const idOf = (x: unknown): string | null => (isObj(x) && typeof x.id === 'string' && x.id ? x.id : null)
/** Every entry has its own id (no two the same). */
const byId = (list: unknown[]) => {
  const m = new Map<string, unknown>()
  for (const x of list) {
    const id = idOf(x)
    if (id === null || m.has(id)) return null
    m.set(id, x)
  }
  return m
}

function mergeLists(base: unknown[] | undefined, local: unknown[], remote: unknown[], remoteSeen: unknown[]): unknown[] {
  const L = byId(local)
  const R = byId(remote)
  const B = base ? byId(base) : new Map<string, unknown>()
  if (L && R && B) {
    const RS = byId(remoteSeen) ?? R
    // Order: this device's, if only it reordered; otherwise the cloud's. Anything new on the other side goes after.
    const ids = (m: Map<string, unknown>) => [...m.keys()]
    // Compared on the entries all three have, so something added or removed doesn't count as reordering.
    const shared = (m: Map<string, unknown>) => ids(m).filter((id) => B.has(id) && L.has(id) && R.has(id))
    const localReordered = !!base && sameData(shared(R), shared(B)) && !sameData(shared(L), shared(B))
    const [first, second] = localReordered ? [ids(L), ids(R)] : [ids(R), ids(L)]
    const inFirst = new Set(first)
    const order = [...first, ...second.filter((id) => !inFirst.has(id))]
    const out: unknown[] = []
    for (const id of order) {
      // An entry this version doesn't read at all (missing from the seen copy) is the cloud's as it is.
      const v = merge3(B.get(id), L.get(id), R.get(id), RS.has(id) ? RS.get(id) : R.has(id) && !L.has(id) && !B.has(id) ? undefined : R.get(id))
      if (v !== undefined) out.push(v)
    }
    return out
  }
  // Plain values (dates, names…) or entries without ids: the cloud's list, less what this device removed, plus what it added.
  const has = (list: unknown[], x: unknown) => list.some((y) => sameData(x, y))
  const out = base ? remote.filter((x) => !(has(base, x) && !has(local, x))) : [...remote]
  for (const x of local) if (!(base && has(base, x)) && !has(out, x)) out.push(x)
  // The order can be the point of the list (the side menu, the tab bar). The cloud's order is kept only when this device
  // didn't reorder (judged against the base). Reordered here, or the base isn't known: this device's order, the latest
  // edit made here, as for any value both sides changed. Anything that's only in the cloud goes after.
  const simple = (list: unknown[]) => list.every((x) => typeof x === 'string' || typeof x === 'number') && new Set(list).size === list.length
  if ([local, remote].every(simple) && (!base || simple(base))) {
    const shared = (list: unknown[]) => list.filter((x) => (!base || base.includes(x)) && local.includes(x) && remote.includes(x))
    const localReordered = !base || !sameData(shared(local), shared(base))
    const remoteReordered = !!base && !sameData(shared(remote), shared(base))
    if (localReordered || !remoteReordered) return [...local.filter((x) => out.includes(x)), ...out.filter((x) => !local.includes(x))]
  }
  return out
}
