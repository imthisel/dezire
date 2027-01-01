import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  List,
  ListChecks,
  StickyNote,
  Trash2,
  BedDouble,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  ChevronDown,
  Clock,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Heart,
  Loader2,
  Moon,
  MoreHorizontal,
  NotebookPen,
  PenLine,
  Plus,
  Repeat,
  Sparkles,
  Sun,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react'
import { moveIn, useDragId, useSortable } from '../../sortable'
import { DropLine, Grip } from '../DropLine'
import { flushSync } from 'react-dom'
import { create } from '../../lib/createStore'
import { card } from '../Dashboard'
import { toast } from '../../toast'
import { OPEN_EVENT, goTo } from '../../nav'
import { enterKind } from '../Modes'
import { useIsPhone } from '../../lib/useMedia'
import { useCloud } from '../../cloud'
import { useStore } from '../../store'
import { MONTHS, MONTHS_SHORT } from '../../lib/time'
import { WEEKDAYS, addDays, daysInMonth, fromKey, longDate, dayLabel, startOfWeek, todayKey, weekOrder } from '../../lib/expenses'
import { DEFAULT_TITLES, GOOD_SLEEP, dayIsBlank, emptyDay, JOURNAL_LAST_YEAR, sleepWeek, habitProgress, hoursLabel, isActive, levelOf, clearTicked, streaks, napMinutes, newId, nightMinutes, totalSleep, SECTIONS_MAX, type Check as CheckItem, type Day, type Section, type SectionKind, type Sleep, type Template, type Titles } from '../../lib/journal'
import { downloadJournal, editDay, editTemplate, copyFromBefore, restoreJournal, templateFor, useJournal, watchDay, watchYear, type CopyPart } from '../../journalCloud'
import { RichText, focusEnd, titleHtml, cleanHtml } from './RichText'
import { FormatBubble } from './FormatBubble'
import { Checklist } from './Checklist'
import { Modal } from '../Modal'
import { isBool, oneOf, useView } from '../../views'

/** Sent on `window` to open the journal on today (the side menu's "Today"). */
export const JOURNAL_TODAY_EVENT = 'dz-journal-today'

const pad = (n: number) => String(n).padStart(2, '0')
const firstYear = (yearStart: number) => Math.min(yearStart, new Date().getFullYear())

export function Journal() {
  const user = useCloud((s) => s.user)
  const uid = useJournal((s) => s.uid)
  const blocked = useJournal((s) => s.blocked)
  const yearStart = useStore((s) => s.prefs.yearStart)
  const [today, setToday] = useState(todayKey)
  const [day, setDay] = useState(today)
  const minKey = `${firstYear(yearStart)}-01-01`
  const maxKey = `${JOURNAL_LAST_YEAR}-12-31`
  const go = (k: string) => setDay(k < minKey ? minKey : k > maxKey ? maxKey : k)

  // A new day at midnight: the page moves on to it (unless you're in the middle of writing).
  const dayRef = useRef(day)
  dayRef.current = day
  const todayRef = useRef(today)
  useEffect(() => {
    const t = setInterval(() => {
      const now = todayKey()
      const old = todayRef.current
      if (old === now) return
      todayRef.current = now
      setToday(now)
      const el = document.activeElement as HTMLElement | null
      const typing = !!el?.closest('[data-journal]') && (el.isContentEditable || ['INPUT', 'TEXTAREA'].includes(el.tagName))
      if (dayRef.current === old && !typing) setDay(now)
    }, 20_000)
    const toToday = () => setDay(todayKey())
    window.addEventListener(JOURNAL_TODAY_EVENT, toToday)
    return () => {
      clearInterval(t)
      window.removeEventListener(JOURNAL_TODAY_EVENT, toToday)
    }
  }, [])

  // ← → move a day, T goes to today (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || useStore.getState().modal) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      if (e.key === 'ArrowLeft') go(addDays(dayRef.current, -1))
      else if (e.key === 'ArrowRight') go(addDays(dayRef.current, 1))
      else if (e.key === 't' || e.key === 'T') setDay(todayKey())
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minKey])

  useEffect(() => (uid ? watchDay(day) : undefined), [uid, day])

  // Phones: buttons for each section (see Layout), and the calendar folded away under the week.
  const phone = useIsPhone()
  const [tab, setTab] = useState<Tab>('write')
  const [calOpen, setCalOpen] = useState(false)
  // A link to a section (the side menu's) shows it before it's scrolled to.
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail.replace('journal-', '')
      flushSync(() => {
        if (id === 'calendar') setCalOpen(true)
        else if (TABS.some((t) => t.id === id)) setTab(id as Tab)
      })
    }
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [])

  if (!user)
    return (
      <section className={`${card} p-8 text-center`}>
        <NotebookPen className="mx-auto h-8 w-8 text-zinc-500" />
        <p className="mt-3 text-sm text-zinc-400">The journal is private, and only opens when you’re signed in to your own account.</p>
      </section>
    )

  return (
    <div data-journal className="w-full space-y-4 sm:space-y-6">
      <FormatBubble />
      {phone ? (
        <PhoneHead day={day} today={today} go={go} minKey={minKey} maxKey={maxKey} calOpen={calOpen} setCalOpen={setCalOpen} />
      ) : (
        <Head day={day} today={today} go={go} minKey={minKey} maxKey={maxKey} />
      )}
      {blocked && <SyncNotice today={today} />}
      <DayPages
        day={day}
        today={today}
        go={go}
        phone={phone}
        tab={tab}
        setTab={setTab}
        calendar={
          <CalendarCard
            day={day}
            today={today}
            onPick={(k) => {
              go(k)
              setCalOpen(false)
            }}
            first={firstYear(yearStart)}
            folded={phone && !calOpen}
          />
        }
      />
    </div>
  )
}

// ---- The notice while the journal is only saved on this device ----

/** Hidden: `never` (until shown again from the ⋯ menu), or the day it was hidden for. Kept on this device. */
const NOTICE_KEY = 'dz-journal-sync-notice'
const readNotice = () => {
  try {
    return localStorage.getItem(NOTICE_KEY)
  } catch {
    return null
  }
}
const useNotice = create<{ hidden: string | null }>(() => ({ hidden: readNotice() }))
function hideNotice(value: string) {
  try {
    localStorage.setItem(NOTICE_KEY, value)
  } catch {
    // Not remembered past this visit.
  }
  useNotice.setState({ hidden: value })
}
function showNotice() {
  try {
    localStorage.removeItem(NOTICE_KEY)
  } catch {
    // Nothing to do.
  }
  useNotice.setState({ hidden: null })
}

/**
 * "Saved on this device for now", with a way to put it away: for today (it comes back tomorrow if syncing is still
 * waiting) or for good. The "On this device" status by the date stays either way.
 */
