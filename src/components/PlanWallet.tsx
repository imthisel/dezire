import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown, Wallet as WalletIcon } from 'lucide-react'
import { bookOf, useFmt, usePlan, useStore } from '../store'
import { todayKey } from '../lib/expenses'
import { currentIndex, MONTHS_SHORT } from '../lib/time'
import { round, walletState, type Wallet } from '../lib/wallet'
import { otherExpenses, walletMonths, type Pair, type WalletMonth, type WalletMonths } from '../lib/planWallet'
import type { Expense, WalletLink } from '../lib/types'
import { goTo } from '../nav'
import { toast } from '../toast'
import { BlurToggle, Blurred } from './Blur'
import { card } from './Dashboard'
import { Modal } from './Modal'
import { ICONS, colorOf } from './Wallet'

/*
 * A Wants mode next to real money. Each mode picks its own wallet (an expense mode and accounts in it); small signs then
 * say whether the wallet is over or under the plan: for the goal to make, the month's
 * budget, total earned, total spent and money left. The plan's own numbers never change.
 */

const openPicker = () => useStore.getState().openModal({ type: 'planWallet' })

export type Followed = WalletMonths & { name: string }

// Every month card asks for the same thing, so it's worked out once per change.
let cacheKey: unknown[] = []
let cache: WalletMonths | null = null
function monthsOf(wallet: Wallet, expenses: Expense[], link: WalletLink, today: string) {
  const key = [wallet, expenses, link, today]
  if (key.some((k, i) => k !== cacheKey[i])) {
    cacheKey = key
    cache = walletMonths(wallet, expenses, link.accounts, today)
  }
  return cache
}

/** The wallet the Wants mode in use is compared with. null = none chosen, or it's gone. */
export function useFollowed(): Followed | null {
  const link = useStore((s) => s.modes.find((m) => m.id === s.modeId)?.wallet)
  const wallet = useStore((s) => bookOf(s, link?.book).wallet)
  const expenses = useStore((s) => bookOf(s, link?.book).expenses)
  const books = useStore((s) => s.books)
  if (!link) return null
  const data = monthsOf(wallet, expenses, link, todayKey())
  if (!data) return null
  const names = data.accounts.map((a) => a.name)
  const picked = data.all && names.length > 1 ? 'All money' : names.length > 2 ? `${names.length} accounts` : names.join(' + ')
  const book = books.length > 1 ? books.find((b) => b.id === link.book)?.name : undefined
  return { ...data, name: book ? `${book} · ${picked}` : picked }
}

const NO_ITEMS: { expenseId?: string }[] = []
/** What a month's budget has to cover besides its Wants items: the wallet's other expenses that month. 0 without a wallet. */
export function useOtherExpenses(w: Followed | null, month: string) {
  const items = useStore((s) => s.months[month]?.items ?? NO_ITEMS)
  const list = w?.list
  return useMemo(() => (list ? otherExpenses(list, month, items) : 0), [list, month, items])
}

// ---- The sign ----

/** 'budget': a month's Wants items and other expenses together, against its budget. */
type SignKind = 'left' | 'earned' | 'spent' | 'budget'
const WHAT: Record<SignKind, string> = { left: 'money left', earned: 'earned', spent: 'spent', budget: 'in this month’s Wants and other expenses' }

/**
 * "↓ ₱4K under": the wallet against the plan. Green is on the good side, amber is behind, red is overspent.
 * `open`: the month isn't over, so money still missing is "to go". `note`: which months, when the number beside it covers others.
 */
export function PlanSign({ kind, pair, open, note, wallet, small, className = '' }: { kind: SignKind; pair: Pair; open?: boolean; note?: string; wallet: string; small?: boolean; className?: string }) {
  const f = useFmt()
  const diff = round(pair.wallet - pair.plan)
  // Nothing on either side: nothing to say.
  if (!round(pair.wallet) && !round(pair.plan)) return null
  const even = Math.abs(diff) < 0.005
  const over = diff > 0
  const spending = kind === 'spent' || kind === 'budget'
  const Icon = even ? Check : over ? ArrowUp : ArrowDown
  const tone = even || over !== spending ? 'bg-emerald-400/10 text-emerald-300' : spending ? 'bg-rose-400/10 text-rose-300' : 'bg-amber-300/10 text-amber-200'
  const text = even ? (kind === 'budget' ? 'On budget' : 'On plan') : `${f(Math.abs(diff), true)} ${over ? 'over' : open ? 'to go' : 'under'}`
  const title = `${wallet}: ${f(pair.wallet)} ${WHAT[kind]}. ${kind === 'budget' ? 'Budget' : 'Plan'}: ${f(pair.plan)}${note ? ` (${note})` : ''}.`
  return (
    <span title={title} className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <span className={`inline-flex min-w-0 items-center gap-0.5 rounded-md font-semibold tabular-nums ${small ? 'px-1 py-px text-[10px] max-sm:tracking-tight' : 'px-1.5 py-0.5 text-[11px]'} ${tone}`}>
        <Icon className={`shrink-0 ${small ? 'h-3 w-3 max-sm:h-2.5 max-sm:w-2.5' : 'h-3 w-3'}`} strokeWidth={2.75} aria-hidden />
        <span className="truncate">{text}</span>
      </span>
      {note && !small && <span className="truncate text-[11px] text-zinc-500">{note}</span>}
    </span>
  )
}

