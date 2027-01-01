import type { Expense, WalletLink } from './types'
import { moneyDay, round, type Wallet, type WalletAccount, type WalletEntry } from './wallet'
import type { MonthCalc } from './calc'

/*
 * What a Wants mode is compared with: the real money in the accounts it follows (see `ModeInfo.wallet`), month by month.
 *
 * The plan says: total earned − total spent = money left. The wallet is worked out the same way, so they always
 * agree with each other: `balance` is what the accounts hold, `out` is everything that left them, and `earned` is the two
 * together (what was there when tracking began + everything that came in since).
 *
 * In one month:
 * - made  = money added + moved in from accounts it doesn't follow + a recount that found more
 * - spent = expenses + money taken out + moved to accounts it doesn't follow + a recount that found less
 * What an account held when it was first set isn't "made" that month: it was already yours. Money put in on a day before
 * that still counts in its own month: the account is then taken to have held, until its first count, what that count says
 * less what was already in it.
 */

export interface WalletMonth {
  /** Came in during the month */
  made: number
  /** Left during the month */
  spent: number
  /** Everything that came in up to the end of the month, with what was there at the start */
  earnedTotal: number
  /** Everything that left up to the end of the month */
  spentTotal: number
  /** In the accounts at the end of the month (this month: now) */
  balance: number
}

export interface WalletMonths {
  /** The accounts followed that still exist and are being tracked */
  accounts: WalletAccount[]
  /** Every account tracked is followed */
  all: boolean
  /** The first month with a count, or with money in or out that was entered ("2027-03"), and this month. Nothing is known outside them. */
  start: string
  now: string
  months: Map<string, WalletMonth>
  /**
   * Every expense logged in each month, whichever account paid: the same total as the Expenses page. This is what a
   * month's budget is held against, so it also covers months before the money was tracked.
   */
  expenses: Map<string, number>
  balance: number
}

const nextMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/**
 * The times an account was counted, oldest day first. One that was replaced by a later count dated before it no longer
 * says anything, so the last one left is always the one its balance is worked out from (see walletState).
 */
function countsOf(entries: WalletEntry[], account: string, today: string) {
  const sets = entries.filter((e) => e.kind === 'set' && e.account === account).map((e) => (e.date > today ? { ...e, date: today } : e))
  return sets.filter((s) => !sets.some((t) => t.at > s.at && t.date < s.date))
}

/** One change to one account: money in or out (`by`), or a count (`to`). `flow`: it crossed the edge of what's followed. `late`: see WalletEntry. */
type Step = { date: string; at: number; by: number; to?: number; flow: boolean; late?: number; /** Money in, out or moved, not an expense */ entered?: boolean }

/** The followed accounts, month by month. `picked` empty = all of them. null = none of them is tracked (any more). */
export function walletMonths(w: Wallet, expenses: Expense[], picked: string[], today: string): WalletMonths | null {
  const tracked = w.accounts.filter((a) => w.entries.some((e) => e.kind === 'set' && e.account === a.id))
  const accounts = picked.length ? tracked.filter((a) => picked.includes(a.id)) : tracked
  if (!accounts.length) return null
  const followed = new Set(accounts.map((a) => a.id))
  const main = w.accounts[0].id

  const steps = new Map<string, Step[]>(accounts.map((a) => [a.id, countsOf(w.entries, a.id, today).map((s) => ({ date: s.date, at: s.at, by: 0, to: s.amount, flow: false }))]))
  const push = (account: string | undefined, s: Step) => void (account && s.date <= today && steps.get(account)?.push(s))
  for (const e of w.entries) {
    if (e.kind === 'set') continue
    const step = { date: e.date, at: e.at, late: e.late, entered: true }
    if (e.kind === 'add') push(e.account, { ...step, by: e.amount, flow: true })
    else if (e.kind === 'out') push(e.account, { ...step, by: -e.amount, flow: true })
    else {
      push(e.account, { ...step, by: -e.amount, flow: !followed.has(e.to ?? '') })
      push(e.to, { ...step, by: e.amount, flow: !followed.has(e.account) })
    }
  }
  const logged = new Map<string, number>()
  for (const e of expenses) logged.set(e.date.slice(0, 7), round((logged.get(e.date.slice(0, 7)) ?? 0) + e.amount))
  // Kept from another expense mode: never paid from this one's money.
  for (const e of expenses) if (!e.kept) push(e.account || main, { date: moneyDay(e), at: e.createdAt, by: -e.amount, flow: true, late: e.late })

  const made = new Map<string, number>()
  const spent = new Map<string, number>()
  const add = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n)
  /** How much each account's balance changed in each month (from nothing, before it was first counted) */
  const change = new Map<string, number>()
  let start = today.slice(0, 7)

  for (const all of steps.values()) {
    // The same order balances are worked out in: by day, then as entered. A count goes last on a tie.
    all.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at || (a.to === undefined ? -1 : 1))
    const opened = all.find((s) => s.to !== undefined)!.date
    // Fixing it the day it was opened is still saying what it started with: only that day's last count says so.
    const count = all.filter((s) => s.to !== undefined && s.date === opened).at(-1)!
    const list = all.filter((s) => s.to === undefined || s.date !== opened || s === count)
    const at = list.indexOf(count)
    if (opened.slice(0, 7) < start) start = opened.slice(0, 7)
    // What it held before anything entered for it: the first count, less what that amount already had in it.
    const inCount = list.slice(0, at).reduce((n, s) => ((s.late ?? 0) > count.at ? n : n + s.by), 0)
    let balance = Math.max(Math.min(0, count.to!), count.to! - inCount)
    add(change, list[0].date.slice(0, 7), balance)
    const recounted = new Map<string, number>()
    for (const [i, s] of list.entries()) {
      const key = s.date.slice(0, 7)
      if (s.to !== undefined) {
        // What was entered after this count for a day before it isn't in the amount counted.
        const to = list.slice(0, i).reduce((n, x) => (x.to === undefined && (x.late ?? 0) > s.at ? n + x.by : n), s.to)
        // (The first count only differs when more came in before it than it found: the rest went out unlogged.)
        add(recounted, key, to - balance)
        add(change, key, to - balance)
        balance = to
        continue
      }
      if (s.flow) add(s.by > 0 ? made : spent, key, Math.abs(s.by))
      add(change, key, s.by)
      balance += s.by
    }
    // Recounts in one month cancel out, so a mistyped balance fixed right after leaves nothing behind.
    for (const [key, n] of recounted) if (Math.abs(n) >= 0.005) add(n > 0 ? made : spent, key, Math.abs(n))
  }

  const now = today.slice(0, 7)
  const months = new Map<string, WalletMonth>()
  // Expenses from before the money was tracked don't stretch it back (what came in then isn't known), unless they come off it.
  for (const list of steps.values()) for (const s of list) if ((s.entered || s.late) && s.date.slice(0, 7) < start) start = s.date.slice(0, 7)
  let balance = 0
  let out = 0
  for (const [key, n] of spent) if (key < start) out += n
  for (const [key, n] of change) if (key < start) balance += n
  for (let key = start; key <= now; key = nextMonth(key)) {
    balance += change.get(key) ?? 0
    out += spent.get(key) ?? 0
    months.set(key, {
      made: round(made.get(key) ?? 0),
      spent: round(spent.get(key) ?? 0),
      earnedTotal: round(balance + out),
      spentTotal: round(out),
      balance: round(balance),
    })
  }
  return { accounts, all: accounts.length === tracked.length, start, now, months, expenses: logged, balance: round(balance) }
}

