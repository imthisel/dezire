import { useMemo, useRef, useState, type ReactNode } from 'react'
import { create } from '../lib/createStore'
import {
  Cake, CalendarDays, CalendarRange, Check, ChevronLeft, ChevronRight, CircleCheck, GraduationCap, Plus, Receipt, Repeat, Search, SearchX, Sparkles, X,
} from 'lucide-react'
import { useFmt, useStore, useTaskKindOf } from '../store'
import { useCatOf } from '../expenseHooks'
import { addDays, catColor, catIcon, dayLabel, fromKey, longDate, todayKey } from '../lib/expenses'
import { DAY_MINUTES, byTime, fmtRange, fmtTime, isEvent, nextOpenDay, occurrencesIn, repeatLabel, taskColor, type Occurrence } from '../lib/tasks'
import { fromToday, parseDay } from '../lib/lookup'
import { goToDay } from '../nav'
import { toast } from '../toast'
import { Modal } from './Modal'
import { Calendar } from './Calendar'
import { PLACES_ID, useChartHidden } from './ChartToggle'
import { dueColor, openSchoolTask, schoolDues, tickSchool } from './CalendarLink'

/*
 * Look up a day (Time → Look up a day): type any date ("next fri", "dec 25", "in 3 days") and see everything on it,
 * sorted into events, to-dos, School deadlines and spending. Type anything else and it finds the days that match it.
 *
 * It isn't one of the store's dialogs, so an event or expense opened from it opens on top, and closing that comes back here.
 */

export const useLookup = create<{ open: boolean }>(() => ({ open: false }))
export const openLookup = () => {
  useStore.getState().setDrawer(false)
  useLookup.setState({ open: true })
}
const closeLookup = () => useLookup.setState({ open: false })

export function DayLookup() {
  const open = useLookup((s) => s.open)
  return open ? <LookupDialog /> : null
}

const store = useStore.getState
/** Keys pressed in here stay here (the page behind has its own shortcuts); Esc still closes. */
const keepKeys = (e: { key: string; stopPropagation: () => void }) => e.key !== 'Escape' && e.stopPropagation()

function LookupDialog() {
  const today = todayKey()
  const birthday = useStore((s) => s.birthday)
  const [text, setText] = useState('')
  const [day, setDay] = useState(today)
  const [picking, setPicking] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const q = text.trim()
  const parsed = useMemo(() => (q ? parseDay(q, today, birthday) : null), [q, today, birthday])
  const shown = parsed ?? day
  const searching = q !== '' && !parsed

  /** Shows a day picked with a button (and clears what was typed). */
  function show(d: string) {
    setDay(d)
    setText('')
    setPicking(false)
  }

  const chips: [string, string][] = [
    ['Yesterday', addDays(today, -1)],
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ['In a week', addDays(today, 7)],
  ]

  return (
    <Modal
      title="Look up a day"
      subtitle="Type any date to see everything on it, or a word to find it."
      onClose={closeLookup}
      width="max-w-lg"
      footer={!searching && <Actions day={shown} onKeyDown={keepKeys} />}
    >
      <div onKeyDown={keepKeys}>
        {/* What to look up */}
        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3 transition focus-within:border-indigo-400/60 focus-within:ring-2 focus-within:ring-indigo-500/20">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input
            ref={input}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && text) {
                e.stopPropagation()
                e.nativeEvent.stopImmediatePropagation()
                setText('')
              }
            }}
            placeholder="Try “next fri”, “dec 25” or “dentist”"
            aria-label="A date or words to look up"
            enterKeyHint="search"
            autoComplete="off"
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-zinc-100 outline-none placeholder:text-zinc-600"
          />
          {text && (
            <button
              type="button"
              onClick={() => (setText(''), input.current?.focus())}
              aria-label="Clear"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-zinc-500 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPicking((p) => !p)}
            aria-expanded={picking}
            aria-label="Pick on a calendar"
            title="Pick on a calendar"
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition ${picking ? 'bg-indigo-500/20 text-indigo-200' : 'text-zinc-400 hover:bg-white/10 hover:text-white'}`}
          >
            <CalendarDays className="h-4 w-4" />
          </button>
        </div>

        {/* Quick days */}
        <div className="scrollbar-none -mx-1 mt-2.5 flex gap-1.5 overflow-x-auto px-1">
          {chips.map(([label, d]) => {
            const on = !searching && shown === d
            return (
              <button
                key={label}
                type="button"
                onClick={() => show(d)}
                className={`h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition active:scale-95 ${
                  on ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>

        {picking && (
          <div className="animate-fade mt-3">
            <Calendar value={shown} onChange={show} />
          </div>
        )}

        <div className="mt-4">{searching ? <Matches q={q} onPick={show} /> : <DayView day={shown} onMove={(by) => show(addDays(shown, by))} />}</div>
      </div>
    </Modal>
  )
}

