import { findExpense, useStore } from './store'
import { goTo } from './nav'
import { pickBook } from './components/ExpenseModes'
import { toast } from './toast'

/** Sent on `window` when the Expenses page should show certain expenses (see takeShown). */
export const SHOW_EXPENSES_EVENT = 'dz-show-expenses'
type Shown = { ids: string[]; date: string }
let pending: Shown | null = null
/** The expenses the Expenses page was asked to show, once (also for when it wasn't built yet). */
export function takeShown() {
  const p = pending
  pending = null
  return p
}

/** Opens Expenses on these expenses: in their expense mode, at their date, scrolled to the first one. */
export function showExpenses(ids: string[]) {
  const s = useStore.getState()
  const first = ids.map((id) => findExpense(s, id)).find((e) => !!e)
  if (!first) return toast.notice('That’s no longer in Expenses.')
  s.closeModal()
  // Picked, not just opened: Expenses goes back to the mode last picked when it opens (see useLastBook).
  const book = s.expenses.includes(first) ? s.bookId : Object.entries(s.bookData).find(([, d]) => d.expenses.includes(first))?.[0]
  if (book && s.books.length > 1) pickBook(book)
  pending = { ids, date: first.date }
  window.dispatchEvent(new CustomEvent(SHOW_EXPENSES_EVENT))
  goTo(`expense-${first.id}`)
}
