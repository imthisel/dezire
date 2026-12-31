import type { Expense } from './types'
import { addDays, todayKey } from './expenses'
import { round, walletState, type Wallet, type WalletEntry } from './wallet'

/*
 * Deleting a wallet's history, or starting it over. Nothing here changes anything: it works out the result, so the dialog
 * can say what will go before it does.
 */

type Money = { wallet: Wallet; expenses: Expense[] }

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
/** After everything entered so far, so a balance set now already has all of it in. */
const after = ({ wallet, expenses }: Money) => Math.max(Date.now(), ...wallet.entries.map((e) => e.at + 1), ...expenses.map((e) => e.createdAt + 1))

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

/** The same accounts, all at nothing and with no history. Expenses that stay no longer come off them. */
export function startOver(money: Money, withExpenses: boolean, today = todayKey()): Money {
  const at = after(money)
  return {
    wallet: { ...money.wallet, entries: money.wallet.accounts.map((a) => ({ id: newId(), kind: 'set', account: a.id, amount: 0, note: '', date: today, at })) },
    expenses: withExpenses ? [] : money.expenses,
  }
}
