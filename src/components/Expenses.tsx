import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowDownRight, ArrowUpRight, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Lightbulb, MapPin, MapPinOff, NotebookPen, Plus, Receipt, Search, Settings2,
  ShoppingBasket, Sparkles, Target, Trash2, X,
} from 'lucide-react'
import { useFmt, useStore } from '../store'
import { useCatOf } from '../expenseHooks'
import {
  MAX_DATE, MIN_DATE, WEEKDAYS_FULL, addDays, catColor, catIcon, dayLabel, fromKey, inPeriod, monthKeyOf, periodDays, periodLabel, periodOf,
  shiftPeriod, todayKey, type Period, type PeriodKind,
} from '../lib/expenses'
import type { Expense } from '../lib/types'
import { card } from './Dashboard'
import { ChartToggle, PLACES_ID, useChartHidden } from './ChartToggle'
import { ExpenseSettings, type SettingsTab } from './ExpenseSettings'
import { toast } from '../toast'
import { deleteExpense, useLinkSources, type LinkSource } from './Spent'
import { WalletCard } from './Wallet'
import { useLastBook } from './ExpenseModes'
import { openCopy } from './CopyExpenses'
import { FitText } from './FitText'
import { SpendDonut, barColor, type Slice } from './SpendDonut'
import { oneOf, readView, setView } from '../views'
import { SHOW_EXPENSES_EVENT, takeShown } from '../showExpenses'

const KINDS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
]
const NAMES: Record<PeriodKind, string> = { week: 'week', month: 'month', year: 'year' }
export const PERIOD_KEY = 'expense-period'

const readKind = (): PeriodKind => readView<PeriodKind>(PERIOD_KEY, 'month', oneOf(['week', 'month', 'year']))

/** Filters on the list: a category, a place, and search text. */
type Filters = { cat: string | null; place: string | null; q: string }
const NO_FILTERS: Filters = { cat: null, place: null, q: '' }

export const openAddExpense = (date?: string) => useStore.getState().openModal({ type: 'expense', date })

