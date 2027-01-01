import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowRight, Banknote, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Copy, History, CreditCard, Landmark, Layers, Minus, Pencil, PiggyBank, Plus,
  Receipt, Scale, Settings2, Smartphone, Tags, Trash2, Wallet as WalletIcon, X,
} from 'lucide-react'
import { useAlt, useFmt, useStore } from '../store'
import { addDays, dayLabel, todayKey } from '../lib/expenses'
import { KIND_COLORS } from '../lib/meta'
import {
  ACCOUNT_ICONS, MAX_ACCOUNT_NAME, MAX_WALLET_NOTE, STARTER_ACCOUNTS, STARTER_OUTS, STARTER_SOURCES, SUGGESTED_ACCOUNTS, addAccount, addEntry, dailySpend,
  guessAccountIcon, isAfter, notOff, pastNotes, removeAccount, removeEntry, renameNote, restoreEntry, round, setAmounts, uncounted, updateAccount, updateEntry, walletState, withTotals,
  type AccountIcon, type Move, type Wallet, type WalletAccount, type WalletEntry, type WalletState,
} from '../lib/wallet'
import { card } from './Dashboard'
import { Modal } from './Modal'
import { MoneyInput } from './MoneyInput'
import { ColorRow } from './SchoolSubjects'
import { Calendar } from './Calendar'
import { Switch } from './CurrencyMenu'
import { toast } from '../toast'
import { BlurToggle, Blurred } from './Blur'
import { deleteExpense, useLinkSources } from './Spent'
import { ClearWalletModal } from './ClearWallet'
import { isBlankStart, removeBalance } from '../lib/clearWallet'
import { MONTHS_SHORT } from '../lib/time'
import { ExpenseModesModal, pickBook } from './ExpenseModes'
import { useChartHidden } from './ChartToggle'
import { openCopy } from './CopyExpenses'
import { moveIn, useDragId, useSortable } from '../sortable'
import { DropLine, Grip } from './DropLine'

type Mode = 'add' | 'out' | 'move' | 'set'
export const openWallet = (mode: Mode, account?: string, editId?: string) => useStore.getState().openModal({ type: 'wallet', mode, account, editId })
/** Opens any wallet entry to change it (what kind it is comes from the entry). */
const editEntry = (id: string) => openWallet('add', undefined, id)

/** Deletes a wallet entry (a balance too), with undo. */
function deleteEntry(id: string, f: (n: number) => string) {
  const s = useStore.getState()
  const entry = s.wallet.entries.find((e) => e.id === id)
  if (!entry) return
  if (entry.kind === 'set') {
    const before = s.wallet
    s.changeWallet((w) => removeBalance({ wallet: w, expenses: s.expenses }, id))
    return toast.undo('Removed that balance.', () => useStore.getState().changeWallet(() => before))
  }
  s.changeWallet((w) => removeEntry(w, id))
  toast.undo(`Removed ${f(entry.amount)}.`, () => useStore.getState().changeWallet((w) => restoreEntry(w, entry)))
}

export const ICONS: Record<AccountIcon, typeof Plus> = { cash: Banknote, bank: Landmark, phone: Smartphone, card: CreditCard, piggy: PiggyBank, wallet: WalletIcon }
export const colorOf = (a: { color: string }) => KIND_COLORS[a.color] ?? KIND_COLORS.slate

/** Money on hand right now (null = not set up), kept in step with Expenses. */
export function useWallet(today = todayKey()) {
  const wallet = useStore((s) => s.wallet)
  const expenses = useStore((s) => s.expenses)
  return useMemo(() => walletState(wallet, expenses, today), [wallet, expenses, today])
}

/** The number glides to its new value instead of jumping (skipped with reduced motion / calm mode). */
function useGlide(target: number) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const calm = document.documentElement.hasAttribute('data-calm') || matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = from.current
    if (calm || start === target) {
      from.current = target
      return setShown(target)
    }
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 700)
      const v = start + (target - start) * (1 - Math.pow(1 - p, 3))
      from.current = v
      setShown(p < 1 ? v : target)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target])
  return shown
}

function AccountChip({ account, size = 'md' }: { account: Pick<WalletAccount, 'icon' | 'color'>; size?: 'sm' | 'md' }) {
  const Icon = ICONS[account.icon]
  const c = colorOf(account)
  return (
    <span className={`grid shrink-0 place-items-center rounded-lg ${c.soft} ${c.text} ${size === 'sm' ? 'h-6 w-6' : 'h-8 w-8'}`}>
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
    </span>
  )
}

// ---- The card on the Expenses page ----

export function WalletCard() {
  const today = todayKey()
  const state = useWallet(today)
  // Each expense mode has its own accounts to fill in.
  const book = useStore((s) => s.bookId)
  return state ? <Tracker state={state} today={today} /> : <Start key={book} />
}

/** Not set up yet: how much is in Cash, Bank, and anything else. */
function Start() {
  const f = useFmt()
  const modes = useStore((s) => s.books.length)
  const modesHidden = useChartHidden(MODES_ID)
  // After a reset the accounts are still there: the same ones, to fill in again.
  const [rows, setRows] = useState(() => {
    const own: { id?: string; name: string }[] = useStore.getState().wallet.accounts
    return (own.length ? own : STARTER_ACCOUNTS).map((a: { id?: string; name: string }, i) => ({ key: i, id: a.id, name: a.name, amount: null as number | null }))
  })
  const nextKey = useRef(rows.length)
  const suggestions = SUGGESTED_ACCOUNTS.filter((n) => !rows.some((r) => r.name.trim().toLowerCase() === n.toLowerCase()))

  const addRow = (name: string) => setRows((r) => [...r, { key: nextKey.current++, id: undefined, name, amount: null }])
  const total = rows.reduce((n, r) => n + (r.amount ?? 0), 0)

  function start() {
    const list = rows.filter((r) => r.name.trim())
    if (!list.length) return toast.error('Add at least one place your money is.')
    useStore.getState().changeWallet((w) => {
      // The ones taken off the list go.
      let next = { ...w, accounts: w.accounts.filter((a) => list.some((r) => r.id === a.id)) }
      for (const r of list) {
        if (r.id && next.accounts.some((a) => a.id === r.id)) {
          next = addEntry(updateAccount(next, r.id, { name: r.name }), { kind: 'set', account: r.id, amount: r.amount ?? 0 }).wallet
          continue
        }
        const starter = STARTER_ACCOUNTS.find((a) => a.name.toLowerCase() === r.name.trim().toLowerCase())
        next = addAccount(next, r.name, r.amount ?? 0, starter?.icon, starter?.color).wallet
      }
      return next
    })
    toast.success(`Tracking ${f(total)}. Expenses come off it automatically.`)
  }

  return (
    <section id="wallet" className={`${card} relative overflow-hidden p-4 sm:p-6`}>
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-48 w-72 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="relative flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 shadow-lg shadow-emerald-500/20">
          <WalletIcon className="h-5 w-5 text-white" strokeWidth={2.4} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-white">Your money</h3>
          <p className="text-sm text-zinc-400">How much is in each? Expenses come off it automatically.</p>
        </div>
        {modes < 2 ? <ModeSwitch compact /> : <ModesToggle />}
      </div>
      {modes > 1 && !modesHidden && (
        <div className="relative mt-3">
          <ModeSwitch />
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          start()
        }}
        className="relative mt-4 space-y-2"
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r) => {
            const icon = STARTER_ACCOUNTS.find((a) => a.name.toLowerCase() === r.name.trim().toLowerCase())?.icon ?? guessAccountIcon(r.name)
            const Icon = ICONS[icon]
            return (
              <div key={r.key} className="animate-fade flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/20 p-1.5 pl-2.5">
                <Icon className="h-4 w-4 shrink-0 text-zinc-400" />
                <input
                  value={r.name}
                  maxLength={MAX_ACCOUNT_NAME}
                  onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
                  placeholder="Name"
                  aria-label="Account name"
                  className="h-10 w-20 min-w-0 flex-1 bg-transparent text-sm font-medium text-zinc-100 outline-none placeholder:text-zinc-600"
                />
                <div className="w-32 shrink-0">
                  <MoneyInput value={r.amount} nullable onChange={(v) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, amount: v } : x)))} placeholder="0" ariaLabel={`${r.name || 'Account'} amount`} />
                </div>
                {rows.length > 1 && (
                  <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.name || 'row'}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-600 transition hover:bg-white/5 hover:text-zinc-200">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {suggestions.slice(0, 4).map((n) => (
            <button key={n} type="button" onClick={() => addRow(n)} className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-white/15 px-3 text-xs font-medium text-zinc-400 transition hover:border-white/30 hover:text-zinc-200">
              <Plus className="h-3 w-3" /> {n}
            </button>
          ))}
          <button type="button" onClick={() => addRow('')} className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-white/15 px-3 text-xs font-medium text-zinc-400 transition hover:border-white/30 hover:text-zinc-200">
            <Plus className="h-3 w-3" /> Other
          </button>
          <span className="flex-1" />
          <span className="text-sm tabular-nums text-zinc-400">
            Total <b className="font-semibold text-white">{f(total)}</b>
          </span>
          <button className="h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:brightness-110">
            Start tracking
          </button>
        </div>
      </form>
    </section>
  )
}