/** Cleans up a mode's wallet choice from a backup file, the cloud or this browser. undefined = none. */
export function parseWalletLink(raw: unknown): WalletLink | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.book !== 'string' || !r.book) return undefined
  const accounts = Array.isArray(r.accounts) ? [...new Set(r.accounts.filter((a): a is string => typeof a === 'string' && !!a))] : []
  return { book: r.book, accounts }
}

/**
 * A month's expenses that aren't one of its own Wants items: together with those items, everything the month's budget has
 * to cover. An item marked spent is an expense too, so it's left out here to count once.
 */
export function otherExpenses(expenses: Expense[], month: string, items: { expenseId?: string }[]): number {
  const own = new Set(items.map((i) => i.expenseId))
  return round(expenses.reduce((n, e) => (e.date.startsWith(month) && !own.has(e.id) ? n + e.amount : n), 0))
}

// ---- Against the plan ----

/** A figure on both sides: what the wallet says, and what the plan says. */
export type Pair = { wallet: number; plan: number }
export type Totals = { earned: Pair; spent: Pair; left: Pair; /** The months compared, as positions in the plan */ from: number; to: number }

/**
 * Total earned, total spent and money left on both sides. The wallet only knows up to now, so the plan is taken up to
 * this month too, never its later months. `year`: position of that year's January, to compare that year alone (the
 * months tracked in it). null = nothing to compare.
 */
export function compareTotals(w: WalletMonths, plan: MonthCalc[], today: number, year: number | null): Totals | null {
  const before = year ? plan[year - 1] : null
  // The plan's first year is the whole plan so far, so it's compared the same way (with what was there at the start).
  if (year === null || !before || (!before.cumEarned && !before.cumSpent)) {
    const to = year === null ? today : Math.min(year + 11, today)
    const m = to >= (year ?? 0) ? w.months.get(plan[to].key) : undefined
    if (!m) return null
    const p = plan[to]
    return { earned: { wallet: m.earnedTotal, plan: p.cumEarned }, spent: { wallet: m.spentTotal, plan: p.cumSpent }, left: { wallet: m.balance, plan: p.cash }, from: year ?? 0, to }
  }
  let from = -1
  let to = -1
  const sum = { made: 0, spent: 0, earnedPlan: 0, spentPlan: 0 }
  for (let i = year; i < Math.min(year + 12, today + 1); i++) {
    const m = w.months.get(plan[i].key)
    if (!m) continue
    if (from < 0) from = i
    to = i
    sum.made += m.made
    sum.spent += m.spent
    sum.earnedPlan += plan[i].earned
    sum.spentPlan += plan[i].spent
  }
  if (from < 0) return null
  return {
    earned: { wallet: sum.made, plan: sum.earnedPlan },
    spent: { wallet: sum.spent, plan: sum.spentPlan },
    left: { wallet: sum.made - sum.spent, plan: sum.earnedPlan - sum.spentPlan },
    from,
    to,
  }
}
