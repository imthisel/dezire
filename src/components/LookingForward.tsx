import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowDownUp, CalendarDays, Check, ChevronDown, GripVertical, PartyPopper, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { dayLabel, longDate, todayKey } from '../lib/expenses'
import {
  FORWARD_EMOJIS, MAX_FORWARD_NOTES, MAX_FORWARD_TITLE, countdown, daysUntil, guessEmoji, whenLabel, type Forward,
} from '../lib/forward'
import { card } from './Dashboard'
import { Calendar } from './Calendar'
import { Modal } from './Modal'
import { toast } from '../toast'
import { useIsPhone } from '../lib/useMedia'

/*
 * Looking forward (Time → Looking forward): the things you can't wait for. The next one counts down big at the top;
 * the rest are in the order you drag them into (new ones go at the end), then the ones that happened.
 */

const store = useStore.getState
const edit = (id: string) => store().openModal({ type: 'forward', editId: id })
const addNew = (title?: string) => store().openModal({ type: 'forward', ...(title ? { title } : {}) })

/** Marks one as happened (or not), with Undo. */
function setHappened(f: Forward, done: boolean) {
  store().updateForward(f.id, { done })
  if (done) toast.undo(`${f.emoji} “${f.title}” happened! 🎉`, () => store().updateForward(f.id, { done: false }))
}

