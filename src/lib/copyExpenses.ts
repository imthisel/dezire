import type { Expense } from './types'
import { monthKeyOf, todayKey } from './expenses'
import { STARTER_ACCOUNTS, addAccount, addEntry, type Wallet } from './wallet'

/*
 * Copying expenses from one expense mode into another that already exists. Nothing here changes anything: it works out
 * what the result would be, so what the dialog shows before you confirm is exactly what happens.
 *
 * - Every copy remembers the expense it was first copied from (`copyOf`), so copying the same month again, or back to
 *   where it came from, only brings what isn't there yet.
 * - Which account paid isn't copied (each mode has its own): copies come off the mode's first account.
 * - A balance only changes by what happened after it was last counted, so an older expense would never come off it.
 *   Copies say the day they were copied (`offOn`), and come off the money then.
 */

type Side = { expenses: Expense[]; wallet: Wallet }

/** The expense a copy goes back to, through any number of copies. */
const rootOf = (e: Expense) => e.copyOf ?? e.id
/** Expenses kept before copies remembered where they came from: they kept the moment they were logged. */
const keptKey = (e: Expense) => `${e.createdAt}|${e.date}|${e.amount}`

/** The expenses of `from` that `to` doesn't have yet. */
export function notCopied(from: Expense[], to: Expense[]): Expense[] {
  const roots = new Set(to.map(rootOf))
  const kept = new Set(to.filter((e) => e.kept && !e.copyOf).map(keptKey))
  return from.filter((e) => !roots.has(rootOf(e)) && !kept.has(keptKey(e)))
}

/** Every month with expenses, newest first: how many there are, and the ones still to copy. */
export function copyMonths(from: Expense[], to: Expense[]) {
  const months = new Map<string, { month: string; count: number; fresh: number; amount: number }>()
  const fresh = new Set(notCopied(from, to))
  for (const e of from) {
    const month = monthKeyOf(e.date)
    const m = months.get(month) ?? { month, count: 0, fresh: 0, amount: 0 }
    m.count++
    if (fresh.has(e)) {
      m.fresh++
      m.amount += e.amount
    }
    months.set(month, m)
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month))
}

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

/**
 * `to` with the expenses of `from` in these months ("2027-03") added. `count`: they come off its money, which starts at
 * nothing if it wasn't tracked yet. Otherwise they're only listed.
 */
export function copyInto(from: Expense[], to: Side, months: ReadonlySet<string>, count: boolean, today = todayKey()): Side & { added: Expense[] } {
  const picked = notCopied(from, to.expenses)
    .filter((e) => months.has(monthKeyOf(e.date)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  if (!picked.length) return { ...to, added: [] }

  let wallet = to.wallet
  const isTracked = (id: string) => wallet.entries.some((e) => e.kind === 'set' && e.account === id)
  if (count && !wallet.accounts.some((a) => isTracked(a.id))) {
    const [cash] = STARTER_ACCOUNTS
    wallet = wallet.accounts.length ? addEntry(wallet, { kind: 'set', account: wallet.accounts[0].id, amount: 0 }).wallet : addAccount(wallet, cash.name, 0, cash.icon, cash.color).wallet
  }
  // No account = the first one. Said only when that one isn't tracked, or they'd come off nothing.
  const first = wallet.accounts.find((a) => isTracked(a.id))
  const account = count && first && first !== wallet.accounts[0] ? { account: first.id } : {}

  // After everything in the wallet so far, one after another so they stay in order.
  const at = wallet.entries.reduce((n, e) => Math.max(n, e.at + 1), Date.now())
  const added = picked.map(
    (e, i): Expense => ({
      id: newId(), date: e.date, amount: e.amount, name: e.name, category: e.category, place: e.place, notes: e.notes,
      ...account,
      ...(count ? { offOn: today } : { kept: true }),
      copyOf: rootOf(e),
      createdAt: at + i,
    }),
  )
  return { expenses: [...to.expenses, ...added], wallet, added }
}
