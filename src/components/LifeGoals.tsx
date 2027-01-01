import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Cake, Check, ChevronDown, Flag, GripVertical, Hourglass, LayoutGrid, Layers, Mountain, Pencil, Plus, Quote, SlidersHorizontal, StickyNote, Trash2, Trophy, X } from 'lucide-react'
import { MAX_AGE, useAreaOf, useGoalAreas, useStore } from '../store'
import { UNKNOWN_AREA, areaColor, areaIcon } from '../lib/meta'
import { clampYear } from '../lib/time'
import type { Goal, GoalArea, GoalAreaDef, LifeGoal } from '../lib/types'
import { AddToDock } from './AddToDock'
import { card } from './Dashboard'
import { Modal } from './Modal'
import { BirthdayInput, useBirthday } from './Birthday'
import { toast } from '../toast'
import { useDragId, useSortable } from '../sortable'
import { OPEN_EVENT } from '../nav'
import { oneOf, useView } from '../views'

/*
 * Life goals: the very final ones, what you want your whole life to add up to. Above the yearly goals: each yearly goal
 * can be linked to one (see GoalModal), and shows up under it here, so a life goal you'll reach at 50 still moves every year.
 *
 * The page: a one-line life vision and a box to write goals in, then every goal as a card, by area, all together or by age,
 * in up to 7 columns. Nothing written is ever cut off: cards grow with their text. The narrow ones keep to the goal itself
 * (a click opens the rest). Reached ones are kept, folded away at the bottom, with the date they were reached.
 */

const EMPTY: never[] = []
const thisYear = () => new Date().getFullYear()

/** Ideas for a first life goal, with the starter area each fits (any area works if that one's gone). */
const IDEAS: { text: string; area: string }[] = [
  { text: 'Wake up to an ocean view every morning', area: 'status' },
  { text: 'Buy my parents their dream house', area: 'identity' },
  { text: 'Fly first class across the world', area: 'status' },
  { text: 'Run my own company', area: 'mind' },
  { text: 'Be in the best shape of my life', area: 'body' },
  { text: 'Spend a whole summer in Italy', area: 'status' },
  { text: 'Never check the price at a restaurant', area: 'mind' },
  { text: 'Finish a marathon with my best friend', area: 'body' },
]

// ---- Age ----

/** Your age today and the year you were born, or null with no birthday saved. */
function useAge() {
  const b = useBirthday()
  if (!b) return null
  const now = new Date()
  const before = now.getMonth() < b.month || (now.getMonth() === b.month && now.getDate() < b.day)
  return { age: now.getFullYear() - b.year - (before ? 1 : 0), born: b.year }
}
type Age = ReturnType<typeof useAge>

/** When a life goal is due: "By 40", and with a birthday its year and how long is left. */
function timing(g: LifeGoal, me: Age) {
  if (g.byAge === null) return { label: 'Someday', sub: '', late: false }
  const label = `By ${g.byAge}`
  if (!me) return { label, sub: '', late: false }
  const year = me.born + g.byAge
  const left = year - thisYear()
  const late = !g.done && g.byAge <= me.age
  const sub = late ? `${year} · past that age` : left === 0 ? `${year} · this year` : `${year} · ${left} ${left === 1 ? 'year' : 'years'} left`
  return { label, sub, late }
}

// ---- Linked yearly goals ----

type Linked = { year: number; goal: Goal }
/** Every yearly goal linked to a life goal, by life goal id (latest year first). */
function useLinked() {
  const goals = useStore((s) => s.goals)
  return useMemo(() => {
    const map = new Map<string, Linked[]>()
    for (const [y, list] of Object.entries(goals))
      for (const goal of list) if (goal.lifeId) map.set(goal.lifeId, [...(map.get(goal.lifeId) ?? []), { year: Number(y), goal }])
    for (const list of map.values()) list.sort((a, b) => b.year - a.year || Number(a.goal.done) - Number(b.goal.done))
    return map
  }, [goals])
}

// ---- Columns ----

const COLS = [1, 2, 3, 4, 5, 6, 7] as const
/** Space between cards (px). */
const GAP = 10
/** The narrowest a card may get and still read well (px at the normal text size). Fewer columns are shown when 7 don't fit. */
const MIN_CARD = 124
/** Narrower than this, a card shows the goal itself and leaves the rest to its window. */
const ROOMY_CARD = 260

/**
 * How many columns to show: the number picked (7 to start with), or as many as fit. Small screens remember their own
 * number, so picking 1 on a phone leaves the computer's 7 alone.
 */
