/**
 * How expenses are kept in the cloud: one document per month (users/{uid}/expenseMonths/{YYYY-MM}), so they never fill
 * the 1 MB one document can hold. Everything else stays in the account's main document (users/{uid}).
 *
 * The main document lists the months there are, each with the revision (`rev`) it was last written with (`expenseMonths`
 * in its data). A save writes the main document and the months that changed in one transaction, so together they're always
 * one whole version, and a month whose revision is known here doesn't have to be read again.
 *
 * Only the cloud sees this: splitData() takes the saved data apart, joinData() puts it back exactly as the app reads it.
 * No imports: the server (worker/admin.ts) uses it too.
 */

type Raw = Record<string, unknown>
/** One month: the expenses of each expense mode (`main` is the main one). */
export type Month = Record<string, unknown[]>
/** The months there are, with the revision each was last written with. */
export type MonthIndex = Record<string, number>

export const MONTHS_PATH = 'expenseMonths'
const MAIN = 'main'
/** Expenses without a readable date (never made by the app) are kept together here. */
const NO_MONTH = '0000-00'

const isRaw = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const monthOf = (e: unknown) => (isRaw(e) && typeof e.date === 'string' && /^\d{4}-\d{2}-/.test(e.date) ? e.date.slice(0, 7) : NO_MONTH)
const byMonth = (list: unknown[]) => {
  // Already in order (the usual case): the same list back.
  for (let i = 1; i < list.length; i++) if (monthOf(list[i]) < monthOf(list[i - 1])) return [...list].sort((a, b) => (monthOf(a) < monthOf(b) ? -1 : monthOf(a) > monthOf(b) ? 1 : 0))
  return list
}

/** The months a main document lists, or null when its expenses are still inside it (saved before this). */
export function monthIndex(data: unknown): MonthIndex | null {
  if (!isRaw(data) || !isRaw(data.expenseMonths)) return null
  return Object.fromEntries(Object.entries(data.expenseMonths).filter(([id, rev]) => /^\d{4}-\d{2}$/.test(id) && typeof rev === 'number')) as MonthIndex
}

/** Every expense list in saved data, changed by `fn(list, mode)`. */
function mapLists(data: Raw, fn: (list: unknown[], book: string) => unknown[]): Raw {
  const out: Raw = { ...data }
  if (Array.isArray(data.expenses)) out.expenses = fn(data.expenses, MAIN)
  if (Array.isArray(data.books))
    out.books = data.books.map((b: unknown) => (isRaw(b) && typeof b.id === 'string' && b.id !== MAIN && Array.isArray(b.expenses) ? { ...b, expenses: fn(b.expenses, b.id) } : b))
  return out
}

/** Saved data with its expenses in month order, the order they come back in: the same data then always compares the same. */
export function inMonthOrder<T>(data: T): T {
  return isRaw(data) ? (mapLists(data, byMonth) as T) : data
}

/**
 * Saved data taken apart: the main document's part, and the expenses by month. The lists left in `main` are empty, not
 * missing: an older copy of the app then takes the expenses as not there, instead of sending its own old ones back up.
 */
export function splitData(data: unknown): { main: Raw; months: Map<string, Month> } {
  const months = new Map<string, Month>()
  const main = mapLists(isRaw(data) ? data : {}, (list, book) => {
    for (const e of list) {
      const id = monthOf(e)
      let m = months.get(id)
      if (!m) months.set(id, (m = {}))
      ;(m[book] ??= []).push(e)
    }
    return []
  })
  delete main.expenseMonths
  return { main, months }
}

/** The main document's data and its months, put back together. Data that was never split comes back whole as it is. */
export function joinData(data: unknown, months: Map<string, Month>): unknown {
  if (!isRaw(data) || !monthIndex(data)) return inMonthOrder(data)
  const { expenseMonths: _index, ...rest } = data
  const ids = [...months.keys()].sort()
  return inMonthOrder(
    mapLists({ ...rest, expenses: Array.isArray(rest.expenses) ? rest.expenses : [], ...(Array.isArray(rest.books) ? { books: rest.books.map((b: unknown) => (isRaw(b) && b.id !== MAIN && !Array.isArray(b.expenses) ? { ...b, expenses: [] } : b)) } : {}) }, (inside, book) => {
      const list = ids.flatMap((id) => months.get(id)![book] ?? [])
      if (!inside.length) return list
      // Expenses still in the main document as well: only the ones no month has.
      const known = new Set(list.map((e) => (isRaw(e) ? e.id : undefined)))
      return [...list, ...inside.filter((e) => !isRaw(e) || !known.has(e.id))]
    }),
  )
}

/** A month document's expenses, keeping only what is a list. */
export function readMonth(books: unknown): Month {
  return isRaw(books) ? (Object.fromEntries(Object.entries(books).filter(([, l]) => Array.isArray(l))) as Month) : {}
}