/** The soonest thing coming up, for the sidebar: its title and a short countdown ("23d"). */
export function useNextForward() {
  const list = useStore((s) => s.forward)
  const today = todayKey()
  return useMemo(() => {
    const next = list.filter((f) => !f.done && f.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
    if (!next) return null
    const d = daysUntil(next.date, today)
    const short = d === 0 ? 'Today' : d < 100 ? `${d}d` : d < 730 ? `${Math.round(d / 30.44)}mo` : `${Math.round(d / 365.25)}y`
    return { title: next.title, short }
  }, [list, today])
}

const EXAMPLES = ['Getting my driver’s license', 'A trip with friends', 'My birthday', 'A concert']

export function LookingForward() {
  const list = useStore((s) => s.forward)
  const today = todayKey()
  const [quick, setQuick] = useState('')
  const phone = useIsPhone()
  const [fresh, setFresh] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)

  const g = useMemo(() => {
    const open = list.filter((f) => !f.done)
    const byDate = (a: Forward, b: Forward) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt
    const next = open.filter((f) => f.date && f.date >= today).sort(byDate)[0]
    return {
      next,
      passed: open.filter((f) => f.date && f.date < today).sort(byDate),
      // Yours to order: everything still to come but the one counting down at the top, in the list's own order.
      mine: open.filter((f) => f !== next && !(f.date && f.date < today)),
      done: list.filter((f) => f.done).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    }
  }, [list, today])
  const { next } = g
  const sort = useDragSort(
    g.mine.map((f) => f.id),
    (ids) => store().reorderForward(ids),
  )
  const byId = useMemo(() => new Map(g.mine.map((f) => [f.id, f])), [g.mine])
  const datedFirst = [...g.mine].sort((a, b) => (a.date ? 0 : 1) - (b.date ? 0 : 1) || a.date.localeCompare(b.date)).map((f) => f.id)
  const inDateOrder = datedFirst.every((id, i) => id === g.mine[i].id)

  function add() {
    const title = quick.trim()
    if (!title) return
    setQuick('')
    const id = store().addForward(title)
    setFresh(id)
    setTimeout(() => setFresh((f) => (f === id ? null : f)), 2500)
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Title and quick add */}
      <section className={`${card} relative overflow-hidden p-4 sm:p-6`}>
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/3 h-48 w-[60%] rounded-full bg-brand-500/15 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 shadow-lg shadow-brand-500/25">
            <PartyPopper className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Looking forward</h2>
            <p className="line-clamp-2 text-[13px] leading-snug text-zinc-400 sm:text-sm">The things you can't wait for, counting down.</p>
          </div>
          <button
            onClick={() => addNew()}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-brand-400 px-3 text-sm font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:brightness-110 sm:px-4"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} /> <span className="hidden sm:inline">Add</span>
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
          className="relative mt-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3 transition focus-within:border-brand-400/60 focus-within:ring-2 focus-within:ring-brand-500/20"
        >
          <span className="w-5 shrink-0 text-center text-lg" aria-hidden>
            {quick.trim() ? guessEmoji(quick) : '✨'}
          </span>
          <input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            maxLength={MAX_FORWARD_TITLE}
            // Phones have no Enter key to mention (the keyboard says Done), and the longer hint was cut off there.
            placeholder={phone ? 'What are you looking forward to?' : 'What are you looking forward to? Press Enter to add'}
            aria-label="Something you're looking forward to"
            enterKeyHint="done"
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-zinc-100 outline-none placeholder:text-zinc-600"
          />
        </form>
      </section>

      {list.length === 0 ? (
        <section className={`${card} px-5 py-12 text-center`}>
          <p className="text-5xl" aria-hidden>
            🌅
          </p>
          <p className="mt-3 text-lg font-semibold text-white">What are you looking forward to?</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-400">Big or small, add it and watch the days count down. Here are a few to start with:</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {EXAMPLES.map((t) => (
              <button
                key={t}
                onClick={() => addNew(t)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-3.5 text-sm text-zinc-300 transition hover:border-white/20 hover:bg-white/5 hover:text-white active:scale-95"
              >
                <span aria-hidden>{guessEmoji(t)}</span> {t}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          {next && <NextUp f={next} today={today} />}

          {g.passed.length > 0 && (
            <Group label="Did it happen?" hint="These days have passed.">
              {g.passed.map((f) => (
                <Card key={f.id} f={f} today={today} fresh={fresh === f.id}>
                  <button
                    onClick={() => setHappened(f, true)}
                    className="h-8 rounded-lg bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 active:scale-95"
                  >
                    Yes 🎉
                  </button>
                  <button
                    onClick={() => edit(f.id)}
                    title="Give it a new date"
                    aria-label={`New date for “${f.title}”`}
                    className="grid h-8 w-8 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/10 hover:text-white"
                  >
                    <CalendarDays className="h-4 w-4" />
                  </button>
                </Card>
              ))}
            </Group>
          )}

          {g.mine.length > 0 && (
            <Group
              label={next ? 'Also coming up' : 'Coming up'}
              hint={g.mine.length > 1 ? 'Drag to put them in your own order.' : undefined}
              action={
                !inDateOrder && (
                  <button
                    onClick={() => {
                      store().reorderForward(datedFirst)
                      toast.success('Sorted by date.')
                    }}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
                  >
                    <ArrowDownUp className="h-3.5 w-3.5" /> Sort by date
                  </button>
                )
              }
            >
              {sort.order.map((id) => {
                const f = byId.get(id)
                if (!f) return null
                return (
                  <Card key={id} f={f} today={today} fresh={fresh === id} sort={g.mine.length > 1 ? sort : undefined}>
                    {f.date && <Count days={daysUntil(f.date, today)} />}
                  </Card>
                )
              })}
            </Group>
          )}

          {g.done.length > 0 && (
            <div>
              <button
                onClick={() => setShowDone((o) => !o)}
                aria-expanded={showDone}
                className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500 transition hover:text-zinc-300"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDone ? '' : '-rotate-90'}`} />
                It happened · {g.done.length}
              </button>
              {showDone && (
                <ul className="animate-fade mt-2 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {g.done.map((f) => (
                    <Card key={f.id} f={f} today={today} done>
                      <button
                        role="checkbox"
                        aria-checked
                        onClick={() => setHappened(f, false)}
                        title="Mark as not happened yet"
                        aria-label={`Mark “${f.title}” as not happened yet`}
                        className="grid h-7 w-7 place-items-center rounded-full bg-emerald-500/80 text-black/75 transition hover:bg-emerald-400 active:scale-90"
                      >
                        <Check className="h-4 w-4" strokeWidth={3} />
                      </button>
                    </Card>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** The soonest one, counting down big. */
function NextUp({ f, today }: { f: Forward; today: string }) {
  const days = daysUntil(f.date, today)
  const c = countdown(days)
  return (
    <button
      onClick={() => edit(f.id)}
      className="group relative w-full overflow-hidden rounded-3xl border border-brand-400/20 bg-gradient-to-br from-brand-500/[0.2] via-brand-600/[0.08] to-brand-400/[0.12] p-5 text-left transition hover:border-brand-300/40 active:scale-[0.995] sm:p-7"
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" />
      <div className="relative flex items-center gap-4 sm:gap-6">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/10 text-4xl shadow-inner transition group-hover:scale-105 sm:h-20 sm:w-20 sm:text-5xl">
          {f.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-200/80">{days === 0 ? 'It’s today!' : 'Next up'}</p>
          <p className="mt-0.5 line-clamp-2 text-lg font-bold leading-snug text-white sm:text-2xl">{f.title}</p>
          <p className="mt-1 truncate text-xs text-zinc-400 sm:text-sm">{longDate(f.date)}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-bold leading-none tabular-nums text-white ${c.unit ? 'text-4xl sm:text-6xl' : 'text-2xl sm:text-4xl'}`}>{c.n}</p>
          <p className="mt-1.5 text-xs text-zinc-400 sm:text-sm">{c.unit ? `${c.unit} to go` : '🎉'}</p>
        </div>
      </div>
    </button>
  )
}

function Group({ label, hint, action, children }: { label: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-7 items-center gap-2 px-1">
        <h3 className="shrink-0 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">{label}</h3>
        {hint && <p className="min-w-0 flex-1 truncate text-xs text-zinc-600">{hint}</p>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>
    </section>
  )
}

/** One thing: tap it to edit. `children` sit on its right (a countdown, or buttons). With `sort`, it has a grip to drag it by. */
function Card({ f, today, fresh, done, sort, children }: { f: Forward; today: string; fresh?: boolean; done?: boolean; sort?: DragSort; children?: ReactNode }) {
  const dragging = sort?.dragId === f.id
  return (
    <li
      data-sort-id={sort ? f.id : undefined}
      className={`flex min-w-0 items-center gap-2 rounded-2xl border pr-3 ${
        dragging
          ? 'pointer-events-none relative z-20 scale-[1.03] border-brand-400/60 bg-[#0d1220] shadow-2xl shadow-brand-500/25 ring-2 ring-brand-400/40'
          : `bg-white/[0.02] transition hover:border-white/15 hover:bg-white/[0.04] ${fresh ? 'animate-pop border-brand-400/50 ring-2 ring-brand-500/20' : 'border-white/[0.07]'}`
      } ${sort?.dragId && !dragging ? 'opacity-80' : ''} ${done ? 'opacity-60 hover:opacity-100' : ''}`}
    >
      {sort && (
        <button
          type="button"
          onPointerDown={(e) => sort.start(e, f.id)}
          onKeyDown={(e) => sort.key(e, f.id)}
          aria-label={`Move “${f.title}”. Use the arrow keys to move it.`}
          title="Drag to move"
          className={`-mr-3 grid h-14 w-7 shrink-0 touch-none place-items-center self-stretch rounded-l-2xl pl-1 text-zinc-600 transition hover:text-zinc-300 ${
            dragging ? 'cursor-grabbing text-brand-300' : 'cursor-grab'
          }`}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}
      <button onClick={() => edit(f.id)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-2xl">{f.emoji}</span>
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 text-sm font-medium leading-snug ${done ? 'text-zinc-400' : 'text-zinc-100'}`}>{f.title}</span>
          <span className="mt-0.5 block truncate text-xs text-zinc-500">
            {f.date ? (
              <>
                {dayLabel(f.date, today)}
                {!done && f.date < today && <span className="text-brand-300/80"> · {whenLabel(daysUntil(f.date, today))}</span>}
              </>
            ) : done ? (
              'Happened'
            ) : (
              <span className="inline-flex items-center gap-1 text-brand-300">
                <Plus className="h-3 w-3" /> Add a date
              </span>
            )}
          </span>
        </span>
      </button>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </li>
  )
}

// ---- Drag to reorder ----

type DragSort = ReturnType<typeof useDragSort>

/**
 * Drag-to-reorder for a grid of cards (mouse, pen and touch): the card follows the pointer and the others make room
 * as it passes over them; letting go saves the new order with `onDone`. Esc puts it back. The arrow keys on a card's
 * grip move it one place. Each card needs `data-sort-id`.
 */
function useDragSort(ids: string[], onDone: (ids: string[]) => void) {
  const [preview, setPreview] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const d = useRef<{ id: string; el: HTMLElement; grabX: number; grabY: number; x: number; y: number; tx: number; ty: number } | null>(null)
  const order = preview ?? ids
  const latest = useRef({ order, ids, onDone })
  latest.current = { order, ids, onDone }

  // Puts the dragged card under the pointer, wherever its slot in the grid is now.
  const place = () => {
    const g = d.current
    if (!g) return
    const r = g.el.getBoundingClientRect()
    g.tx = g.x - g.grabX - (r.left - g.tx)
    g.ty = g.y - g.grabY - (r.top - g.ty)
    g.el.style.transform = `translate(${g.tx}px, ${g.ty}px)`
  }
  useLayoutEffect(place, [order])

  function start(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (e.button !== 0) return
    const el = e.currentTarget.closest<HTMLElement>('[data-sort-id]')
    if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    d.current = { id, el, grabX: e.clientX - r.left, grabY: e.clientY - r.top, x: e.clientX, y: e.clientY, tx: 0, ty: 0 }
    setPreview(latest.current.ids)
    setDragId(id)

    const move = (ev: PointerEvent) => {
      const g = d.current
      if (!g) return
      g.x = ev.clientX
      g.y = ev.clientY
      place()
      // Near the top or bottom of the screen: scroll so it can go further.
      const edge = 60
      const dy = ev.clientY < edge ? -12 : ev.clientY > window.innerHeight - edge ? 12 : 0
      if (dy) scrollParent(g.el)?.scrollBy(0, dy)
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-sort-id]')
      const to = over?.dataset.sortId
      const cur = latest.current.order
      if (!to || to === g.id || !cur.includes(to)) return
      const next = cur.filter((x) => x !== g.id)
      next.splice(cur.indexOf(to), 0, g.id)
      setPreview(next)
    }
    const end = (save: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', esc)
      const g = d.current
      if (g) g.el.style.transform = ''
      d.current = null
      const { order: final, ids: before, onDone: done } = latest.current
      if (save && final.some((x, i) => x !== before[i])) done(final)
      setPreview(null)
      setDragId(null)
    }
    const up = () => end(true)
    const cancel = () => end(false)
    const esc = (ev: globalThis.KeyboardEvent) => ev.key === 'Escape' && end(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', esc)
  }

  function key(e: KeyboardEvent<HTMLElement>, id: string) {
    const step = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    e.preventDefault()
    const cur = latest.current.ids
    const i = cur.indexOf(id)
    const to = i + step
    if (i < 0 || to < 0 || to >= cur.length) return
    const next = [...cur]
    ;[next[i], next[to]] = [next[to], next[i]]
    onDone(next)
    const grip = e.currentTarget
    requestAnimationFrame(() => grip.isConnected && grip.focus())
  }

  return { order, dragId, start, key }
}

/** The nearest element that scrolls, for scrolling while dragging. */
function scrollParent(el: HTMLElement): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return document.scrollingElement
}

function Count({ days }: { days: number }) {
  const c = countdown(days)
  return (
    <span className={`text-right ${days <= 7 ? 'text-brand-200' : 'text-white'}`}>
      <span className="block text-lg font-bold leading-none tabular-nums">{c.n}</span>
      <span className="block text-[10.5px] text-zinc-500">{c.unit || '🎉'}</span>
    </span>
  )
}

// ---- Add / edit ----

export function ForwardModal({ editId, title: start }: { editId?: string; title?: string }) {
  const editing = useStore((s) => (editId ? s.forward.find((f) => f.id === editId) : undefined))
  const close = store().closeModal
  const today = todayKey()
  const [title, setTitle] = useState(editing?.title ?? start ?? '')
  // '' = follow what's typed (guessed)
  const [emoji, setEmoji] = useState(editing?.emoji ?? '')
  const [date, setDate] = useState(editing?.date ?? '')
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [done, setDone] = useState(editing?.done ?? false)
  const [picking, setPicking] = useState(false)
  const [calOpen, setCalOpen] = useState(false)

  // Deleted meanwhile (e.g. on another device).
  useEffect(() => {
    if (editId && !editing) close()
  }, [editId, editing, close])

  const shown = emoji || guessEmoji(title)
  const ok = title.trim().length > 0
  const days = date ? daysUntil(date, today) : null

  function save() {
    if (!ok) return
    const data = { title, emoji: shown, date, notes }
    if (editing) {
      store().updateForward(editing.id, { ...data, done })
      if (done && !editing.done) toast.success(`${shown} “${title.trim()}” happened! 🎉`)
      else toast.success('Saved.')
    } else {
      store().addForward(title, data)
      toast.success(days !== null ? `${shown} Added · ${whenLabel(days).toLowerCase()}.` : `${shown} Added. Give it a date whenever you know.`)
    }
    close()
  }

  function remove() {
    if (!editing) return
    const gone = store().removeForward(editing.id)
    close()
    if (gone) toast.undo(`Deleted “${gone.title}”.`, () => store().restoreForward(gone))
  }

  return (
    <Modal
      title={editing ? 'Edit' : 'Something to look forward to'}
      subtitle={date ? `${longDate(date)} · ${whenLabel(days!)}` : 'No date yet'}
      onClose={close}
      width="max-w-lg"
      footer={
        <div className="flex items-center gap-2">
          {editing && (
            <button
              onClick={remove}
              className="inline-flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300 sm:h-10"
            >
              <Trash2 className="h-4 w-4" /> <span className="hidden sm:inline">Delete</span>
            </button>
          )}
          <span className="flex-1" />
          <button onClick={close} className="h-11 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white sm:h-10">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={!ok}
            className="h-11 rounded-xl bg-gradient-to-r from-brand-500 to-brand-400 px-6 text-sm font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none sm:h-10"
          >
            {editing ? 'Save' : 'Add it'}
          </button>
        </div>
      }
    >
      <div className="space-y-6" onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && save()}>
        {/* What */}
        <div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPicking((p) => !p)}
              aria-expanded={picking}
              aria-label="Pick an emoji"
              title="Pick an emoji"
              className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-3xl transition active:scale-95 ${picking ? 'bg-brand-500/20 ring-2 ring-brand-400/50' : 'bg-white/[0.06] hover:bg-white/10'}`}
            >
              {shown}
            </button>
            <input
              value={title}
              autoFocus={!editing}
              maxLength={MAX_FORWARD_TITLE}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && save()}
              placeholder="e.g. Getting my driver’s license"
              aria-label="What you're looking forward to"
              className="h-12 min-w-0 flex-1 bg-transparent text-xl font-semibold text-white outline-none placeholder:font-medium placeholder:text-zinc-600"
            />
          </div>
          {picking && (
            <div className="animate-fade mt-3 grid grid-cols-10 gap-1 rounded-2xl border border-white/[0.07] bg-black/20 p-2">
              {FORWARD_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => (setEmoji(e), setPicking(false))}
                  aria-label={e}
                  aria-pressed={e === shown}
                  className={`grid aspect-square place-items-center rounded-xl text-xl transition hover:bg-white/10 active:scale-90 ${e === shown ? 'bg-brand-500/25 ring-1 ring-brand-400/50' : ''}`}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* When */}
        <Field label="When is it?">
          <div className="flex flex-wrap gap-1.5">
            <Chip on={!date} onClick={() => (setDate(''), setCalOpen(false))}>
              Not sure yet
            </Chip>
            <button
              type="button"
              onClick={() => setCalOpen((o) => !o)}
              aria-expanded={calOpen}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition ${
                date ? 'border-brand-400/50 bg-brand-500/15 text-brand-100' : 'border-white/10 text-zinc-300 hover:border-white/20'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              {date ? dayLabel(date, today) : 'Pick a day'}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${calOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {calOpen && (
            <div className="animate-fade mx-auto mt-2.5 max-w-sm">
              <Calendar value={date} onChange={(k) => (setDate(k), setCalOpen(false))} />
            </div>
          )}
          {days !== null && !calOpen && (
            <p className="mt-2 text-sm text-zinc-400">
              {days > 0 ? (
                <>
                  That's <span className="font-semibold text-brand-200">{whenLabel(days).toLowerCase()}</span> ⏳
                </>
              ) : days === 0 ? (
                <span className="font-semibold text-brand-200">It's today! 🎉</span>
              ) : (
                <>That was {whenLabel(days).toLowerCase()}.</>
              )}
            </p>
          )}
        </Field>

        {/* Notes */}
        <Field label="Notes" hint="optional">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={MAX_FORWARD_NOTES}
            rows={3}
            placeholder="Why you're excited, or what you need to do first…"
            className="w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-brand-400/60 focus:ring-2 focus:ring-brand-500/20"
          />
        </Field>

        {/* Happened */}
        {editing && (
          <button
            type="button"
            role="switch"
            aria-checked={done}
            onClick={() => setDone((d) => !d)}
            className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${
              done ? 'border-emerald-400/40 bg-emerald-500/10' : 'border-white/10 hover:bg-white/[0.03]'
            }`}
          >
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition ${done ? 'border-transparent bg-emerald-400' : 'border-zinc-500'}`}>
              {done && <Check className="h-3.5 w-3.5 text-black/75" strokeWidth={3.5} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-zinc-100">It happened 🎉</span>
              <span className="block text-xs text-zinc-500">Moves it to the ones that happened.</span>
            </span>
          </button>
        )}
      </div>
    </Modal>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">
        {label} {hint && <span className="font-normal normal-case tracking-normal text-zinc-600">· {hint}</span>}
      </p>
      {children}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium transition ${
        on ? 'border-brand-400/50 bg-brand-500/15 text-brand-100' : 'border-white/10 text-zinc-300 hover:border-white/20'
      }`}
    >
      {children}
    </button>
  )
}