function useColumns() {
  const box = useRef<HTMLDivElement>(null)
  const textSize = useStore((s) => s.prefs.textSize)
  const [size, setSize] = useState({ width: 0, rem: 16 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ width: el.clientWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [textSize])
  const scale = size.rem / 16
  const fit = Math.max(1, Math.min(7, Math.floor((size.width + GAP) / (MIN_CARD * scale + GAP))))
  const [picked, setCols] = useView<number>(fit <= 3 ? 'life-cols-small' : 'life-cols', 7, oneOf<number>(COLS))
  const cols = Math.min(picked, fit)
  const cardWidth = (size.width - GAP * (cols - 1)) / cols
  return { box, fit, cols, setCols, compact: cardWidth < ROOMY_CARD * scale }
}

const gridOf = (cols: number): CSSProperties => ({ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: GAP })

// ---- The page ----

type ViewMode = 'areas' | 'all' | 'timeline'

export function LifeGoals() {
  const goals = useStore((s) => s.life.goals)
  const areas = useGoalAreas()
  const linked = useLinked()
  const me = useAge()
  const [view, setView] = useView<ViewMode>('life-view', 'areas', oneOf(['areas', 'all', 'timeline']))
  const { box, fit, cols, setCols, compact } = useColumns()
  const [filter, setFilter] = useState<GoalArea | 'all'>('all')
  // The filter's area may have been deleted meanwhile.
  const area = filter !== 'all' && areas.some((a) => a.id === filter) ? filter : 'all'

  const open = goals.filter((g) => !g.done)
  const reached = goals.filter((g) => g.done)
  const shown = open.filter((g) => area === 'all' || g.area === area)
  const usedAreas = areas.filter((a) => open.some((g) => g.area === a.id))
  const linkedCount = goals.reduce((n, g) => n + (linked.get(g.id)?.length ?? 0), 0)
  const drag = useDragId()
  const { dragId, setDragId } = drag
  // However a drag ends (its card may have moved to another place on the page meanwhile), it's over.
  useEffect(() => {
    if (!dragId) return
    const end = () => setDragId(null)
    document.addEventListener('dragend', end)
    return () => document.removeEventListener('dragend', end)
  }, [dragId, setDragId])
  const look: Look = { cols, compact, linked, me, drag }

  return (
    <div ref={box} className="space-y-4 sm:space-y-5">
      <section className={`${card} relative overflow-hidden p-4 sm:p-6`}>
        <div aria-hidden className="pointer-events-none absolute -top-28 left-1/4 h-56 w-[70%] rounded-full bg-violet-500/[0.12] blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-400 via-indigo-400 to-sky-400 shadow-lg shadow-violet-500/25">
              <Mountain className="h-5 w-5 text-white" strokeWidth={2.5} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Life goals</h2>
              <p className="text-sm text-zinc-400">Everything you want to do, own and become.</p>
            </div>
          </div>
          <AddToDock id="life" />
          {goals.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <Stat n={open.length} label="ahead" />
              <Stat n={reached.length} label="reached" tone="text-emerald-300" />
              {linkedCount > 0 && <Stat n={linkedCount} label={linkedCount === 1 ? 'yearly goal linked' : 'yearly goals linked'} tone="text-violet-200" />}
              <AgeLine me={me} />
            </div>
          )}
        </div>

        <Vision />
        <Composer areas={areas} filter={area} onAdded={(to) => area !== 'all' && area !== to && setFilter('all')} />
      </section>

      {goals.length === 0 && <Ideas />}

      {open.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="scrollbar-none -mx-4 flex min-w-0 max-w-[calc(100%+2rem)] items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:max-w-full sm:flex-wrap sm:px-0">
              {usedAreas.length > 1 && (
                <div className="flex shrink-0 gap-1.5 sm:shrink sm:flex-wrap" role="radiogroup" aria-label="Show area">
                  <Chip on={area === 'all'} onClick={() => setFilter('all')}>
                    All <span className="tabular-nums text-zinc-500">{open.length}</span>
                  </Chip>
                  {usedAreas.map((a) => {
                    const Icon = areaIcon(a)
                    const n = open.filter((g) => g.area === a.id).length
                    return (
                      <Chip key={a.id} on={area === a.id} onClick={() => setFilter(a.id)}>
                        <Icon className={`h-3.5 w-3.5 ${areaColor(a).text}`} /> {a.label} <span className="tabular-nums text-zinc-500">{n}</span>
                      </Chip>
                    )
                  })}
                </div>
              )}
              <button
                onClick={() => useStore.getState().openModal({ type: 'goalAreas' })}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Edit areas
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {fit > 1 && <ColumnPicker fit={fit} cols={cols} onPick={setCols} />}
              <div className="flex shrink-0 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="radiogroup" aria-label="Layout">
                <Seg on={view === 'areas'} onClick={() => setView('areas')} icon={Layers} label="By area" />
                <Seg on={view === 'all'} onClick={() => setView('all')} icon={LayoutGrid} label="All" />
                <Seg on={view === 'timeline'} onClick={() => setView('timeline')} icon={Hourglass} label="By age" />
              </div>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="px-1 text-sm text-zinc-500">No life goals in this area yet.</p>
          ) : view === 'all' ? (
            <CardGrid goals={shown} look={look} sortable showArea />
          ) : view === 'areas' ? (
            <ByArea goals={shown} look={look} />
          ) : (
            <ByAge goals={shown} look={look} />
          )}
        </>
      )}

      {goals.length > 0 && open.length === 0 && (
        <section className={`${card} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
          <Trophy className="h-8 w-8 text-amber-300" />
          <p className="text-base font-semibold text-white">Every life goal reached.</p>
          <p className="max-w-sm text-sm text-zinc-400">Time to dream bigger. Write the next one above.</p>
        </section>
      )}

      {reached.length > 0 && <Reached goals={reached} look={look} />}
      {dragId && areas.length > 1 && <AreaBar areas={areas} drag={drag} />}
    </div>
  )
}

/** 1 to 7, up to what fits this screen. */
function ColumnPicker({ fit, cols, onPick }: { fit: number; cols: number; onPick: (n: number) => void }) {
  return (
    <div className="flex shrink-0 items-center rounded-xl border border-white/[0.08] bg-white/[0.02] p-1" role="radiogroup" aria-label="Columns">
      <span className="hidden pl-2 pr-1.5 text-xs text-zinc-500 sm:inline">Columns</span>
      {COLS.slice(0, fit).map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={cols === n}
          aria-label={`${n} ${n === 1 ? 'column' : 'columns'}`}
          onClick={() => onPick(n)}
          className={`grid h-8 w-7 place-items-center rounded-lg text-[13px] font-medium tabular-nums transition ${cols === n ? 'bg-white/[0.09] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
        >
          {n}
        </button>
      ))}
    </div>
  )
}

// ---- Writing goals ----

/** Adds what was written: one goal, or one per line for a pasted list (without its bullets or numbers). */
function addGoals(text: string, area: GoalArea) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const list = lines.length > 1 ? lines.map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s+/, '')).filter(Boolean) : lines
  for (const t of list) useStore.getState().addLifeGoal({ text: t, area })
  return list.length
}