export function Expenses() {
  useLastBook()
  const expenses = useStore((s) => s.expenses)
  const f = useFmt()
  const today = todayKey()
  // Asked to show certain expenses (see showExpenses): their week, month or year, with them lit up for a moment.
  const [asked] = useState(takeShown)
  const [found, setFound] = useState<string[]>(asked?.ids ?? [])
  const [period, setPeriod] = useState<Period>(() => periodOf(readKind(), asked?.date ?? today))
  const [picked, setFilters] = useState<Filters>(NO_FILTERS)
  // With places hidden, the list can't stay narrowed to one.
  const placesHidden = useChartHidden(PLACES_ID)
  const filters = placesHidden && picked.place !== null ? { ...picked, place: null } : picked
  const [settings, setSettings] = useState<SettingsTab | null>(null)
  const bookName = useStore((s) => (s.books.length > 1 ? (s.books.find((b) => b.id === s.bookId)?.name ?? '') : ''))

  useEffect(() => {
    const on = () => {
      const show = takeShown()
      if (!show) return
      setPeriod((p) => periodOf(p.kind, show.date))
      setFilters(NO_FILTERS)
      setFound(show.ids)
    }
    window.addEventListener(SHOW_EXPENSES_EVENT, on)
    return () => window.removeEventListener(SHOW_EXPENSES_EVENT, on)
  }, [])
  useEffect(() => {
    if (!found.length) return
    const t = setTimeout(() => setFound([]), 3200)
    return () => clearTimeout(t)
  }, [found])

  function setKind(kind: PeriodKind) {
    setView(PERIOD_KEY, kind)
    // Keep looking at the same time: today if it's in view, otherwise the start of what's showing.
    setPeriod(periodOf(kind, inPeriod(today, period) ? today : period.start))
  }
  const shift = (by: number) => setPeriod((p) => shiftPeriod(p, by))
  const prev = shiftPeriod(period, -1)
  const next = shiftPeriod(period, 1)
  const canPrev = prev.end >= MIN_DATE
  const canNext = next.start <= MAX_DATE
  const isNow = inPeriod(today, period)

  const inView = useMemo(() => expenses.filter((e) => inPeriod(e.date, period)), [expenses, period])
  const before = useMemo(() => compareWith(period, expenses, today), [period, expenses, today])
  const fabAway = useFabAway()

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Title */}
      <section className={`${card} relative overflow-hidden p-4 sm:p-6`}>
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/3 h-48 w-[60%] rounded-full bg-rose-500/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-rose-400 via-orange-400 to-amber-300 shadow-lg shadow-rose-500/20">
            <Receipt className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Expenses</h2>
            <p className="line-clamp-2 text-[13px] leading-snug text-zinc-400 sm:text-sm">{bookName ? <>Where your money goes · <span className="text-zinc-200">{bookName}</span></> : 'Where your money goes.'}</p>
          </div>
          <button
            onClick={() => setSettings('categories')}
            title="Categories & places"
            aria-label="Categories and places"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 text-zinc-400 transition hover:bg-white/5 hover:text-white"
          >
            <Settings2 className="h-4 w-4" />
          </button>
          <button
            onClick={() => openAddExpense(isNow ? today : period.start)}
            aria-label="Add expense"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 sm:w-auto sm:px-4"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} /> <span className="hidden sm:inline">Add expense</span>
          </button>
        </div>
      </section>

      {/* Your money: right under the title, since every expense below changes it. */}
      <WalletCard />

      {expenses.length === 0 ? (
        <Empty />
      ) : (
        <>
          {/* Period picker */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div role="tablist" aria-label="Show" className="relative grid grid-cols-3 rounded-xl border border-white/10 bg-white/[0.03] p-1 sm:w-72">
              <span
                aria-hidden
                className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-lg bg-indigo-500/25 ring-1 ring-indigo-400/40 transition-transform duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]"
                style={{ transform: `translateX(${KINDS.findIndex((k) => k.id === period.kind) * 100}%)` }}
              />
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  role="tab"
                  aria-selected={period.kind === k.id}
                  onClick={() => setKind(k.id)}
                  className={`relative h-9 text-sm font-medium transition ${period.kind === k.id ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
                >
                  {k.label}
                </button>
              ))}
            </div>
            {/* One bar: an arrow at each end that never moves, and the way back to now under the name. */}
            <div className="flex h-12 items-stretch overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] sm:h-[2.875rem] sm:w-80">
              <NavBtn label={`Previous ${NAMES[period.kind]}`} disabled={!canPrev} onClick={() => shift(-1)}>
                <ChevronLeft className="h-5 w-5" />
              </NavBtn>
              <div className="flex min-w-0 flex-1 flex-col items-center justify-center border-x border-white/[0.07] px-2 text-center">
                <FitText key={period.start} className="animate-tick w-full text-sm font-semibold leading-5 tabular-nums text-white">
                  {periodLabel(period)}
                </FitText>
                {!isNow && (
                  <button onClick={() => setPeriod(periodOf(period.kind, today))} className="w-full text-[11px] font-medium leading-4 text-indigo-300 transition hover:text-indigo-200">
                    Back to this {NAMES[period.kind]}
                  </button>
                )}
              </div>
              <NavBtn label={`Next ${NAMES[period.kind]}`} disabled={!canNext} onClick={() => shift(1)}>
                <ChevronRight className="h-5 w-5" />
              </NavBtn>
            </div>
          </div>

          <Overview period={period} list={inView} before={before} />

          <section className={`${card} p-4 sm:p-6`}>
            <Breakdown period={period} list={inView} before={before} filters={filters} setFilters={setFilters} />
          </section>

          <List period={period} list={inView} filters={filters} setFilters={setFilters} f={f} found={found} />
        </>
      )}

      {/* Phones: a round add button above the tab bar, once the one in the title is out of sight. It slides away while
          scrolling down, so it doesn't sit over the amounts being read, and comes back on the way up. */}
      <button
        onClick={() => openAddExpense(isNow ? today : period.start)}
        aria-label="Add expense"
        tabIndex={fabAway ? -1 : undefined}
        className={`fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-indigo-400 to-indigo-600 text-white shadow-xl shadow-indigo-500/40 ring-1 ring-white/20 transition duration-200 active:scale-90 sm:hidden ${fabAway ? 'pointer-events-none translate-y-6 opacity-0' : ''}`}
      >
        <Plus className="h-6 w-6" strokeWidth={2.5} />
      </button>

      {settings && <ExpenseSettings tab={settings} onClose={() => setSettings(null)} />}
    </div>
  )
}

/** Whether the round add button is out of the way: near the top (the title has its own), and while scrolling down. */
function useFabAway() {
  const [away, setAway] = useState(true)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (y > 240 && Math.abs(y - last) < 8) return
      setAway(y > last || y <= 240)
      last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return away
}

function NavBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid w-12 shrink-0 place-items-center text-zinc-300 transition hover:bg-white/5 active:bg-white/10 disabled:opacity-30"
    >
      {children}
    </button>
  )
}

function Empty() {
  const canCopy = useStore((s) => Object.values(s.bookData).some((d) => d.expenses.length > 0))
  const steps = [
    { icon: Plus, title: 'Add what you spend', text: 'Just the amount and the day. The rest is optional.' },
    { icon: CalendarRange, title: 'See your week & month', text: 'Totals, budget, and how it compares.' },
    { icon: Lightbulb, title: 'Spot where it goes', text: 'A chart of your categories and places.' },
  ]
  return (
    <section className={`${card} p-6 text-center sm:p-10`}>
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-rose-400/20 to-amber-300/10 ring-1 ring-white/10">
        <Receipt className="h-7 w-7 text-rose-200" />
      </div>
      <h3 className="mt-4 text-lg font-semibold text-white">No expenses yet</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-400">Log what you spend and Dizayr shows you where your money goes, week by week and month by month.</p>
      <button
        onClick={() => openAddExpense()}
        className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110"
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} /> Add your first expense
      </button>
      {canCopy && (
        <button onClick={() => openCopy()} className="mx-auto mt-3 flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white">
          <Copy className="h-4 w-4" /> Copy from another mode
        </button>
      )}
      <ol className="mx-auto mt-8 grid max-w-2xl gap-2.5 text-left sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-500/15 text-sm font-bold text-indigo-200">{i + 1}</span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-zinc-100">{s.title}</span>
              <span className="block text-xs text-zinc-500">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// ---- Overview: total, comparison, budget, what stands out ----

const sum = (list: Expense[]) => list.reduce((s, e) => s + e.amount, 0)

/** The expenses of the period before, up to the same point when this one is still going. */
function compareWith(period: Period, all: Expense[], today: string) {
  const prev = shiftPeriod(period, -1)
  const end = inPeriod(today, period) ? addDays(prev.start, periodDays({ ...period, end: today }) - 1) : prev.end
  return all.filter((e) => e.date >= prev.start && e.date <= end && e.date <= prev.end)
}

/** Totals by category or place, biggest first. */
function totalsBy(list: Expense[], key: (e: Expense) => string) {
  const m = new Map<string, { value: number; count: number }>()
  for (const e of list) {
    const r = m.get(key(e)) ?? { value: 0, count: 0 }
    m.set(key(e), { value: r.value + e.amount, count: r.count + 1 })
  }
  return new Map([...m].sort((a, b) => b[1].value - a[1].value))
}

const countOf = (n: number) => `${n} expense${n === 1 ? '' : 's'}`

function Overview({ period, list, before }: { period: Period; list: Expense[]; before: Expense[] }) {
  const f = useFmt()
  const catOf = useCatOf()
  const months = useStore((s) => s.months)
  const today = todayKey()
  const total = sum(list)
  const isNow = inPeriod(today, period)
  const daysLeft = isNow ? periodDays({ ...period, start: today }) - 1 : 0

  const prevTotal = sum(before)
  const change = prevTotal > 0 ? (total - prevTotal) / prevTotal : null
  const word = NAMES[period.kind]

  // Budget from the Planner: the month's, or the year's months added up.
  const budget =
    period.kind === 'month'
      ? (months[monthKeyOf(period.start)]?.budget ?? 0)
      : period.kind === 'year'
        ? Object.entries(months).reduce((s, [k, m]) => (k.startsWith(period.start.slice(0, 4)) ? s + m.budget : s), 0)
        : 0
  const biggest = list.reduce<Expense | null>((b, e) => (!b || e.amount > b.amount ? e : b), null)

  const byCat = totalsBy(list, (e) => catOf(e.category).id)
  const topCat = [...byCat][0]
  const todays = list.filter((e) => e.date === today)
  // The category that moved the most against the period before.
  const prevCat = totalsBy(before, (e) => catOf(e.category).id)
  const moved = prevTotal > 0 && total > 0
    ? [...new Set([...byCat.keys(), ...prevCat.keys()])]
        .map((id) => ({ id, by: (byCat.get(id)?.value ?? 0) - (prevCat.get(id)?.value ?? 0) }))
        .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))[0]
    : null
  const byWeekday = Array(7).fill(0) as number[]
  for (const e of list) byWeekday[fromKey(e.date).getDay()] += e.amount
  const topDay = byWeekday.indexOf(Math.max(...byWeekday))

  return (
    <section className={`${card} relative overflow-hidden p-4 sm:p-6`}>
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-indigo-500/10 blur-3xl" />
      <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-8">
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-400">Spent {isNow ? `this ${word}` : `in ${periodLabel(period)}`}</p>
          <p key={`${period.start}-${total}`} className="animate-tick mt-1 truncate text-4xl font-bold tracking-tight tabular-nums text-white sm:text-5xl">
            {f(total)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {change !== null ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                  change > 0.005 ? 'bg-rose-500/15 text-rose-200' : change < -0.005 ? 'bg-emerald-500/15 text-emerald-200' : 'bg-white/[0.06] text-zinc-300'
                }`}
              >
                {change > 0.005 ? <ArrowUpRight className="h-3.5 w-3.5" /> : change < -0.005 ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}
                {Math.abs(change) < 0.005 ? 'Same' : `${Math.round(Math.abs(change) * 100)}% ${change > 0 ? 'more' : 'less'}`}
              </span>
            ) : null}
            <span className="text-xs text-zinc-500">
              {prevTotal > 0 ? `than ${f(prevTotal)} ${isNow ? `by this time last ${word}` : `the ${word} before`}` : `Nothing logged the ${word} before`}
            </span>
          </div>

          {budget > 0 && (
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <Target className="h-3.5 w-3.5" /> {period.kind === 'month' ? "Month's budget" : "Year's budgets"} (from the Planner)
                </span>
                <span className={`font-medium tabular-nums ${total > budget ? 'text-rose-300' : 'text-zinc-200'}`}>
                  {f(total, true)} / {f(budget, true)}
                </span>
              </div>
              <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${total > budget ? 'bg-rose-400' : total / budget >= 0.85 ? 'bg-amber-300' : 'bg-emerald-400'}`}
                  style={{ width: `${Math.min(100, (total / budget) * 100)}%` }}
                />
              </div>
              <p className={`mt-1.5 text-xs ${total > budget ? 'text-rose-300' : 'text-zinc-500'}`}>
                {total > budget
                  ? `${f(total - budget)} over budget`
                  : `${f(budget - total)} left${isNow ? (daysLeft > 0 ? ` for the next ${daysLeft} day${daysLeft === 1 ? '' : 's'}` : ` on the last day`) : ''}`}
              </p>
            </div>
          )}
        </div>

        <div className="grid min-w-0 grid-cols-2 gap-2.5 self-start sm:grid-cols-4 lg:grid-cols-2">
          {isNow ? (
            <Stat k="Today" v={f(sum(todays), true)} sub={todays.length ? countOf(todays.length) : 'Nothing yet'} />
          ) : (
            <Stat k="Top category" v={topCat ? catOf(topCat[0]).label : '—'} sub={topCat ? `${f(topCat[1].value, true)} · ${Math.round((topCat[1].value / total) * 100)}% of it all` : 'None logged'} />
          )}
          <Stat
            k="Biggest change"
            v={moved && moved.by ? catOf(moved.id).label : '—'}
            sub={moved && moved.by ? `${f(Math.abs(moved.by), true)} ${moved.by > 0 ? 'more' : 'less'} than ${isNow ? `last ${word}` : `the ${word} before`}` : 'Nothing to compare yet'}
          />
          <Stat k="Biggest expense" v={biggest ? f(biggest.amount, true) : '—'} sub={biggest ? `${biggest.name || catOf(biggest.category).label} · ${Math.round((biggest.amount / total) * 100)}%` : 'None logged'} />
          <Stat k="Expenses" v={String(list.length)} sub={!list.length ? 'None logged' : period.kind !== 'week' && list.length > 1 ? `Most spent on ${WEEKDAYS_FULL[topDay]}s` : `this ${word}`} />
        </div>
      </div>
    </section>
  )
}

function Stat({ k, v, sub, className = '' }: { k: string; v: string; sub: string; className?: string }) {
  return (
    <div className={`min-w-0 rounded-xl border border-white/[0.06] bg-black/20 p-3 ${className}`}>
      <p className="truncate text-[11px] font-medium text-zinc-500">{k}</p>
      <FitText key={v} className="animate-tick mt-1 text-lg font-bold tabular-nums text-white">
        {v}
      </FitText>
      {/* Wraps rather than being cut off in the narrow tiles on small phones. */}
      <p className="text-[11px] leading-snug text-zinc-500">{sub}</p>
    </div>
  )
}

// ---- Where it went: a ring of categories or places, and the same as a list ----

/** How many get their own slice; the rest share one. */
const SLICES = 6
const REST = '_rest'
const REST_COLOR = 'var(--color-zinc-600)'

function Breakdown({ period, list, before, filters, setFilters }: { period: Period; list: Expense[]; before: Expense[]; filters: Filters; setFilters: (fn: (x: Filters) => Filters) => void }) {
  const f = useFmt()
  const catOf = useCatOf()
  const hidden = useChartHidden('spend')
  const [tab, setTab] = useState<'cats' | 'places'>('cats')
  const [all, setAll] = useState(false)
  const placesHidden = useChartHidden(PLACES_ID)
  const isCat = placesHidden || tab === 'cats'
  const total = sum(list)
  const key = (e: Expense) => (isCat ? catOf(e.category).id : e.place)
  const prev = totalsBy(before, key)
  const word = NAMES[period.kind]

  const rows = [...totalsBy(list, key)].map(([id, r], i) => {
    const c = catOf(id)
    return {
      id, ...r,
      label: isCat ? c.label : id || 'No place',
      Icon: isCat ? catIcon(c) : MapPin,
      // Places have no colour of their own: one hue, from the most spent to the least.
      color: isCat ? barColor(catColor(c).bar) : id ? `color-mix(in oklab, var(--color-amber-300) ${Math.max(35, 100 - i * 13)}%, #0e1016)` : 'var(--color-zinc-500)',
    }
  })
  // One left over keeps its own slice; "1 more" would say less.
  const cutAt = rows.length > SLICES + 1 ? SLICES : rows.length
  const rest = rows.slice(cutAt)
  const restValue = rest.reduce((n, r) => n + r.value, 0)
  const slices: Slice[] = rows.slice(0, cutAt).map((r) => ({ id: `s-${r.id}`, label: r.label, value: r.value, color: r.color }))
  if (rest.length) slices.push({ id: REST, label: `${rest.length} more`, value: restValue, color: REST_COLOR })

  const on = isCat ? filters.cat : filters.place
  const pick = (id: string) => setFilters((x) => (isCat ? { ...x, cat: x.cat === id ? null : id } : { ...x, place: x.place === id ? null : id }))
  const chosen = on === null ? undefined : rows.find((r) => r.id === on)

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-white">Where your money went</h3>
          <p className="text-xs text-zinc-500">Tap one to see its expenses</p>
        </div>
        {!placesHidden && (
          <div className="order-last grid w-full grid-cols-2 rounded-xl border border-white/10 p-1 text-sm sm:order-none sm:w-auto sm:rounded-lg sm:p-0.5 sm:text-xs">
            {(['cats', 'places'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t)
                  setAll(false)
                }}
                aria-pressed={tab === t}
                className={`h-8 rounded-lg px-2.5 font-medium transition sm:h-7 sm:rounded-md ${tab === t ? 'bg-white/[0.08] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
              >
                {t === 'cats' ? 'Categories' : 'Places'}
              </button>
            ))}
          </div>
        )}
        <ChartToggle id="spend" name="spending chart" />
      </div>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">Nothing spent this {word}.</p>
      ) : (
        <div className={`mt-5 grid items-center gap-5 ${hidden ? '' : 'md:grid-cols-[16rem_minmax(0,1fr)] md:gap-8 lg:gap-12'}`}>
          {!hidden && (
            <SpendDonut
              className="animate-fade mx-auto w-full max-w-[15rem] md:max-w-none"
              slices={slices}
              picked={chosen ? { slice: rest.includes(chosen) ? REST : `s-${chosen.id}`, label: chosen.label, value: chosen.value } : null}
              onPick={(id) => (id === REST ? setAll(true) : pick(id.slice(2)))}
              money={(n) => f(n)}
              caption={countOf(list.length)}
            />
          )}
          <ul className="min-w-0 space-y-0.5">
            {(all ? rows : rows.slice(0, cutAt)).map((r) => {
              const share = total > 0 ? r.value / total : 0
              const was = prev.get(r.id)?.value ?? 0
              const by = r.value - was
              return (
                <li key={r.id || '_none'}>
                  <button
                    onClick={() => pick(r.id)}
                    aria-pressed={on === r.id}
                    className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition ${on === r.id ? 'bg-white/[0.07] ring-1 ring-inset ring-white/15' : 'hover:bg-white/[0.04]'}`}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ color: r.color, background: `color-mix(in oklab, ${r.color} 16%, transparent)` }}>
                      <r.Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-sm font-medium text-zinc-100">{r.label}</span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-white">{f(r.value)}</span>
                      </span>
                      <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs tabular-nums text-zinc-500">
                        <span className="truncate">
                          {countOf(r.count)}
                          {before.length > 0 && Math.abs(by) >= 1 && (
                            <span className={by > 0 ? 'text-rose-300/80' : 'text-emerald-300/80'}> · {f(Math.abs(by), true)} {by > 0 ? 'more' : 'less'}</span>
                          )}
                        </span>
                        <span className="shrink-0">{share < 0.01 ? '<1' : Math.round(share * 100)}%</span>
                      </span>
                      {hidden && (
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                          <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${share * 100}%`, background: r.color }} />
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
            {rest.length > 0 && (
              <li>
                <button onClick={() => setAll(!all)} aria-expanded={all} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm font-medium text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.06]">
                    <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${all ? 'rotate-180' : ''}`} />
                  </span>
                  <span className="flex-1">{all ? 'Show less' : `${rest.length} more`}</span>
                  {!all && <span className="tabular-nums">{f(restValue)}</span>}
                </button>
              </li>
            )}
            {before.length > 0 && (
              <li className="px-2 pt-2 text-[11px] text-zinc-500">More and less are compared with {inPeriod(todayKey(), period) ? `this time last ${word}` : `the ${word} before`}.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

// ---- The list ----

function List({ period, list, filters, setFilters, f, found }: { period: Period; list: Expense[]; filters: Filters; setFilters: (fn: (x: Filters) => Filters) => void; f: ReturnType<typeof useFmt>; found: string[] }) {
  const catOf = useCatOf()
  const today = todayKey()
  const q = filters.q.trim().toLowerCase()
  const shown = list
    .filter(
      (e) =>
        (filters.cat === null || catOf(e.category).id === filters.cat) &&
        (filters.place === null || e.place === filters.place) &&
        (!q || [e.name, e.place, e.notes, catOf(e.category).label].some((t) => t.toLowerCase().includes(q))),
    )
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
  const days = [...new Set(shown.map((e) => e.date))]
  const active = filters.cat !== null || filters.place !== null || q
  const manyModes = useStore((s) => s.books.length > 1)

  function exportCsv() {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
    const rows = [['Date', 'Amount', 'What', 'Category', 'Place', 'Notes'], ...shown.map((e) => [e.date, e.amount, e.name, e.category ? catOf(e.category).label : '', e.place, e.notes])]
    const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `dizayr-expenses-${period.start}-to-${period.end}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    toast.success(`Downloaded ${shown.length} expense${shown.length === 1 ? '' : 's'}.`)
  }

  const sources = useLinkSources()

  const remove = (e: Expense) => deleteExpense(e.id, sources.get(e.id), f)

  return (
    <section className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-semibold text-white">
          {shown.length} expense{shown.length === 1 ? '' : 's'} <span className="font-normal text-zinc-500">· {f(sum(shown))}</span>
        </h3>
        <label className="relative order-last w-full sm:order-none sm:w-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={filters.q}
            onChange={(e) => setFilters((x) => ({ ...x, q: e.target.value }))}
            placeholder={`Search this ${NAMES[period.kind]}`}
            aria-label="Search expenses"
            className="h-10 w-full rounded-xl border border-white/10 bg-black/30 pl-9 pr-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/20 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:h-9 sm:text-sm"
          />
        </label>
        <PlacesToggle onToggle={() => setFilters((x) => ({ ...x, place: null }))} />
        <button
          onClick={exportCsv}
          disabled={!shown.length}
          title="Download these as a spreadsheet (CSV)"
          aria-label="Download these as a spreadsheet (CSV)"
          className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 px-2.5 sm:px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/5 disabled:opacity-30"
        >
          <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">CSV</span>
        </button>
        {manyModes && (
          <button
            onClick={() => openCopy({ from: useStore.getState().bookId, month: period.kind === 'month' && list.length ? monthKeyOf(period.start) : undefined })}
            title="Copy expenses to another mode"
            aria-label="Copy expenses to another mode"
            className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-xl border border-white/10 px-2.5 sm:px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/5"
          >
            <Copy className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Copy to</span>
          </button>
        )}
      </div>

      {active && (
        <div className="animate-fade mt-3 flex flex-wrap items-center gap-1.5">
          {filters.cat !== null && <FilterChip onClear={() => setFilters((x) => ({ ...x, cat: null }))}>{catOf(filters.cat).label}</FilterChip>}
          {filters.place !== null && <FilterChip onClear={() => setFilters((x) => ({ ...x, place: null }))}>{filters.place || 'No place'}</FilterChip>}
          {q && <FilterChip onClear={() => setFilters((x) => ({ ...x, q: '' }))}>“{filters.q.trim()}”</FilterChip>}
          <button onClick={() => setFilters(() => NO_FILTERS)} className="px-2 text-xs text-zinc-500 transition hover:text-white">
            Clear all
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-zinc-500">{active ? 'Nothing matches.' : `Nothing logged this ${NAMES[period.kind]}.`}</p>
          {!active && (
            <button onClick={() => openAddExpense(inPeriod(today, period) ? today : period.start)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-indigo-300 hover:text-indigo-200">
              <Plus className="h-4 w-4" /> Add one
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {days.map((d) => {
            const items = shown.filter((e) => e.date === d)
            return (
              <div key={d}>
                <div className="sticky top-0 z-10 -mx-1 mb-1 flex items-center justify-between gap-3 bg-[#0b0c11]/90 px-1 py-1.5 backdrop-blur">
                  <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    {dayLabel(d, today)}
                    {d === today && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
                  </h4>
                  <span className="flex items-center gap-2">
                    <button onClick={() => openAddExpense(d)} title={`Add to ${dayLabel(d, today)}`} aria-label={`Add an expense on ${dayLabel(d, today)}`} className="grid h-6 w-6 place-items-center rounded-md text-zinc-600 transition hover:bg-white/5 hover:text-zinc-200">
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <span className="text-xs font-semibold tabular-nums text-zinc-300">{f(sum(items))}</span>
                  </span>
                </div>
                <ul className="space-y-1">
                  {items.map((e) => (
                    <Row key={e.id} e={e} from={sources.get(e.id)} onRemove={() => remove(e)} found={found.includes(e.id)} />
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** Hides the place on every expense, or brings them back. Remembered; not there until an expense has a place. */
function PlacesToggle({ onToggle }: { onToggle: () => void }) {
  const hidden = useChartHidden(PLACES_ID)
  const any = useStore((s) => s.expenses.some((e) => e.place))
  if (!any) return null
  const label = hidden ? 'Show places' : 'Hide places'
  const Icon = hidden ? MapPinOff : MapPin
  return (
    <button
      onClick={() => {
        useStore.getState().toggleChart(PLACES_ID)
        onToggle()
      }}
      aria-label={label}
      title={label}
      className={`inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition ${
        hidden ? 'border-indigo-400/30 bg-indigo-500/10 text-indigo-100 hover:bg-indigo-500/20' : 'border-white/10 text-zinc-300 hover:bg-white/5'
      }`}
    >
      <Icon className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

function Row({ e, from, onRemove, found }: { e: Expense; from?: LinkSource; onRemove: () => void; found: boolean }) {
  const f = useFmt()
  const c = useCatOf()(e.category)
  const col = catColor(c)
  const Icon = catIcon(c)
  const title = e.name || (e.category ? c.label : 'Expense')
  const place = useChartHidden(PLACES_ID) ? '' : e.place
  const meta = [e.category && e.name ? c.label : '', place].filter(Boolean)

  return (
    <li id={`expense-${e.id}`} className={`group relative rounded-xl ${found ? 'expense-found' : ''}`}>
      <button
        onClick={() => useStore.getState().openModal({ type: 'expense', editId: e.id })}
        className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.04] active:bg-white/[0.06]"
      >
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${col.soft} ${col.text}`}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={`truncate text-sm font-medium ${e.name || e.category ? 'text-zinc-100' : 'text-zinc-400'}`}>{title}</span>
            {e.notes && <NotebookPen className="h-3 w-3 shrink-0 text-zinc-500" aria-label="Has a note" />}
            {from && <FromBadge from={from} />}
            {e.kept && (
              <span title="Kept from another expense mode. It isn't taken off this mode's money." className="shrink-0 rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-semibold text-zinc-400 ring-1 ring-inset ring-white/10">
                Kept
              </span>
            )}
          </span>
          {meta.length > 0 && (
            <span className="flex items-center gap-1 truncate text-xs text-zinc-500">
              {meta.map((m, i) => (
                <span key={i} className="inline-flex min-w-0 items-center gap-1 truncate">
                  {i > 0 && <span className="text-zinc-700">·</span>}
                  {m === place && <MapPin className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{m}</span>
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-white sm:mr-8">{f(e.amount)}</span>
      </button>
      <button
        onClick={onRemove}
        aria-label={`Delete ${title}`}
        title="Delete"
        className="absolute right-1 top-1/2 hidden h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-zinc-600 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 focus:opacity-100 group-hover:opacity-100 sm:grid"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  )
}

function FilterChip({ onClear, children }: { onClear: () => void; children: ReactNode }) {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-500/10 pl-2.5 pr-1 text-xs font-medium text-indigo-100">
      {children}
      <button onClick={onClear} aria-label="Remove filter" className="grid h-5 w-5 place-items-center rounded-full transition hover:bg-white/10">
        <X className="h-3 w-3" />
      </button>
    </span>
  )
}

/** Where an expense came from: a Wants item marked spent, or a ticked Needs item. Editing either side keeps both the same. */
function FromBadge({ from }: { from: LinkSource }) {
  const wants = from.kind === 'wants'
  const Icon = wants ? Sparkles : ShoppingBasket
  return (
    <span
      title={wants ? `Marked spent in ${from.mode}. It's still planned there.` : `Ticked in ${from.mode}. Changes here show there too.`}
      className={`inline-flex min-w-0 shrink items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset ${
        wants ? 'bg-indigo-500/10 text-indigo-200 ring-indigo-400/25' : 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/25'
      }`}
    >
      <Icon className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate">{wants ? 'Wants' : 'Needs'} · {from.mode}</span>
    </span>
  )
}