// ---- The overview's line: which wallet, and this month ----

export function PlanWalletBar() {
  const w = useFollowed()
  const f = useFmt()
  const plan = usePlan()
  const c = plan[currentIndex()]
  const other = useOtherExpenses(w, c.key)
  if (!w)
    return (
      <button
        type="button"
        onClick={openPicker}
        title="See if your real money is over or under this plan"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-2.5 text-xs font-medium text-zinc-400 transition hover:border-white/30 hover:text-zinc-100"
      >
        <WalletIcon className="h-3.5 w-3.5" /> Compare with a wallet
      </button>
    )
  const m = w.months.get(c.key)
  const month = MONTHS_SHORT[c.month]
  const one = w.accounts.length === 1 ? w.accounts[0] : null
  const Icon = one ? ICONS[one.icon] : WalletIcon
  const color = one ? colorOf(one) : { soft: 'bg-emerald-500/15', text: 'text-emerald-300' }
  return (
    <div className={`${card} group/blur flex flex-wrap items-center gap-x-6 gap-y-2.5 px-3 py-2.5 sm:px-4`}>
      <button type="button" onClick={openPicker} title="Change the wallet this mode is compared with" className="group/pick -m-1 flex min-w-0 max-w-full flex-1 items-center gap-2.5 rounded-lg p-1 text-left transition hover:bg-white/5 sm:flex-none">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${color.soft} ${color.text}`}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1 text-xs text-zinc-400 group-hover/pick:text-zinc-200">
            <span className="truncate">{w.name}</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </span>
          <Blurred id="w-wallet" name="Wallet" hint={false}>
            <span className={`block truncate text-sm font-semibold tabular-nums ${w.balance < 0 ? 'text-rose-300' : 'text-white'}`}>{f(w.balance)}</span>
          </Blurred>
        </span>
      </button>
      <BlurToggle id="w-wallet" name="wallet" className="sm:order-last sm:ml-auto" />
      {m && (
        <Blurred id="w-wallet" name="Wallet" hint={false} className="min-w-0 basis-full sm:basis-auto" innerClassName="flex flex-col gap-x-6 gap-y-1.5 sm:flex-row sm:flex-wrap">
          <ThisMonth label={`Made in ${month}`} value={f(m.made, true)} of={c.goal > 0 ? `of ${f(c.goal, true)} goal` : ''}>
            <PlanSign kind="earned" pair={{ wallet: m.made, plan: c.goal }} open wallet={w.name} />
          </ThisMonth>
          <ThisMonth label={`Spent in ${month}`} value={f(c.spent, true)} of={c.budget > 0 ? `of ${f(c.budget, true)} budget` : ''}>
            {c.budget > 0 && <PlanSign kind="budget" pair={{ wallet: c.spent + other, plan: c.budget }} wallet={w.name} />}
          </ThisMonth>
        </Blurred>
      )}
    </div>
  )
}

function ThisMonth({ label, value, of, children }: { label: string; value: string; of: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2.5 text-xs">
      <span className="min-w-0 truncate text-zinc-500">
        {label} <span className="font-semibold tabular-nums text-zinc-200">{value}</span> {of}
      </span>
      {children}
    </div>
  )
}

/** Under a month's totals: what the wallet did that month, in one line. Opens the picker. */
export function MonthWalletLine({ w, m, month, current }: { w: Followed; m: WalletMonth; /** "2027-03" */ month: string; current: boolean }) {
  const f = useFmt()
  return (
    <button
      type="button"
      onClick={openPicker}
      title="Change the wallet this mode is compared with"
      className="mt-1.5 flex w-full min-w-0 items-center gap-x-1.5 rounded-lg max-sm:flex-wrap px-1.5 py-1 text-left text-[11px] text-zinc-500 transition hover:bg-white/[0.04] hover:text-zinc-300"
    >
      <WalletIcon className="h-3 w-3 shrink-0" />
      <span className="min-w-0 truncate">{w.name}</span>
      <span className="ml-auto shrink-0 tabular-nums max-[349px]:basis-full max-[349px]:pl-[18px]">
        {current ? 'has' : 'ended at'} {f(m.balance, true)} · made {f(m.made, true)} · expenses {f(w.expenses.get(month) ?? 0, true)}
      </span>
    </button>
  )
}

// ---- Choosing it ----

export function PlanWalletModal() {
  const f = useFmt()
  const close = useStore((s) => s.closeModal)
  const mode = useStore((s) => s.modes.find((m) => m.id === s.modeId))
  const books = useStore((s) => s.books)
  const bookId = useStore((s) => s.bookId)
  const bookData = useStore((s) => s.bookData)
  const wallet = useStore((s) => s.wallet)
  const expenses = useStore((s) => s.expenses)
  const today = todayKey()
  const options = useMemo(
    () => books.map((b) => {
      const d = bookOf({ bookId, bookData, wallet, expenses }, b.id)
      return { ...b, state: walletState(d.wallet, d.expenses, today) }
    }),
    [books, bookId, bookData, wallet, expenses, today],
  )
  const tracked = options.filter((o) => o.state)

  // Accounts since deleted are dropped; a choice with nothing left starts over on everything in the expense mode in use.
  const [pick, setPick] = useState<WalletLink>(() => {
    const saved = mode?.wallet
    const at = tracked.find((o) => o.id === saved?.book)
    const kept = saved?.accounts.filter((id) => at?.state?.accounts.some((a) => a.account.id === id)) ?? []
    if (saved && at && (kept.length || !saved.accounts.length)) return { book: at.id, accounts: kept }
    return { book: (tracked.find((o) => o.id === bookId) ?? tracked[0])?.id ?? bookId, accounts: [] }
  })
  const toggle = (book: string, id: string) =>
    setPick((p) => {
      // Another expense mode, or everything until now: start from just this one.
      if (p.book !== book || !p.accounts.length) return { book, accounts: [id] }
      const next = p.accounts.includes(id) ? p.accounts.filter((x) => x !== id) : [...p.accounts, id]
      return { book, accounts: next.length ? next : p.accounts }
    })

  function save(link: WalletLink | null) {
    useStore.getState().setModeWallet(link)
    close()
    if (!link) toast.info(`“${mode?.name}” isn’t compared with a wallet any more.`)
  }

  if (!tracked.length)
    return (
      <Modal title="Compare with a wallet" onClose={close} width="max-w-md">
        <p className="text-sm leading-relaxed text-zinc-400">You’re not tracking your money yet. Say how much you have in Cash, Bank or anything else on the Expenses page, then choose it here.</p>
        <button
          onClick={() => {
            close()
            goTo('wallet')
          }}
          className="mt-4 h-11 w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-sm font-semibold text-white transition hover:brightness-110 sm:h-10"
        >
          Set up your money
        </button>
      </Modal>
    )

  return (
    <Modal
      title="Compare with a wallet"
      subtitle={<>For “{mode?.name}” only. Each Wants mode has its own.</>}
      onClose={close}
      width="max-w-md"
      footer={
        <div className="flex items-center gap-2">
          {mode?.wallet && (
            <button onClick={() => save(null)} className="mr-auto h-11 rounded-xl px-3 text-sm font-medium text-zinc-500 transition hover:text-white sm:h-10">
              Don’t compare
            </button>
          )}
          <button onClick={close} className="ml-auto h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:text-white sm:h-10">
            Cancel
          </button>
          <button onClick={() => save(pick)} className="h-11 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 sm:h-10">
            Use this
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {tracked.map((o) => {
          const here = pick.book === o.id
          const accounts = o.state!.accounts
          return (
            <section key={o.id} role="group" aria-label={o.name}>
              {options.length > 1 && <p className="mb-2 text-xs font-medium text-zinc-400">{o.name}</p>}
              <div className="space-y-1.5">
                {accounts.length > 1 && (
                  <Choice on={here && !pick.accounts.length} onClick={() => setPick({ book: o.id, accounts: [] })} icon={WalletIcon} color="bg-emerald-500/15 text-emerald-300" name="All money" amount={f(o.state!.total)} low={o.state!.total < 0} />
                )}
                {accounts.map(({ account: a, balance }) => {
                  const c = colorOf(a)
                  // The only account there is: the same as all of it, and kept that way.
                  const on = here && (pick.accounts.includes(a.id) || (accounts.length === 1 && !pick.accounts.length))
                  return <Choice key={a.id} on={on} onClick={() => toggle(o.id, a.id)} icon={ICONS[a.icon]} color={`${c.soft} ${c.text}`} name={a.name} amount={f(balance)} low={balance < 0} />
                })}
              </div>
            </section>
          )
        })}
        <p className="text-xs leading-relaxed text-zinc-500">
          Pick one account or several. Money you add counts as made. Moving it between accounts you picked doesn’t. Only current activity is used, not what’s from before your last count.
        </p>
      </div>
    </Modal>
  )
}

function Choice({ on, onClick, icon: Icon, color, name, amount, low }: { on: boolean; onClick: () => void; icon: typeof WalletIcon; color: string; name: string; amount: string; low: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${on ? 'border-indigo-400/60 bg-indigo-500/15' : 'border-white/[0.07] hover:border-white/20'}`}
    >
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${color}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">{name}</span>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${low ? 'text-rose-300' : 'text-zinc-300'}`}>{amount}</span>
      <Check className={`h-4 w-4 shrink-0 text-indigo-200 ${on ? '' : 'opacity-0'}`} />
    </button>
  )
}