/** Write a goal, Enter, write the next one. Why and by when can come later (click its card). */
function Composer({ areas, filter, onAdded }: { areas: GoalAreaDef[]; filter: GoalArea | 'all'; onAdded: (area: GoalArea) => void }) {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<GoalArea | null>(null)
  // Looking at one area: new goals go there, until another is picked.
  useEffect(() => {
    if (filter !== 'all') setPicked(filter)
  }, [filter])
  const def = areas.find((a) => a.id === picked) ?? areas[0]
  if (!def) return null
  const Icon = areaIcon(def)

  function add() {
    const n = addGoals(text, def.id)
    if (!n) return
    setText('')
    onAdded(def.id)
    toast.success(n === 1 ? `Added to ${def.label}.` : `Added ${n} goals to ${def.label}.`)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
      className="relative mt-5 flex flex-wrap items-end gap-2 rounded-2xl border border-white/10 bg-black/30 p-2 transition focus-within:border-violet-400/50 focus-within:ring-2 focus-within:ring-violet-500/15 sm:flex-nowrap"
    >
      <textarea
        rows={1}
        value={text}
        maxLength={10000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          add()
        }}
        aria-label="New life goal"
        placeholder="Write anything you want…"
        className="field-sizing-content max-h-40 min-h-10 w-full min-w-0 flex-auto resize-none bg-transparent px-2.5 py-2 text-base leading-6 text-white outline-none placeholder:text-zinc-500 sm:w-auto sm:flex-1"
      />
      <label className="relative flex h-10 min-w-0 flex-1 items-center rounded-xl border border-white/10 bg-white/[0.04] transition hover:border-white/20 sm:max-w-52 sm:flex-none">
        <Icon className={`pointer-events-none absolute left-3 h-4 w-4 ${areaColor(def).text}`} />
        <select
          aria-label="Area of life"
          value={def.id}
          onChange={(e) => setPicked(e.target.value)}
          className="h-full w-full cursor-pointer appearance-none truncate rounded-xl bg-transparent pl-9 pr-8 text-sm font-medium text-zinc-200 outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60"
        >
          {areas.map((a) => (
            <option key={a.id} value={a.id} className="bg-[#14161d] text-zinc-100">
              {a.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-zinc-500" />
      </label>
      <button
        disabled={!text.trim()}
        className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40"
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} /> Add
      </button>
    </form>
  )
}

/** The card you write in at the end of an area (its + button). Enter adds it and stays for the next. */
function WriteCard({ area, onClose }: { area: GoalArea; onClose: () => void }) {
  const [text, setText] = useState('')
  const cancelled = useRef(false)
  return (
    <textarea
      autoFocus
      rows={3}
      value={text}
      maxLength={10000}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault()
          if (addGoals(text, area)) setText('')
        }
        if (e.key === 'Escape') {
          cancelled.current = true
          onClose()
        }
      }}
      // Clicking away keeps what was written.
      onBlur={() => {
        if (cancelled.current) return
        addGoals(text, area)
        onClose()
      }}
      aria-label="New life goal"
      placeholder="Write it, then Enter"
      className="field-sizing-content block min-h-24 w-full resize-none rounded-xl border border-dashed border-violet-400/50 bg-violet-500/[0.06] p-3 text-[13px] leading-snug text-white outline-none placeholder:text-zinc-500"
    />
  )
}

function Stat({ n, label, tone = 'text-white' }: { n: number; label: string; tone?: string }) {
  return (
    <span className="text-zinc-400">
      <span className={`font-semibold tabular-nums ${tone}`}>{n}</span> {label}
    </span>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition ${
        on ? 'border-violet-400/50 bg-violet-500/15 text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  )
}

function Seg({ on, onClick, icon: Icon, label }: { on: boolean; onClick: () => void; icon: typeof Flag; label: string }) {
  return (
    <button
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition ${on ? 'bg-white/[0.09] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
    >
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  )
}

// ---- Vision ----

/** The one sentence above everything: the life you're building. Click it to edit. */
function Vision() {
  const vision = useStore((s) => s.life.vision)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(vision)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!editing) setDraft(vision)
  }, [vision, editing])
  useEffect(() => {
    const el = box.current
    if (!editing || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])

  function save() {
    const t = draft.trim()
    if (t !== vision) {
      useStore.getState().setLifeVision(t)
      if (t) toast.success('Life vision saved.')
    }
    setEditing(false)
  }

  if (editing)
    return (
      <div className="relative mt-5">
        <label htmlFor="life-vision" className="mb-1.5 block text-xs font-medium text-zinc-400">
          Your life, in a sentence
        </label>
        <textarea
          id="life-vision"
          ref={box}
          rows={2}
          maxLength={400}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              save()
            }
            if (e.key === 'Escape') {
              setDraft(vision)
              setEditing(false)
            }
          }}
          placeholder="e.g. A free, healthy life close to the people I love, doing work that matters."
          className="w-full resize-none rounded-2xl border border-violet-400/30 bg-black/30 px-4 py-3 text-lg font-semibold leading-snug tracking-tight text-white outline-none transition placeholder:text-zinc-600 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20 sm:text-xl"
        />
        <p className="mt-1.5 text-[11px] text-zinc-500">Enter to save · Esc to cancel</p>
      </div>
    )

  if (!vision)
    return (
      <button
        onClick={() => setEditing(true)}
        className="relative mt-5 flex w-full items-center gap-3 rounded-2xl border border-dashed border-white/15 px-4 py-4 text-left transition hover:border-violet-400/40 hover:bg-violet-500/[0.05]"
      >
        <Quote className="h-5 w-5 shrink-0 text-violet-300" />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-zinc-200">Write your life vision</span>
          <span className="block text-xs text-zinc-500">One sentence about the life you’re building. Everything else here serves it.</span>
        </span>
      </button>
    )

  return (
    <button onClick={() => setEditing(true)} title="Click to edit" className="group relative mt-5 block w-full rounded-2xl text-left">
      <Quote aria-hidden className="absolute -left-0.5 -top-1 h-6 w-6 text-violet-400/40" />
      <p className="whitespace-pre-line break-words pl-8 text-lg font-semibold leading-snug tracking-tight text-white sm:text-xl">{vision}</p>
      <span className="absolute left-8 top-full inline-flex items-center gap-1 text-xs text-zinc-500 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
        <Pencil className="h-3 w-3" /> Edit
      </span>
    </button>
  )
}

