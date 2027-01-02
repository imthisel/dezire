import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ListCollapse, ListTree, Wand2 } from 'lucide-react'
import { useFmt, usePlan, useStore, useAlt } from '../store'
import { END_YEAR, START_YEAR, YEARS, currentYear } from '../lib/time'
import { MonthCard } from './MonthCard'
import { GoalsSection } from './GoalsSection'
import { MoneyInput } from './MoneyInput'
import { card } from './Dashboard'
import { FitText } from './FitText'
import { toast } from '../toast'
import { autoScrolling } from '../autoscroll'
import { BirthdayNote } from './Birthday'
import { YearNote } from './YearNote'
import { MonthTile } from './Tiles'
import { YearsButton } from './YearRange'
import { ZoomControl } from './Zoom'
import { PHONE_GRID, useCols } from '../zoom'
import { useBoxSelect } from '../selection'

export function YearSection() {
  const year = useStore((s) => s.year)
  const setYear = useStore((s) => s.setYear)
  const cols = useCols()
  // Another year's months are built in the background (the year tabs answer right away), then fade in.
  const shownYear = useDeferredValue(year)
  const grid = useMemo(() => {
    const start = (shownYear - START_YEAR) * 12
    return (
      <div key={shownYear} data-zoom-grid className={`animate-page grid sm:gap-4 md:grid-cols-2 xl:grid-cols-3 ${PHONE_GRID[cols]}`}>
        {Array.from({ length: 12 }, (_, m) =>
          cols === 1 ? <MonthCard key={start + m} index={start + m} /> : <MonthTile key={start + m} index={start + m} cols={cols} />,
        )}
      </div>
    )
  }, [shownYear, cols])
  // Hold the mouse down on an empty spot and drag to pick several items
  const area = useRef<HTMLElement>(null)
  useBoxSelect(area)

  return (
    <section ref={area} className="space-y-4">
      <YearTabs />
      <YearNote key={year} year={year} />
      <YearSummary />
      {/* Phones: columns and "Open all months" share one card, so they read as one set of view options */}
      <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025] sm:hidden">
        <ZoomControl bare />
        {/* "Open all months" only matters for full cards */}
        <div className={`grid transition-all duration-300 ease-out ${cols === 1 ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`} inert={cols !== 1}>
          <div className="min-h-0 overflow-hidden">
            <OpenAllToggle />
          </div>
        </div>
      </div>
      <div className={`transition-opacity duration-150 ${year !== shownYear ? 'opacity-50' : ''}`}>{grid}</div>
      <div className="flex justify-center gap-3 pt-2">
        <button
          disabled={year <= START_YEAR}
          onClick={() => {
            setYear(year - 1)
            window.scrollTo({ top: document.getElementById('years')!.offsetTop - 8, behavior: 'smooth' })
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/5 disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" /> {year - 1 >= START_YEAR ? year - 1 : ''}
        </button>
        <button
          disabled={year >= END_YEAR}
          onClick={() => {
            setYear(year + 1)
            window.scrollTo({ top: document.getElementById('years')!.offsetTop - 8, behavior: 'smooth' })
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/5 disabled:opacity-30"
        >
          {year + 1 <= END_YEAR ? year + 1 : ''} <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <GoalsSection />
    </section>
  )
}

/** Phones only: unfold every month at once instead of tapping each one. */
function OpenAllToggle() {
  const on = useStore((s) => s.openAllMonths)
  const set = useStore((s) => s.setOpenAllMonths)
  const Icon = on ? ListTree : ListCollapse
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => set(!on)}
      className={`flex w-full items-center gap-3 border-t border-white/[0.06] py-2.5 pl-3.5 pr-3 text-left transition active:bg-white/[0.04] sm:hidden ${
        on ? 'bg-indigo-500/[0.07]' : ''
      }`}
    >
      <Icon className={`h-4 w-4 shrink-0 ${on ? 'text-indigo-200' : 'text-zinc-500'}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-zinc-100">Open all months</span>
        <span className="block truncate text-xs text-zinc-500">
          {on ? 'Every month and its items are showing' : 'Or tap a month to open it'}
        </span>
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-indigo-500' : 'bg-white/15'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${on ? 'left-6' : 'left-1'}`} />
      </span>
    </button>
  )
}

function YearTabs() {
  const year = useStore((s) => s.year)
  const setYear = useStore((s) => s.setYear)
  const plan = usePlan()
  const f = useFmt()
  const scroller = useRef<HTMLDivElement>(null)
  const thisYear = currentYear()

  // Holding a dragged item over a year tab opens that year, but only after a moment (and not while the page is
  // scrolling under the finger), so passing over the tabs doesn't jump to another year.
  const [armed, setArmed] = useState<number | null>(null)
  const dwell = useRef<ReturnType<typeof setTimeout>>(undefined)
  const disarm = () => {
    clearTimeout(dwell.current)
    setArmed(null)
  }
  function arm(y: number) {
    if (y === year || armed === y) return
    clearTimeout(dwell.current)
    setArmed(y)
    const fire = () => {
      if (autoScrolling()) return void (dwell.current = setTimeout(fire, 200))
      setArmed(null)
      setYear(y)
      navigator.vibrate?.(10)
    }
    dwell.current = setTimeout(fire, 800)
  }
  useEffect(() => {
    const off = () => disarm()
    document.addEventListener('dragend', off)
    document.addEventListener('drop', off)
    return () => {
      document.removeEventListener('dragend', off)
      document.removeEventListener('drop', off)
      clearTimeout(dwell.current)
    }
  }, [])

  const first = useRef(true)
  useEffect(() => {
    const strip = scroller.current
    const tab = strip?.querySelector<HTMLElement>(`[data-year="${year}"]`)
    if (!strip || !tab) return
    // Scroll only the tab strip sideways; scrollIntoView would also scroll the whole page.
    strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: first.current ? 'auto' : 'smooth' })
    first.current = false
  }, [year])

  return (
    <div id="years" data-sticky-edge className="sticky top-0 z-30 -mx-4 bg-[#07080c]/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex items-center gap-2">
        <button
          onClick={() => setYear(year - 1)}
          disabled={year <= START_YEAR}
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 text-zinc-300 transition hover:bg-white/5 disabled:opacity-30 sm:grid"
          aria-label="Previous year"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div ref={scroller} className="scrollbar-none flex flex-1 gap-1.5 overflow-x-auto">
          {YEARS.map((y) => {
            const dec = plan[(y - START_YEAR) * 12 + 11]
            const has = plan.slice((y - START_YEAR) * 12, (y - START_YEAR) * 12 + 12).some((p) => p.hasData)
            const active = y === year
            return (
              <button
                key={y}
                data-year={y}
                onClick={() => setYear(y)}
                onDragEnter={() => arm(y)}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && armed === y && disarm()}
                onDragOver={(e) => e.preventDefault()}
                className={`relative flex min-w-[70px] shrink-0 flex-col items-center rounded-xl px-3 py-1.5 transition ${
                  active
                    ? 'bg-gradient-to-b from-indigo-500/30 to-indigo-500/10 text-white ring-1 ring-indigo-400/50'
                    : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                }`}
              >
                <span className="text-sm font-semibold tabular-nums">{y}</span>
                <span className={`text-[10px] tabular-nums ${has ? (active ? 'text-indigo-200' : 'text-zinc-500') : 'text-transparent'}`}>
                  {has ? f(dec.netWorth, true) : '·'}
                </span>
                {y === thisYear && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" title="This year" />}
                {armed === y && (
                  <>
                    <span className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-indigo-400/60" />
                    <span
                      className="pointer-events-none absolute inset-x-2 bottom-0.5 h-0.5 origin-left rounded-full bg-indigo-300"
                      style={{ animation: 'dwell 0.8s linear forwards' }}
                    />
                  </>
                )}
              </button>
            )
          })}
        </div>
        <button
          onClick={() => setYear(year + 1)}
          disabled={year >= END_YEAR}
          className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 text-zinc-300 transition hover:bg-white/5 disabled:opacity-30 sm:grid"
          aria-label="Next year"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        {/* Which years there are: change the start or end right here */}
        <YearsButton />
      </div>
    </div>
  )
}

