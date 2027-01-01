import type { Expense } from './types'
import { addDays, todayKey } from './expenses'
import { round, walletState, type Wallet, type WalletEntry } from './wallet'

/*
 * Deleting a wallet's history, or starting it over. Nothing here changes anything: it works out the result, so the dialog
 * can say what will go before it does.
 */

type Money = { wallet: Wallet; expenses: Expense[] }

/** After everything entered so far, so a balance set now already has all of it in. */
const after = ({ wallet, expenses }: Money) =>
  [...wallet.entries, ...expenses.map((e) => ({ at: e.createdAt, late: e.late }))].reduce((n, e) => Math.max(n, e.at + 1, (e.late ?? 0) + 1), Date.now())

/**
 * Everything before `day` deleted, with every balance staying exactly what it is: an account last counted before then
 * starts from what it held at that point. `withExpenses`: the expenses dated before it go too.
 */
export function clearBefore(money: Money, day: string, withExpenses: boolean, today = todayKey()): Money {
  const old = walletState(money.wallet, money.expenses, today)
  const expenses = withExpenses ? money.expenses.filter((e) => e.date >= day) : money.expenses
  if (!old) return { wallet: money.wallet, expenses }
  const at = after(money)
  const opening = old.accounts.filter((a) => a.set.date < day).map((a): WalletEntry => ({ ...a.set, amount: 0, note: '', date: addDays(day, -1), at }))
  const kept = [...opening, ...money.wallet.entries.filter((e) => e.date >= day)]
  // What each account is off by without what was deleted goes into the balance it starts from.
  const now = walletState({ ...money.wallet, entries: kept }, expenses, today)
  const fix = new Map(now?.accounts.map((a) => [a.set.id, (old.accounts.find((o) => o.account.id === a.account.id)?.balance ?? a.balance) - a.balance]))
  return { wallet: { ...money.wallet, entries: kept.map((e) => (fix.get(e.id) ? { ...e, amount: round(e.amount + fix.get(e.id)!) } : e)) }, expenses }
}

/**
 * Back to before anything was set: no history at all, not even the first balances. The accounts keep their names, and how
 * much is in each is asked again. Expenses that stay won't come off what's entered then.
 */
export function startOver(money: Money, withExpenses: boolean): Money {
  return { wallet: { ...money.wallet, entries: [] }, expenses: withExpenses ? [] : money.expenses }
}

/** Whether this is an account's only balance, at nothing: there's no need to show it. */
export const isBlankStart = (w: Wallet, e: { id: string; kind: string; account: string; amount: number }) =>
  e.kind === 'set' && !e.amount && !w.entries.some((x) => x.kind === 'set' && x.account === e.account && x.id !== e.id)

/**
 * Deletes a balance that was set. The one before it counts again; an account's first one leaves it starting from nothing.
 * When that was the last thing there was, it's back to before anything was set.
 */
export function removeBalance({ wallet, expenses }: Money, id: string, today = todayKey()): Wallet {
  const entry = wallet.entries.find((e) => e.id === id)
  if (!entry) return wallet
  if (wallet.entries.some((e) => e.kind === 'set' && e.account === entry.account && e.id !== id)) return { ...wallet, entries: wallet.entries.filter((e) => e.id !== id) }
  const next = { ...wallet, entries: wallet.entries.map((e) => (e.id === id ? { ...e, amount: 0, note: '' } : e)) }
  const empty = next.entries.every((e) => isBlankStart(next, e)) && !walletState(next, expenses, today)?.moves.some((m) => m.kind === 'expense')
  return empty ? { ...next, entries: [] } : next
}