/** "You're 24", or a way to add your birthday so goals can be placed by age. */
function AgeLine({ me }: { me: Age }) {
  const [adding, setAdding] = useState(false)
  if (me) return <span className="text-xs text-zinc-500">You’re {me.age}</span>
  if (adding)
    return (
      <span className="block w-56">
        <BirthdayInput autoFocus onDone={() => setAdding(false)} />
      </span>
    )
  return (
    <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200">
      <Cake className="h-3.5 w-3.5" /> Add your birthday to plan by age
    </button>
  )
}

// ---- Empty ----

function Ideas() {
  const areas = useGoalAreas()
  const pick = (id: string) => (areas.some((a) => a.id === id) ? id : areas[0]?.id)
  return (
    <section className={`${card} p-5 sm:p-6`}>
      <h3 className="text-base font-semibold text-white">What does your dream life look like?</h3>
      <p className="mt-1 max-w-2xl text-sm text-zinc-400">Big or small, write it the way you picture it. Or tap one of these to start.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {IDEAS.map((idea) => (
          <button
            key={idea.text}
            onClick={() => useStore.getState().openModal({ type: 'life', text: idea.text, area: pick(idea.area) })}
            className="group flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-3 text-left text-sm text-zinc-300 transition hover:border-violet-400/40 hover:bg-violet-500/[0.06] hover:text-white"
          >
            <Plus className="h-4 w-4 shrink-0 text-zinc-500 transition group-hover:text-violet-300" />
            {idea.text}
          </button>
        ))}
      </div>
    </section>
  )
}

// ---- The cards, all together or in groups ----

/** What every card needs to know about the page. */
type Look = { cols: number; compact: boolean; linked: Map<string, Linked[]>; me: Age; drag: Drag }
/** The goal being dragged, shared by the whole page so it can go from any group to any other. */
type Drag = ReturnType<typeof useDragId>

/** Puts a goal in `area` (when given), at position `to` among `ids`; last when they're left out. */
function placeGoal(id: string, area?: GoalArea, to?: number, ids?: string[]) {
  const { life, goalAreas, updateLifeGoal, moveLifeGoal } = useStore.getState()
  const goal = life.goals.find((g) => g.id === id)
  if (!goal) return
  const was = goal.area
  const moved = area !== undefined && area !== was
  if (moved) updateLifeGoal(id, { area })
  if (ids && to !== undefined) moveLifeGoal(id, to, ids)
  else if (moved) {
    const there = life.goals.filter((g) => g.area === area && g.done === goal.done).map((g) => g.id)
    if (there.length) moveLifeGoal(id, there.length, there)
  }
  if (moved) toast.undo(`Moved to ${goalAreas.find((a) => a.id === area)?.label ?? 'another area'}.`, () => useStore.getState().updateLifeGoal(id, { area: was }))
}

/** Makes something a place to drop a goal to put it in `area` (`on`: one is held over it). */
function useAreaDrop(area: GoalArea, { dragId, setDragId }: Drag, off = false) {
  const [over, setOver] = useState(false)
  const active = !!dragId && !off
  return {
    on: active && over,
    zone: {
      // Also while over a card inside, which decides the exact place itself.
      onDragOverCapture: () => active && setOver(true),
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!active) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false),
      onDropCapture: () => setOver(false),
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!active || !dragId) return
        e.preventDefault()
        placeGoal(dragId, area)
        setDragId(null)
      },
    },
  }
}

/** While a goal is dragged: every area in a bar at the bottom, so any of them is in reach without scrolling to it. */
function AreaBar({ areas, drag }: { areas: GoalAreaDef[]; drag: Drag }) {
  const from = useStore((s) => s.life.goals.find((g) => g.id === drag.dragId)?.area)
  // A moment after the drag begins: browsers drop a drag when something appears under the pointer right as it starts.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 60)
    return () => clearTimeout(t)
  }, [])
  if (!ready) return null
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-3 sm:bottom-5">
      <div data-drop-bar className="animate-rise pointer-events-auto flex max-h-[45dvh] max-w-3xl flex-wrap items-center justify-center gap-2 overflow-y-auto rounded-2xl border border-white/15 bg-[#10121a] p-2.5 shadow-2xl shadow-black/70">
        {areas.map((a) => (
          <AreaTarget key={a.id} area={a} here={a.id === from} drag={drag} />
        ))}
      </div>
    </div>,
    document.body,
  )
}

function AreaTarget({ area, here, drag }: { area: GoalAreaDef; here: boolean; drag: Drag }) {
  const drop = useAreaDrop(area.id, drag)
  const c = areaColor(area)
  const Icon = areaIcon(area)
  return (
    <div
      {...drop.zone}
      className={`flex h-12 max-w-full items-center gap-2 rounded-xl border px-4 text-sm font-medium transition ${
        here ? 'border-white/[0.06] text-zinc-500' : drop.on ? `${c.border} ${c.iconBg} scale-105 text-white ring-2 ${c.ring}` : 'border-white/15 bg-white/[0.05] text-zinc-100'
      }`}
    >
      <Icon className={`pointer-events-none h-4 w-4 shrink-0 ${here ? '' : c.text}`} />
      <span className="pointer-events-none truncate">{area.label}</span>
    </div>
  )
}

