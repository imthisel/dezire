import { useMemo, useState } from 'react'
import { Check, History, RotateCcw, Trash2 } from 'lucide-react'
import { useFmt, useStore } from '../store'
import { monthKeyOf, todayKey } from '../lib/expenses'
import { clearBefore, startOver } from '../lib/clearWallet'
import { walletState } from '../lib/wallet'
import { MONTHS } from '../lib/time'
import { toast } from '../toast'
import { Switch } from './CurrencyMenu'
import { Modal } from './Modal'
import { useLinkSources } from './Spent'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const monthName = (key: string) => `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`
const nextMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/** Deletes the past activity of the expense mode in use (balances stay), or resets its money to nothing. */
export function ClearWalletModal({ onClose }: { onClose: () => void }) {
  const f = useFmt()
  const wallet = useStore((s) => s.wallet)
  const expenses = useStore((s) => s.expenses)
  const bookId = useStore((s) => s.bookId)
  const bookName = useStore((s) => (s.books.length > 1 ? s.books.find((b) => b.id === s.bookId)?.name : undefined))
  const sources = useLinkSources()
  const today = todayKey()
  const [how, setHow] = useState<'past' | 'all'>('past')
  const [withExpenses, setWithExpenses] = useState(false)

  // The months it can start from: from the one after the first thing in it, up to this one.
  const months = useMemo(() => {
    const now = monthKeyOf(today)
    const first = [...wallet.entries, ...expenses].reduce((m, e) => (monthKeyOf(e.date) < m ? monthKeyOf(e.date) : m), now)
    const out: string[] = []
    for (let m = nextMonth(first); m <= now; m = nextMonth(m)) out.push(m)
    return out.reverse()
  }, [wallet.entries, expenses, today])
  const [month, setMonth] = useState(monthKeyOf(today))
  const day = `${month}-01`
  const past = how === 'past'

  const state = walletState(wallet, expenses, today)
  const total = state?.total ?? 0
  // The balance each account goes by isn't deleted with the past, only moved up to that month.
  const entries = past ? wallet.entries.filter((e) => e.date < day && !state?.accounts.some((a) => a.set.id === e.id)) : wallet.entries
  const spent = past ? expenses.filter((e) => e.date < day) : expenses
  const linked = spent.filter((e) => sources.has(e.id)).length
  const nothing = !entries.length && !(withExpenses && spent.length)

  function run() {
    const s = useStore.getState()
    const before = { wallet: s.wallet, expenses: s.expenses }
    s.setMoney(bookId, past ? clearBefore(before, day, withExpenses, today) : startOver(before, withExpenses))
    onClose()
    toast.undo(past ? `Deleted everything before ${monthName(month)}. You still have ${f(total)}.` : 'Your money is reset. Enter what you have now to start again.', () => useStore.getState().setMoney(bookId, before))
  }

  const options = [
    { id: 'past' as const, icon: History, title: 'Delete past activity', line: 'Older months go. What you have now stays the same.' },
    { id: 'all' as const, icon: RotateCcw, title: 'Reset everything', line: 'All activity goes, even the first balances. You enter what you have again, like the first time.' },
  ]

  return (
    <Modal
      title="Clear your money"
      subtitle={bookName ? `Only in the expense mode “${bookName}”.` : undefined}
      onClose={onClose}
      width="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button onClick={onClose} className="h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white sm:h-10">
            Cancel
          </button>
          <button
            onClick={run}
            disabled={nothing}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-rose-500 px-5 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 sm:h-10"
          >
            <Trash2 className="h-4 w-4" /> {nothing ? 'Nothing to delete' : past ? 'Delete' : 'Reset'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="What to clear" className="space-y-2">
          {options.map((o) => {
            const on = how === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setHow(o.id)}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${on ? 'border-indigo-400/60 bg-indigo-500/15' : 'border-white/[0.08] hover:border-white/20'}`}
              >
                <o.icon className="h-4 w-4 shrink-0 text-zinc-300" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-zinc-100">{o.title}</span>
                  <span className="block text-xs text-zinc-500">{o.line}</span>
                </span>
                <Check className={`h-4 w-4 shrink-0 text-indigo-200 ${on ? '' : 'opacity-0'}`} />
              </button>
            )
          })}
        </div>

        {past &&
          (months.length ? (
            <label className="flex items-center justify-between gap-3 text-sm text-zinc-300">
              Everything before
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="h-11 min-w-0 rounded-xl border border-white/10 bg-zinc-900 px-3 text-base text-zinc-100 outline-none focus:border-indigo-400/60 sm:h-10 sm:text-sm"
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthName(m)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-sm text-zinc-500">There’s nothing from before this month.</p>
          ))}

        {spent.length > 0 && (
          <div className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-black/25 px-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-zinc-100">Delete {past ? 'those months’' : 'all'} expenses too</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {count(spent.length, 'expense')}.{linked > 0 && ` ${count(linked, 'came', 'came')} from Wants or Needs: the items stay there, no longer marked spent.`}
              </p>
            </div>
            <Switch on={withExpenses} onChange={setWithExpenses} label="Delete the expenses too" />
          </div>
        )}

        {!nothing && (
          <p className="text-xs leading-relaxed text-zinc-500">
            Deletes {[entries.length ? count(entries.length, 'activity entry', 'activity entries') : '', withExpenses && spent.length ? count(spent.length, 'expense') : ''].filter(Boolean).join(' and ')}. A Wants mode compared with this wallet follows along.
          </p>
        )}
      </div>
    </Modal>
  )
}
