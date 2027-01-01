import type { Expense, WalletLink } from './types'
import { comesOff, round, walletState, type Wallet, type WalletAccount } from './wallet'
import type { MonthCalc } from './calc'

/*
 * What a Wants mode is compared with: the real money in the accounts it follows (see `ModeInfo.wallet`), month by month.
 *
 * The plan says: total earned − total spent = money left. The wallet is worked out the same way, so they always
 * agree with each other: `balance` is what the accounts hold, `out` is everything that left them, and `earned` is the two
 * together (what was there when tracking began + everything that came in since).
 *
 * Only what the balance is made of now counts (the same list as All activity, see walletState): for each account, the
 * amount it was last set to and what changed it since, or was said to change it. Anything from before that (older
 * entries, balances since replaced) is left out, so an old entry never adds up with the one that took its place.
 *
 * In one month:
 * - made  = money added + moved in from accounts it doesn't follow
 * - spent = expenses + money taken out + moved to accounts it doesn't follow
 * The amount an account was set to isn't "made": it was already yours. With money put in on a day before that, it's taken
 * to have been there from then on.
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
  /** The first month with anything that counts ("2027-03"), and this month. Nothing is known outside them. */
  start: string
  now: string
  months: Map<string, WalletMonth>
  /** The expenses in each month, whichever account paid, less the ones that don't come off the money. A month's budget is held against these. */
  expenses: Map<string, number>
  /** Those expenses */
  list: Expense[]
  balance: number
}

const nextMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/** The followed accounts, month by month. `picked` empty = all of them. null = none of them is tracked (any more). */
export function walletMonths(w: Wallet, expenses: Expense[], picked: string[], today: string): WalletMonths | null {
  const state = walletState(w, expenses, today)
  if (!state) return null
  const tracked = state.accounts.map((a) => a.account)
  const accounts = picked.length ? tracked.filter((a) => picked.includes(a.id)) : tracked
  if (!accounts.length) return null
  const followed = new Set(accounts.map((a) => a.id))

  const made = new Map<string, number>()
  const spent = new Map<string, number>()
  /** How much the accounts' balances changed in each month */
  const change = new Map<string, number>()
  const add = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n)
  const monthOf = (date: string) => (date > today ? today : date).slice(0, 7)
  /** The first month each account has anything in: what it was set to is there from then. */
  const opened = new Map<string, string>()
  const entries = new Map(w.entries.map((e) => [e.id, e]))

  // Oldest first.
  for (const m of state.moves) {
    const key = monthOf(m.date)
    /** `flow`: it crossed the edge of what's followed. */
    const step = (account: string | undefined, by: number, flow: boolean) => {
      if (!account || !followed.has(account)) return
      if (!opened.has(account)) opened.set(account, key)
      add(change, key, by)
      if (flow && by) add(by > 0 ? made : spent, key, Math.abs(by))
    }
    if (m.kind === 'set') step(m.account, 0, false)
    else if (m.kind === 'add') step(m.account, m.amount, true)
    else if (m.kind === 'move') {
      // One side may be from before that account was last set: the entry still says where it went.
      const e = entries.get(m.id)
      step(m.account, -m.amount, !followed.has(e?.to ?? ''))
      step(m.to, m.amount, !followed.has(e?.account ?? ''))
    } else step(m.account, -m.amount, true)
  }
  for (const { account, set } of state.accounts) if (opened.has(account.id)) add(change, opened.get(account.id)!, set.amount)
  const start = [...opened.values()].reduce((a, b) => (b < a ? b : a), today.slice(0, 7))

  const list = expenses.filter((e) => comesOff(w, e))
  const logged = new Map<string, number>()
  for (const e of list) logged.set(e.date.slice(0, 7), round((logged.get(e.date.slice(0, 7)) ?? 0) + e.amount))

  const now = today.slice(0, 7)
  const months = new Map<string, WalletMonth>()
  let balance = 0
  let out = 0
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
  return { accounts, all: accounts.length === tracked.length, start, now, months, expenses: logged, list, balance: round(balance) }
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