/**
 * Cards dealt out left to right into columns, each only as tall as what's written on it: a long one never leaves gaps
 * beside it. Any can be dragged to another area; with `sortable`, also into order here (and, with `area`, into that area).
 */
function CardGrid({ goals, look, cols = look.cols, sortable = false, area, showArea, hideAge, children }: {
  goals: LifeGoal[]; look: Look; cols?: number; sortable?: boolean; area?: GoalArea; showArea?: boolean; hideAge?: boolean; children?: ReactNode
}) {
  const ids = goals.map((g) => g.id)
  return (
    <div className="grid items-start" style={gridOf(cols)}>
      {Array.from({ length: cols }, (_, col) => (
        <div key={col} className="flex min-w-0 flex-col" style={{ gap: GAP }}>
          {goals.map((g, i) => {
            if (i % cols !== col) return null
            const props = { goal: g, linked: look.linked.get(g.id) ?? EMPTY, me: look.me, compact: look.compact, showArea, hideAge }
            return <DragCard key={g.id} {...props} index={i} ids={ids} drag={look.drag} sortable={sortable} area={area} across={cols > 1} />
          })}
          {/* Whatever comes after the last card */}
          {goals.length % cols === col && children}
        </div>
      ))}
    </div>
  )
}

/** A card that's picked up by any part of it (on touch screens: press and hold). */
function DragCard({ index, ids, drag, sortable, area, across, ...props }: CardProps & {
  index: number; ids: string[]; drag: Drag; sortable: boolean; area?: GoalArea; across: boolean
}) {
  const { goal, compact } = props
  const sort = useSortable({
    id: goal.id,
    index,
    ids: () => ids,
    ...drag,
    onMove: (id, to) => placeGoal(id, area, to, ids),
    axis: across ? 'x' : 'y',
  })
  return (
    <div {...(sortable ? sort.zone : {})} {...sort.handle('div')} className={`relative min-w-0 ${sort.dragging ? 'opacity-40' : ''}`}>
      {sort.dropAt && (
        <span 
          className={`pointer-events-none absolute z-20 rounded-full bg-violet-400 shadow-[0_0_12px] shadow-violet-400/60 ${
            across ? `inset-y-2 w-1 ${sort.dropAt === 'above' ? '-left-[7px]' : '-right-[7px]'}` : `inset-x-2 h-1 ${sort.dropAt === 'above' ? '-top-[7px]' : '-bottom-[7px]'}`
          }`}
        />
      )}
      <LifeCard
        {...props}
        grip={
          !compact && (
            <span
              title="Drag to move"
              className="grid h-8 w-5 shrink-0 cursor-grab place-items-center text-zinc-600 transition hover:text-zinc-300 active:cursor-grabbing"
            >
              <GripVertical className="h-4 w-4" />
            </span>
          )
        }
      />
    </div>
  )
}

/**
 * Groups side by side: each is as many columns wide as it has goals, so small ones share a row instead of leaving it
 * empty, and every card on the page still lines up in the same columns.
 */
function Groups({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <div className="grid gap-y-7" style={gridOf(cols)}>
      {children}
    </div>
  )
}

/** Columns a group of `n` cards takes: at least 2, so its name has room. */
const spanOf = (n: number, cols: number) => Math.min(cols, Math.max(2, n))

function ByArea({ goals, look }: { goals: LifeGoal[]; look: Look }) {
  const areas = useGoalAreas()
  const known = areas.filter((a) => goals.some((g) => g.area === a.id))
  // An area deleted on another device a moment ago: its goals still show.
  const lost = goals.filter((g) => !areas.some((a) => a.id === g.area))
  return (
    <Groups cols={look.cols}>
      {known.map((a) => (
        <AreaGroup key={a.id} area={a} goals={goals.filter((g) => g.area === a.id)} look={look} canAdd />
      ))}
      {lost.length > 0 && <AreaGroup area={UNKNOWN_AREA} goals={lost} look={look} />}
    </Groups>
  )
}

function AreaGroup({ area, goals, look, canAdd }: { area: GoalAreaDef; goals: LifeGoal[]; look: Look; canAdd?: boolean }) {
  const [writing, setWriting] = useState(false)
  const span = spanOf(goals.length + (writing ? 1 : 0), look.cols)
  const drop = useAreaDrop(area.id, look.drag, !canAdd)
  const c = areaColor(area)
  const Icon = areaIcon(area)
  return (
    <section
      {...drop.zone}
      aria-label={area.label}
      className={`min-w-0 rounded-lg ${drop.on ? 'bg-white/[0.03] outline-2 outline-offset-4' : ''}`}
      style={{ gridColumn: `span ${span}`, outlineColor: c.stroke }}
    >
      <header className="mb-2.5 flex h-9 items-center gap-2 border-b border-white/[0.07] pb-2">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${c.iconBg} ${c.text}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <h3 title={area.label} className="min-w-0 truncate text-sm font-semibold text-white">
          {area.label}
        </h3>
        <span className="text-xs tabular-nums text-zinc-500">{goals.length}</span>
        {canAdd && (
          <span className="ml-auto">
            <IconBtn label={`Add to ${area.label}`} onClick={() => setWriting(true)}>
              <Plus className="h-4 w-4" />
            </IconBtn>
          </span>
        )}
      </header>
      <CardGrid goals={goals} look={look} cols={span} sortable={canAdd} area={area.id}>
        {writing && <WriteCard area={area.id} onClose={() => setWriting(false)} />}
      </CardGrid>
    </section>
  )
}

