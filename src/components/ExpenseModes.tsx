import { useState, type ReactNode } from 'react'
import { Check, Crown, Eraser, Layers, Pencil, Plus, Trash2, Wallet as WalletIcon } from 'lucide-react'
import { MAIN_BOOK, MAX_MODE_NAME, useFmt, useStore } from '../store'
import { walletState } from '../lib/wallet'
import type { Expense, ExpenseBook } from '../lib/types'
import { Modal } from './Modal'
import { toast } from '../toast'

/*
 * Expense modes: separate sets of expenses, each with its own money (wallets). Switching modes switches both, so a
 * trip, a move or a new job can start from fresh wallets. Categories and places are the same in every mode.
 */

const NAME_INPUT =
  'h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** Each expense mode with its expenses and money, the one in use included. */
function useBooks() {
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  const bookData = useStore((s) => s.bookData)
  const expenses = useStore((s) => s.expenses)
  const wallet = useStore((s) => s.wallet)
  return books.map((b) => {
    const d = b.id === bookId ? { expenses, wallet } : (bookData[b.id] ?? { expenses: [] as Expense[], wallet: { accounts: [], entries: [] } })
    return { ...b, current: b.id === bookId, expenses: d.expenses, kept: d.expenses.filter((e) => e.kept).length, money: walletState(d.wallet, d.expenses)?.total ?? null }
  })
}