function YearSummary() {
  const year = useStore((s) => s.year)
  const fillYear = useStore((s) => s.fillYear)
  const plan = usePlan()
  const f = useFmt()
  const u = useAlt()
  const [open, setOpen] = useState(false)
  const [goal, setGoal] = useState<number | null>(null)
  const [budget, setBudget] = useState<number | null>(null)
  const [onlyEmpty, setOnlyEmpty] = useState(true)

  const ms = plan.slice((year - START_YEAR) * 12, (year - START_YEAR) * 12 + 12)
  const sum = (k: 'goal' | 'budget' | 'earned' | 'spent') => ms.reduce((s, m) => s + m[k], 0)
  const goalT = sum('goal'), budgetT = sum('budget'), earned = sum('earned'), spent = sum('spent')
  const end = ms[11]

  return (
    <div className={`${card} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{year}</h2>
          <span className="hidden truncate text-sm text-zinc-500 sm:inline">year at a glance</span>
          <BirthdayNote year={year} />
        </div>
        <button
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
            open ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-300 hover:bg-white/5'
          }`}
        >
          <Wand2 className="h-4 w-4" />
          <span>
            Fill <span className="hidden sm:inline">whole </span>year
          </span>
        </button>
      </div>

      {/* Phones: what comes in on the first row, what goes out and where it ends up on the second */}
      <div className="mt-4 grid grid-cols-3 gap-x-3 gap-y-4 sm:gap-x-6 sm:gap-y-3 lg:grid-cols-6">
        <Mini k="Goal" more=" (year)" order="max-sm:order-1" v={f(goalT)} usd={u(goalT, true)} />
        <Mini k="Earned" more=" (year)" order="max-sm:order-2" v={f(earned)} usd={u(earned, true)} cls="text-emerald-300" />
        <Mini k="Budget" more=" (year)" order="max-sm:order-4" v={f(budgetT)} usd={u(budgetT, true)} />
        <Mini k="Spent" more=" (year)" order="max-sm:order-5" v={f(spent)} usd={u(spent, true)} cls="text-red-300" />
        <Mini k="Saved" more=" (year)" order="max-sm:order-3" v={f(earned - spent)} usd={u(earned - spent, true)} cls={earned - spent < 0 ? 'text-red-300' : 'text-white'} />
        <Mini k="Net worth" more={` · Dec ${year}`} order="max-sm:order-6" v={f(end.netWorth)} usd={u(end.netWorth, true)} cls="text-indigo-200" />
      </div>

      {open && (
        <div className="animate-fade mt-4 grid grid-cols-2 items-end gap-3 rounded-xl border border-white/10 bg-black/20 p-4 sm:flex sm:flex-wrap">
          <label className="min-w-0 sm:w-40">
            <span className="mb-1 block text-xs text-zinc-400">Goal every month</span>
            <MoneyInput value={goal} nullable onChange={setGoal} placeholder="e.g. 100k" />
          </label>
          <label className="min-w-0 sm:w-40">
            <span className="mb-1 block text-xs text-zinc-400">Budget every month</span>
            <MoneyInput value={budget} nullable onChange={setBudget} placeholder="e.g. 50k" />
          </label>
          <label className="col-span-2 flex h-9 items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} className="accent-indigo-400" />
            Only fill empty months
          </label>
          <button
            disabled={goal === null && budget === null}
            onClick={() => {
              fillYear(year, goal, budget, onlyEmpty)
              toast.success(`Applied to all 12 months of ${year}.`)
              setOpen(false)
            }}
            className="col-span-2 h-10 rounded-lg bg-indigo-500 px-4 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-40 sm:h-9"
          >
            Apply to {year}
          </button>
        </div>
      )}
    </div>
  )
}

/** `more`: the rest of its label, where there's room for it. */
function Mini({ k, more, v, usd, cls = 'text-white', order = '' }: { k: string; more?: string; v: string; usd: string; cls?: string; order?: string }) {
  return (
    <div className={`min-w-0 ${order}`}>
      <p className="truncate text-[11px] font-medium uppercase tracking-wider text-zinc-500">
        {k}
        {more && <span className="hidden sm:inline">{more}</span>}
      </p>
      <FitText min={10} className={`text-[17px] font-semibold leading-7 tabular-nums sm:text-lg ${cls}`}>{v}</FitText>
      <p className="alt truncate text-xs tabular-nums text-zinc-500">≈ {usd}</p>
    </div>
  )
}
