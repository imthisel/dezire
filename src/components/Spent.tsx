import { useMemo } from 'react'
import { allExpenseIds, findExpense, useStore } from '../store'
import { modeKind } from '../lib/needs'
import { netCost } from '../lib/calc'
import type { ModeKind, VehicleSale } from '../lib/types'
import { markWantsSpent } from './PayFrom'
import { toast } from '../toast'

export type LinkSource = { kind: ModeKind; mode: string }

/**
 * Expenses that came from a mode: a Needs item that was ticked, or a Wants item marked spent. By expense id, with the
 * kind and the mode's name, so Expenses can say where each one came from.
 */
export function useLinkSources() {
  const modes = useStore((s) => s.modes)
  const modeId = useStore((s) => s.modeId)
  const months = useStore((s) => s.months)
  const modeData = useStore((s) => s.modeData)
  return useMemo(() => {
    const out = new Map<string, LinkSource>()
    for (const m of modes) {
      if (modeKind(m) === 'needs') {
        for (const i of m.needs?.items ?? []) if (i.expenseId) out.set(i.expenseId, { kind: 'needs', mode: m.name })
        continue
      }
      // The mode in use keeps its months in `months`; the others in `modeData`.
      const its = m.id === modeId ? months : (modeData[m.id]?.months ?? {})
      for (const mo of Object.values(its)) for (const i of mo.items) if (i.expenseId) out.set(i.expenseId, { kind: 'wants', mode: m.name })
    }
    return out
  }, [modes, modeId, months, modeData])
}

/** Deletes an expense, with a way to undo it. One from a mode: the item itself stays there, just no longer ticked / marked spent. */
export function deleteExpense(id: string, from: LinkSource | undefined, f: (n: number) => string) {
  const gone = useStore.getState().removeExpense(id)
  const kept = !from ? '' : from.kind === 'needs' ? ` Still in ${from.mode}, unticked.` : ` Still planned in ${from.mode}, no longer marked spent.`
  if (gone) toast.undo(`Deleted ${f(gone.amount)}${gone.name ? ` · ${gone.name}` : ''}.${kept}`, () => useStore.getState().restoreExpense(gone))
}

/*
 * Wants items marked as already spent on. It works like a Needs item's tick: marking one adds it to Expenses as a linked
 * expense, and it stays in its month with a "Spent" mark. Unmarking it (or deleting that expense) takes it back out.
 */

/** The expense recording this item, while it exists. */
export const useSpentExpense = (expenseId: string | undefined) => useStore((s) => (expenseId ? findExpense(s, expenseId) : undefined))

/** How many of these items are marked spent, and what they add up to. */
export function useSpentOf(items: { expenseId?: string; price: number; sells?: VehicleSale }[]) {
  const total = useStore((s) => {
    const ids = allExpenseIds(s)
    let n = 0
    let sum = 0
    for (const i of items) if (i.expenseId && ids.has(i.expenseId)) (n++, (sum += netCost(i)))
    return `${n}|${sum}`
  })
  const [count, sum] = total.split('|').map(Number)
  return { count, sum }
}

/**
 * Marks or unmarks items as spent, and says what happened with a way to undo it. `what`: how to name them, like “Rolex”.
 * Marking asks which account paid and on what day, then takes it off your money.
 */
export const flipSpent = (ids: string[], on: boolean, what?: string) => markWantsSpent(ids, on, what)