/** The account a move belongs to, for filters (a move counts for both sides). */
const touches = (m: Move, id: string) => m.account === id || m.to === id

// ---- Where money comes from ----

/** The sources offered when adding money: your own list, or the starter ones until you change it. */
export function useSources() {
  const saved = useStore((s) => s.prefs.moneySources)
  return saved ?? STARTER_SOURCES
}
const sourcesNow = () => useStore.getState().prefs.moneySources ?? STARTER_SOURCES
const setSources = (list: string[]) => useStore.getState().setPrefs({ moneySources: list })
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Keeps a source for next time (if it isn't in the list yet). */
export function keepSource(name: string) {
  const n = name.trim()
  if (n && !sourcesNow().some((x) => sameText(x, n))) setSources([...sourcesNow(), n])
}

/** Renames a source in the list and on all money that came in from it, in every expense mode. */
function renameSource(from: string, to: string) {
  const n = to.trim()
  if (!n || sameText(from, n) && from.trim() === n) return
  const s = useStore.getState()
  setSources(sourcesNow().filter((x) => !sameText(x, n) || sameText(x, from)).map((x) => (sameText(x, from) ? n : x)))
  s.changeWallet((w) => renameNote(w, 'add', from, n))
  let changed = false
  const bookData = Object.fromEntries(
    Object.entries(s.bookData).map(([id, d]) => {
      const wallet = renameNote(d.wallet, 'add', from, n)
      if (wallet !== d.wallet) changed = true
      return [id, wallet === d.wallet ? d : { ...d, wallet }]
    }),
  )
  if (changed) useStore.setState({ bookData })
}

// ---- Expense modes: each has its own money ----

const MODES_ID = 'expense-modes'

/** Hides the row of modes, or brings it back. Always in the same spot; remembered. */
function ModesToggle() {
  const hidden = useChartHidden(MODES_ID)
  const label = hidden ? 'Show expense modes' : 'Hide expense modes'
  return (
    <button
      type="button"
      onClick={() => useStore.getState().toggleChart(MODES_ID)}
      aria-expanded={!hidden}
      aria-label={label}
      title={label}
      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white"
    >
      <Layers className="h-3.5 w-3.5" /> Modes
      <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-200 ${hidden ? '' : 'rotate-180'}`} />
    </button>
  )
}

/** Switch expense modes with one tap, or start a new one. */
function ModeSwitch({ compact }: { compact?: boolean }) {
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  const [open, setOpen] = useState<null | 'new' | 'manage'>(null)
  const modal = open && <ExpenseModesModal startAdding={open === 'new'} onClose={() => setOpen(null)} />
  if (compact)
    return (
      <>
        <button onClick={() => setOpen('new')} title="A separate set of expenses and money, e.g. for a trip" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-500 transition hover:bg-white/5 hover:text-white">
          <Plus className="h-3.5 w-3.5" /> Mode
        </button>
        {modal}
      </>
    )
  return (
    <div className="flex items-center gap-1.5">
      <div role="tablist" aria-label="Expense mode" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {books.map((b) => {
          const on = b.id === bookId
          return (
            <button
              key={b.id}
              role="tab"
              aria-selected={on}
              onClick={() => pickBook(b.id)}
              className={`inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-[13px] font-medium transition active:scale-95 ${
                on ? 'border-emerald-400/40 bg-emerald-500/[0.12] text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
              }`}
            >
              <span className="max-w-[9rem] truncate">{b.name}</span>
            </button>
          )
        })}
        <button onClick={() => setOpen('new')} aria-label="New expense mode" title="New expense mode" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-dashed border-white/15 px-2.5 text-[13px] font-medium text-zinc-500 transition hover:border-white/30 hover:text-zinc-200">
          <Plus className="h-3.5 w-3.5" /> New
        </button>
      </div>
      <button onClick={() => openCopy()} aria-label="Copy expenses from another mode" title="Copy expenses from another mode" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/5 hover:text-white">
        <Copy className="h-3.5 w-3.5" />
      </button>
      <button onClick={() => setOpen('manage')} aria-label="Rename or delete modes" title="Rename or delete modes" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/5 hover:text-white">
        <Pencil className="h-3.5 w-3.5" />
      </button>
      {modal}
    </div>
  )
}

// ---- The card, set up ----

function Tracker({ state, today }: { state: WalletState; today: string }) {
  const f = useFmt()
  const u = useAlt()
  const shown = useGlide(state.total)
  const modes = useStore((s) => s.books.length)
  const modesHidden = useChartHidden(MODES_ID)
  const [managing, setManaging] = useState(false)
  const [panel, setPanel] = useState<null | 'in' | 'activity'>(null)
  const negative = state.total < 0

  const stats = useMemo(() => {
    const monthStart = `${today.slice(0, 7)}-01`
    let inn = 0
    let spent = 0
    for (const m of state.moves) {
      if ((m.spentOn ?? m.date) < monthStart) continue
      if (m.kind === 'add') inn += m.amount
      else if (m.kind === 'expense') spent += m.amount
    }
    const perDay = dailySpend(state, today)
    const lasts = perDay > 0 && state.total > 0 ? Math.floor(state.total / perDay) : null
    return { inn: round(inn), spent: round(spent), perDay, lasts }
  }, [state, today])

  const month = MONTHS_SHORT[Number(today.slice(5, 7)) - 1]

  return (
    <section id="wallet" aria-label="Your money" className={`${card} group/blur relative overflow-hidden`}>
      <div aria-hidden className={`pointer-events-none absolute -right-20 -top-28 h-56 w-96 rounded-full blur-3xl transition-colors duration-700 ${negative ? 'bg-rose-500/[0.1]' : 'bg-emerald-500/[0.09]'}`} />

      <div className="relative p-4 sm:p-6">
        <div className="flex items-center gap-2">
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${negative ? 'from-rose-400 to-orange-500' : 'from-emerald-400 to-teal-500'}`}>
            <WalletIcon className="h-4 w-4 text-white" strokeWidth={2.4} />
          </span>
          <h3 className="text-sm font-semibold text-zinc-100">Your money</h3>
          <span className="flex-1" />
          {modes < 2 ? <ModeSwitch compact /> : <ModesToggle />}
          <BlurToggle id="x-wallet" name="your money" />
          <button onClick={() => setManaging(true)} title="Accounts: add, rename, fix a balance" aria-label="Accounts" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/5 hover:text-white">
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
        {modes > 1 && !modesHidden && (
          <div className="animate-fade mt-3">
            <ModeSwitch />
          </div>
        )}

        <Blurred id="x-wallet" name="Your money" className="mt-4">
          <p className={`break-all text-[2.5rem] font-bold leading-none tabular-nums tracking-tight sm:text-5xl ${negative ? 'text-rose-300' : 'text-white'}`} aria-live="polite">
            {f(round(shown))}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-500">
            <span className="alt tabular-nums">≈ {u(state.total)}</span>
            {stats.inn > 0 && <span className="tabular-nums text-emerald-300/80">+{f(stats.inn, true)} in {month}</span>}
            {stats.spent > 0 && <span className="tabular-nums text-rose-300/80">−{f(stats.spent, true)} spent</span>}
            {stats.lasts !== null && (
              <span title={`At ${f(stats.perDay)} a day, your average over the last 2 weeks`} className={stats.lasts < 7 ? 'text-amber-200/80' : ''}>
                lasts ~{stats.lasts > 365 ? '1 yr+' : `${stats.lasts} day${stats.lasts === 1 ? '' : 's'}`}
              </span>
            )}
          </p>
        </Blurred>

        {/* Each account: tap to add money to it */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {state.accounts.map(({ account: a, balance }) => (
            <AccountTile key={a.id} account={a} balance={balance} />
          ))}
          <button
            onClick={() => setManaging(true)}
            className="flex min-h-[4.25rem] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/10 text-xs font-medium text-zinc-500 transition hover:border-white/25 hover:text-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" /> Account
          </button>
        </div>

        {negative && (
          <p className="animate-fade mt-3 flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-500/[0.07] px-3 py-2 text-xs text-rose-100/90">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-rose-300" />
            More spent than you had. Add the money that came in, or fix a balance in Accounts.
          </p>
        )}

        {/* Phones: adding money on its own line, the other two side by side under it */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => openWallet('add')}
            className="inline-flex h-11 basis-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 text-sm font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:brightness-110 active:scale-[0.98] sm:h-10 sm:basis-auto"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} /> Add money
          </button>
          {state.accounts.length > 1 && (
            <button onClick={() => openWallet('move')} title="Between accounts, e.g. withdraw from Bank to Cash" className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 px-3.5 text-sm font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.04] active:scale-[0.98] sm:h-10 sm:flex-none">
              <ArrowLeftRight className="h-4 w-4 text-zinc-400" /> Move
            </button>
          )}
          <button onClick={() => openWallet('out')} title="Money that left, not spending (savings, lent…)" className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 px-3.5 text-sm font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.04] active:scale-[0.98] sm:h-10 sm:flex-none">
            <Minus className="h-4 w-4 text-zinc-400" /> Take out
          </button>
        </div>
      </div>

      {/* History: hidden until asked for */}
      <div className="relative grid grid-cols-2 border-t border-white/[0.06]">
        {(
          [
            ['in', ArrowDownLeft, 'Money in'],
            ['activity', History, 'All activity'],
          ] as const
        ).map(([id, Icon, label]) => {
          const on = panel === id
          return (
            <button
              key={id}
              onClick={() => setPanel(on ? null : id)}
              aria-expanded={on}
              className={`flex items-center justify-center gap-2 py-3 text-[13px] font-medium transition first:border-r first:border-white/[0.06] ${on ? 'bg-white/[0.03] text-white' : 'text-zinc-400 hover:bg-white/[0.02] hover:text-zinc-200'}`}
            >
              <Icon className={`h-4 w-4 ${on ? (id === 'in' ? 'text-emerald-300' : 'text-zinc-300') : 'text-zinc-500'}`} />
              {label}
              <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-200 ${on ? 'rotate-180' : ''}`} />
            </button>
          )
        })}
      </div>
      {panel === 'in' && <MoneyIn today={today} />}
      {panel === 'activity' && <Activity state={state} today={today} />}

      {managing && <AccountsModal state={state} onClose={() => setManaging(false)} />}
    </section>
  )
}

function AccountTile({ account: a, balance }: { account: WalletAccount; balance: number }) {
  const f = useFmt()
  const shownBal = useGlide(balance)
  return (
    <button
      onClick={() => openWallet('add', a.id)}
      title={`Add money to ${a.name}`}
      className="group/tile relative flex min-h-[4.25rem] flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3 text-left transition hover:border-white/20 hover:bg-white/[0.04] active:scale-[0.98]"
    >
      <span className="flex w-full items-center gap-2">
        <AccountChip account={a} size="sm" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-400">{a.name}</span>
        <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition group-hover/tile:text-emerald-300" />
      </span>
      <Blurred id="x-wallet" name={a.name} hint={false}>
        <span className={`mt-1.5 block truncate text-base font-semibold tabular-nums ${balance < 0 ? 'text-rose-300' : 'text-white'}`}>{f(round(shownBal))}</span>
      </Blurred>
    </button>
  )
}

// ---- Money in: when it came, and from what ----

const monthKey = (k: string) => k.slice(0, 7)
const shiftMonth = (m: string, by: number) => {
  const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const monthTitle = (m: string, today: string) => `${MONTHS_SHORT[Number(m.slice(5, 7)) - 1]}${m.slice(0, 4) === today.slice(0, 4) ? '' : ` ${m.slice(0, 4)}`}`
const NOT_SAID = 'Not said'

function MoneyIn({ today }: { today: string }) {
  const f = useFmt()
  const wallet = useStore((s) => s.wallet)
  const [month, setMonth] = useState(monthKey(today))
  const [source, setSource] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const accounts = useMemo(() => new Map(wallet.accounts.map((a) => [a.id, a])), [wallet.accounts])
  const state = useWallet(today)
  const counting = useMemo(() => new Set(state?.moves.map((m) => m.id)), [state])

  const ins = useMemo(() => wallet.entries.filter((e) => e.kind === 'add' && accounts.has(e.account)), [wallet.entries, accounts])
  const first = ins.reduce((m, e) => (monthKey(e.date) < m ? monthKey(e.date) : m), monthKey(today))
  const list = ins.filter((e) => monthKey(e.date) === month).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
  const total = round(list.reduce((n, e) => n + e.amount, 0))
  const yearTotal = round(ins.reduce((n, e) => (e.date.startsWith(month.slice(0, 4)) ? n + e.amount : n), 0))
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; amount: number; count: number }>()
    for (const e of list) {
      const name = e.note || NOT_SAID
      const g = m.get(name.toLowerCase()) ?? { name, amount: 0, count: 0 }
      g.amount += e.amount
      g.count++
      m.set(name.toLowerCase(), g)
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount)
  }, [list])
  const pickedList = source ? list.filter((e) => sameText(e.note || NOT_SAID, source)) : list

  const go = (by: number) => {
    setMonth((m) => shiftMonth(m, by))
    setSource(null)
  }

  return (
    <div className="animate-fade relative border-t border-white/[0.06] px-4 pb-4 pt-3 sm:px-6">
      <div className="flex items-center gap-1">
        <button onClick={() => go(-1)} disabled={month <= first} aria-label="Previous month" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/5 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-[4.5rem] text-center text-sm font-semibold text-zinc-100">{monthTitle(month, today)}</span>
        <button onClick={() => go(1)} disabled={month >= monthKey(today)} aria-label="Next month" className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/5 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent">
          <ChevronRight className="h-4 w-4" />
        </button>
        <span className="flex-1" />
        <button onClick={() => setEditing(true)} title="Edit your sources" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
          <Tags className="h-3.5 w-3.5" /> Sources
        </button>
        <button onClick={() => openWallet('add')} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25">
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>

      <Blurred id="x-wallet" name="Money in" hint={false}>
        <div className="mt-2 flex items-baseline justify-between gap-3 px-1">
          <p className="text-2xl font-bold tabular-nums tracking-tight text-emerald-300">+{f(total)}</p>
          <p className="text-[11px] tabular-nums text-zinc-500">
            {month.slice(0, 4)}: +{f(yearTotal, true)}
          </p>
        </div>

        {/* By source: tap one to see only it */}
        {groups.length > 0 && (
          <ul className="mt-3 space-y-1">
            {groups.map((g) => {
              const on = source !== null && sameText(source, g.name)
              const dim = source !== null && !on
              return (
                <li key={g.name}>
                  <button
                    onClick={() => setSource(on ? null : g.name)}
                    aria-pressed={on}
                    className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.04] ${on ? 'bg-white/[0.05]' : ''} ${dim ? 'opacity-45' : ''}`}
                  >
                    <span className={`w-24 shrink-0 truncate text-xs font-medium sm:w-32 ${g.name === NOT_SAID ? 'text-zinc-500' : 'text-zinc-200'}`}>{g.name}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                      <span className="block h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-[width] duration-500" style={{ width: `${total > 0 ? (g.amount / total) * 100 : 0}%` }} />
                    </span>
                    <span className="w-20 shrink-0 text-right text-xs font-semibold tabular-nums text-emerald-200">{f(round(g.amount), true)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {/* Each time money came in */}
        {pickedList.length > 0 ? (
          <ul className="mt-3 space-y-0.5 border-t border-white/[0.05] pt-2">
            {pickedList.map((e) => {
              const a = accounts.get(e.account)
              return (
                <li key={e.id}>
                  <button onClick={() => editEntry(e.id)} title="Edit" className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.04]">
                    <span className="w-14 shrink-0 text-[11px] font-medium leading-tight text-zinc-500">{dayLabel(e.date, today).replace(/^\w+, /, '')}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm ${e.note ? 'text-zinc-100' : 'text-zinc-500'}`}>{e.note || NOT_SAID}</span>
                      {a && (
                        <span className="flex items-center gap-1 text-[11px] text-zinc-500">
                          <span className={`h-1.5 w-1.5 rounded-full ${colorOf(a).bar}`} /> {a.name}
                          {!counting.has(e.id) && <span title="From before your last count: not in your balance or in Wants. Tap to change that." className="ml-1 rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] text-zinc-400">Not counted</span>}
                        </span>
                      )}
                    </span>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${counting.has(e.id) ? 'text-emerald-300' : 'text-zinc-500'}`}>+{f(e.amount)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-white/[0.08] px-3 py-5 text-center text-sm text-zinc-500">No money came in during {monthTitle(month, today)}.</p>
        )}
      </Blurred>

      {editing && <SourcesModal onClose={() => setEditing(false)} />}
    </div>
  )
}

/** Your list of sources: add, rename (past money follows), put in order, take out. */
function SourcesModal({ onClose }: { onClose: () => void }) {
  const list = useSources()
  const drag = useDragId()
  const [draft, setDraft] = useState('')

  function add() {
    const n = draft.trim()
    if (!n) return
    if (list.some((x) => sameText(x, n))) return toast.info(`“${n}” is already there.`)
    setSources([...list, n.slice(0, MAX_WALLET_NOTE)])
    setDraft('')
  }

  return (
    <Modal title="Where money comes from" subtitle="Offered when you add money. Renaming one renames it on past money too." onClose={onClose} width="max-w-md">
      <div className="space-y-3">
        {list.length > 0 ? (
          <ul className="space-y-1">
            {list.map((n, i) => (
              <SourceRow key={n} name={n} index={i} list={list} drag={drag} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center text-sm text-zinc-500">No sources yet.</p>
        )}
        <form onSubmit={(e) => (e.preventDefault(), add())} className="flex gap-2">
          <input
            value={draft}
            maxLength={MAX_WALLET_NOTE}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. Freelance, Scholarship"
            aria-label="New source"
            className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
          />
          <button disabled={!draft.trim()} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.08] px-4 text-sm font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-40">
            <Plus className="h-4 w-4" /> Add
          </button>
        </form>
      </div>
    </Modal>
  )
}

function SourceRow({ name, index, list, drag }: { name: string; index: number; list: string[]; drag: ReturnType<typeof useDragId> }) {
  const [text, setText] = useState(name)
  const sort = useSortable({ id: name, index, ids: () => list, ...drag, onMove: (id, to) => setSources(moveIn(sourcesNow(), id, to)) })

  function save() {
    const n = text.trim()
    if (!n || n === name) return setText(name)
    renameSource(name, n)
  }
  function remove() {
    const before = sourcesNow()
    setSources(before.filter((x) => x !== name))
    toast.undo(`Took out “${name}”. Past money from it keeps its name.`, () => setSources(before))
  }

  return (
    <li {...sort.zone} className={`relative flex items-center gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1 ${sort.dragging ? 'opacity-40' : ''}`}>
      {sort.dropAt && <DropLine at={sort.dropAt} />}
      <Grip grip={sort.handle('li')} label={name} small />
      <input
        value={text}
        maxLength={MAX_WALLET_NOTE}
        aria-label="Source name"
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-sm text-zinc-100 outline-none transition hover:border-white/10 focus:border-indigo-400/50 focus:bg-black/30"
      />
      <button onClick={remove} aria-label={`Take out ${name}`} title="Take out" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-red-500/10 hover:text-red-300">
        <X className="h-4 w-4" />
      </button>
    </li>
  )
}

type Filter = 'all' | 'in' | 'spent' | 'out' | 'move'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'in', label: 'In' },
  { id: 'spent', label: 'Spent' },
  { id: 'out', label: 'Out' },
  { id: 'move', label: 'Moves' },
]
const fits = (m: Pick<Move, 'kind'>, f: Filter) =>
  f === 'all' || (f === 'in' && m.kind === 'add') || (f === 'spent' && m.kind === 'expense') || (f === 'out' && m.kind === 'out') || (f === 'move' && (m.kind === 'move' || m.kind === 'set'))

/** Everything that counted, newest first, grouped by day, with the total after each. */
function Activity({ state, today }: { state: WalletState; today: string }) {
  const f = useFmt()
  const [all, setAll] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [account, setAccount] = useState<string | null>(null)
  const sources = useLinkSources()
  const [clearing, setClearing] = useState(false)
  const [older, setOlder] = useState(false)
  const wallet = useStore((s) => s.wallet)
  const rows = useMemo(() => withTotals(state).filter((r) => !isBlankStart(wallet, r.move)), [state, wallet])
  // Before the last count: they don't change the balance, and a Wants mode doesn't look at them either.
  const past = useMemo(() => uncounted(wallet, state), [wallet, state]).filter(
    (e) => fits(e, filter) && (!account || e.account === account || e.to === account),
  )
  const expenses = useStore((s) => s.expenses)
  const pastSpent = useMemo(() => notOff(wallet, expenses), [wallet, expenses]).filter(
    (e) => (filter === 'all' || filter === 'spent') && (!account || (e.account || state.main) === account),
  )
  const byId = useMemo(() => new Map(state.accounts.map((a) => [a.account.id, a.account])), [state.accounts])
  const before = [
    ...pastSpent.map((e) => ({ id: e.id, kind: 'expense' as const, account: e.account || state.main, to: undefined, amount: e.amount, note: e.name || 'Expense', date: e.date, at: e.createdAt })),
    ...past,
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
  const picked = rows.filter(({ move: m }) => fits(m, filter) && (!account || touches(m, account)))
  const shown = all ? picked : picked.slice(0, 8)
  // Grouped by day, each with what came in and went out that day.
  const days = useMemo(() => {
    const out: { day: string; net: number; rows: typeof shown }[] = []
    for (const r of shown) {
      const last = out[out.length - 1]
      const g = last && last.day === r.move.date ? last : (out.push({ day: r.move.date, net: 0, rows: [] }), out[out.length - 1])
      g.rows.push(r)
      const m = r.move
      g.net += m.kind === 'add' ? m.amount : m.kind === 'expense' || m.kind === 'out' ? -m.amount : 0
    }
    return out
  }, [shown])

  const remove = (m: { id: string; kind: Move['kind'] }) => (m.kind === 'expense' ? deleteExpense(m.id, sources.get(m.id), f) : deleteEntry(m.id, f))

  return (
    <div className="animate-fade relative border-t border-white/[0.06] pt-3">
          <div className="px-2 pb-3 sm:px-4">
            {/* Filters: what kind, and which account */}
            <div className="flex flex-wrap items-center gap-1.5 px-2 pb-2">
              <div role="tablist" aria-label="Show" className="flex w-full rounded-lg border border-white/10 bg-white/[0.03] p-0.5 sm:w-auto">
                {FILTERS.map((x) => (
                  <button
                    key={x.id}
                    role="tab"
                    aria-selected={filter === x.id}
                    onClick={() => setFilter(x.id)}
                    className={`h-7 flex-1 rounded-md px-2.5 text-xs font-medium transition ${filter === x.id ? 'bg-white/[0.1] text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
              {state.accounts.length > 1 &&
                state.accounts.map(({ account: a }) => {
                  const on = account === a.id
                  const Icon = ICONS[a.icon]
                  return (
                    <button
                      key={a.id}
                      aria-pressed={on}
                      onClick={() => setAccount(on ? null : a.id)}
                      className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition ${on ? `${colorOf(a).soft} border-transparent text-white ring-1 ${colorOf(a).ring}` : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'}`}
                    >
                      <Icon className={`h-3 w-3 ${colorOf(a).text}`} /> {a.name}
                    </button>
                  )
                })}
            </div>

            {days.length === 0 && <p className="px-3 py-6 text-center text-sm text-zinc-500">Nothing here yet.</p>}
            {days.length > 0 && <p className="px-2 text-[11px] text-zinc-500">Tap anything to edit it.</p>}
            {days.map((g) => (
              <div key={g.day} className="mt-1">
                <p className="flex items-center justify-between px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  <span>{dayLabel(g.day, today)}</span>
                  {g.net !== 0 && (
                    <span className={`tabular-nums normal-case tracking-normal ${g.net > 0 ? 'text-emerald-300/70' : 'text-rose-300/70'}`}>
                      {g.net > 0 ? '+' : '−'}
                      {f(Math.abs(round(g.net)), true)}
                    </span>
                  )}
                </p>
                <ul className="space-y-0.5">
                  {g.rows.map(({ move: m, total }) => {
                    const acc = byId.get(m.account || m.to || '')
                    const to = m.to ? byId.get(m.to) : undefined
                    const from = m.expenseId ? sources.get(m.expenseId) : undefined
                    const label =
                      m.kind === 'set'
                        ? `${acc?.name ?? 'Account'} balance set`
                        : m.kind === 'move'
                          ? `${byId.get(m.account)?.name ?? 'Elsewhere'} → ${to?.name ?? 'elsewhere'}`
                          : m.label || (m.kind === 'add' ? 'Money in' : m.kind === 'out' ? 'Taken out' : 'Expense')
                    const look =
                      m.kind === 'add'
                        ? { icon: ArrowDownLeft, chip: 'bg-emerald-500/15 text-emerald-300', tone: 'text-emerald-300', sign: '+' }
                        : m.kind === 'expense'
                          ? { icon: Receipt, chip: 'bg-rose-500/15 text-rose-300', tone: 'text-rose-300', sign: '−' }
                          : m.kind === 'out'
                            ? { icon: Minus, chip: 'bg-sky-500/15 text-sky-300', tone: 'text-sky-300', sign: '−' }
                            : m.kind === 'move'
                              ? { icon: ArrowLeftRight, chip: 'bg-violet-500/15 text-violet-300', tone: 'text-zinc-300', sign: '' }
                              : { icon: Scale, chip: 'bg-white/10 text-zinc-300', tone: 'text-zinc-200', sign: '' }
                    const body = (
                      <>
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${look.chip}`}>
                          <look.icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm text-zinc-100">{label}</span>
                            {from && (
                              <span className={`shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider ${from.kind === 'wants' ? 'bg-violet-400/15 text-violet-200' : 'bg-emerald-400/15 text-emerald-200'}`} title={`From ${from.mode}`}>
                                {from.kind === 'wants' ? 'Want' : 'Need'}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-1 truncate text-[11px] text-zinc-500">
                            {m.kind !== 'move' && acc && (
                              <>
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colorOf(acc).bar}`} />
                                {acc.name}
                                {m.spentOn && m.spentOn !== m.date && ` · copied, spent ${dayLabel(m.spentOn, today)}`}
                              </>
                            )}
                            {m.kind === 'move' && 'Between accounts'}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={`block text-sm font-semibold tabular-nums ${look.tone}`}>
                            {look.sign}
                            {f(m.amount)}
                          </span>
                          <span className="block text-[11px] tabular-nums text-zinc-600">{f(total)}</span>
                        </span>
                      </>
                    )
                    return (
                      <li key={`${m.kind}-${m.id}`} className="group">
                        <div className="flex items-center gap-3 rounded-xl pr-2 transition hover:bg-white/[0.04]">
                          <button
                            onClick={() => (m.kind === 'expense' ? useStore.getState().openModal({ type: 'expense', editId: m.expenseId }) : editEntry(m.id))}
                            title="Edit"
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pl-2 text-left"
                          >
                            {body}
                          </button>
                          <button
                            onClick={() => remove(m)}
                            aria-label={`Remove ${label}`}
                            title="Remove"
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-red-500/10 hover:text-red-300 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
            {picked.length > 8 && (
              <button onClick={() => setAll((a) => !a)} className="mt-1 w-full rounded-xl py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
                {all ? 'Show less' : `Show all ${picked.length}`}
              </button>
            )}

            {before.length > 0 && (
              <div className="mt-2 border-t border-white/[0.06] pt-2">
                <button onClick={() => setOlder((o) => !o)} aria-expanded={older} className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
                  <span className="flex-1">Before your last count ({before.length})</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${older ? 'rotate-180' : ''}`} />
                </button>
                {older && (
                  <div className="animate-fade">
                    <p className="px-2 pb-1 text-[11px] text-zinc-500">These don’t count in your balance or in Wants. Tap one to edit it or make it count.</p>
                    <ul>
                      {before.map((e) => {
                        const name = byId.get(e.account)?.name ?? 'Account'
                        const label = e.kind === 'set' ? `${name} balance set` : e.kind === 'move' ? `${name} → ${byId.get(e.to ?? '')?.name ?? 'elsewhere'}` : e.note || (e.kind === 'add' ? 'Money in' : 'Taken out')
                        return (
                          <li key={e.id} className="flex items-center gap-3 rounded-xl pr-2 transition hover:bg-white/[0.03]">
                            <button onClick={() => (e.kind === 'expense' ? useStore.getState().openModal({ type: 'expense', editId: e.id }) : editEntry(e.id))} title="Edit" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 pl-2 text-left">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-zinc-300">{label}</span>
                              <span className="block truncate text-[11px] text-zinc-500">
                                {dayLabel(e.date, today)}
                                {e.kind !== 'set' && e.kind !== 'move' && ` · ${name}`}
                              </span>
                            </span>
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-zinc-400">
                              {e.kind === 'add' ? '+' : e.kind === 'out' || e.kind === 'expense' ? '−' : ''}
                              {f(e.amount)}
                            </span>
                            </button>
                            <button onClick={() => remove(e)} aria-label={`Remove ${label}`} title="Remove" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-red-500/10 hover:text-red-300">
                              <X className="h-4 w-4" />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <button onClick={() => setClearing(true)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.07] py-2.5 text-xs font-medium text-zinc-400 transition hover:border-red-400/30 hover:text-red-300">
              <Trash2 className="h-3.5 w-3.5" /> Delete past activity or reset
            </button>
            {clearing && <ClearWalletModal onClose={() => setClearing(false)} />}
          </div>
    </div>
  )
}

// ---- Accounts: add, rename, recolour, delete ----

function AccountsModal({ state, onClose }: { state: WalletState; onClose: () => void }) {
  const f = useFmt()
  const accounts = useStore((s) => s.wallet.accounts)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const [key, setKey] = useState(0)
  const balanceOf = new Map(state.accounts.map((a) => [a.account.id, a.balance]))
  const change = useStore.getState().changeWallet
  const suggestions = SUGGESTED_ACCOUNTS.filter((n) => !accounts.some((a) => a.name.toLowerCase() === n.toLowerCase()))

  function add(n = name) {
    if (!n.trim()) return
    change((w) => addAccount(w, n, amount ?? 0).wallet)
    toast.success(`Added ${n.trim()}${amount ? ` with ${f(amount)}` : ''}.`)
    setName('')
    setAmount(null)
    setKey((k) => k + 1)
  }

  return (
    <Modal title="Accounts" subtitle="Where your money is. Type a new amount to correct a balance." onClose={onClose} width="max-w-lg">
      <ul className="space-y-1.5">
        {accounts.map((a, i) => (
          <AccountRow key={a.id} account={a} balance={balanceOf.get(a.id) ?? 0} first={i === 0} only={accounts.length === 1} />
        ))}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
        className="mt-5 rounded-2xl border border-dashed border-white/10 p-3"
      >
        <p className="mb-2 text-xs font-medium text-zinc-400">Add an account</p>
        <div className="flex gap-2">
          <input
            value={name}
            maxLength={MAX_ACCOUNT_NAME}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. GCash"
            className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
          />
          <div className="w-32 shrink-0">
            <MoneyInput key={key} value={amount} nullable onChange={setAmount} placeholder="0" ariaLabel="Starting amount" />
          </div>
          <button disabled={!name.trim()} className="h-11 shrink-0 rounded-xl bg-indigo-500 px-4 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40">
            Add
          </button>
        </div>
        {suggestions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {suggestions.map((n) => (
              <button key={n} type="button" onClick={() => setName(n)} className="h-8 rounded-full border border-white/10 px-3 text-xs text-zinc-400 transition hover:border-white/25 hover:text-zinc-200">
                {n}
              </button>
            ))}
          </div>
        )}
      </form>
    </Modal>
  )
}

function AccountRow({ account: a, balance, first, only }: { account: WalletAccount; balance: number; first: boolean; only: boolean }) {
  const f = useFmt()
  const [name, setName] = useState(a.name)
  const [open, setOpen] = useState(false)
  const change = useStore.getState().changeWallet

  const [fixed, setFixed] = useState<number | null>(balance)
  useEffect(() => setFixed(balance), [balance])
  /** A new balance typed in: the account is set to it from now on. */
  function fix() {
    const v = round(fixed ?? 0)
    if (v === round(balance)) return
    const before = useStore.getState().wallet
    change((w) => setAmounts(w, { [a.id]: v }, { [a.id]: balance }))
    toast.undo(`${a.name} is now ${f(v)}.`, () => useStore.getState().changeWallet(() => before))
  }

  function remove() {
    const before = useStore.getState().wallet
    change((w) => removeAccount(w, a.id))
    toast.undo(`Deleted ${a.name}.`, () => useStore.getState().changeWallet(() => before))
  }

  return (
    <li className="rounded-xl border border-white/[0.06] bg-white/[0.02]">
      <div className="flex items-center gap-2 p-1.5">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Icon and colour of ${a.name}`} title="Icon and colour" className="rounded-lg p-0.5 transition hover:bg-white/[0.06]">
          <AccountChip account={a} />
        </button>
        <input
          value={name}
          maxLength={MAX_ACCOUNT_NAME}
          aria-label="Account name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() && name.trim() !== a.name ? change((w) => updateAccount(w, a.id, { name })) : setName(a.name))}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-zinc-100 outline-none transition hover:border-white/10 focus:border-indigo-400/50 focus:bg-black/30"
        />
        {first && <span title="Expenses with no account come from here" className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-zinc-400">Default</span>}
        <div className="w-28 shrink-0" title="Correct the balance (e.g. after counting your cash)" onBlur={fix}>
          <MoneyInput key={balance} value={fixed} nullable onChange={setFixed} placeholder="0" ariaLabel={`${a.name} balance`} />
        </div>
        <button
          type="button"
          onClick={remove}
          disabled={only}
          aria-label={`Delete ${a.name}`}
          title={only ? 'You need at least one' : 'Delete'}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-red-500/10 hover:text-red-300 disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <div className={`grid transition-all duration-200 ease-out ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`} inert={!open}>
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-wrap gap-1.5 px-3 pt-1">
            {ACCOUNT_ICONS.map((ic) => {
              const Icon = ICONS[ic]
              return (
                <button
                  key={ic}
                  type="button"
                  onClick={() => change((w) => updateAccount(w, a.id, { icon: ic }))}
                  aria-pressed={a.icon === ic}
                  aria-label={ic}
                  className={`grid h-8 w-8 place-items-center rounded-lg transition ${a.icon === ic ? 'bg-white/[0.12] text-white ring-1 ring-white/30' : 'text-zinc-400 hover:bg-white/[0.06]'}`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              )
            })}
          </div>
          <ColorRow value={a.color} onChange={(color) => change((w) => updateAccount(w, a.id, { color }))} />
        </div>
      </div>
    </li>
  )
}

// ---- The dialog: add, take out, move (and edit any of them, or a balance that was set) ----

const QUICK = [100, 500, 1000, 5000]
const TABS: { id: Exclude<Mode, 'set'>; label: string; icon: typeof Plus }[] = [
  { id: 'add', label: 'Add', icon: Plus },
  { id: 'out', label: 'Take out', icon: Minus },
  { id: 'move', label: 'Move', icon: ArrowLeftRight },
]

export function WalletModal({ mode: startMode, account: startAccount, editId }: { mode: Mode; account?: string; editId?: string }) {
  const close = useStore((s) => s.closeModal)
  const f = useFmt()
  const today = todayKey()
  const state = useWallet(today)
  const wallet = useStore((s) => s.wallet)
  const expenses = useStore((s) => s.expenses)
  const sources = useSources()
  const accounts = state?.accounts ?? []
  const balance = useMemo(() => Object.fromEntries(accounts.map((a) => [a.account.id, a.balance])), [accounts])
  const editing = useMemo(() => (editId ? wallet.entries.find((e) => e.id === editId) : undefined), [editId, wallet.entries])
  const pick = (id?: string) => (id && accounts.some((a) => a.account.id === id) ? id : accounts[0]?.account.id ?? '')

  const first: Mode = editing ? editing.kind : startMode === 'set' || (accounts.length < 2 && startMode === 'move') ? 'add' : startMode
  const [mode, setMode] = useState<Mode>(first)
  const [account, setAccount] = useState(() => pick(editing?.account ?? startAccount))
  const [to, setTo] = useState(() => editing?.to ?? accounts.find((a) => a.account.id !== pick(editing?.account ?? startAccount))?.account.id ?? '')
  const [amount, setAmount] = useState<number | null>(editing?.amount ?? null)
  const [note, setNote] = useState(editing?.note ?? '')
  const [date, setDate] = useState(editing?.date ?? today)
  const [keep, setKeep] = useState(true)
  const [calOpen, setCalOpen] = useState(false)
  /** Whether it changes the balance now. Money dated before the balance was set does, unless you say that amount already had it. */
  const counted = !editing || !!state?.moves.some((m) => m.id === editing.id)
  // One that doesn't count starts to once it's changed: what's typed now is what's current. (Unless you say otherwise.)
  const changed = !!editing && (amount !== editing.amount || date !== editing.date || account !== editing.account || mode !== editing.kind || (mode === 'move' && to !== editing.to))
  const [said, setInclude] = useState<boolean | null>(null)
  const include = said ?? (counted || changed)
  const [key, setKey] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  if (!state) return null
  const name = (id: string) => accounts.find((a) => a.account.id === id)?.account.name ?? ''
  const ok = mode === 'set' ? amount !== null : (amount ?? 0) > 0 && (mode !== 'move' || (!!to && to !== account))
  const typed = note.trim()
  // Adding money from a source that isn't in your list yet: offer to keep it.
  const isNew = mode === 'add' && !!typed && !sources.some((x) => sameText(x, typed))

  const chips =
    mode === 'add'
      ? [...sources, ...pastNotes(wallet, 'add').filter((n) => !sources.some((x) => sameText(x, n))).slice(0, 3)]
      : mode === 'out'
        ? [...pastNotes(wallet, 'out'), ...STARTER_OUTS].filter((n, i, l) => l.findIndex((x) => sameText(x, n)) === i).slice(0, 7)
        : []

  function switchTo(m: Exclude<Mode, 'set'>) {
    setMode(m)
    if (!editing) setNote('')
    if (m === 'move' && to === account) setTo(accounts.find((a) => a.account.id !== account)?.account.id ?? '')
    requestAnimationFrame(() => box.current?.querySelector('input')?.focus())
  }

  // Dated before an account it's for was last set: it only changes that balance if you say so.
  const early = mode === 'set' ? [] : accounts.filter((a) => (a.account.id === account || (mode === 'move' && a.account.id === to)) && !isAfter(date, editing?.at ?? Infinity, a.set))

  /** The wallet with what's typed here in it. */
  function change(w: Wallet): { wallet: Wallet; entry?: WalletEntry } {
    const d = { amount: amount ?? 0, account, date, note: mode === 'move' && editing?.kind !== 'move' ? '' : note, ...(mode === 'move' ? { to } : {}) }
    if (!editing) return addEntry(w, { ...d, kind: mode, late: early.length > 0 && include })
    const late = !early.length ? undefined : include ? true : counted ? false : undefined
    return { wallet: updateEntry(w, editing.id, { ...d, ...(mode === 'set' ? {} : { kind: mode }), late }) }
  }

  function save() {
    if (!ok) {
      box.current?.querySelector('input')?.focus()
      return toast.error(mode === 'move' && to === account ? 'Pick two different accounts.' : 'Type an amount.')
    }
    const s = useStore.getState()
    if (isNew && keep) keepSource(typed)
    if (editing) {
      const before = s.wallet
      s.changeWallet((w) => change(w).wallet)
      close()
      return toast.undo('Saved.', () => useStore.getState().changeWallet(() => before))
    }
    const { wallet: next, entry: added } = change(s.wallet)
    s.changeWallet(() => next)
    close()
    const n = typed ? ` from ${typed}` : ''
    const msg =
      mode === 'add'
        ? `Added ${f(amount!)} to ${name(account)}${n}.`
        : mode === 'out'
          ? `Took ${f(amount!)} out of ${name(account)}${typed ? ` · ${typed}` : ''}.`
          : `Moved ${f(amount!)} from ${name(account)} to ${name(to)}.`
    if (added) toast.undo(msg, () => useStore.getState().changeWallet((w) => removeEntry(w, added.id)))
  }

  function remove() {
    if (!editing) return
    close()
    deleteEntry(editing.id, f)
  }

  const titles = editing
    ? { add: 'Edit money in', out: 'Edit money taken out', move: 'Edit move', set: `Edit ${name(account)} balance` }
    : { add: 'Add money', out: 'Take money out', move: 'Move money', set: '' }
  const subtitles = { add: 'When it came in, and from what.', out: 'Money that left, not spending.', move: 'Between your accounts.', set: 'What you had in it that day.' }
  const accent = mode === 'add' ? 'from-emerald-500 to-teal-500 shadow-emerald-500/20' : mode === 'out' ? 'from-sky-500 to-indigo-500 shadow-sky-500/20' : 'from-indigo-500 to-violet-500 shadow-indigo-500/20'

  // What each balance becomes, worked out the same way as the real thing. Editing: only the ones that change.
  const nowBal = balance[account] ?? 0
  const after = ok ? walletState(change(wallet).wallet, expenses, today) : state
  const preview = accounts
    .map((a) => ({ id: a.account.id, from: a.balance, to: after?.accounts.find((x) => x.account.id === a.account.id)?.balance ?? a.balance }))
    .filter((p) => p.from !== p.to || (!editing && (p.id === account || (mode === 'move' && p.id === to))))
  const dayChips = [
    ['Today', today],
    ['Yesterday', addDays(today, -1)],
  ] as const
  const otherDay = !dayChips.some(([, d]) => d === date)

  return (
    <Modal
      title={titles[mode]}
      subtitle={subtitles[mode]}
      onClose={close}
      width="max-w-md"
      footer={
        <div className="flex items-center gap-2">
          {editing && (
            <button onClick={remove} className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300 sm:h-10">
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
          <span className="flex-1" />
          <button onClick={close} className="h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white sm:h-10">
            Cancel
          </button>
          <button onClick={save} className={`h-11 rounded-xl bg-gradient-to-r px-6 text-sm font-semibold text-white shadow-lg transition hover:brightness-110 sm:h-10 ${accent} ${ok ? '' : 'opacity-50 shadow-none'}`}>
            {editing ? 'Save' : mode === 'add' ? 'Add' : mode === 'out' ? 'Take out' : 'Move'}
          </button>
        </div>
      }
    >
      <div className="space-y-5" onKeyDown={(e) => e.key === 'Enter' && !(e.target as HTMLElement).closest('button') && save()}>
        {mode !== 'set' && (
          <div role="tablist" aria-label="What to do" className={`grid rounded-xl border border-white/10 bg-white/[0.03] p-1 ${accounts.length > 1 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {TABS.filter((t) => t.id !== 'move' || accounts.length > 1).map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={mode === t.id}
                onClick={() => switchTo(t.id)}
                className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition ${mode === t.id ? 'bg-white/[0.09] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'}`}
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            ))}
          </div>
        )}

        <div ref={box}>
          <MoneyInput key={`${mode}-${key}`} value={amount} nullable onChange={setAmount} size="md" placeholder="0" autoFocus={!editing} ariaLabel="Amount" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => (setAmount(round((amount ?? 0) + q)), setKey((k) => k + 1))}
                className="h-8 rounded-full border border-white/10 px-3 text-xs font-medium tabular-nums text-zinc-300 transition hover:border-white/25 hover:text-white active:scale-95"
              >
                +{f(q)}
              </button>
            ))}
            {(mode === 'out' || mode === 'move') && nowBal > 0 && !editing && (
              <button type="button" onClick={() => (setAmount(nowBal), setKey((k) => k + 1))} className="h-8 rounded-full border border-white/10 px-3 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:text-white">
                All
              </button>
            )}
          </div>
        </div>

        {(mode === 'add' || mode === 'out') && (
          <Field label={mode === 'add' ? 'From' : 'For'} optional>
            <div className="flex flex-wrap gap-1.5">
              {chips.map((n) => {
                const on = sameText(note, n)
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setNote(on ? '' : n)}
                    aria-pressed={on}
                    className={`h-8 rounded-full border px-3 text-xs font-medium transition active:scale-95 ${
                      on ? (mode === 'add' ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100' : 'border-sky-400/50 bg-sky-500/15 text-sky-100') : 'border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                    }`}
                  >
                    {n}
                  </button>
                )
              })}
            </div>
            <input
              value={note}
              maxLength={MAX_WALLET_NOTE}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === 'add' ? 'Or type where it came from' : 'Or type what it was for'}
              aria-label={mode === 'add' ? 'Where it came from' : 'What it was for'}
              className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/20 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm"
            />
            {isNew && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-zinc-400">
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
                Keep “{typed}” in my sources for next time
              </label>
            )}
          </Field>
        )}

        {mode !== 'set' && (
          <Field label={mode === 'add' ? 'Into' : 'From'}>
            <AccountPicker accounts={accounts.map((a) => a.account)} balance={balance} value={account} onChange={setAccount} />
          </Field>
        )}
        {mode === 'move' && (
          <Field label="To">
            <AccountPicker accounts={accounts.map((a) => a.account).filter((a) => a.id !== account)} balance={balance} value={to} onChange={setTo} />
          </Field>
        )}

        <Field label="When">
          <div className="flex flex-wrap items-center gap-1.5">
            {dayChips.map(([label, d]) => (
              <button
                key={d}
                type="button"
                onClick={() => setDate(d)}
                aria-pressed={date === d}
                className={`h-9 rounded-full border px-3 text-sm font-medium transition active:scale-95 ${date === d ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-300 hover:border-white/20'}`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCalOpen((o) => !o)}
              aria-expanded={calOpen}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition active:scale-95 ${otherDay ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-300 hover:border-white/20'}`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              {otherDay ? dayLabel(date, today).replace(/^\w+, /, '') : 'Other day'}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${calOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {calOpen && (
            <div className="animate-fade mt-2.5">
              <Calendar value={date} onChange={setDate} max={today} />
            </div>
          )}
          {early.length > 0 && (
            <div className="mt-2.5">
              <LateSwitch sets={early.map((a) => ({ name: a.account.name, date: a.set.date }))} on={include} onChange={setInclude} />
            </div>
          )}
        </Field>

        {preview.length > 0 && (
          <div className="space-y-1.5 rounded-2xl border border-white/[0.07] bg-black/25 px-4 py-3">
            {preview.map((p) => (
              <div key={p.id} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate text-zinc-400">{name(p.id)}</span>
                <span className="tabular-nums text-zinc-500">{f(p.from)}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                <span key={p.to} className={`animate-tick min-w-[5rem] text-right font-semibold tabular-nums ${p.to < 0 ? 'text-rose-300' : 'text-white'}`}>
                  {f(p.to)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** For something dated before a balance was last set: whether it still changes that balance. */
export function LateSwitch({ sets, on, onChange }: { sets: { name: string; date: string }[]; on: boolean; onChange: (on: boolean) => void }) {
  const today = todayKey()
  const day = (d: string) => dayLabel(d, today).replace(/^(Today|Yesterday)/, (x) => x.toLowerCase())
  return (
    <div className="animate-fade flex items-center gap-3 rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-100">Change the balance</p>
        <p className="mt-0.5 text-xs text-zinc-500">{sets.map((s) => `${s.name} was last set ${day(s.date)}`).join(', ')}. Turn this off if that amount already had this in it.</p>
      </div>
      <Switch on={on} onChange={onChange} label="Change the balance" />
    </div>
  )
}

/** Account chips, each with its balance. */
export function AccountPicker({ accounts, balance, value, onChange }: { accounts: WalletAccount[]; balance?: Record<string, number>; value: string; onChange: (id: string) => void }) {
  const f = useFmt()
  return (
    <div className="flex flex-wrap gap-1.5">
      {accounts.map((a) => {
        const on = value === a.id
        const c = colorOf(a)
        const Icon = ICONS[a.icon]
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(a.id)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition active:scale-95 ${
              on ? `${c.soft} border-transparent text-white ring-1 ${c.ring}` : 'border-white/10 text-zinc-300 hover:border-white/20 hover:text-white'
            }`}
          >
            <Icon className={`h-3.5 w-3.5 ${c.text}`} /> {a.name}
            {balance && <span className="text-xs font-normal tabular-nums text-zinc-400">{f(balance[a.id] ?? 0, true)}</span>}
          </button>
        )
      })}
    </div>
  )
}

function Field({ label, optional, children }: { label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-zinc-400">
        {label} {optional && <span className="font-normal text-zinc-600">optional</span>}
      </p>
      {children}
    </div>
  )
}