/** The switcher under the Expenses title. It only shows once there's more than one mode. */
export function ExpenseModeBar({ onManage }: { onManage: () => void }) {
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  if (books.length < 2) return null
  return (
    <div className="flex items-center gap-2">
      <div role="tablist" aria-label="Expense mode" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {books.map((b) => {
          const on = b.id === bookId
          return (
            <button
              key={b.id}
              role="tab"
              aria-selected={on}
              onClick={() => switchTo(b)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition active:scale-95 ${
                on ? 'border-indigo-400/50 bg-indigo-500/15 text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
              }`}
            >
              {b.id === MAIN_BOOK && <Crown className="h-3.5 w-3.5 text-amber-300/80" />}
              <span className="max-w-[10rem] truncate">{b.name}</span>
            </button>
          )
        })}
      </div>
      <button onClick={onManage} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white">
        <Layers className="h-3.5 w-3.5" /> Modes
      </button>
    </div>
  )
}

function switchTo(b: ExpenseBook) {
  const s = useStore.getState()
  if (b.id === s.bookId) return
  s.switchBook(b.id)
  toast.info(`Expenses: ${b.name}.`)
}

/** Lists the expense modes: open, rename or delete one, and make a new one. */
export function ExpenseModesModal({ onClose }: { onClose: () => void }) {
  const books = useBooks()
  const [adding, setAdding] = useState(books.length < 2)

  function remove(b: (typeof books)[number]) {
    if (!confirm(`Delete the expense mode “${b.name}”? Its ${plural(b.expenses.length, 'expense')} and its wallets are deleted for good. Your other modes stay as they are.`)) return
    useStore.getState().removeBook(b.id)
    toast.info(`Deleted “${b.name}”.`)
  }
  function clearKept(b: (typeof books)[number]) {
    if (!confirm(`Take the ${plural(b.kept, 'kept expense')} out of “${b.name}”? The ones you added there stay.`)) return
    const n = useStore.getState().clearKept(b.id)
    if (n) toast.info(`Took out ${plural(n, 'kept expense')}.`)
  }

  return (
    <Modal title="Expense modes" subtitle="Each mode has its own expenses and its own wallets. Categories and places are shared." onClose={onClose} width="max-w-lg">
      <div className="space-y-4">
        <ul className="space-y-1.5">
          {books.map((b) => (
            <BookRow key={b.id} b={b} onOpen={() => (switchTo(b), onClose())} onDelete={() => remove(b)} onClearKept={() => clearKept(b)} />
          ))}
        </ul>
        {adding ? (
          <NewBookForm onCancel={books.length > 1 ? () => setAdding(false) : onClose} onDone={onClose} />
        ) : (
          <button onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-white/30 hover:text-white">
            <Plus className="h-4 w-4" /> New expense mode
          </button>
        )}
      </div>
    </Modal>
  )
}

function BookRow({ b, onOpen, onDelete, onClearKept }: { b: ReturnType<typeof useBooks>[number]; onOpen: () => void; onDelete: () => void; onClearKept: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(b.name)
  const f = useFmt()
  const main = b.id === MAIN_BOOK

  function save() {
    setEditing(false)
    if (name.trim() && name.trim() !== b.name) useStore.getState().renameBook(b.id, name)
    else setName(b.name)
  }

  return (
    <li className={`rounded-xl border px-3 py-2.5 ${b.current ? 'border-indigo-400/30 bg-indigo-500/[0.07]' : 'border-white/[0.07] bg-white/[0.02]'}`}>
      <div className="flex items-center gap-2">
        {editing ? (
          <input
            autoFocus
            value={name}
            maxLength={MAX_MODE_NAME}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') (e.stopPropagation(), setName(b.name), setEditing(false))
            }}
            aria-label="Mode name"
            className={`${NAME_INPUT} h-9`}
          />
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {main && <Crown className="h-3.5 w-3.5 shrink-0 text-amber-300/80" aria-label="Main" />}
            <span className="truncate text-sm font-semibold text-white">{b.name}</span>
            {b.current && <span className="shrink-0 rounded-full bg-indigo-500/20 px-1.5 py-px text-[10px] font-semibold text-indigo-200">Open</span>}
          </span>
        )}
        {!editing && (
          <>
            <IconBtn label={`Rename ${b.name}`} onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5" />
            </IconBtn>
            {!main && (
              <IconBtn label={`Delete ${b.name}`} danger onClick={onDelete}>
                <Trash2 className="h-3.5 w-3.5" />
              </IconBtn>
            )}
            {!b.current && (
              <button onClick={onOpen} className="h-8 shrink-0 rounded-lg bg-white/[0.06] px-3 text-xs font-semibold text-zinc-100 transition hover:bg-white/10">
                Open
              </button>
            )}
          </>
        )}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
        <span>{plural(b.expenses.length, 'expense')}</span>
        <span className="text-zinc-700">·</span>
        <span className="inline-flex items-center gap-1">
          <WalletIcon className="h-3 w-3" />
          {b.money === null ? 'Wallets not set up' : `${f(b.money)} on hand`}
        </span>
        {b.kept > 0 && (
          <>
            <span className="text-zinc-700">·</span>
            <span>{b.kept} kept, not counted</span>
            <button onClick={onClearKept} className="inline-flex items-center gap-1 rounded-md px-1 text-zinc-400 transition hover:bg-white/5 hover:text-white">
              <Eraser className="h-3 w-3" /> Take out
            </button>
          </>
        )}
      </p>
    </li>
  )
}

function IconBtn({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition ${danger ? 'hover:bg-red-500/10 hover:text-red-300' : 'hover:bg-white/5 hover:text-white'}`}
    >
      {children}
    </button>
  )
}

/** Name the new mode and choose how it starts: blank (the default), or keeping the expenses of the one in use. */
function NewBookForm({ onCancel, onDone }: { onCancel: () => void; onDone: () => void }) {
  const count = useStore((s) => s.books.length)
  const current = useStore((s) => s.books.find((b) => b.id === s.bookId)?.name ?? 'Main')
  const has = useStore((s) => s.expenses.length)
  const [name, setName] = useState('')
  const [keep, setKeep] = useState(false)

  function create() {
    const s = useStore.getState()
    const label = name.trim() || `Mode ${count + 1}`
    s.addBook(label, keep)
    toast.success(keep ? `Made “${label}” with ${plural(has, 'expense')} kept from ${current}. Set up its wallets to start.` : `Made “${label}”. Set up its wallets to start.`)
    onDone()
  }

  const options = [
    { on: false, title: 'Start blank', line: 'No expenses and fresh wallets.' },
    {
      on: true,
      title: `Keep the expenses from ${current}`,
      line: has ? `A copy of its ${plural(has, 'expense')}. They’re listed, but never come off the money you put in the new wallets.` : `${current} has no expenses yet.`,
    },
  ]

  return (
    <form
      onSubmit={(e) => (e.preventDefault(), create())}
      className="space-y-3 rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.06] p-3"
    >
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-zinc-400">Name</span>
        <input autoFocus value={name} maxLength={MAX_MODE_NAME} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Trip, College, Mode ${count + 1}`} className={NAME_INPUT} />
      </label>
      <div>
        <span className="mb-1.5 block text-xs font-medium text-zinc-400">Starts with</span>
        <div role="radiogroup" aria-label="Starts with" className="space-y-1.5">
          {options.map((o) => {
            const on = keep === o.on
            const off = o.on && !has
            return (
              <button
                key={String(o.on)}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                onClick={() => setKeep(o.on)}
                className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${
                  on ? 'border-indigo-400/50 bg-indigo-500/15' : 'border-white/[0.08] hover:border-white/20'
                }`}
              >
                <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${on ? 'border-transparent bg-white text-zinc-900' : 'border-white/25 text-transparent'}`}>
                  <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-zinc-100">
                    {o.title}
                    {!o.on && <span className="ml-1.5 text-[11px] font-normal text-zinc-500">default</span>}
                  </span>
                  <span className="block text-xs text-zinc-500">{o.line}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-10 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
          Cancel
        </button>
        <button type="submit" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-4 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110">
          <Plus className="h-4 w-4" strokeWidth={2.5} /> Make it
        </button>
      </div>
    </form>
  )
}