/** Soonest first, then the ones for someday. */
function ByAge({ goals, look }: { goals: LifeGoal[]; look: Look }) {
  const ages = [...new Set(goals.map((g) => g.byAge))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
  return (
    <Groups cols={look.cols}>
      {ages.map((age) => {
        const list = goals.filter((g) => g.byAge === age)
        const t = timing(list[0], look.me)
        const span = Math.min(look.cols, list.length)
        return (
          <section key={age ?? 'someday'} aria-label={t.label} className="min-w-0" style={{ gridColumn: `span ${span}` }}>
            <header className="mb-2.5 border-b border-white/[0.07] pb-2">
              <h3 className={`text-sm font-semibold ${t.late ? 'text-amber-200' : 'text-white'}`}>{t.label}</h3>
              <p className={`min-h-4 truncate text-xs tabular-nums ${t.late ? 'text-amber-200/80' : 'text-zinc-500'}`}>{t.sub || (age === null ? 'No age set' : '')}</p>
            </header>
            <CardGrid goals={list} look={look} cols={span} showArea hideAge />
          </section>
        )
      })}
    </Groups>
  )
}

// ---- One life goal ----

type CardProps = {
  goal: LifeGoal; linked: Linked[]; me: Age
  /** Little room: the goal, when, and how far along; a click opens the rest */
  compact: boolean
  /** Name its area (when it isn't already under it) */
  showArea?: boolean
  /** Leave out when it's for (when it's already under that age) */
  hideAge?: boolean
}

function LifeCard({ goal: g, linked, me, compact, showArea, hideAge, grip }: CardProps & { grip?: ReactNode }) {
  const area = useAreaOf()(g.area)
  const a = areaColor(area)
  const Icon = areaIcon(area)
  const t = timing(g, me)
  const done = linked.filter((l) => l.goal.done).length
  const [flash, setFlash] = useState(false)

  // Jumped to from a yearly goal's tag: light up for a moment.
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== `life-${g.id}`) return
      setFlash(true)
      setTimeout(() => setFlash(false), 1600)
    }
    window.addEventListener(OPEN_EVENT, on)
    return () => window.removeEventListener(OPEN_EVENT, on)
  }, [g.id])

  function reach() {
    useStore.getState().updateLifeGoal(g.id, { done: !g.done })
    if (!g.done) toast.success(`Reached: “${g.text}”. Well done.`)
  }

  const edit = () => useStore.getState().openModal({ type: 'life', editId: g.id })

  if (compact) {
    const reachedOn = g.done && g.doneAt ? new Date(g.doneAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : ''
    return (
      <article
        id={`life-${g.id}`}
        className={`group relative flex min-w-0 scroll-mt-4 flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.035] p-2.5 transition duration-300 hover:border-white/20 hover:bg-white/[0.06] ${flash ? 'ring-2 ring-violet-400/70' : ''}`}
      >
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0.5 opacity-70" style={{ background: a.stroke }} />
        {showArea && (
          <span title={area.label} className={`mb-1.5 flex min-w-0 items-center gap-1 text-[11px] font-medium ${a.text}`}>
            <Icon className="h-3 w-3 shrink-0" />
            <span className="truncate">{area.label}</span>
          </span>
        )}
        <h4 className={`text-sm font-medium leading-snug ${g.done ? 'text-zinc-400' : 'text-zinc-50'}`}>
          {/* The whole card opens it */}
          {/* (not a <button>: Firefox doesn't start a drag from one) */}
          <span
            role="button"
            tabIndex={0}
            onClick={edit}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              edit()
            }}
            className="block w-full cursor-pointer outline-none hyphens-auto break-words after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-violet-400/70">
            {g.text}
          </span>
        </h4>
        {g.why && <Why text={g.why} />}
        <div className="flex min-w-0 items-center gap-1.5 pt-2.5 text-xs text-zinc-400">
          <button
            onClick={reach}
            role="checkbox"
            aria-checked={g.done}
            aria-label={`Reached: ${g.text}`}
            title={g.done ? 'Reached · click to undo' : 'Mark as reached'}
            className={`relative z-10 -m-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full transition active:scale-90 ${g.done ? '' : 'hover:bg-emerald-400/10'}`}
          >
            <span className={`grid h-[18px] w-[18px] place-items-center rounded-full border-2 ${g.done ? a.check : 'border-zinc-600 group-hover:border-zinc-400'}`}>
              {g.done && <Check className="h-3 w-3 text-black" strokeWidth={3.5} />}
            </span>
          </button>
          {g.done ? (
            <span className="truncate text-emerald-300">{reachedOn || 'Reached'}</span>
          ) : (
            !hideAge && g.byAge !== null && (
              <span title={t.sub || undefined} className={`shrink-0 tabular-nums ${t.late ? 'text-amber-200' : ''}`}>
                {t.label}
              </span>
            )
          )}
          {linked.length > 0 && (
            <span title={`${done} of ${linked.length} yearly ${linked.length === 1 ? 'goal' : 'goals'} done`} className="ml-auto inline-flex shrink-0 items-center gap-1 tabular-nums">
              <Flag className="h-3 w-3 text-zinc-500" /> {done}/{linked.length}
            </span>
          )}
        </div>
      </article>
    )
  }

  return (
    <article
      id={`life-${g.id}`}
      className={`${card} group relative min-w-0 scroll-mt-4 overflow-hidden p-4 transition-shadow duration-500 sm:p-5 ${flash ? 'ring-2 ring-violet-400/70' : ''}`}
    >
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${a.stroke}, transparent)` }} />
      <div className="flex items-center gap-2">
        {grip && <span className="-ml-2 -mr-1">{grip}</span>}
        <span className={`inline-flex min-w-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${a.iconBg} ${a.text}`}>
          <Icon className="h-3 w-3 shrink-0" />
          <span className="truncate">{area.label}</span>
        </span>
        <span className={`ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium ${t.late ? 'text-amber-200' : 'text-zinc-400'}`}>{t.label}</span>
        <div className="-mr-1.5 flex shrink-0 items-center opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <IconBtn label="Edit" onClick={edit}>
            <Pencil className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Delete" danger onClick={() => removeLife(g)}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </div>

      <div className="mt-2.5 flex items-start gap-3 sm:mt-3">
        <button
          onClick={reach}
          role="checkbox"
          aria-checked={g.done}
          aria-label={g.done ? 'Mark as not reached' : 'Mark as reached'}
          title={g.done ? 'Reached · click to undo' : 'Mark as reached'}
          className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 transition active:scale-90 ${
            g.done ? a.check : 'border-zinc-600 hover:border-emerald-400 hover:bg-emerald-400/10'
          }`}
        >
          {g.done && <Check className="h-4 w-4 text-black" strokeWidth={3.5} />}
        </button>
        <div className="min-w-0 flex-1">
          <h3 className={`break-words text-base font-semibold leading-snug tracking-tight sm:text-lg ${g.done ? 'text-zinc-300' : 'text-white'}`}>{g.text}</h3>
          {g.why && <p className="mt-1 break-words text-sm leading-relaxed text-zinc-400">{g.why}</p>}
          {g.done ? (
            g.doneAt && <p className="mt-1.5 text-xs text-emerald-300">Reached {new Date(g.doneAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          ) : (
            t.sub && <p className={`mt-1.5 text-xs tabular-nums ${t.late ? 'text-amber-200/80' : 'text-zinc-500'}`}>{t.sub}</p>
          )}
        </div>
      </div>

      {/* The yearly goals working toward it */}
      {!g.done && (
        <div className="mt-3 border-t border-white/[0.06] pt-2.5 sm:mt-4 sm:pt-3">
          {linked.length > 0 && <LinkedList linked={linked} color={a.stroke} />}
          <AddYearly first={!linked.length} onClick={() => openYearly(g.area, g.id)} />
        </div>
      )}
    </article>
  )
}

