import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, Check, ChevronDown, PartyPopper, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { dayLabel, longDate, todayKey } from '../lib/expenses'
import {
  FORWARD_EMOJIS, MAX_FORWARD_NOTES, MAX_FORWARD_TITLE, countdown, daysUntil, guessEmoji, whenLabel, type Forward,
} from '../lib/forward'
import { card } from './Dashboard'
import { Calendar } from './Calendar'
import { Modal } from './Modal'
import { toast } from '../toast'

/*
 * Looking forward (Time → Looking forward): the things you can't wait for. The next one counts down big at the top;
 * the rest are sorted by how soon they are, then the ones with no date yet, then the ones that happened.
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
  const [fresh, setFresh] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)

  const g = useMemo(() => {
    const open = list.filter((f) => !f.done)
    const byDate = (a: Forward, b: Forward) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt
    return {
      upcoming: open.filter((f) => f.date && f.date >= today).sort(byDate),
      passed: open.filter((f) => f.date && f.date < today).sort(byDate),
      someday: open.filter((f) => !f.date).sort((a, b) => a.createdAt - b.createdAt),
      done: list.filter((f) => f.done).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    }
  }, [list, today])
  const [next, ...soon] = g.upcoming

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
        <div aria-hidden className="pointer-events-none absolute -top-24 left-1/3 h-48 w-[60%] rounded-full bg-amber-500/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-amber-300 via-pink-400 to-violet-400 shadow-lg shadow-pink-500/20">
            <PartyPopper className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Looking forward</h2>
            <p className="truncate text-sm text-zinc-400">The things you can't wait for, counting down.</p>
          </div>
          <button
            onClick={() => addNew()}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 sm:px-4"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} /> <span className="hidden sm:inline">Add</span>
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
          className="relative mt-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/30 px-3 transition focus-within:border-indigo-400/60 focus-within:ring-2 focus-within:ring-indigo-500/20"
        >
          <span className="w-5 shrink-0 text-center text-lg" aria-hidden>
            {quick.trim() ? guessEmoji(quick) : '✨'}
          </span>
          <input
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
            maxLength={MAX_FORWARD_TITLE}
            placeholder="What are you looking forward to? Press Enter to add"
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

          {soon.length > 0 && (
            <Group label="Coming up">
              {soon.map((f) => (
                <Card key={f.id} f={f} today={today} fresh={fresh === f.id}>
                  <Count days={daysUntil(f.date, today)} />
                </Card>
              ))}
            </Group>
          )}

          {g.someday.length > 0 && (
            <Group label="Someday" hint="No date yet. Tap one to give it a day to count down to.">
              {g.someday.map((f) => (
                <Card key={f.id} f={f} today={today} fresh={fresh === f.id} />
              ))}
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
      className="group relative w-full overflow-hidden rounded-3xl border border-amber-300/15 bg-gradient-to-br from-amber-500/[0.14] via-pink-500/[0.08] to-violet-500/[0.14] p-5 text-left transition hover:border-amber-300/30 active:scale-[0.995] sm:p-7"
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-pink-500/15 blur-3xl" />
      <div className="relative flex items-center gap-4 sm:gap-6">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/10 text-4xl shadow-inner transition group-hover:scale-105 sm:h-20 sm:w-20 sm:text-5xl">
          {f.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200/80">{days === 0 ? 'It’s today!' : 'Next up'}</p>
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

function Group({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2 px-1">
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">{label}</h3>
        {hint && <p className="truncate text-xs text-zinc-600">{hint}</p>}
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>
    </section>
  )
}

/** One thing: tap it to edit. `children` sit on its right (a countdown, or buttons). */
function Card({ f, today, fresh, done, children }: { f: Forward; today: string; fresh?: boolean; done?: boolean; children?: ReactNode }) {
  return (
    <li
      className={`flex min-w-0 items-center gap-2 rounded-2xl border bg-white/[0.02] pr-3 transition hover:border-white/15 hover:bg-white/[0.04] ${
        fresh ? 'animate-pop border-indigo-400/50 ring-2 ring-indigo-500/20' : 'border-white/[0.07]'
      } ${done ? 'opacity-60 hover:opacity-100' : ''}`}
    >
      <button onClick={() => edit(f.id)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-2xl">{f.emoji}</span>
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 text-sm font-medium leading-snug ${done ? 'text-zinc-400' : 'text-zinc-100'}`}>{f.title}</span>
          <span className="mt-0.5 block truncate text-xs text-zinc-500">
            {f.date ? (
              <>
                {dayLabel(f.date, today)}
                {!done && f.date < today && <span className="text-amber-300/80"> · {whenLabel(daysUntil(f.date, today))}</span>}
              </>
            ) : done ? (
              'Happened'
            ) : (
              <span className="inline-flex items-center gap-1 text-indigo-300">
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

function Count({ days }: { days: number }) {
  const c = countdown(days)
  return (
    <span className={`text-right ${days <= 7 ? 'text-amber-200' : 'text-white'}`}>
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
            className="h-11 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-6 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none sm:h-10"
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
              className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-3xl transition active:scale-95 ${picking ? 'bg-indigo-500/20 ring-2 ring-indigo-400/50' : 'bg-white/[0.06] hover:bg-white/10'}`}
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
                  className={`grid aspect-square place-items-center rounded-xl text-xl transition hover:bg-white/10 active:scale-90 ${e === shown ? 'bg-indigo-500/25 ring-1 ring-indigo-400/50' : ''}`}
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
                date ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-300 hover:border-white/20'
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
                  That's <span className="font-semibold text-amber-200">{whenLabel(days).toLowerCase()}</span> ⏳
                </>
              ) : days === 0 ? (
                <span className="font-semibold text-amber-200">It's today! 🎉</span>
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
            className="w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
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
        on ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-100' : 'border-white/10 text-zinc-300 hover:border-white/20'
      }`}
    >
      {children}
    </button>
  )
}