// ---- One day ----

type Timed = { o: Occurrence; from: number; to: number }

function DayView({ day, onMove }: { day: string; onMove: (by: number) => void }) {
  const today = todayKey()
  const tasks = useStore((s) => s.tasks)
  const school = useStore((s) => s.school)
  const expenses = useStore((s) => s.expenses)
  const birthday = useStore((s) => s.birthday)
  const f = useFmt()

  const data = useMemo(() => {
    // Events: also one that started on an earlier day and runs into this one.
    const events: Timed[] = []
    for (const o of occurrencesIn(tasks.filter(isEvent), addDays(day, -7), day)) {
      if (o.task.start == null) {
        if (o.day === day) events.push({ o, from: -1, to: DAY_MINUTES })
        continue
      }
      const offset = Math.round((fromKey(day).getTime() - fromKey(o.day).getTime()) / 86400000) * DAY_MINUTES
      const from = o.task.start - offset
      const to = from + o.task.duration
      if (to > 0 && from < DAY_MINUTES) events.push({ o, from, to })
    }
    events.sort((a, b) => a.from - b.from || a.to - b.to)
    const todos = occurrencesIn(tasks.filter((t) => !isEvent(t)), day, day).sort((a, b) => Number(a.done) - Number(b.done) || byTime(a, b))
    const due = schoolDues(school, day, day)
    const spent = expenses.filter((e) => e.date === day).sort((a, b) => a.createdAt - b.createdAt)
    return { events, todos, due, spent, total: spent.reduce((n, e) => n + e.amount, 0) }
  }, [tasks, school, expenses, day])

  const bday = useMemo(() => {
    if (!birthday) return null
    const [y, m, d] = birthday.split('-').map(Number)
    const k = fromKey(day)
    if (k.getMonth() !== m - 1 || k.getDate() !== d || k.getFullYear() < y) return null
    return k.getFullYear() - y
  }, [birthday, day])

  const { events, todos, due, spent, total } = data
  const empty = !events.length && !todos.length && !due.length && !spent.length && bday === null
  const left = todos.filter((t) => !t.done).length + due.filter((d) => !d.done).length
  const summary = [
    events.length && `${events.length} ${events.length === 1 ? 'event' : 'events'}`,
    todos.length && `${todos.length} ${todos.length === 1 ? 'to-do' : 'to-dos'}`,
    due.length && `${due.length} due for school`,
    spent.length && `${f(total)} spent`,
  ].filter(Boolean)
  const d = fromKey(day)

  return (
    <div>
      {/* The day */}
      <div className="flex items-center gap-2">
        <Step label="Day before" onClick={() => onMove(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </Step>
        <div key={day} className="animate-tick min-w-0 flex-1 text-center">
          <p className="truncate text-lg font-semibold tracking-tight text-white">{longDate(day).replace(/, \d{4}$/, '')}</p>
          <p className="text-xs tabular-nums text-zinc-500">
            {d.getFullYear()} · <span className={day === today ? 'font-medium text-emerald-300' : ''}>{fromToday(day, today)}</span>
          </p>
        </div>
        <Step label="Day after" onClick={() => onMove(1)}>
          <ChevronRight className="h-4 w-4" />
        </Step>
      </div>

      {summary.length > 0 && (
        <p key={`s-${day}`} className="animate-fade mt-3 text-center text-xs text-zinc-400">
          {summary.join(' · ')}
          {left > 0 && day <= today && <span className="text-amber-300/90"> · {left} not done</span>}
        </p>
      )}

      <div key={`b-${day}`} className="animate-fade mt-4 space-y-4">
        {bday !== null && (
          <div className="flex items-center gap-3 rounded-2xl border border-pink-400/20 bg-gradient-to-r from-pink-500/15 to-amber-400/10 px-3.5 py-3">
            <Cake className="h-5 w-5 shrink-0 text-pink-300" />
            <p className="text-sm font-medium text-pink-50">{bday === 0 ? 'The day you were born' : `Your birthday · you turn ${bday}`} 🎉</p>
          </div>
        )}

        {events.length > 0 && (
          <Section icon={<CalendarRange className="h-3.5 w-3.5" />} label="Events" count={events.length}>
            {events.map((e) => (
              <EventRow key={`${e.o.task.id}-${e.o.day}`} e={e} day={day} />
            ))}
          </Section>
        )}

        {todos.length > 0 && (
          <Section icon={<CircleCheck className="h-3.5 w-3.5" />} label="To-dos" count={todos.length}>
            {todos.map((o) => (
              <TodoRow key={o.task.id} o={o} />
            ))}
          </Section>
        )}

        {due.length > 0 && (
          <Section icon={<GraduationCap className="h-3.5 w-3.5" />} label="Due for school" count={due.length}>
            {due.map((x) => {
              const c = dueColor(x)
              return (
                <li key={x.id} className="flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition hover:bg-white/[0.04]">
                  <Tick done={x.done} label={x.title} ring={c.ring} fill={c.dot} onClick={() => tickSchool(x.id)} square />
                  <button onClick={() => openSchoolTask(x.id)} className="min-w-0 flex-1 text-left">
                    <p className={`truncate text-sm ${x.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>{x.title}</p>
                    <p className={`truncate text-[11.5px] ${c.text}`}>{x.subject || 'School'}</p>
                  </button>
                </li>
              )
            })}
          </Section>
        )}

        {spent.length > 0 && (
          <Section icon={<Receipt className="h-3.5 w-3.5" />} label="Spent" count={spent.length} right={<span className="tabular-nums text-zinc-300">{f(total)}</span>}>
            {spent.map((e) => (
              <ExpenseRow key={e.id} id={e.id} name={e.name} category={e.category} place={e.place} amount={e.amount} />
            ))}
          </Section>
        )}

        {empty && (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-zinc-600" />
            <p className="mt-2 text-sm font-medium text-zinc-300">{day < today ? 'Nothing was on this day' : 'Nothing planned yet'}</p>
            <p className="mt-1 text-xs text-zinc-500">{day < today ? 'No events, to-dos or spending were saved for it.' : 'A free day. Add something below if you like.'}</p>
          </div>
        )}
      </div>
    </div>
  )
}

function EventRow({ e, day }: { e: Timed; day: string }) {
  const kind = useTaskKindOf()(e.o.task.kind)
  const c = taskColor(kind)
  const t = e.o.task
  const when = e.from < 0 ? 'All day' : e.o.day !== day ? `Until ${fmtTime(e.to % DAY_MINUTES, true)} · from ${dayLabel(e.o.day)}` : fmtRange(e.from, t.duration)
  return (
    <li>
      <button
        onClick={() => store().openModal({ type: 'task', editId: t.id })}
        className="flex w-full min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-white/[0.04]"
      >
        <span className={`h-9 w-1 shrink-0 rounded-full ${c.dot}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-zinc-100">{t.title}</span>
          <span className="flex items-center gap-1.5 truncate text-[11.5px] tabular-nums text-zinc-500">
            {when}
            {t.repeat && <Repeat className="h-3 w-3 shrink-0" aria-label="Repeats" />}
          </span>
        </span>
        <span className={`hidden shrink-0 text-[11px] sm:inline ${c.text}`}>{kind.label}</span>
      </button>
    </li>
  )
}

function TodoRow({ o }: { o: Occurrence }) {
  const kind = useTaskKindOf()(o.task.kind)
  const c = taskColor(kind)
  const t = o.task
  function toggle() {
    const done = store().toggleTask(t.id, t.repeat ? o.day : undefined)
    if (done && !t.repeat) toast.undo(`Done · “${t.title}”`, () => store().toggleTask(t.id))
  }
  return (
    <li className="flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition hover:bg-white/[0.04]">
      <Tick done={o.done} label={t.title} ring={c.ring} fill={c.dot} onClick={toggle} />
      <button onClick={() => store().openModal({ type: 'task', editId: t.id })} className="min-w-0 flex-1 text-left">
        <p className={`truncate text-sm ${o.done ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>{t.title}</p>
        <p className="flex items-center gap-1.5 truncate text-[11.5px] text-zinc-500">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} />
          {t.start != null ? `By ${fmtTime(t.start, true)}` : kind.label}
          {t.repeat && <Repeat className="h-3 w-3 shrink-0" aria-label="Repeats" />}
        </p>
      </button>
    </li>
  )
}

function ExpenseRow({ id, name, category, place, amount, when, onClick }: { id: string; name: string; category: string; place: string; amount: number; when?: string; onClick?: () => void }) {
  const f = useFmt()
  const c = useCatOf()(category)
  const col = catColor(c)
  const Icon = catIcon(c)
  const placesHidden = useChartHidden(PLACES_ID)
  const sub = [when, name && category ? c.label : '', placesHidden ? '' : place].filter(Boolean).join(' · ')
  return (
    <li>
      <button
        onClick={onClick ?? (() => store().openModal({ type: 'expense', editId: id }))}
        className="flex w-full min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-white/[0.04]"
      >
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${col.soft} ${col.text}`}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-zinc-100">{name || (category ? c.label : 'Expense')}</span>
          {sub && <span className="block truncate text-[11.5px] text-zinc-500">{sub}</span>}
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-white">{f(amount)}</span>
      </button>
    </li>
  )
}

// ---- Finding words ----

type Match =
  | { type: 'task'; day: string; id: string; title: string; sub: string; dot: string }
  | { type: 'school'; day: string; id: string; title: string; sub: string; dot: string }
  | { type: 'expense'; day: string; id: string; name: string; category: string; place: string; amount: number }

const MAX_MATCHES = 40

function Matches({ q, onPick }: { q: string; onPick: (day: string) => void }) {
  const today = todayKey()
  const tasks = useStore((s) => s.tasks)
  const school = useStore((s) => s.school)
  const expenses = useStore((s) => s.expenses)
  const kindOf = useTaskKindOf()
  const catOf = useCatOf()

  const { soon, before, more } = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const hit = (...parts: string[]) => {
      const hay = parts.join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    }
    const all: Match[] = []
    for (const t of tasks) {
      if (!t.date) continue
      const k = kindOf(t.kind)
      if (!hit(t.title, t.notes, k.label)) continue
      const day = t.repeat ? (nextOpenDay(t, today) ?? t.date) : t.date
      all.push({
        type: 'task',
        day,
        id: t.id,
        title: t.title,
        sub: t.repeat ? repeatLabel(t.repeat) : `${isEvent(t) ? (t.start != null ? fmtTime(t.start, true) : 'All day') : 'To-do'} · ${k.label}`,
        dot: taskColor(k).dot,
      })
    }
    for (const x of schoolDues(school, '0000-01-01', '9999-12-31')) {
      if (hit(x.title, x.subject)) all.push({ type: 'school', day: x.due, id: x.id, title: x.title, sub: x.subject || 'School', dot: dueColor(x).dot })
    }
    for (const e of expenses) {
      if (hit(e.name, e.place, e.notes, e.category ? catOf(e.category).label : '')) {
        all.push({ type: 'expense', day: e.date, id: e.id, name: e.name, category: e.category, place: e.place, amount: e.amount })
      }
    }
    const soon = all.filter((m) => m.day >= today).sort((a, b) => a.day.localeCompare(b.day))
    const before = all.filter((m) => m.day < today).sort((a, b) => b.day.localeCompare(a.day))
    const keep = Math.min(soon.length, MAX_MATCHES)
    return { soon: soon.slice(0, keep), before: before.slice(0, MAX_MATCHES - keep), more: Math.max(0, all.length - MAX_MATCHES) }
  }, [q, tasks, school, expenses, kindOf, catOf, today])

  if (!soon.length && !before.length) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center">
        <SearchX className="mx-auto h-6 w-6 text-zinc-600" />
        <p className="mt-2 text-sm font-medium text-zinc-300">Nothing found for “{q}”</p>
        <p className="mt-1 text-xs text-zinc-500">Type a date like “tomorrow”, “next fri”, “dec 25” or “3/14”, or a word from an event, to-do or expense.</p>
      </div>
    )
  }

  return (
    <div className="animate-fade space-y-4">
      {soon.length > 0 && (
        <Section label="Coming up" count={soon.length}>
          {soon.map((m) => (
            <MatchRow key={`${m.type}-${m.id}`} m={m} onPick={onPick} />
          ))}
        </Section>
      )}
      {before.length > 0 && (
        <Section label="Before today" count={before.length}>
          {before.map((m) => (
            <MatchRow key={`${m.type}-${m.id}`} m={m} onPick={onPick} />
          ))}
        </Section>
      )}
      {more > 0 && <p className="text-center text-xs text-zinc-500">And {more} more. Type a little more to narrow it down.</p>}
    </div>
  )
}

/** A match: tap it to see its whole day. */
function MatchRow({ m, onPick }: { m: Match; onPick: (day: string) => void }) {
  const when = dayLabel(m.day)
  if (m.type === 'expense') {
    return <ExpenseRow id={m.id} name={m.name} category={m.category} place={m.place} amount={m.amount} when={when} onClick={() => onPick(m.day)} />
  }
  return (
    <li>
      <button onClick={() => onPick(m.day)} className="flex w-full min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-white/[0.04]">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.04]">
          {m.type === 'school' ? <GraduationCap className="h-4 w-4 text-zinc-300" /> : <span className={`h-2.5 w-2.5 rounded-full ${m.dot}`} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-zinc-100">{m.title}</span>
          <span className="block truncate text-[11.5px] text-zinc-500">{m.sub}</span>
        </span>
        <span className="shrink-0 text-xs font-medium tabular-nums text-zinc-400">{when}</span>
      </button>
    </li>
  )
}

// ---- Bits ----

function Section({ icon, label, count, right, children }: { icon?: ReactNode; label: string; count: number; right?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <p className="mb-1 flex items-center gap-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
        {icon}
        {label}
        <span className="font-normal normal-case tracking-normal text-zinc-600">· {count}</span>
        {right && <span className="ml-auto text-xs normal-case tracking-normal">{right}</span>}
      </p>
      <ul>{children}</ul>
    </section>
  )
}

function Tick({ done, label, ring, fill, onClick, square }: { done: boolean; label: string; ring: string; fill: string; onClick: () => void; square?: boolean }) {
  return (
    <button
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark “${label}” not done` : `Mark “${label}” done`}
      onClick={onClick}
      className={`grid h-[18px] w-[18px] shrink-0 place-items-center border-2 transition active:scale-90 ${square ? 'rounded-[5px]' : 'rounded-full'} ${ring} ${
        done ? `${fill} border-transparent` : 'hover:bg-white/10'
      }`}
    >
      {done && <Check className="h-3 w-3 text-black/75" strokeWidth={3.5} />}
    </button>
  )
}

function Step({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 text-zinc-400 transition hover:bg-white/5 hover:text-white active:scale-95"
    >
      {children}
    </button>
  )
}

/** Add to the day being looked at, or open it on the calendar. */
function Actions({ day, onKeyDown }: { day: string; onKeyDown: typeof keepKeys }) {
  const add = 'inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 px-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white active:scale-95'
  return (
    <div onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-1.5">
      <button onClick={() => store().openModal({ type: 'task', entry: 'event', date: day })} className={add}>
        <Plus className="h-3.5 w-3.5" /> Event
      </button>
      <button onClick={() => store().openModal({ type: 'task', entry: 'todo', date: day })} className={add}>
        <Plus className="h-3.5 w-3.5" /> To-do
      </button>
      <button onClick={() => store().openModal({ type: 'expense', date: day })} className={add}>
        <Plus className="h-3.5 w-3.5" /> Spent
      </button>
      <button
        onClick={() => {
          closeLookup()
          goToDay(day)
        }}
        className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-3 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 active:scale-95"
      >
        <CalendarDays className="h-3.5 w-3.5" /> Open in calendar
      </button>
    </div>
  )
}