/** Why it matters, on a narrow card: a long one is folded to a few lines until asked for. */
function Why({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 90
  return (
    <div className="mt-1.5 text-xs leading-relaxed text-zinc-400">
      <p className={`hyphens-auto break-words ${long && !open ? 'line-clamp-3' : ''}`}>{text}</p>
      {long && (
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="relative z-10 mt-0.5 font-medium text-zinc-500 transition hover:text-zinc-200">
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}

const openYearly = (area: GoalArea, lifeId: string) => useStore.getState().openModal({ type: 'goal', year: clampYear(thisYear()), area, lifeId })

function AddYearly({ first, onClick, disabled }: { first: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200 disabled:opacity-40 ${first ? '' : 'mt-1.5'}`}
    >
      <Plus className="h-3.5 w-3.5" /> {first ? `Set a ${clampYear(thisYear())} goal toward it` : `Add a ${clampYear(thisYear())} goal for it`}
    </button>
  )
}

/** The yearly goals linked to a life goal, and how many are done. */
function LinkedList({ linked, color }: { linked: Linked[]; color: string }) {
  const [showAll, setShowAll] = useState(false)
  const done = linked.filter((l) => l.goal.done).length
  return (
    <>
      <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
        <Flag className="h-3.5 w-3.5 text-zinc-500" />
        <span className="flex-1">
          {linked.length} yearly {linked.length === 1 ? 'goal' : 'goals'} · <span className="tabular-nums text-zinc-300">{done} done</span>
        </span>
        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-white/5">
          <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${(done / linked.length) * 100}%`, background: color }} />
        </span>
      </div>
      <ul className="space-y-1">
        {(showAll ? linked : linked.slice(0, 3)).map(({ year, goal }) => (
          <li key={goal.id} className="flex min-w-0 items-center gap-2 text-[13px]">
            <span className="w-9 shrink-0 tabular-nums text-zinc-500">{year}</span>
            <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border ${goal.done ? 'border-emerald-400 bg-emerald-400' : 'border-zinc-600'}`}>
              {goal.done && <Check className="h-2.5 w-2.5 text-black" strokeWidth={3.5} />}
            </span>
            <span className={`min-w-0 truncate ${goal.done ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-200'}`}>{goal.text}</span>
            {goal.notes?.trim() && (
              <span title={goal.notes.trim()} aria-label={`Note: ${goal.notes.trim()}`} role="img" className="shrink-0 text-zinc-500">
                <StickyNote className="h-3 w-3" />
              </span>
            )}
          </li>
        ))}
      </ul>
      {linked.length > 3 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-xs font-medium text-zinc-500 transition hover:text-zinc-200">
          {showAll ? 'Show fewer' : `Show all ${linked.length}`}
        </button>
      )}
    </>
  )
}

function IconBtn({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/10 ${danger ? 'hover:text-red-300' : 'hover:text-white'}`}
    >
      {children}
    </button>
  )
}

function removeLife(g: LifeGoal) {
  const { life, goals, removeLifeGoal } = useStore.getState()
  removeLifeGoal(g.id)
  toast.undo(`Deleted “${g.text}”.`, () => useStore.setState({ life, goals }))
}

// ---- Reached ----

function Reached({ goals, look }: { goals: LifeGoal[]; look: Look }) {
  const [open, setOpen] = useState(false)
  // Jumped to a reached one (e.g. from a yearly goal's tag): open the list.
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (goals.some((g) => `life-${g.id}` === id)) setOpen(true)
    }
    window.addEventListener(OPEN_EVENT, on)
    return () => window.removeEventListener(OPEN_EVENT, on)
  }, [goals])
  const sorted = [...goals].sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))
  return (
    <section>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-2xl border border-emerald-400/15 bg-emerald-500/[0.04] px-4 py-3 text-left transition hover:border-emerald-400/30"
      >
        <Trophy className="h-5 w-5 shrink-0 text-amber-300" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-white">Reached</span>
          <span className="block text-xs text-zinc-400">
            {goals.length} life {goals.length === 1 ? 'goal' : 'goals'} done. Kept here for good.
          </span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="animate-fade mt-3">
          <CardGrid goals={sorted} look={look} showArea />
        </div>
      )}
    </section>
  )
}

// ---- Add / edit ----

export function LifeGoalModal({ editId, text: presetText, area: presetArea }: { editId?: string; text?: string; area?: GoalArea }) {
  const close = useStore((s) => s.closeModal)
  const editing = useStore((s) => (editId ? s.life.goals.find((g) => g.id === editId) : undefined))
  const areas = useGoalAreas()
  const me = useAge()
  const linked = useLinked().get(editId ?? '') ?? EMPTY
  const [area, setArea] = useState<GoalArea | null>(editing?.area ?? presetArea ?? null)
  const [text, setText] = useState(editing?.text ?? presetText ?? '')
  const [why, setWhy] = useState(editing?.why ?? '')
  const [age, setAge] = useState(editing?.byAge != null ? String(editing.byAge) : '')
  const [birthday, setBirthday] = useState(false)

  const ageNum = age.trim() ? Math.round(Number(age)) : null
  const ageBad = ageNum !== null && (!Number.isFinite(ageNum) || ageNum < 1 || ageNum > MAX_AGE)
  const ready = !!area && areas.some((x) => x.id === area) && text.trim().length > 0 && !ageBad

  function save() {
    if (!ready) return
    const s = useStore.getState()
    const data = { text: text.trim(), why: why.trim(), area: area!, byAge: ageNum }
    if (editing) {
      s.updateLifeGoal(editing.id, data)
      toast.success('Life goal updated.')
    } else {
      const id = s.addLifeGoal(data)
      toast.action('Life goal added. Set this year’s goal toward it?', 'Set one', () =>
        openYearly(area!, id),
      )
    }
    close()
  }

  /** Keeps what was changed here, then on to a yearly goal for it. */
  function addYearly() {
    if (!ready || !editing) return
    save()
    openYearly(area!, editing.id)
  }

  // What the age works out to.
  let ageHint: ReactNode = 'Leave it empty for “someday”.'
  if (ageBad) ageHint = <span className="text-amber-200">Type an age from 1 to {MAX_AGE}.</span>
  else if (ageNum !== null && me) {
    const year = me.born + ageNum
    const left = year - thisYear()
    ageHint = ageNum <= me.age ? `You’re already ${me.age}: that’s ${year}, in the past.` : `That’s ${year}, ${left} ${left === 1 ? 'year' : 'years'} from now.`
  } else if (ageNum !== null && !me)
    ageHint = birthday ? (
      <span className="block w-56">
        <BirthdayInput autoFocus onDone={() => setBirthday(false)} />
      </span>
    ) : (
      <button type="button" onClick={() => setBirthday(true)} className="font-medium text-violet-300 hover:text-violet-200">
        Add your birthday to see the year
      </button>
    )

  const field =
    'w-full rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/20 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20'

  return (
    <Modal
      title={editing ? 'Edit life goal' : 'Add a life goal'}
      subtitle="Something you want to do, own or become."
      onClose={close}
      width="max-w-2xl"
      footer={
        <div className="flex items-center gap-2">
          {editing && (
            <button
              onClick={() => {
                close()
                removeLife(editing)
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button onClick={close} className="h-10 rounded-xl px-4 text-sm font-medium text-zinc-300 transition hover:bg-white/5">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!ready}
              className="h-10 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              {editing ? 'Save changes' : 'Add life goal'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div>
          <label htmlFor="life-text" className="mb-1.5 block text-sm font-semibold text-zinc-200">
            The goal
          </label>
          <textarea
            id="life-text"
            rows={3}
            autoFocus
            maxLength={10000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                save()
              }
            }}
            placeholder="e.g. Wake up to an ocean view every morning"
            className={`${field} resize-none text-base`}
          />
        </div>

        <div>
          <p className="mb-1.5 text-sm font-semibold text-zinc-200">Area of life</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Area of life">
            {areas.map((def: GoalAreaDef) => {
              const on = area === def.id
              const c = areaColor(def)
              const Icon = areaIcon(def)
              return (
                <button
                  key={def.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setArea(def.id)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition ${
                    on ? `${c.border} ${c.bg} text-white ring-1 ${c.ring}` : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${on ? c.text : ''}`} /> {def.label}
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">The same areas as your yearly goals.</p>
        </div>

        <div className="grid gap-5 sm:grid-cols-[1fr_11rem]">
          <div>
            <label htmlFor="life-why" className="mb-1.5 flex items-center justify-between text-sm font-semibold text-zinc-200">
              Why it matters <span className="text-xs font-normal text-zinc-500">Optional</span>
            </label>
            <textarea
              id="life-why"
              rows={3}
              maxLength={400}
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder="The reason you’ll read on the hard days."
              className={`${field} resize-none text-sm`}
            />
          </div>
          <div>
            <label htmlFor="life-age" className="mb-1.5 flex items-center justify-between text-sm font-semibold text-zinc-200">
              By age <span className="text-xs font-normal text-zinc-500">Optional</span>
            </label>
            <div className="relative">
              <input
                id="life-age"
                inputMode="numeric"
                value={age}
                onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))}
                onKeyDown={(e) => e.key === 'Enter' && save()}
                placeholder="Someday"
                aria-invalid={ageBad}
                className={`${field} h-11 pr-10 text-base tabular-nums`}
              />
              {age && (
                <button type="button" onClick={() => setAge('')} aria-label="Clear age" className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-zinc-500 hover:bg-white/10 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1.5 text-xs text-zinc-500">{ageHint}</div>
          </div>
        </div>

        {editing && (linked.length > 0 || !editing.done) && (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-zinc-200">Yearly goals toward it</p>
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              {linked.length > 0 && <LinkedList linked={linked} color={areaColor(areas.find((x) => x.id === area) ?? UNKNOWN_AREA).stroke} />}
              {!editing.done && <AddYearly first={!linked.length} onClick={addYearly} disabled={!ready} />}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
