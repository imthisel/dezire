/**
 * Three-way merge of saved data (the plain JSON the account is saved as).
 *
 * `base` is the version both sides started from, `local` is this device's version and `remote` the cloud's. Whatever
 * only one side changed is taken from that side, so changes made on two devices are both kept instead of one copy
 * replacing the other. Only when both changed the very same value does one win: this device's (the latest edit made here).
 *
 * Built to never lose data:
 * - Lists of things with an `id` (items, expenses, tasks, goals…) are merged item by item: something added on either side
 *   is kept, and something is only removed when one side deleted it and the other didn't touch it.
 * - Something deleted on one side but changed on the other is kept (with the change).
 * - With no base (it isn't known), nothing is ever removed: the result has everything from both sides.
 */

type Obj = Record<string, unknown>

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

/** `base` undefined: not known (or the value didn't exist in it). */
export function merge3(base: unknown, local: unknown, remote: unknown): unknown {
  if (sameData(local, remote)) return local
  if (base !== undefined) {
    if (sameData(base, local)) return remote
    if (sameData(base, remote)) return local
  }
  if (isObj(local) && isObj(remote)) return mergeObjects(isObj(base) ? base : undefined, local, remote)
  if (Array.isArray(local) && Array.isArray(remote)) return mergeLists(Array.isArray(base) ? base : undefined, local, remote)
  // Both changed one value (or one deleted what the other changed): keep what's there, this device's edit first.
  return local === undefined ? remote : local
}

function mergeObjects(base: Obj | undefined, local: Obj, remote: Obj): Obj {
  const out: Obj = {}
  const keys = new Set([...keysOf(local), ...keysOf(remote), ...(base ? keysOf(base) : [])])
  for (const k of keys) {
    const v = merge3(base?.[k], local[k], remote[k])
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

function mergeLists(base: unknown[] | undefined, local: unknown[], remote: unknown[]): unknown[] {
  const L = byId(local)
  const R = byId(remote)
  const B = base ? byId(base) : new Map<string, unknown>()
  if (L && R && B) {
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
      const v = merge3(B.get(id), L.get(id), R.get(id))
      if (v !== undefined) out.push(v)
    }
    return out
  }
  // Plain values (dates, names…) or entries without ids: the cloud's list, less what this device removed, plus what it added.
  const has = (list: unknown[], x: unknown) => list.some((y) => sameData(x, y))
  const out = base ? remote.filter((x) => !(has(base, x) && !has(local, x))) : [...remote]
  for (const x of local) if (!(base && has(base, x)) && !has(out, x)) out.push(x)
  return out
}
