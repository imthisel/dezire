import type { Category, Item, MonthData, Trend } from './types'
import { TOTAL_MONTHS, fromIndex, keyOf } from './time'

export interface MonthCalc {
  index: number
  key: string
  year: number
  month: number
  /** Goal to make: worked out from the net worth goal when there is one, otherwise the typed goal */
  goal: number
  /** Net worth wanted by the end of the month (null = not set) */
  netWorthGoal: number | null
  goalFromNetWorth: boolean
  budget: number
  /** Effective earned for this month (actual, or the goal if nothing was entered) */
  earned: number
  earnedFromGoal: boolean
  spent: number
  itemCount: number
  cumGoal: number
  cumBudget: number
  cumEarned: number
  cumSpent: number
  /** Money left = total earned − total spent */
  cash: number
  /** Money left before this month's items: everything earned up to and including this month − everything spent before it */
  available: number
  /** Current value of everything bought so far */
  assets: number
  netWorth: number
  hasData: boolean
}

/**
 * The money a month has to spend: the money left going into its items (`available`, see MonthCalc),
 * capped by its budget when one is set.
 */
export function spendLimit(m: MonthData, available: number) {
  return Math.min(m.budget > 0 ? m.budget : Infinity, available)
}

/** What an item costs its month: its price, less what an old vehicle sold for it brings in (can be below 0). */
export const netCost = (i: Pick<Item, 'price' | 'sells'>) => i.price - (i.sells?.price ?? 0)

/**
 * Vehicles sold to help pay for another one, and the month index each was sold in.
 * A vehicle sold before (or in the month) it was bought isn't counted as sold.
 */
export function soldAt(months: Record<string, MonthData>): Map<string, number> {
  const bought = new Map<string, number>()
  const sales: [string, number][] = []
  for (let i = 0; i < TOTAL_MONTHS; i++) {
    const m = months[keyOf(i)]
    if (!m) continue
    for (const it of m.items) {
      bought.set(it.id, i)
      if (it.sells) sales.push([it.sells.id, i])
    }
  }
  const out = new Map<string, number>()
  for (const [id, at] of sales) if ((bought.get(id) ?? Infinity) <= at && !out.has(id)) out.set(id, at)
  return out
}

/**
 * Items shown in red. Goes down the list from the top adding up prices: the first item that doesn't fit
 * in the money available is marked, and so is everything below it. `available` = the month's money left before its items.
 */
export function overLimitIds(m: MonthData | undefined, available: number): Set<string> {
  const ids = new Set<string>()
  if (!m) return ids
  const limit = spendLimit(m, available)
  let run = 0
  let over = false
  for (const it of m.items) {
    run += netCost(it)
    if (run > limit + 1e-9) over = true
    if (over) ids.add(it.id)
  }
  return ids
}

/** Value of an item after it has been held for `monthsHeld` months. */
export function valueAfter(item: Item, monthsHeld: number) {
  const years = Math.max(0, monthsHeld) / 12
  const r = Math.min(Math.max(item.rate || 0, 0), 100) / 100
  if (item.trend === 'appreciating') return item.price * (1 + r) ** years
  if (item.trend === 'depreciating') return item.price * (1 - r) ** years
  return item.price
}

export function computeAll(months: Record<string, MonthData>): MonthCalc[] {
  const assets = new Float64Array(TOTAL_MONTHS)
  // A vehicle sold for a newer one stops counting from the month it's sold (its money is in that month's cash).
  const sold = soldAt(months)
  for (let i = 0; i < TOTAL_MONTHS; i++) {
    const m = months[keyOf(i)]
    if (!m) continue
    for (const item of m.items) {
      const until = sold.get(item.id) ?? TOTAL_MONTHS
      for (let t = i; t < until; t++) assets[t] += valueAfter(item, t - i)
    }
  }

  const out: MonthCalc[] = []
  let cumGoal = 0, cumBudget = 0, cumEarned = 0, cumSpent = 0
  for (let i = 0; i < TOTAL_MONTHS; i++) {
    const key = keyOf(i)
    const m = months[key]
    const budget = m?.budget ?? 0
    const earnedRaw = m?.earned ?? null
    const items = m?.items ?? []
    // Net of what old vehicles sold for newer ones bring in.
    const spent = items.reduce((s, it) => s + netCost(it), 0)
    // A net worth goal decides the goal to make: whatever is still missing at the end of the month.
    // (Things bought this month don't change it: the cash spent becomes an asset of the same value.)
    const netWorthGoal = m?.netWorthGoal ?? null
    const goal =
      netWorthGoal !== null
        ? Math.max(0, Math.round((netWorthGoal - (cumEarned - cumSpent - spent + assets[i])) * 100) / 100)
        : (m?.goal ?? 0)
    const earned = earnedRaw ?? goal
    cumGoal += goal
    cumBudget += budget
    cumEarned += earned
    cumSpent += spent
    const cash = cumEarned - cumSpent
    const { year, month } = fromIndex(i)
    out.push({
      index: i, key, year, month, goal, netWorthGoal, goalFromNetWorth: netWorthGoal !== null, budget, earned,
      earnedFromGoal: earnedRaw === null,
      spent, itemCount: items.length,
      cumGoal, cumBudget, cumEarned, cumSpent, cash,
      available: cash + spent,
      assets: assets[i],
      netWorth: cash + assets[i],
      hasData: goal > 0 || budget > 0 || earnedRaw !== null || netWorthGoal !== null || items.length > 0,
    })
  }
  return out
}

export function lastDataIndex(plan: MonthCalc[], fallback: number) {
  for (let i = plan.length - 1; i >= 0; i--) if (plan[i].hasData) return i
  return fallback
}

export interface Portfolio {
  /** By kind id; kinds with nothing bought are missing */
  byCategory: Record<Category, { value: number; cost: number; count: number }>
  byTrend: Record<Trend, number>
  value: number
  cost: number
}

/** Items bought from month `from` up to `asOf`, valued as of `asOf`. */
export function portfolioAt(months: Record<string, MonthData>, asOf: number, from = 0): Portfolio {
  const p: Portfolio = {
    byCategory: {},
    byTrend: { appreciating: 0, depreciating: 0, stable: 0 },
    value: 0,
    cost: 0,
  }
  const sold = soldAt(months)
  for (let i = from; i <= asOf; i++) {
    const m = months[keyOf(i)]
    if (!m) continue
    for (const it of m.items) {
      if ((sold.get(it.id) ?? Infinity) <= asOf) continue
      const v = valueAfter(it, asOf - i)
      const c = (p.byCategory[it.category] ??= { value: 0, cost: 0, count: 0 })
      c.value += v
      c.cost += it.price
      c.count++
      p.byTrend[it.trend]++
      p.value += v
      p.cost += it.price
    }
  }
  return p
}