function SyncNotice({ today }: { today: string }) {
  const hidden = useNotice((s) => s.hidden)
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
    }
  }, [menu])
  if (hidden === 'never' || hidden === today) return null

  const hide = (value: string, message: string) => {
    setMenu(false)
    hideNotice(value)
    toast.done(message, 'Undo', showNotice)
  }

  return (
    <div role="status" className="animate-fade flex items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.07] py-2 pl-4 pr-2 text-[13px] text-amber-100/90">
      <CloudOff className="h-4 w-4 shrink-0 text-amber-300" />
      <p className="min-w-0 flex-1 py-0.5">Your journal is saved on this device for now. It syncs to your account by itself as soon as it can, so keep writing.</p>
      <div ref={box} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-expanded={menu}
          aria-haspopup="menu"
          title="Hide this message"
          className="flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-amber-100/80 transition hover:bg-amber-400/10 hover:text-white"
        >
          <EyeOff className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Hide</span>
          <ChevronDown className={`h-3 w-3 transition-transform ${menu ? 'rotate-180' : ''}`} />
        </button>
        {menu && (
          <div role="menu" className="animate-fade absolute right-0 top-10 z-30 w-64 rounded-xl border border-white/10 bg-[#12141b] p-1.5 shadow-2xl shadow-black/60">
            <button
              type="button"
              role="menuitem"
              onClick={() => hide(today, 'Hidden for today.')}
              className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition hover:bg-white/[0.07]"
            >
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              <span>
                <span className="block text-sm text-zinc-100">Hide for today</span>
                <span className="block text-[11px] text-zinc-500">Comes back tomorrow if it’s still syncing</span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => hide('never', 'You won’t see this message again. Bring it back from the ⋯ menu.')}
              className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition hover:bg-white/[0.07]"
            >
              <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              <span>
                <span className="block text-sm text-zinc-100">Don’t show again</span>
                <span className="block text-[11px] text-zinc-500">The “On this device” status by the date still shows</span>
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ---- Top: the day, moving between days, and how saving is going ----

function Head({ day, today, go, minKey, maxKey }: { day: string; today: string; go: (k: string) => void; minKey: string; maxKey: string }) {
  const label = dayLabel(day, today)
  return (
    <section className={`${card} relative overflow-hidden p-4 sm:p-6`}>
      <div aria-hidden className="pointer-events-none absolute -top-24 left-1/3 h-48 w-[60%] rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-sky-600 shadow-lg shadow-cyan-500/20">
          <NotebookPen className="h-5 w-5 text-white" strokeWidth={2.4} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-cyan-300/80">{label === 'Today' || label === 'Yesterday' || label === 'Tomorrow' ? label : 'Journal'}</p>
          <h2 className="truncate text-xl font-bold tracking-tight text-white sm:text-2xl">{longDate(day)}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <SaveState />
          <Menu />
        </div>
      </div>
      <div className="relative mt-4 flex items-center gap-2">
        <NavBtn label="Previous day (←)" disabled={day <= minKey} onClick={() => go(addDays(day, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </NavBtn>
        <NavBtn label="Next day (→)" disabled={day >= maxKey} onClick={() => go(addDays(day, 1))}>
          <ChevronRight className="h-4 w-4" />
        </NavBtn>
        <button
          type="button"
          onClick={() => go(today)}
          disabled={day === today}
          title="Go to today (T)"
          className="h-9 rounded-xl border border-white/10 px-3 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.06] disabled:opacity-40"
        >
          Today
        </button>
        <label className="ml-auto flex items-center gap-2 text-[13px] text-zinc-500">
          <span className="hidden sm:inline">Go to</span>
          <input
            type="date"
            value={day}
            min={minKey}
            max={maxKey}
            onChange={(e) => e.target.value && go(e.target.value)}
            aria-label="Go to a date"
            className="h-9 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 text-sm text-zinc-100 outline-none [color-scheme:dark] focus:border-indigo-400/50"
          />
        </label>
      </div>
    </section>
  )
}

/** Phones: the day with arrows on either side, then its week to tap through. Tapping the date opens the whole calendar. */
function PhoneHead({ day, today, go, minKey, maxKey, calOpen, setCalOpen }: { day: string; today: string; go: (k: string) => void; minKey: string; maxKey: string; calOpen: boolean; setCalOpen: (open: boolean) => void }) {
  const months = useJournal((s) => s.months)
  const start = startOfWeek(day)
  const label = dayLabel(day, today)
  const near = label === 'Today' || label === 'Yesterday' || label === 'Tomorrow'
  const d = fromKey(day)
  const year = day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${day.slice(0, 4)}`
  const arrow = 'grid h-11 w-11 shrink-0 place-items-center rounded-xl text-zinc-300 transition active:bg-white/[0.08] disabled:opacity-30'
  return (
    // No overflow-hidden: the ⋯ menu opens past the bottom of it. Above what follows, for the same reason.
    <section className={`${card} relative z-30 p-3`}>
      <div className="flex min-h-8 items-center justify-between gap-2 pl-1">
        <SaveState />
        <div className="flex items-center gap-1">
          {day !== today && (
            <button type="button" onClick={() => go(today)} className="h-9 rounded-lg px-3 text-[13px] font-semibold text-cyan-200 transition active:bg-white/[0.08]">
              Back to today
            </button>
          )}
          <Menu />
        </div>
      </div>

      <div className="mt-1 flex items-center">
        <button type="button" aria-label="Previous day" disabled={day <= minKey} onClick={() => go(addDays(day, -1))} className={arrow}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => setCalOpen(!calOpen)} aria-expanded={calOpen} aria-controls="journal-calendar" className="min-w-0 flex-1 rounded-xl py-1 text-center transition active:bg-white/[0.05]">
          <h2 className="truncate text-xl font-bold tracking-tight text-white">{near ? label : WEEKDAYS_LONG[d.getDay()]}</h2>
          <span className="mt-0.5 flex items-center justify-center gap-1.5 text-[13px] text-zinc-400">
            <CalendarDays className="h-3.5 w-3.5" />
            {near && `${WEEKDAYS[d.getDay()]}, `}
            {MONTHS[d.getMonth()]} {d.getDate()}
            {year}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${calOpen ? 'rotate-180' : ''}`} />
          </span>
        </button>
        <button type="button" aria-label="Next day" disabled={day >= maxKey} onClick={() => go(addDays(day, 1))} className={arrow}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* The open calendar has these days already */}
      {!calOpen && (
        <div className="mt-2 grid grid-cols-7 gap-1">
          {Array.from({ length: 7 }, (_, i) => {
            const k = addDays(start, i)
            const on = k === day
            const done = isActive(months[k.slice(0, 7)]?.[k.slice(8)])
            return (
              <button
                key={k}
                type="button"
                onClick={() => go(k)}
                disabled={k < minKey || k > maxKey}
                aria-current={on ? 'date' : undefined}
                aria-label={`${longDate(k)}${done ? ', journaled' : ''}`}
                className={`flex flex-col items-center rounded-xl py-1.5 transition ${on ? 'bg-cyan-500/20 text-white ring-1 ring-cyan-300/50' : k > today ? 'text-zinc-500 active:bg-white/[0.06]' : 'text-zinc-300 active:bg-white/[0.06]'}`}
              >
                <span className={`text-[11px] font-medium ${on ? 'text-cyan-100' : 'text-zinc-500'}`}>{WEEKDAYS[fromKey(k).getDay()].slice(0, 2)}</span>
                <span className={`text-base font-semibold tabular-nums ${k === today && !on ? 'text-cyan-200' : ''}`}>{Number(k.slice(8))}</span>
                <span aria-hidden className={`mt-0.5 h-1.5 w-1.5 rounded-full ${done ? 'bg-cyan-300' : ''}`} />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

type Tab = 'write' | 'goals' | 'habits' | 'sleep' | 'extra'
/** The day's sections on phones (each is the card `journal-<id>`). */
const TABS: { id: Tab; label: string; icon: LucideIcon; on: string }[] = [
  { id: 'write', label: 'Write', icon: PenLine, on: 'text-indigo-300' },
  { id: 'goals', label: 'Goals', icon: Heart, on: 'text-rose-300' },
  { id: 'habits', label: 'Habits', icon: Repeat, on: 'text-emerald-300' },
  { id: 'sleep', label: 'Sleep', icon: BedDouble, on: 'text-sky-300' },
  { id: 'extra', label: 'Extras', icon: Sparkles, on: 'text-amber-300' },
]

/**
 * Phones, how the day's sections are laid out (they're the same sections either way, only shown differently):
 * 1 = all on one page, and the buttons scroll to each. 2 = one at a time. Remembered with the account (every device).
 */
type Layout = 1 | 2

function LayoutSwitch({ layout, setLayout }: { layout: Layout; setLayout: (l: Layout) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <p className="text-[13px] text-zinc-400">{layout === 1 ? 'Everything on one page' : 'One section at a time'}</p>
      <div role="group" aria-label="Journal layout" className="flex rounded-xl border border-white/10 bg-black/20 p-0.5">
        {([1, 2] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLayout(l)}
            aria-pressed={layout === l}
            aria-label={l === 1 ? 'Layout 1: everything on one page' : 'Layout 2: one section at a time'}
            className={`h-9 w-11 rounded-[10px] text-[13px] font-semibold tabular-nums transition ${layout === l ? 'bg-white/[0.1] text-white' : 'text-zinc-400 active:bg-white/[0.05]'}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Phones: buttons for the day's sections, which stay at the top while you scroll. */
function SectionTabs({ tab, setTab, layout }: { tab: Tab; setTab: (t: Tab) => void; layout: Layout }) {
  const bar = useRef<HTMLDivElement>(null)
  /** A button was just pressed: it stays lit while the page moves there, until you scroll yourself. */
  const held = useRef(false)

  // On one page, the button of the section being read is lit.
  useEffect(() => {
    if (layout !== 1) return
    const read = () => {
      const el = bar.current
      if (!el || held.current) return
      const line = el.getBoundingClientRect().bottom + 40
      let now = TABS[0].id
      for (const t of TABS) if ((document.getElementById(`journal-${t.id}`)?.getBoundingClientRect().top ?? Infinity) <= line) now = t.id
      // The end of the page: the last section, even if it's too short to reach the top.
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) now = TABS[TABS.length - 1].id
      setTab(now)
    }
    const release = () => {
      held.current = false
    }
    held.current = false
    read()
    window.addEventListener('scroll', read, { passive: true })
    window.addEventListener('touchmove', release, { passive: true })
    window.addEventListener('wheel', release, { passive: true })
    return () => {
      window.removeEventListener('scroll', read)
      window.removeEventListener('touchmove', release)
      window.removeEventListener('wheel', release)
    }
  }, [layout, setTab])

  const pick = (t: Tab) => {
    const el = bar.current!
    const section = document.getElementById(`journal-${t}`)
    if (layout === 1) {
      held.current = true
      setTab(t)
      // Right under these buttons, where they are once they're stuck to the top.
      const under = parseFloat(getComputedStyle(el).top) + el.offsetHeight + 12
      if (section) window.scrollBy({ top: section.getBoundingClientRect().top - under, behavior: 'smooth' })
      return
    }
    const stuckAt = el.getBoundingClientRect().top
    flushSync(() => setTab(t))
    // Picked from further down a long section: the new one starts at its top, right under the tabs.
    const gap = section ? section.getBoundingClientRect().top - (stuckAt + el.offsetHeight + 12) : 0
    if (gap < 0) window.scrollBy({ top: gap, behavior: 'instant' })
  }
  return (
    <div
      ref={bar}
      data-journal-tabs
      role={layout === 1 ? 'navigation' : 'tablist'}
      aria-label="Parts of the day"
      className="sticky top-[max(0.5rem,env(safe-area-inset-top))] z-20 grid grid-cols-5 rounded-2xl border border-white/10 bg-[#0e1016]/95 p-1 shadow-lg shadow-black/40 backdrop-blur-xl"
    >
      {TABS.map((t) => {
        const on = t.id === tab
        return (
          <button
            key={t.id}
            type="button"
            {...(layout === 1 ? { 'aria-current': on ? ('true' as const) : undefined } : { role: 'tab', 'aria-selected': on })}
            aria-controls={`journal-${t.id}`}
            onClick={() => pick(t.id)}
            className={`flex min-w-0 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[12px] font-medium transition ${on ? 'bg-white/[0.1] text-white' : 'text-zinc-400 active:bg-white/[0.05]'}`}
          >
            <t.icon className={`h-[18px] w-[18px] ${on ? t.on : ''}`} />
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

function NavBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-zinc-300 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30">
      {children}
    </button>
  )
}

function SaveState() {
  const status = useJournal((s) => s.status)
  const look: Record<typeof status, { icon: LucideIcon; text: string; cls: string; title: string }> = {
    saved: { icon: Check, text: 'Saved', cls: 'text-emerald-300/90', title: 'Everything is saved to your account' },
    saving: { icon: Loader2, text: 'Saving…', cls: 'text-zinc-400', title: 'Saving to your account' },
    offline: { icon: CloudOff, text: 'On this device', cls: 'text-amber-300', title: 'You’re offline. Your writing is kept on this device and saves to your account once you’re back online.' },
    local: { icon: CloudOff, text: 'On this device', cls: 'text-amber-300', title: 'Saved on this device. It syncs to your account by itself as soon as it can.' },
    error: { icon: AlertTriangle, text: 'Retrying…', cls: 'text-rose-300', title: 'Couldn’t reach the cloud. Your writing is kept on this device and saving keeps trying.' },
  }
  const l = look[status]
  return (
    <span title={l.title} className={`flex items-center gap-1.5 rounded-full border border-white/[0.07] px-2.5 py-1 text-[12px] font-medium ${l.cls}`}>
      <l.icon className={`h-3.5 w-3.5 ${status === 'saving' ? 'animate-spin' : ''}`} />
      {l.text}
    </span>
  )
}

function Menu() {
  const [open, setOpen] = useState(false)
  const noticeHidden = useNotice((s) => s.hidden !== null)
  const [copyShown, showCopy] = useCopyButton()
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest('[data-jr-menu]')) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div data-jr-menu className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="More" aria-label="Journal options" className="grid h-9 w-9 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.07] hover:text-white sm:h-8 sm:w-8">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div className="animate-fade absolute right-0 top-10 z-30 w-60 rounded-xl border border-white/10 bg-[#12141b] p-1.5 shadow-2xl shadow-black/60">
          <MenuItem
            icon={Download}
            onClick={() => {
              setOpen(false)
              void downloadJournal()
            }}
          >
            Download journal backup
          </MenuItem>
          <MenuItem icon={Upload} onClick={() => file.current?.click()}>
            Restore from a backup file
          </MenuItem>
          {noticeHidden && (
            <MenuItem
              icon={Eye}
              onClick={() => {
                setOpen(false)
                showNotice()
              }}
            >
              Show the sync notice again
            </MenuItem>
          )}
          <MenuItem
            icon={copyShown ? EyeOff : Eye}
            onClick={() => {
              setOpen(false)
              showCopy(!copyShown)
            }}
          >
            {copyShown ? 'Hide' : 'Show'} the copy buttons
          </MenuItem>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              setOpen(false)
              if (f && confirm('Restore this journal backup? The days in the file replace those same days here. Other days stay as they are.')) void restoreJournal(f)
            }}
          />
        </div>
      )}
    </div>
  )
}

function MenuItem({ icon: Icon, onClick, children }: { icon: LucideIcon; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-zinc-200 transition hover:bg-white/[0.07]">
      <Icon className="h-4 w-4 text-zinc-400" /> {children}
    </button>
  )
}

// ---- Calendar: a year, its months, and the days of the month ----

const DONE_BG = ['', 'bg-cyan-500/[0.12] border-cyan-400/25', 'bg-cyan-500/[0.18] border-cyan-400/35', 'bg-cyan-500/[0.26] border-cyan-300/45', 'bg-cyan-500/[0.34] border-cyan-300/55']
const HEAT = ['', 'bg-cyan-500/30', 'bg-cyan-500/50', 'bg-cyan-400/75', 'bg-cyan-300']

function CalendarCard({ day, today, onPick, first, folded }: { day: string; today: string; onPick: (k: string) => void; first: number; folded?: boolean }) {
  const [mode, switchMode] = useView<'month' | 'year'>('journal-cal', 'month', oneOf(['month', 'year']))
  const [view, setView] = useState({ y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)) - 1 })
  // Moving to another day (arrows, Today) brings its month into view.
  useEffect(() => setView({ y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)) - 1 }), [day])
  const uid = useJournal((s) => s.uid)
  const thisYear = Number(today.slice(0, 4))
  useEffect(() => (uid ? watchYear(view.y) : undefined), [uid, view.y])
  // The streak counts back from today, so this year is always loaded too (and last year, for a streak over New Year).
  useEffect(() => (uid && view.y !== thisYear ? watchYear(thisYear) : undefined), [uid, view.y, thisYear])
  const months = useJournal((s) => s.months)
  const years = useMemo(() => Array.from({ length: JOURNAL_LAST_YEAR - first + 1 }, (_, i) => first + i), [first])
  const streak = useMemo(() => streaks(months, today, []).current, [months, today])
  const doneToday = isActive(months[today.slice(0, 7)]?.[today.slice(8)])

  const shiftMonth = (d: number) => {
    const t = view.y * 12 + view.m + d
    const y = Math.floor(t / 12)
    if (y < first || y > JOURNAL_LAST_YEAR) return
    setView({ y, m: t % 12 })
  }

  return (
    <section id="journal-calendar" aria-label="Calendar" className={`${card} p-4 sm:p-5 ${folded ? 'hidden' : ''} ${mode === 'year' ? 'xl:col-span-2' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Calendar view" className="flex rounded-xl border border-white/10 bg-black/20 p-0.5">
          {(['month', 'year'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => switchMode(m)}
              className={`h-8 rounded-[10px] px-3 text-[13px] font-semibold transition ${mode === m ? 'bg-white/[0.1] text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-100'}`}
            >
              {m === 'month' ? 'Month' : 'Year'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {/* Phones: the year is picked from the list, which leaves room for the streak */}
          <span className="max-sm:hidden">
            <NavBtn label="Previous year" disabled={view.y <= first} onClick={() => setView((v) => ({ ...v, y: v.y - 1 }))}>
              <ChevronLeft className="h-4 w-4" />
            </NavBtn>
          </span>
          <select
            value={view.y}
            onChange={(e) => setView((v) => ({ ...v, y: Number(e.target.value) }))}
            aria-label="Year"
            className="h-9 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm font-semibold text-white outline-none focus:border-indigo-400/50"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <span className="max-sm:hidden">
            <NavBtn label="Next year" disabled={view.y >= JOURNAL_LAST_YEAR} onClick={() => setView((v) => ({ ...v, y: v.y + 1 }))}>
              <ChevronRight className="h-4 w-4" />
            </NavBtn>
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span
            title={doneToday ? 'You’ve done something in your journal today' : 'Nothing in your journal yet today'}
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold sm:flex ${doneToday ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' : 'border-white/10 text-zinc-400'}`}
          >
            {doneToday ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <span className="h-2 w-2 rounded-full border border-zinc-500" />}
            {doneToday ? 'Done today' : 'Not yet today'}
          </span>
          {streak > 0 && (
            <span title="Days in a row with something done in your journal" className="flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[12px] font-semibold text-amber-200">
              <Flame className="h-3.5 w-3.5" /> <span>{streak}<span className="max-sm:sr-only">-day streak</span></span>
            </span>
          )}
        </div>
      </div>

      {mode === 'month' ? (
        <MonthView y={view.y} m={view.m} day={day} today={today} onPick={onPick} setMonth={(m) => setView((v) => ({ ...v, m }))} shiftMonth={shiftMonth} />
      ) : (
        <YearView
          y={view.y}
          day={day}
          today={today}
          onPick={(k) => {
            onPick(k)
            switchMode('month')
          }}
          openMonth={(m) => {
            setView((v) => ({ ...v, m }))
            switchMode('month')
          }}
        />
      )}
    </section>
  )
}

function MonthView({ y, m, day, today, onPick, setMonth, shiftMonth }: { y: number; m: number; day: string; today: string; onPick: (k: string) => void; setMonth: (m: number) => void; shiftMonth: (d: number) => void }) {
  const ym = `${y}-${pad(m + 1)}`
  const sums = useJournal((s) => s.months[ym])
  // A "1"/"0" per month (a string, so it only redraws on a real change).
  const doneMonths = useJournal((s) => MONTHS_SHORT.map((_, i) => (Object.values(s.months[`${y}-${pad(i + 1)}`] ?? {}).some(isActive) ? '1' : '0')).join(''))
  const order = weekOrder()
  const n = daysInMonth(y, m)
  const lead = (fromKey(`${ym}-01`).getDay() - order[0] + 7) % 7
  const done = sums ? Object.values(sums).filter(isActive).length : 0
  const sofar = ym < today.slice(0, 7) ? n : ym === today.slice(0, 7) ? Number(today.slice(8)) : 0

  return (
    <>
      {/* Months (phones have the arrows below, and Year) */}
      <div role="tablist" aria-label="Month" className="mt-3 hidden grid-cols-12 gap-1 sm:grid">
        {MONTHS_SHORT.map((name, i) => {
          const on = i === m
          const now = `${y}-${pad(i + 1)}` === today.slice(0, 7)
          return (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setMonth(i)}
              className={`relative h-9 rounded-lg text-[13px] font-medium transition ${on ? 'bg-white/[0.1] text-white' : now ? 'text-cyan-200 hover:bg-white/[0.05]' : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'}`}
            >
              {name}
              {doneMonths[i] === '1' && <span aria-label="Something done this month" className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-cyan-300" />}
            </button>
          )
        })}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <NavBtn label="Previous month" onClick={() => shiftMonth(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </NavBtn>
        <div className="text-center">
          <h3 className="text-base font-semibold text-white">
            {MONTHS[m]} {y}
          </h3>
          <p className="text-[12px] text-zinc-500">{sofar > 0 ? `${done} of ${sofar} ${sofar === 1 ? 'day' : 'days'} journaled` : done > 0 ? `${done} ${done === 1 ? 'day' : 'days'} journaled` : 'Nothing yet'}</p>
        </div>
        <NavBtn label="Next month" onClick={() => shiftMonth(1)}>
          <ChevronRight className="h-4 w-4" />
        </NavBtn>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5">
        {order.map((d) => (
          <p key={d} className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            {WEEKDAYS[d]}
          </p>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`x${i}`} />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const dd = pad(i + 1)
          const k = `${ym}-${dd}`
          const s = sums?.[dd]
          const on = k === day
          const isToday = k === today
          const lvl = levelOf(s)
          const future = k > today
          const allHabits = s && s.ht > 0 && s.hd >= s.ht
          return (
            <button
              key={k}
              type="button"
              onClick={() => onPick(k)}
              aria-current={on ? 'date' : undefined}
              aria-label={`${longDate(k)}${lvl ? ', journaled' : future ? '' : ', nothing done'}${s && s.s >= 0 ? `, slept ${hoursLabel(s.s)}` : ''}`}
              title={lvl ? `Journaled${s && s.s >= 0 ? ` · slept ${hoursLabel(s.s)}` : ''}${s && s.ht ? ` · habits ${s.hd}/${s.ht}` : ''}` : future ? undefined : 'Nothing done this day'}
              className={`group relative flex aspect-square flex-col items-center justify-center rounded-xl border text-center transition sm:aspect-[5/4] ${
                on
                  ? 'border-cyan-300/70 bg-gradient-to-br from-cyan-500/40 to-sky-600/30 text-white shadow-lg shadow-cyan-500/15'
                  : lvl
                    ? `${DONE_BG[lvl]} text-white hover:brightness-125`
                    : future
                      ? 'border-white/[0.04] text-zinc-600 hover:border-white/15 hover:text-zinc-300'
                      : 'border-white/[0.06] bg-white/[0.015] text-zinc-400 hover:border-white/15 hover:bg-white/[0.04]'
              } ${isToday && !on ? 'ring-2 ring-cyan-300/60 ring-offset-0' : ''}`}
            >
              {/* No room for it on phones: there the colour says it */}
              {lvl > 0 && (
                <span aria-hidden className="absolute right-1.5 top-1.5 hidden h-4 w-4 place-items-center rounded-full bg-cyan-400 text-[#06222a] sm:grid">
                  <Check className="h-2.5 w-2.5" strokeWidth={4} />
                </span>
              )}
              <span className={`text-sm font-semibold tabular-nums sm:text-base ${isToday && !on ? 'text-cyan-200' : ''}`}>{i + 1}</span>
              <span className="mt-0.5 flex h-3 items-center gap-1">
                {s?.w ? <PenLine aria-hidden className="h-2.5 w-2.5 text-cyan-200" /> : null}
                {allHabits ? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : null}
                {s && s.s >= 0 && <span className="hidden text-[10px] tabular-nums text-zinc-300 sm:inline">{(s.s / 60).toFixed(s.s % 60 ? 1 : 0)}h</span>}
              </span>
            </button>
          )
        })}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span className={`h-3.5 w-3.5 rounded border sm:hidden ${DONE_BG[4]}`} />
          <span className="hidden h-3.5 w-3.5 place-items-center rounded-full bg-cyan-400 text-[#06222a] sm:grid">
            <Check className="h-2.5 w-2.5" strokeWidth={4} />
          </span>
          Something done
        </span>
        <span className="flex items-center gap-1.5">
          <PenLine className="h-3 w-3 text-cyan-200" /> Written
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> All habits done
        </span>
        <span className="hidden sm:inline">7.5h = hours slept</span>
        <span className="ml-auto hidden sm:inline">← → to move a day · T for today</span>
      </p>
    </>
  )
}

/** The whole year at a glance: every day coloured by how much was done, with the year's numbers on top. */
function YearView({ y, day, today, onPick, openMonth }: { y: number; day: string; today: string; onPick: (k: string) => void; openMonth: (m: number) => void }) {
  const months = useJournal((s) => s.months)
  const order = weekOrder()
  const stats = useMemo(() => {
    const days: string[] = []
    for (let m = 0; m < 12; m++) for (let d = 1; d <= daysInMonth(y, m); d++) days.push(`${y}-${pad(m + 1)}-${pad(d)}`)
    const sofar = days.filter((k) => k <= today)
    const get = (k: string) => months[k.slice(0, 7)]?.[k.slice(8)]
    const done = sofar.filter((k) => isActive(get(k))).length
    const slept = days.map(get).filter((s): s is NonNullable<typeof s> => !!s && s.s >= 0)
    const written = days.filter((k) => get(k)?.w).length
    const { current, best } = streaks(months, today, sofar)
    return { done, sofar: sofar.length, avgSleep: slept.length ? Math.round(slept.reduce((n, s) => n + s.s, 0) / slept.length) : null, written, current, best }
  }, [months, y, today])
  const pct = stats.sofar ? Math.round((stats.done / stats.sofar) * 100) : 0

  return (
    <div className="mt-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Stat label="Days journaled" value={stats.sofar ? `${stats.done}` : '—'} sub={stats.sofar ? `of ${stats.sofar} so far · ${pct}%` : 'This year hasn’t started'} bar={stats.sofar ? stats.done / stats.sofar : 0} />
        <Stat label="Current streak" value={`${stats.current}`} sub={stats.current === 1 ? 'day in a row' : 'days in a row'} icon={Flame} />
        <Stat label="Longest streak" value={`${stats.best}`} sub={`days, in ${y}`} />
        <Stat label="Average sleep" value={stats.avgSleep === null ? '—' : hoursLabel(stats.avgSleep)} sub={`${stats.written} ${stats.written === 1 ? 'day' : 'days'} written`} />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {MONTHS.map((name, m) => {
          const ym = `${y}-${pad(m + 1)}`
          const sums = months[ym]
          const n = daysInMonth(y, m)
          const lead = (fromKey(`${ym}-01`).getDay() - order[0] + 7) % 7
          const count = sums ? Object.values(sums).filter(isActive).length : 0
          return (
            <div key={ym} className="min-w-0">
              <button type="button" onClick={() => openMonth(m)} title={`Open ${name}`} className="mb-1.5 flex w-full items-baseline justify-between gap-2 rounded-md text-left transition hover:text-white">
                <span className={`text-[13px] font-semibold ${ym === today.slice(0, 7) ? 'text-cyan-200' : 'text-zinc-200'}`}>{name}</span>
                <span className="text-[11px] tabular-nums text-zinc-500">{count > 0 ? `${count} ✓` : ''}</span>
              </button>
              <div className="grid grid-cols-7 gap-[3px]">
                {order.map((d) => (
                  <span key={d} aria-hidden className="text-center text-[9px] font-semibold text-zinc-600">
                    {WEEKDAYS[d][0]}
                  </span>
                ))}
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`x${i}`} />
                ))}
                {Array.from({ length: n }, (_, i) => {
                  const k = `${ym}-${pad(i + 1)}`
                  const s = sums?.[pad(i + 1)]
                  const lvl = levelOf(s)
                  const future = k > today
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => onPick(k)}
                      title={`${longDate(k)}${lvl ? ' · journaled' : future ? '' : ' · nothing done'}${s && s.s >= 0 ? ` · slept ${hoursLabel(s.s)}` : ''}`}
                      aria-label={`${longDate(k)}${lvl ? ', journaled' : future ? '' : ', nothing done'}`}
                      className={`aspect-square rounded-[4px] transition hover:scale-125 hover:ring-1 hover:ring-white/40 ${
                        lvl ? HEAT[lvl] : future ? 'border border-white/[0.05]' : 'bg-white/[0.06]'
                      } ${k === today ? 'ring-2 ring-white/80' : k === day ? 'ring-2 ring-cyan-300' : ''}`}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] bg-white/[0.06]" /> Nothing done
        </span>
        <span className="flex items-center gap-1">
          Less
          {HEAT.slice(1).map((c) => (
            <span key={c} className={`h-3 w-3 rounded-[3px] ${c}`} />
          ))}
          More
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] border border-white/[0.08]" /> Still to come
        </span>
        <span className="ml-auto hidden sm:inline">Tap a day to open it</span>
      </div>
    </div>
  )
}

function Stat({ label, value, sub, bar, icon: Icon }: { label: string; value: string; sub: string; bar?: number; icon?: LucideIcon }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{label}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-xl font-bold tabular-nums text-white">
        {Icon && <Icon className="h-4 w-4 text-amber-300" />}
        {value}
      </p>
      <p className="text-[11px] text-zinc-500">{sub}</p>
      {bar !== undefined && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-400" style={{ width: `${Math.round(bar * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

// ---- The day's pages ----

const shortDay = (k: string) => `${MONTHS_SHORT[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8))}`

const monthNo = (k: string) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7))

/** The goal lists beside Grateful for. `from` says where something not done yet came from, as seen on `day`; `old`: it's more than one day, week or month behind. `did`: the mark on what was done in the one before, and how long it still shows. */
const GOALS: { id: 'todo' | 'weekly' | 'monthly'; label: string; add: string; cls: string; from: (late: string, day: string) => string; old: (late: string, day: string) => boolean; did: { text: string; title: string } }[] = [
  {
    id: 'todo',
    label: 'Things to do for today',
    add: 'Add something to do',
    cls: 'lg:border-l lg:pl-8 xl:pl-5',
    from: (late, day) => (addDays(late, 1) === day ? 'from yesterday' : `from ${shortDay(late)}`),
    old: (late, day) => addDays(late, 1) < day,
    did: { text: 'Done yesterday', title: 'Shows for this day only' },
  },
  {
    id: 'weekly',
    label: 'Weekly goals',
    add: 'Add a weekly goal',
    cls: 'xl:border-l xl:pl-5',
    from: (late, day) => (addDays(startOfWeek(late), 7) === startOfWeek(day) ? 'from last week' : `from the week of ${shortDay(startOfWeek(late))}`),
    old: (late, day) => addDays(startOfWeek(late), 7) < startOfWeek(day),
    did: { text: 'Done last week', title: 'Shows until this week ends' },
  },
  {
    id: 'monthly',
    label: 'Monthly goals',
    add: 'Add a monthly goal',
    cls: 'lg:border-l lg:pl-8 xl:pl-5',
    from: (late, day) => `from ${MONTHS[Number(late.slice(5, 7)) - 1]}${late.slice(0, 4) === day.slice(0, 4) ? '' : ` ${late.slice(0, 4)}`}`,
    old: (late, day) => monthNo(late) + 1 < monthNo(day),
    did: { text: 'Done last month', title: 'Shows until this month ends' },
  },
]

const GOAL_PARTS = ['todo', 'weekly', 'monthly'] as const
const EXTRA_PARTS = ['extra'] as const

function DayPages({ day, today, calendar, go, phone, tab, setTab }: { day: string; today: string; calendar: ReactNode; go: (k: string) => void; phone: boolean; tab: Tab; setTab: (t: Tab) => void }) {
  const entry = useJournal((s) => s.days[day])
  const tpl = useJournal((s) => templateFor(day, s))
  const [layout, setLayout] = useView<Layout>('journal-layout', 1, oneOf([1, 2]))
  if (!entry)
    return (
      <div className="grid gap-4 sm:gap-6 xl:grid-cols-2">
        {calendar}
        <div className={`${card} flex items-center justify-center gap-2 p-10 text-sm text-zinc-500`}>
          <Loader2 className="h-4 w-4 animate-spin" /> Opening {day === today ? 'today' : longDate(day)}…
        </div>
      </div>
    )
  const d = entry.day
  const past = day < today
  const edit = (patch: Partial<Day>) => editDay(day, patch)
  const setTpl = (next: Template) => editTemplate(day, next)
  const title = (k: keyof Titles) => ({ value: tpl.titles[k], onChange: (v: string) => setTpl({ ...tpl, titles: { ...tpl.titles, [k]: v } }), fallback: DEFAULT_TITLES[k] })

  // Phones: every section stays in place in both layouts (nothing being written is lost). In layout 2 only the picked one shows.
  const onePage = layout === 1
  const off = (t: Tab) => phone && !onePage && t !== tab
  const sleepCard = <SleepCard day={day} today={today} go={go} sleep={d.sleep} onChange={(sleep) => edit({ sleep })} title={title('sleep')} off={off('sleep')} />

  return (
    <>
      {past && !phone && (
        <p className="flex items-start gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-2.5 text-[13px] text-zinc-400">
          <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          A past day. Changes to its headings or habits stay with this day only: today and later days follow the newest format.
        </p>
      )}

      {phone ? (
        <>
          {calendar}
          <LayoutSwitch layout={layout} setLayout={setLayout} />
          <SectionTabs tab={tab} setTab={setTab} layout={layout} />
        </>
      ) : (
        // The calendar and sleep side by side, always the same height
        <div className="grid items-stretch gap-4 sm:gap-6 xl:grid-cols-2">
          {calendar}
          {sleepCard}
        </div>
      )}

      <Card id="journal-write" off={off('write')} icon={PenLine} tint="from-indigo-400 to-violet-500">
        <Title {...title('journal')} size="lg" />
        <Title {...title('journalSub')} size="sub" />
        <div className="mt-4" data-write>
          <RichText
            key={`${day}-j`}
            label="Journal"
            day={day}
            value={d.journal}
            stamp={d.typedAt}
            onChange={(journal, typedAt) => edit({ journal, ...(typedAt ? { typedAt } : {}) })}
            placeholder="Start writing… the time goes in for you. Type / for headings, lists and tables."
            minHeight={phone ? (onePage ? '30svh' : '45svh') : 260}
          />
        </div>
      </Card>

      <Card id="journal-goals" off={off('goals')} icon={Heart} tint="from-rose-400 to-pink-500">
        <div className="flex items-center justify-between gap-3">
          <Title {...title('goals')} size="lg" />
          <button
            type="button"
            onClick={() => enterKind('wants') && goTo('goals')}
            title="Open your yearly goals"
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
          >
            <Flag className="h-3.5 w-3.5" /> Yearly goals <ChevronRight className="h-3 w-3" />
          </button>
        </div>
        <div className="mt-4 grid gap-5 sm:gap-6 lg:grid-cols-2 lg:gap-8 xl:grid-cols-4 xl:gap-5">
          <div data-write>
            <Title {...title('grateful')} size="h3" />
            <div className="mt-2">
              <RichText key={`${day}-g`} label="Grateful for" numbered slots={3} value={d.grateful} onChange={(grateful) => edit({ grateful })} placeholder="Something you’re grateful for today…" minHeight={phone ? 72 : 120} />
            </div>
          </div>
          {GOALS.map((g) => (
            <div key={g.id} className={`border-white/[0.06] max-sm:border-t max-sm:pt-5 ${g.cls}`}>
              <Title {...title(g.id)} size="h3" />
              <Progress items={d[g.id]} />
              <div className="mt-1">
                <Checklist addFirst label={g.label} items={d[g.id]} onChange={(next) => edit({ [g.id]: next })} placeholder={g.add} lateNote={day <= today ? (late) => ({ text: g.from(late, day), old: g.old(late, day) }) : undefined} didNote={g.did} />
              </div>
            </div>
          ))}
        </div>
        <CopyBefore key={day} day={day} parts={GOAL_PARTS} what="to-dos and goals" />
      </Card>

      <HabitsCard off={off('habits')} day={day} d={d} tpl={tpl} setTpl={setTpl} title={title('habits')} />

      {/* Phones: in the order of the buttons */}
      {phone && sleepCard}

      <Card id="journal-extra" off={off('extra')} icon={Sparkles} tint="from-amber-400 to-orange-500">
        <Title {...title('extra')} size="lg" />
        <Title {...title('extraSub')} size="sub" />
        <div className="mt-4" data-write>
          <RichText key={`${day}-x`} label="Extras" value={d.extra} onChange={(extra) => edit({ extra })} placeholder="Anything you like: notes, lists… right-click (or type /) to add a table." minHeight={200} />
        </div>
        <CopyBefore key={day} day={day} parts={EXTRA_PARTS} what="Extras" />
      </Card>

      <OwnSections day={day} d={d} tpl={tpl} setTpl={setTpl} edit={edit} phone={phone} off={off('extra')} />

      {phone && past && <p className="px-2 text-center text-[12px] text-zinc-500">Changing a past day’s headings or habits only changes that day.</p>}
      {phone && !past && onePage && <p className="px-2 text-center text-[12px] text-zinc-500">Extras and goals that aren’t done carry over to the next day.</p>}
      {phone && !past && !onePage && (tab === 'goals' || tab === 'extra') && (
        <p className="px-2 text-center text-[12px] text-zinc-500">{tab === 'goals' ? 'What isn’t done carries over. What’s done shows once more the next day, week or month, then clears.' : 'Extras carry over to the next day.'}</p>
      )}

      <p className="pb-2 text-center text-[12px] text-zinc-600 max-sm:hidden">
        Each new day starts with sleep, the journal, grateful for and habit ticks cleared. Extras carry over, and so do goals until they’re done.
        <br />
        Things done yesterday, last week or last month show once more, marked as done, then clear.
        <br className="max-sm:hidden" />{' '}
        Changes to headings and daily habits apply from today on; earlier days keep the ones they had.
      </p>

      <ClearDay day={day} d={d} today={today} />
    </>
  )
}

const useCopyButton = () => useView<boolean>('journal-copy', true, isBool)

/**
 * A quiet way to put back what didn't carry over: copies what's missing from the latest day before this one that has it.
 * It can be hidden (on every device), and shown again from the ⋯ menu.
 */
function CopyBefore({ day, parts, what }: { day: string; parts: readonly CopyPart[]; what: string }) {
  const [shown, setShown] = useCopyButton()
  const [busy, setBusy] = useState(false)
  if (!shown) return null
  const quiet = 'inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] text-zinc-600 transition hover:bg-white/[0.05] hover:text-zinc-300 focus-visible:text-zinc-300 disabled:opacity-50'

  async function copy() {
    setBusy(true)
    try {
      const done = await copyFromBefore(day, parts)
      if (done) toast.action(`Copied your ${what} from ${longDate(done.from)}.`, 'Undo', done.undo)
      else toast.notice(`Nothing to copy: no ${what} from before are missing here.`)
    } catch (e) {
      console.error(e)
      toast.error('That couldn’t be copied just now. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 flex items-center justify-end">
      <button type="button" onClick={copy} disabled={busy} title={`Adds any ${what} missing here from the latest day before this one. Nothing here is replaced.`} className={quiet}>
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Repeat className="h-3 w-3" />} Copy {what} from the day before
      </button>
      <button
        type="button"
        onClick={() => {
          setShown(false)
          toast.action('Copy buttons hidden. Bring them back from the ⋯ menu.', 'Undo', () => setShown(true))
        }}
        title="Hide this button"
        aria-label="Hide the copy buttons"
        className={quiet}
      >
        <EyeOff className="h-3 w-3" />
      </button>
    </div>
  )
}

/** Everything clearing a day empties: what's written or ticked on it, except Extras (they stay with you from day to day) and its format. */
const PROGRESS = ['sleep', 'journal', 'typedAt', 'grateful', 'todo', 'weekly', 'monthly', 'habitsDone', 'custom'] as const satisfies readonly (keyof Day)[]

/**
 * Clearing a day, at the very bottom of it: a quiet link, then a dialog that says exactly what goes, with the button
 * that does it on the far side. Extras stay, and so do to-dos and goals that aren't done, so they still carry over. An Undo follows for a few seconds. It can be used as often as you like.
 */
function ClearDay({ day, d, today }: { day: string; d: Day; today: string }) {
  const [asking, setAsking] = useState(false)
  const name = day === today ? 'today' : longDate(day)
  const blank = dayIsBlank(d)
  const marked = useJournal((s) => isActive(s.months[day.slice(0, 7)]?.[day.slice(8)]))

  // A day with nothing in it that the calendar still shows as worked on (cleared before cleared days stopped counting):
  // saved again, so its summary is worked out afresh, here and in the cloud.
  useEffect(() => {
    if (blank && marked) editDay(day, { extra: d.extra })
  }, [blank, marked, day, d.extra])

  function clear() {
    const before = Object.fromEntries(PROGRESS.map((k) => [k, d[k]])) as Partial<Day>
    const e = emptyDay()
    const patch = Object.fromEntries(PROGRESS.map((k) => [k, e[k]])) as Partial<Day>
    let same = true
    for (const { id } of GOALS) {
      patch[id] = clearTicked(d[id])
      // Nothing taken out of the list: left alone, so what was only carried over doesn't count as worked on.
      if (JSON.stringify(patch[id]) === JSON.stringify(d[id])) delete patch[id]
      else same = false
    }
    editDay(day, patch)
    setAsking(false)
    if (same && dayIsBlank({ ...d, todo: [], weekly: [], monthly: [], extra: '' })) toast.info(`${name === 'today' ? 'Today' : name} is already clear.`)
    else toast.action(`Cleared ${name}.`, 'Undo', () => editDay(day, before))
  }

  return (
    <div className="flex justify-center pb-4">
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-600 transition hover:bg-red-500/10 hover:text-red-300 focus-visible:bg-red-500/10 focus-visible:text-red-300 focus-visible:outline-none"
      >
        <Eraser className="h-3.5 w-3.5" /> Clear this day
      </button>
      {asking && (
        <Modal
          title="Clear this day?"
          subtitle={day === today ? 'Today' : longDate(day)}
          onClose={() => setAsking(false)}
          width="max-w-md"
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                autoFocus
                onClick={() => setAsking(false)}
                className="h-11 rounded-xl border border-white/10 px-5 text-sm font-medium text-zinc-200 transition hover:bg-white/[0.06] sm:h-10"
              >
                Cancel
              </button>
              <button onClick={clear} className="h-11 rounded-xl bg-red-500 px-5 text-sm font-semibold text-white transition hover:bg-red-400 sm:h-10">
                Clear day
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm leading-relaxed text-zinc-300">
            <p>All progress recorded for this date will be removed:</p>
            <ul className="grid gap-1 pl-1 text-[13px] text-zinc-400">
              {['Sleep and naps', 'Journal entry', 'Grateful for', 'To-dos, weekly and monthly goals that are done', 'Daily habit check-ins', 'Your own sections'].map((x) => (
                <li key={x} className="flex gap-2">
                  <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-zinc-500" /> {x}
                </li>
              ))}
            </ul>
            <p className="text-[13px] text-zinc-300">Your Extras stay, and so do to-dos and goals that aren’t done. They carry over to the next day.</p>
            <p className="text-[13px] text-zinc-500">Your headings and list of habits stay as they are. Entries on other dates are not affected.</p>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ---- Your own sections ----

const KIND_LOOK: Record<SectionKind, { label: string; hint: string; icon: LucideIcon; tint: string; chip: string }> = {
  checklist: { label: 'Checklist', hint: 'Things to tick off', icon: ListChecks, tint: 'from-emerald-400 to-teal-500', chip: 'bg-emerald-400/15 text-emerald-300' },
  bullets: { label: 'Bullet points', hint: 'Quick points, one per line', icon: List, tint: 'from-sky-400 to-blue-500', chip: 'bg-sky-400/15 text-sky-300' },
  notes: { label: 'Notes', hint: 'Write freely', icon: StickyNote, tint: 'from-fuchsia-400 to-purple-500', chip: 'bg-fuchsia-400/15 text-fuchsia-300' },
}
const KINDS: SectionKind[] = ['checklist', 'bullets', 'notes']

/**
 * Sections you make yourself, under Extras: a name and what it holds (a checklist, bullet points or notes), nothing else
 * to set up. Each has a small menu to move it, keep what's in it from day to day, or remove it (with Undo).
 * Like the headings, they're part of the format: today and later days get them; earlier days keep what they had.
 */
function OwnSections({ day, d, tpl, setTpl, edit, phone, off }: { day: string; d: Day; tpl: Template; setTpl: (t: Template) => void; edit: (patch: Partial<Day>) => void; phone: boolean; off: boolean }) {
  const [fresh, setFresh] = useState<string | null>(null)
  const sections = tpl.sections
  const setSections = (next: Section[]) => setTpl({ ...tpl, sections: next })
  const setContent = (id: string, v: CheckItem[] | string) => edit({ custom: { ...d.custom, [id]: v } })

  function add(kind: SectionKind, name: string) {
    const sec: Section = { id: newId(), title: name.trim() || KIND_LOOK[kind].label, kind }
    setSections([...sections, sec])
    setFresh(sec.id)
  }

  function remove(sec: Section) {
    const before = sections
    setSections(sections.filter((x) => x.id !== sec.id))
    toast.action(`Removed “${plain(sec.title)}”.`, 'Undo', () => setSections(before))
  }

  function move(i: number, by: -1 | 1) {
    const next = [...sections]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setSections(next)
  }
  // Hold a section's grip and drag it to put it anywhere among your sections.
  const drag = useDragId()
  const moveTo = (id: string, to: number) => {
    const ids = moveIn(sections.map((x) => x.id), id, to)
    setSections(ids.map((x) => sections.find((y) => y.id === x)!))
  }

  return (
    <>
      {sections.map((sec, i) => (
        <OwnSection
          key={sec.id}
          sec={sec}
          day={day}
          value={d.custom[sec.id]}
          phone={phone}
          off={off}
          focus={fresh === sec.id}
          onFocused={() => setFresh(null)}
          onChange={(v) => setContent(sec.id, v)}
          onSection={(next) => setSections(sections.map((x) => (x.id === sec.id ? next : x)))}
          onMove={(by) => move(i, by)}
          sortable={{ index: i, ids: () => sections.map((x) => x.id), drag, onMove: moveTo }}
          first={i === 0}
          last={i === sections.length - 1}
          onRemove={() => remove(sec)}
        />
      ))}
      {!off && sections.length < SECTIONS_MAX && <AddSection onAdd={add} />}
    </>
  )
}

/** Text of a heading (they're kept with their formatting). */
const plain = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() || 'Section'

function OwnSection({ sec, day, value, phone, off, focus, onFocused, onChange, onSection, onMove, sortable, first, last, onRemove }: {
  sec: Section
  day: string
  value: CheckItem[] | string | undefined
  phone: boolean
  off: boolean
  focus: boolean
  onFocused: () => void
  onChange: (v: CheckItem[] | string) => void
  onSection: (s: Section) => void
  onMove: (by: -1 | 1) => void
  sortable: { index: number; ids: () => string[]; drag: ReturnType<typeof useDragId>; onMove: (id: string, to: number) => void }
  first: boolean
  last: boolean
  onRemove: () => void
}) {
  const sort = useSortable({ id: sec.id, index: sortable.index, ids: sortable.ids, ...sortable.drag, onMove: sortable.onMove })
  const look = KIND_LOOK[sec.kind]
  const id = `journal-own-${sec.id}`
  const items = Array.isArray(value) ? value : []
  const text = typeof value === 'string' ? value : ''

  // A section just made: on screen, ready to write in.
  useEffect(() => {
    if (!focus) return
    const el = document.getElementById(id)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setTimeout(() => el?.querySelector<HTMLElement>('[data-rich="block"], textarea, input')?.focus({ preventScroll: true }), 300)
    onFocused()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])

  return (
    <Card id={id} off={off} icon={look.icon} tint={look.tint} sort={sort}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Title value={sec.title} onChange={(title) => onSection({ ...sec, title })} fallback={look.label} size="lg" />
        </div>
        <Grip grip={sort.handle('section')} label={`Move ${plain(sec.title)}`} />
        <SectionMenu sec={sec} first={first} last={last} onSection={onSection} onMove={onMove} onRemove={onRemove} />
      </div>
      <div className="mt-3" data-write>
        {sec.kind === 'checklist' ? (
          <>
            <Progress items={items} />
            <div className="mt-1">
              <Checklist label={plain(sec.title)} items={items} onChange={onChange} placeholder="Add an item" />
            </div>
          </>
        ) : (
          <RichText
            key={`${day}-${sec.id}`}
            label={plain(sec.title)}
            bulleted={sec.kind === 'bullets'}
            value={text}
            onChange={(html) => onChange(html)}
            placeholder={sec.kind === 'bullets' ? 'Write a point, then Enter for the next one…' : 'Write anything… type / for headings, lists and tables.'}
            minHeight={sec.kind === 'bullets' ? (phone ? 72 : 96) : phone ? 120 : 160}
          />
        )}
      </div>
    </Card>
  )
}

/** A section's ⋯ menu: move it, keep what's in it from day to day, remove it. */
function SectionMenu({ sec, first, last, onSection, onMove, onRemove }: { sec: Section; first: boolean; last: boolean; onSection: (s: Section) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', away)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', away)
    }
  }, [open])
  const keepHint = sec.kind === 'checklist' ? 'Every item stays, ticked or not' : 'What you wrote stays for tomorrow'
  const run = (fn: () => void) => () => {
    fn()
    setOpen(false)
  }
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label="Section options"
        aria-expanded={open}
        className={`grid h-8 w-8 place-items-center rounded-lg transition ${open ? 'bg-white/[0.08] text-white' : 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'}`}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="animate-fade absolute right-0 top-full z-30 mt-1 w-64 rounded-xl border border-white/10 bg-[#14161e] p-1 shadow-2xl shadow-black/60">
          <MenuBtn icon={ArrowUp} label="Move up" off={first} onClick={run(() => onMove(-1))} />
          <MenuBtn icon={ArrowDown} label="Move down" off={last} onClick={run(() => onMove(1))} />
          <div className="mx-1 my-1 h-px bg-white/[0.07]" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!!sec.keep}
            onClick={() => onSection({ ...sec, keep: !sec.keep || undefined })}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.06]"
          >
            <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-zinc-200">Carry over to the next day</span>
              <span className="block text-[12px] leading-snug text-zinc-500">
                {sec.keep ? keepHint : sec.kind === 'checklist' ? 'Off: only unfinished items stay' : 'Off: starts empty each day'}
              </span>
            </span>
            <span className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md border transition ${sec.keep ? 'border-indigo-400 bg-indigo-500 text-white' : 'border-zinc-500'}`}>
              {sec.keep && <Check className="h-3 w-3" strokeWidth={3.5} />}
            </span>
          </button>
          <div className="mx-1 my-1 h-px bg-white/[0.07]" />
          <MenuBtn icon={Trash2} label="Remove section" danger onClick={run(onRemove)} />
        </div>
      )}
    </div>
  )
}

function MenuBtn({ icon: Icon, label, onClick, off, danger }: { icon: LucideIcon; label: string; onClick: () => void; off?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={off}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition disabled:pointer-events-none disabled:opacity-30 ${danger ? 'text-red-300 hover:bg-red-500/10' : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'}`}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-70" />
      {label}
    </button>
  )
}

/** Adding a section: one button, then a name (if you like) and a pick of three. One click and it's there. */
function AddSection({ onAdd }: { onAdd: (kind: SectionKind, name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const close = () => {
    setOpen(false)
    setName('')
  }

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/[0.12] px-4 py-4 text-sm font-medium text-zinc-400 transition hover:border-indigo-400/40 hover:bg-indigo-500/[0.04] hover:text-indigo-200"
      >
        <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/[0.05] transition group-hover:bg-indigo-500/20">
          <Plus className="h-3.5 w-3.5" />
        </span>
        Add your own section
      </button>
    )

  return (
    <section className={`${card} animate-fade p-4 sm:p-5`} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-white">New section</h3>
        <button type="button" onClick={close} aria-label="Cancel" className="-mr-1 grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <input
        autoFocus
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name it, like “Workout” or “Ideas” (optional)"
        className="mt-3 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3.5 text-[15px] text-white outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60"
      />
      <p className="mb-2 mt-4 text-[12px] font-medium text-zinc-500">What goes in it?</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {KINDS.map((k) => {
          const l = KIND_LOOK[k]
          return (
            <button
              key={k}
              type="button"
              onClick={() => {
                onAdd(k, name)
                close()
              }}
              className="group flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-left transition hover:border-white/20 hover:bg-white/[0.05] active:scale-[0.98] sm:flex-col sm:items-start sm:gap-2.5"
            >
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${l.chip}`}>
                <l.icon className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white">{l.label}</span>
                <span className="block text-[12px] leading-snug text-zinc-500">{l.hint}</span>
              </span>
            </button>
          )
        })}
      </div>
      <p className="mt-3 text-[11px] text-zinc-600">It shows on today and every day after. You can rename it any time by clicking its name.</p>
    </section>
  )
}

function Card({ id, icon: Icon, tint, fill, off, sort, children }: { id: string; icon: LucideIcon; tint: string; fill?: boolean; /** Not the section showing (phones) */ off?: boolean; /** One of your own sections, which can be dragged into another place */ sort?: ReturnType<typeof useSortable>; children: ReactNode }) {
  return (
    <section
      id={id}
      {...sort?.zone}
      // A click anywhere empty in a section puts you in its writing area (the nearest one), ready to write.
      onClick={(e) => {
        const t = e.target as HTMLElement
        if (t.closest('input,textarea,button,select,label,a,[contenteditable],[role="toolbar"],[role="listbox"]')) return
        if (window.getSelection()?.isCollapsed === false) return
        const area = (t.closest('[data-write]') ?? e.currentTarget).querySelector<HTMLElement>('[data-rich="block"]')
        if (area) focusEnd(area)
      }}
      className={`${card} scroll-mt-20 p-4 sm:p-6 lg:p-8 ${off ? 'hidden' : fill ? 'flex flex-col' : ''} ${sort ? 'relative' : ''} ${sort?.dragging ? 'opacity-40' : ''}`}
    >
      {sort && <DropLine at={sort.dropAt} />}
      <div className={`flex gap-3 ${fill ? 'flex-1' : ''}`}>
        {/* Phones: the tab says it already, and the writing gets the full width */}
        <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br max-sm:hidden ${tint} text-white shadow-sm`}>
          <Icon className="h-4 w-4" strokeWidth={2.4} />
        </span>
        <div className={`min-w-0 flex-1 ${fill ? 'flex flex-col' : ''}`}>{children}</div>
      </div>
    </section>
  )
}

/**
 * A heading you can rename by clicking it, and format like the writing (select text: size, bold, colour, highlight).
 * Left empty, it goes back to its usual name.
 */
function Title({ value, onChange, fallback, size }: { value: string; onChange: (v: string) => void; fallback: string; size: 'lg' | 'h3' | 'sub' }) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || value === last.current || document.activeElement === el) return
    el.innerHTML = titleHtml(value)
    last.current = value
  }, [value])
  const emit = () => {
    const el = ref.current
    if (!el) return
    const html = el.textContent?.trim() ? cleanHtml(el.innerHTML) : ''
    if (!html || html === last.current) return
    last.current = html
    onChange(html)
  }
  const cls = size === 'lg' ? 'text-lg font-bold tracking-tight text-white sm:text-xl' : size === 'h3' ? 'text-[15px] font-semibold text-zinc-100' : 'text-[13px] text-zinc-400'
  return (
    <div
      ref={ref}
      role="textbox"
      aria-label={`Heading: ${fallback}`}
      title="Click to rename · select to format"
      data-rich="inline"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onInput={emit}
      onBlur={() => {
        const el = ref.current
        if (el && !el.textContent?.trim()) {
          el.innerHTML = titleHtml(fallback)
          last.current = fallback
          onChange(fallback)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          ;(e.target as HTMLElement).blur()
        }
      }}
      onPaste={(e) => {
        e.preventDefault()
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' '))
      }}
      className={`-mx-1.5 rounded-md px-1.5 py-0.5 outline-none transition hover:bg-white/[0.03] focus:bg-white/[0.05] ${cls}`}
    />
  )
}

/** How much of a list is done. What was done in the day, week or month before doesn't count towards this one. */
function Progress({ items: all }: { items: CheckItem[] }) {
  const items = all.filter((c) => !c.did)
  if (!items.length) return null
  const done = items.filter((c) => c.done).length
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-400 transition-[width] duration-300" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <span className="text-[12px] tabular-nums text-zinc-500">
        {done}/{items.length}
      </span>
    </div>
  )
}

// ---- Sleep ----

type TitleProps = { value: string; onChange: (v: string) => void; fallback: string }

function SleepCard({ day, today, go, sleep, onChange, title, off }: { day: string; today: string; go: (k: string) => void; sleep: Sleep; onChange: (s: Sleep) => void; title: TitleProps; off?: boolean }) {
  const night = nightMinutes(sleep)
  const naps = napMinutes(sleep)
  const total = totalSleep(sleep)
  const setNap = (id: string, patch: Partial<Sleep['naps'][number]>) => onChange({ ...sleep, naps: sleep.naps.map((n) => (n.id === id ? { ...n, ...patch } : n)) })
  return (
    <Card id="journal-sleep" off={off} icon={BedDouble} tint="from-sky-400 to-indigo-500" fill>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <Title {...title} size="lg" />
          <p className="text-[13px] text-zinc-500">Last night’s sleep and any naps today.</p>
        </div>
        <div className="rounded-2xl border border-sky-400/20 bg-sky-500/[0.07] px-4 py-2 text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-300/80">Total sleep</p>
          <p className="text-2xl font-bold tabular-nums text-white">{total === null ? '—' : hoursLabel(total)}</p>
          {total !== null && naps > 0 && night !== null && (
            <p className="text-[11px] tabular-nums text-zinc-400">
              {hoursLabel(night)} night + {hoursLabel(naps)} naps
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <TimeField icon={Moon} label="Went to sleep" value={sleep.bed} onChange={(bed) => onChange({ ...sleep, bed })} />
        <TimeField icon={Sun} label="Woke up" value={sleep.wake} onChange={(wake) => onChange({ ...sleep, wake })} />
      </div>
      {night !== null && (night < 60 || night > 16 * 60) && (
        <p className="mt-2 text-[12px] text-amber-300/90">That’s {hoursLabel(night)} of sleep. Check am / pm on the times.</p>
      )}

      {sleep.naps.length > 0 && (
        <div className="mt-3 space-y-2">
          {sleep.naps.map((n, i) => (
            <div key={n.id} className="flex items-end gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <TimeField compact label={`Nap ${i + 1} started`} value={n.start} onChange={(start) => setNap(n.id, { start })} />
                <TimeField compact label="Woke up" value={n.end} onChange={(end) => setNap(n.id, { end })} />
              </div>
              <button
                type="button"
                onClick={() => onChange({ ...sleep, naps: sleep.naps.filter((x) => x.id !== n.id) })}
                title="Remove this nap"
                aria-label={`Remove nap ${i + 1}`}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => onChange({ ...sleep, naps: [...sleep.naps, { id: newId(), start: '', end: '' }] })}
        className="mt-2 inline-flex items-center gap-2 self-start rounded-xl px-3 py-2 text-sm text-zinc-400 transition hover:bg-white/[0.05] hover:text-white"
      >
        <Plus className="h-4 w-4" /> Add a nap
      </button>

      <SleepWeek day={day} today={today} go={go} />
    </Card>
  )
}

const QUALITY: Record<string, string> = {
  Great: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  Good: 'border-sky-400/30 bg-sky-500/10 text-sky-200',
  Fair: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  Poor: 'border-rose-400/30 bg-rose-500/10 text-rose-200',
}
/** A night's bar colour: good (7 hours or more), a little short, or far too short. */
const barTone = (m: number) => (m >= GOOD_SLEEP ? 'from-emerald-500/70 to-emerald-300' : m >= 6 * 60 ? 'from-sky-500/70 to-sky-300' : 'from-amber-500/70 to-amber-300')

/** The week the day is in (the same row as on the calendar): a bar per night, and how the week's sleep went. */
function SleepWeek({ day, today, go }: { day: string; today: string; go: (k: string) => void }) {
  const start = startOfWeek(day)
  const keys = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const months = useJournal((s) => s.months)
  const uid = useJournal((s) => s.uid)
  // A week can reach into another year: that year's calendar is loaded too.
  const otherYear = [keys[0], keys[6]].map((k) => Number(k.slice(0, 4))).find((y) => y !== Number(day.slice(0, 4)))
  useEffect(() => (uid && otherYear ? watchYear(otherYear) : undefined), [uid, otherYear])

  const nights = keys.map((k) => {
    const s = months[k.slice(0, 7)]?.[k.slice(8)]
    return s && s.s > 0 ? s.s : null
  })
  const beds = keys.map((k) => months[k.slice(0, 7)]?.[k.slice(8)]?.b ?? -1)
  const week = sleepWeek(nights, beds)
  const top = Math.max(10 * 60, ...nights.map((n) => n ?? 0))
  const label = `${fromKey(keys[0]).getDate()} ${MONTHS_SHORT[fromKey(keys[0]).getMonth()]} – ${fromKey(keys[6]).getDate()} ${MONTHS_SHORT[fromKey(keys[6]).getMonth()]}`

  return (
    <div className="mt-auto pt-4">
      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-zinc-100">This week’s sleep</p>
            <p className="text-[11px] text-zinc-500">{label}</p>
          </div>
          {week && (
            <span title={`Sleep score ${week.score} of 100`} className={`rounded-full border px-2.5 py-1 text-[12px] font-semibold ${QUALITY[week.label]}`}>
              {week.label} · {week.score}
            </span>
          )}
        </div>

        {/* A bar per night: the band behind them is 7 hours and up */}
        <div className="relative mt-3 h-28">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 rounded-md border-y border-dashed border-emerald-400/20 bg-emerald-400/[0.04]"
            style={{ bottom: `calc(1.25rem + (100% - 2.25rem) * ${GOOD_SLEEP / top})`, height: `calc((100% - 2.25rem) * ${(top - GOOD_SLEEP) / top})` }}
          />
          <div className="relative grid h-full grid-cols-7 gap-1.5 sm:gap-2">
            {keys.map((k, i) => {
              const n = nights[i]
              const on = k === day
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => go(k)}
                  title={`${longDate(k)}${n ? ` · ${hoursLabel(n)}` : ' · not filled in'}`}
                  aria-label={`${longDate(k)}${n ? `, slept ${hoursLabel(n)}` : ', no sleep filled in'}`}
                  className="group flex min-w-0 flex-col items-center justify-end gap-1"
                >
                  <span className="h-3.5 text-[10px] leading-[14px] tabular-nums text-zinc-400 opacity-0 transition group-hover:opacity-100 sm:opacity-100">{n ? (n / 60).toFixed(n % 60 ? 1 : 0) : ''}</span>
                  <span className="flex w-full flex-1 items-end justify-center">
                    {n ? (
                      <span className={`w-full max-w-7 rounded-md bg-gradient-to-t ${barTone(n)} transition group-hover:brightness-125 ${on ? 'ring-2 ring-white/70' : ''}`} style={{ height: `${Math.max(6, (n / top) * 100)}%` }} />
                    ) : (
                      <span className={`h-1.5 w-full max-w-7 rounded-full ${k > today ? 'bg-white/[0.04]' : 'bg-white/[0.1]'} ${on ? 'ring-2 ring-white/50' : ''}`} />
                    )}
                  </span>
                  <span className={`h-4 text-[11px] font-semibold ${on ? 'text-white' : k === today ? 'text-cyan-200' : 'text-zinc-500'}`}>{WEEKDAYS[fromKey(k).getDay()].slice(0, 2)}</span>
                </button>
              )
            })}
          </div>
        </div>

        {week ? (
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3 text-center">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Average</dt>
              <dd className="text-sm font-bold tabular-nums text-white">{hoursLabel(week.avg)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">7h+ nights</dt>
              <dd className="text-sm font-bold tabular-nums text-white">
                {week.inRange} <span className="font-medium text-zinc-500">of {week.logged}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Bedtime</dt>
              <dd className="text-sm font-bold text-white" title={week.spread !== null ? `Bedtimes vary by about ${hoursLabel(Math.max(5, week.spread))}` : undefined}>
                {week.spread === null ? '—' : week.spread <= 30 ? 'Steady' : `±${hoursLabel(week.spread)}`}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-3 border-t border-white/[0.06] pt-3 text-center text-[12px] text-zinc-500">Fill in when you slept and woke up to see how your week went.</p>
        )}
      </div>
    </div>
  )
}

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1)
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5)
/** The time now, to the nearest 5 minutes. */
const nowTime = () => {
  const d = new Date()
  const t = Math.round((d.getHours() * 60 + d.getMinutes()) / 5) * 5 % 1440
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`
}

/** A time picked in 5-minute steps: hour, minute (00, 05 … 55) and am / pm (or a 24-hour clock, as set in Settings). */
function TimeField({ icon: Icon, label, value, onChange, compact }: { icon?: LucideIcon; label: string; value: string; onChange: (v: string) => void; compact?: boolean }) {
  const clock = useStore((s) => s.prefs.clock)
  const h = value ? Number(value.slice(0, 2)) : null
  const m = value ? Number(value.slice(3, 5)) : null
  // An empty time starts from a sensible one when any part is picked: 11pm for going to sleep, 7am otherwise.
  const base = { h: h ?? (/sleep|nap/i.test(label) && !/woke/i.test(label) ? (/nap/i.test(label) ? 13 : 23) : 7), m: m ?? 0 }
  const set = (hh: number, mm: number) => onChange(`${pad(((hh % 24) + 24) % 24)}:${pad(mm)}`)
  const minutes = m !== null && m % 5 ? [...MINUTES, m].sort((a, b) => a - b) : MINUTES
  const sel = 'select-center h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-2 text-[15px] font-medium tabular-nums text-white outline-none transition hover:border-white/20 focus:border-indigo-400/50'

  return (
    // Phones: the buttons go up beside the label, so the time itself has the whole width.
    <div className={`rounded-xl max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center ${compact ? '' : 'border border-white/[0.07] bg-white/[0.02] p-3'}`}>
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-zinc-400 sm:text-[12px]">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {label}
      </p>
      <div role="group" aria-label={label} className="mt-1.5 flex items-center gap-1.5 max-sm:contents">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 max-sm:order-last max-sm:col-span-2 max-sm:mt-1.5">
        {clock === '12' ? (
          <>
            <select aria-label={`${label}: hour`} value={h === null ? '' : h % 12 || 12} onChange={(e) => set((Number(e.target.value) % 12) + (base.h >= 12 ? 12 : 0), base.m)} className={sel}>
              {h === null && <option value="">--</option>}
              {HOURS_12.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
            <select aria-label={`${label}: minutes`} value={m === null ? '' : m} onChange={(e) => set(base.h, Number(e.target.value))} className={sel}>
              {m === null && <option value="">--</option>}
              {minutes.map((x) => (
                <option key={x} value={x}>
                  {pad(x)}
                </option>
              ))}
            </select>
            <select aria-label={`${label}: am or pm`} value={h === null ? '' : h >= 12 ? 'pm' : 'am'} onChange={(e) => set((base.h % 12) + (e.target.value === 'pm' ? 12 : 0), base.m)} className={sel}>
              {h === null && <option value="">--</option>}
              <option value="am">am</option>
              <option value="pm">pm</option>
            </select>
          </>
        ) : (
          <>
            <select aria-label={`${label}: hour`} value={h === null ? '' : h} onChange={(e) => set(Number(e.target.value), base.m)} className={sel}>
              {h === null && <option value="">--</option>}
              {Array.from({ length: 24 }, (_, x) => (
                <option key={x} value={x}>
                  {pad(x)}
                </option>
              ))}
            </select>
            <select aria-label={`${label}: minutes`} value={m === null ? '' : m} onChange={(e) => set(base.h, Number(e.target.value))} className={sel}>
              {m === null && <option value="">--</option>}
              {minutes.map((x) => (
                <option key={x} value={x}>
                  {pad(x)}
                </option>
              ))}
            </select>
          </>
        )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 empty:hidden">
        {!compact && (
          <button type="button" onClick={() => onChange(nowTime())} title="Use the time now (to the nearest 5 minutes)" className="h-10 shrink-0 rounded-lg border border-white/10 px-2.5 text-[12px] font-medium text-zinc-300 transition hover:bg-white/[0.06]">
            Now
          </button>
        )}
        {value && (
          <button type="button" onClick={() => onChange('')} title="Clear" aria-label={`Clear ${label}`} className="grid h-10 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        </div>
      </div>
    </div>
  )
}

// ---- Daily habits ----

function HabitsCard({ off, day, d, tpl, setTpl, title }: { off?: boolean; day: string; d: Day; tpl: Template; setTpl: (t: Template) => void; title: { value: string; onChange: (v: string) => void; fallback: string } }) {
  const done = new Set(d.habitsDone)
  const items: CheckItem[] = tpl.habits.map((h) => ({ id: h.id, text: h.text, done: done.has(h.id), sub: h.sub.map((s) => ({ id: s.id, text: s.text, done: done.has(s.id), sub: [] })) }))
  const p = habitProgress(tpl.habits, d.habitsDone)
  return (
    <Card id="journal-habits" off={off} icon={Repeat} tint="from-emerald-400 to-teal-500">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Title {...title} size="lg" />
        </div>
        {p.total > 0 && (
          <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${p.ticked === p.total ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/[0.06] text-zinc-300'}`}>
            {p.ticked}/{p.total} done
          </span>
        )}
      </div>
      <p className="text-[13px] text-zinc-500">The same list every day. Ticks clear each new day.</p>
      <div className="mt-3">
        <Checklist
          label="Daily habits"
          items={items}
          placeholder="Add a daily habit"
          onChange={(next) => {
            const habits = next.map((c) => ({ id: c.id, text: c.text, sub: c.sub.map((s) => ({ id: s.id, text: s.text })) }))
            const ids = next.flatMap((c) => [...(c.done ? [c.id] : []), ...c.sub.filter((s) => s.done).map((s) => s.id)])
            if (JSON.stringify(habits) !== JSON.stringify(tpl.habits)) setTpl({ ...tpl, habits })
            if (ids.join() !== d.habitsDone.join()) editDay(day, { habitsDone: ids })
          }}
        />
      </div>
    </Card>
  )
}
