import { useMemo, useState } from 'react'
import { ArrowDownUp, ArrowRight, Check, Copy } from 'lucide-react'
import { bookOf, useFmt, useStore } from '../store'
import { todayKey } from '../lib/expenses'
import { copyInto, copyMonths } from '../lib/copyExpenses'
import { MONTHS } from '../lib/time'
import { round, walletState } from '../lib/wallet'
import { toast } from '../toast'
import { Chip } from './ExpenseModal'
import { pickBook } from './ExpenseModes'
import { Modal } from './Modal'
import { Switch } from './CurrencyMenu'

/*
 * Copies expenses from one expense mode into another: one month, a few, or all of them. The originals stay.
 * See lib/copyExpenses.ts for the rules.
 */

export const openCopy = (d: { from?: string; month?: string } = {}) => useStore.getState().openModal({ type: 'copyExpenses', ...d })

const countOf = (n: number) => `${n} ${n === 1 ? 'expense' : 'expenses'}`
const monthName = (key: string) => `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`

/** `from`: the mode to copy from (otherwise another mode, into the one in use). `month`: already ticked. */
export function CopyExpensesModal({ from: startFrom, month }: { from?: string; month?: string }) {
  const f = useFmt()
  const close = useStore((s) => s.closeModal)
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  const bookData = useStore((s) => s.bookData)
  const openExpenses = useStore((s) => s.expenses)
  const openWallet = useStore((s) => s.wallet)
  const today = todayKey()
  const dataOf = (id: string) => bookOf({ bookId, bookData, expenses: openExpenses, wallet: openWallet }, id)

  const [[from, to], setSides] = useState<[string, string]>(() => {
    const others = books.filter((b) => b.id !== bookId)
    // Into the mode in use, from another one that has something. If none has, the other way around.
    const source = startFrom ?? others.find((b) => dataOf(b.id).expenses.length)?.id ?? bookId
    return [source, source === bookId ? (others[0]?.id ?? bookId) : bookId]
  })
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(month ? [month] : []))
  const [count, setCount] = useState(true)

  const source = dataOf(from)
  const target = dataOf(to)
  const months = useMemo(() => copyMonths(source.expenses, target.expenses), [source.expenses, target.expenses])
  const open = months.filter((m) => m.fresh)
  const chosen = open.filter((m) => picked.has(m.month))
  const all = open.length > 0 && chosen.length === open.length
  const n = chosen.reduce((s, m) => s + m.fresh, 0)
  const amount = round(chosen.reduce((s, m) => s + m.amount, 0))

  // The money before and after, worked out by really adding them.
  const money = useMemo(() => {
    const r = copyInto(source.expenses, { expenses: target.expenses, wallet: target.wallet }, picked, count, today)
    const after = walletState(r.wallet, r.expenses, today)
    if (!r.added.length || !count || !after) return null
    const before = walletState(target.wallet, target.expenses, today)
    const account = after.accounts.find((a) => a.account.id === (r.added[0].account ?? after.main))?.account.name ?? ''
    return { before: before?.total ?? 0, after: after.total, account, isNew: !before, later: round(r.added.reduce((s, e) => (e.date > today ? s + e.amount : s), 0)) }
  }, [source.expenses, target.expenses, target.wallet, picked, count, today])

  const nameOf = (id: string) => books.find((b) => b.id === id)?.name ?? ''
  function setSide(side: 0 | 1, id: string) {
    // The one that's already on the other side: they trade places.
    const next: [string, string] = side === 0 ? [id, id === to ? from : to] : [id === from ? to : from, id]
    if (next[0] !== from) setPicked(new Set())
    setSides(next)
  }
  const toggle = (m: string) =>
    setPicked((p) => {
      const next = new Set(p)
      if (!next.delete(m)) next.add(m)
      return next
    })

  function copy() {
    const r = useStore.getState().copyExpenses(from, to, picked, count)
    close()
    if (!r.count) return toast.info(`Those are already in ${nameOf(to)}.`)
    // Opened, so what's left (or missing) is right there.
    pickBook(to)
    const s = useStore.getState()
    const left = count ? walletState(s.wallet, s.expenses)?.total : undefined
    toast.undo(`Copied ${countOf(r.count)} to ${nameOf(to)}.${left === undefined ? '' : left < 0 ? ` You’re at ${f(left)}: add money to cover it.` : ` ${f(left)} left.`}`, r.undo)
  }

  if (books.length < 2)
    return (
      <Modal title="Copy expenses" onClose={close} width="max-w-md">
        <p className="text-sm text-zinc-400">You need two expense modes to copy from one to the other.</p>
      </Modal>
    )

  return (
    <Modal
      title="Copy expenses"
      subtitle={`The originals stay in ${nameOf(from)}.`}
      onClose={close}
      width="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button onClick={close} className="h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white sm:h-10">
            Cancel
          </button>
          <button
            onClick={copy}
            disabled={!n}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 sm:h-10"
          >
            <Copy className="h-4 w-4" /> {n ? `Copy ${countOf(n)}` : open.length ? 'Pick a month' : 'Nothing to copy'}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Side label="From" books={books} value={from} onPick={(id) => setSide(0, id)} />
          <button
            type="button"
            onClick={() => setSide(0, to)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-500 transition hover:bg-white/5 hover:text-white"
          >
            <ArrowDownUp className="h-3.5 w-3.5" /> Swap
          </button>
          <Side label="To" books={books} value={to} onPick={(id) => setSide(1, id)} />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-zinc-400">Which months?</p>
          {months.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 p-4 text-center text-sm text-zinc-500">{nameOf(from)} has no expenses yet.</p>
          ) : (
            <div className="space-y-1.5">
              {months.length > 1 && open.length > 0 && (
                <MonthRow
                  on={all}
                  name="All months"
                  note={countOf(open.reduce((s, m) => s + m.fresh, 0))}
                  amount={f(round(open.reduce((s, m) => s + m.amount, 0)))}
                  onClick={() => setPicked(new Set(all ? [] : open.map((m) => m.month)))}
                />
              )}
              <div className="max-h-64 space-y-1.5 overflow-y-auto">
                {months.map((m) => (
                  <MonthRow
                    key={m.month}
                    on={m.fresh > 0 && picked.has(m.month)}
                    done={!m.fresh}
                    name={monthName(m.month)}
                    note={!m.fresh ? `Already in ${nameOf(to)}` : m.fresh < m.count ? `${m.fresh} new, ${m.count - m.fresh} already there` : countOf(m.count)}
                    amount={m.fresh ? f(round(m.amount)) : ''}
                    onClick={() => toggle(m.month)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {open.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-black/25">
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">Take them off the money in {nameOf(to)}</p>
                <p className="mt-0.5 text-xs text-zinc-500">{count ? 'If it’s not enough, it goes below zero until you add money.' : 'They’re only listed. Its money stays the same.'}</p>
              </div>
              <Switch on={count} onChange={setCount} label={`Take them off the money in ${nameOf(to)}`} />
            </div>
            {money && (
              <div className="animate-fade border-t border-white/[0.06] px-4 py-3">
                <div className="flex items-center gap-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-zinc-400">Money</span>
                  <span className="tabular-nums text-zinc-500">{f(money.before)}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                  <span className={`text-right font-semibold tabular-nums ${money.after < 0 ? 'text-rose-300' : 'text-white'}`}>{f(money.after)}</span>
                </div>
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  {money.isNew ? `${nameOf(to)} isn’t tracking money yet, so ${money.account} starts at ${f(0)}. ` : ''}
                  {f(amount)} comes off {money.account}
                  {money.later > 0 ? `, ${f(money.later)} of it later because it’s dated after today` : ''}.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

function Side({ label, books, value, onPick }: { label: string; books: { id: string; name: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-10 shrink-0 pt-2.5 text-xs font-medium text-zinc-400">{label}</span>
      <div role="group" aria-label={label} className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {books.map((b) => (
          <Chip key={b.id} on={b.id === value} onClick={() => b.id !== value && onPick(b.id)}>
            <span className="truncate">{b.name}</span>
          </Chip>
        ))}
      </div>
    </div>
  )
}

function MonthRow({ on, done, name, note, amount, onClick }: { on: boolean; done?: boolean; name: string; note: string; amount: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={done}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-50 ${on ? 'border-indigo-400/60 bg-indigo-500/15' : 'border-white/[0.07] enabled:hover:border-white/20'}`}
    >
      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${on ? 'border-transparent bg-white text-zinc-900' : done ? 'border-transparent text-zinc-400' : 'border-white/25 text-transparent'}`}>
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-zinc-100">{name}</span>
        <span className="block truncate text-xs text-zinc-500">{note}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-300">{amount}</span>
    </button>
  )
}
