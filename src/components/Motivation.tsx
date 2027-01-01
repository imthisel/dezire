import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, Copy, Heart, PanelBottom, PenLine, Pencil, Plus, Quote, Search, Shuffle, Trash2, X } from 'lucide-react'
import { useStore } from '../store'
import { uid } from '../lib/school'
import { todayKey } from '../lib/expenses'
import { THEMES } from '../lib/quoteLibrary'
import {
  MAX_QUOTE, MAX_QUOTE_BY, SOURCES, THEME_IDS, addQuote, editQuote, favorites, findQuote, isFav, pickNext, pickOfDay, poolOf, removeQuote, themeOf, toggleFav,
  type Shown, type Source, type Theme,
} from '../lib/quotes'
import { create } from '../lib/createStore'
import { oneOf, useView } from '../views'
import { toast } from '../toast'
import { card } from './Dashboard'

/*
 * Motivation (Time → Motivation): one line at a time, big, shuffled from the ready-made words, your own, or both. The
 * ones worth keeping go to Favorites. What's on screen stays while the app is open; only your words and favorites are saved.
 */

const store = useStore.getState
type Tab = 'shuffle' | 'mine' | 'favorites'

/** What's been shown since the app was opened, and which of them is on screen. */
const useTrail = create<{ ids: string[]; at: number }>(() => ({ ids: [], at: -1 }))
const seen = new Set<string>()
const TRAIL_MAX = 100

/** Puts one on screen (it can be gone back from). `from`: what was there, when that was the day's pick. */
function show(id: string, from?: string) {
  const { ids, at } = useTrail.getState()
  const before = at < 0 && from && from !== id ? [from] : ids.slice(0, at + 1)
  const next = [...before, id].slice(-TRAIL_MAX)
  useTrail.setState({ ids: next, at: next.length - 1 })
}

function favorite(q: Shown) {
  const was = isFav(store().quotes, q.id)
  store().changeQuotes((s) => toggleFav(s, q.id))
  if (was) toast.undo('Removed from favorites.', () => store().changeQuotes((s) => (isFav(s, q.id) ? s : toggleFav(s, q.id))))
}

async function copy(q: Shown) {
  try {
    await navigator.clipboard.writeText(q.by ? `“${q.text}”\n— ${q.by}` : q.text)
    toast.success('Copied.')
  } catch {
    toast.error('Couldn’t copy it. Select the text and copy it instead.')
  }
}

export function Motivation() {
  const quotes = useStore((s) => s.quotes)
  const [tab, setTab] = useState<Tab>('shuffle')
  const favs = useMemo(() => favorites(quotes), [quotes])
  const open = (id: string) => {
    show(id)
    setTab('shuffle')
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 shadow-lg shadow-brand-500/25">
            <Quote className="h-5 w-5 text-white" strokeWidth={2.5} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Motivation</h2>
            <p className="text-[13px] leading-snug text-zinc-400 sm:text-sm">The right words, when you need them.</p>
          </div>
        </div>
        <AddToDock />
        <div role="tablist" aria-label="Motivation" className="flex w-full rounded-xl border border-white/[0.08] bg-white/[0.02] p-1 sm:w-auto">
          <TabButton on={tab === 'shuffle'} onClick={() => setTab('shuffle')} icon={Shuffle} label="Shuffle" />
          <TabButton on={tab === 'mine'} onClick={() => setTab('mine')} icon={PenLine} label="My words" n={quotes.mine.length} />
          <TabButton on={tab === 'favorites'} onClick={() => setTab('favorites')} icon={Heart} label="Favorites" n={favs.length} />
        </div>
      </div>

      {tab === 'shuffle' && <Shuffler onWrite={() => setTab('mine')} />}
      {tab === 'mine' && <Mine onOpen={open} />}
      {tab === 'favorites' && <Favorites list={favs} onOpen={open} onShuffle={() => setTab('shuffle')} />}
    </div>
  )
}

function TabButton({ on, onClick, icon: Icon, label, n }: { on: boolean; onClick: () => void; icon: typeof Heart; label: string; n?: number }) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition sm:flex-none ${on ? 'bg-white/[0.09] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
    >
      <Icon className="hidden h-3.5 w-3.5 min-[400px]:block" /> {label}
      {!!n && <span className="text-xs tabular-nums text-zinc-500">{n}</span>}
    </button>
  )
}

/** On computers: puts this page in the bar at the bottom (and turns the bar on), while it isn't there. */
function AddToDock() {
  const there = useStore((s) => s.prefs.dock && s.prefs.tabBar.includes('quotes'))
  if (there) return null
  return (
    <button
      onClick={() => {
        const { prefs, setPrefs } = store()
        setPrefs({ dock: true, tabBar: prefs.tabBar.includes('quotes') ? prefs.tabBar : [...prefs.tabBar, 'quotes'] })
        toast.success('Motivation is in the bar at the bottom.')
      }}
      className="hidden h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200 sm:inline-flex"
    >
      <PanelBottom className="h-4 w-4" /> Add to bottom bar
    </button>
  )
}

// ---- Shuffle ----

const SOURCE_LABEL: Record<Source, string> = { both: 'Mixed', ready: 'Ready-made', mine: 'Mine', favorites: 'Favorites' }

/** Big for a few words, smaller for a paragraph, so any length fits well. */
const sizeOf = (n: number) =>
  n < 50 ? 'text-3xl sm:text-5xl' : n < 110 ? 'text-[1.65rem] sm:text-[2.5rem]' : n < 220 ? 'text-xl sm:text-3xl' : 'text-lg sm:text-2xl'

function Shuffler({ onWrite }: { onWrite: () => void }) {
  const quotes = useStore((s) => s.quotes)
  const [source, setSource] = useView<Source>('quotes-source', 'both', oneOf(SOURCES))
  const [theme, setTheme] = useView<Theme>('quotes-theme', 'all', oneOf(THEME_IDS))
  const { ids, at } = useTrail()
  const pool = useMemo(() => poolOf(quotes, source, theme), [quotes, source, theme])
  const empty = !pool.mine.length && !pool.rest.length

  // What was last shuffled to (unless it's been deleted), or the day's pick.
  const last = findQuote(quotes, ids[at])
  const q = last ?? findQuote(quotes, pickOfDay(pool, todayKey()))

  const shuffle = () => {
    const id = pickNext(pool, q?.id, seen)
    if (id && id !== q?.id) show(id, q?.id)
  }
  const back = () => at > 0 && useTrail.setState({ at: at - 1 })

  /** After picking what to shuffle: if what's on screen isn't part of it, one that is. */
  function refit(nextSource: Source, nextTheme: Theme) {
    const p = poolOf(quotes, nextSource, nextTheme)
    if (!last || p.mine.includes(last.id) || p.rest.includes(last.id)) return
    const id = pickNext(p, undefined, seen)
    if (id) show(id)
  }

  // Space or → for another, ← for the one before, F to keep it (not while typing or with a window open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || store().modal || document.querySelector('[role="dialog"]')) return
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === ' ' && el.closest('button, a')) return
      if (e.key === ' ' || e.key === 'ArrowRight') shuffle()
      else if (e.key === 'ArrowLeft') back()
      else if (e.key.toLowerCase() === 'f' && q && !empty) favorite(q)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const look = themeOf(q?.theme ?? null)
  const color = look?.color ?? '#5b8cff'
  const fav = !!q && isFav(quotes, q.id)
  const alone = pool.mine.length + pool.rest.length < 2

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:items-start">
        <div role="radiogroup" aria-label="Shuffle from" className="flex shrink-0 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
          {SOURCES.map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={source === s}
              onClick={() => {
                setSource(s)
                refit(s, theme)
              }}
              className={`h-8 flex-1 whitespace-nowrap rounded-lg px-2 text-[13px] font-medium transition sm:px-3 ${source === s ? 'bg-white/[0.09] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              {SOURCE_LABEL[s]}
            </button>
          ))}
        </div>
        {(source === 'both' || source === 'ready') && (
          <div role="radiogroup" aria-label="Kind of ready-made words" className="scrollbar-none -mx-4 flex min-w-0 gap-1.5 self-stretch overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            {[{ id: 'all' as const, label: 'Everything', color: '' }, ...THEMES].map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={theme === t.id}
                onClick={() => {
                  setTheme(t.id)
                  refit(source, t.id)
                }}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition ${
                  theme === t.id ? 'border-white/25 bg-white/[0.08] text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                }`}
              >
                {t.color && <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: t.color }} />}
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {empty || !q ? (
        <Empty
          icon={source === 'favorites' ? Heart : PenLine}
          title={source === 'favorites' ? 'No favorites yet' : 'Nothing of yours yet'}
          text={source === 'favorites' ? 'Tap the heart on any words you want to keep, and shuffle just those here.' : 'Write the lines that keep you going, and they’ll come up here.'}
        >
          {source === 'favorites' ? (
            <Primary onClick={() => setSource('both')} icon={Shuffle} label="Find some" />
          ) : (
            <Primary onClick={onWrite} icon={PenLine} label="Write your own" />
          )}
        </Empty>
      ) : (
        <section className={`${card} relative flex min-h-[22rem] flex-col overflow-hidden rounded-3xl sm:min-h-[30rem]`}>
          <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[80%] -translate-x-1/2 rounded-full opacity-[0.16] blur-3xl transition-colors duration-700" style={{ background: color }} />
          <div className="relative flex items-center justify-between gap-3 px-5 pt-5 text-xs font-medium sm:px-7 sm:pt-6">
            <span className="inline-flex min-w-0 items-center gap-2 text-zinc-300">
              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
              <span className="truncate">{look?.label ?? 'Written by you'}</span>
            </span>
            {!last && <span className="shrink-0 text-zinc-500">Today’s words</span>}
          </div>

          <div aria-live="polite" className="relative flex flex-1 items-center justify-center px-5 py-8 sm:px-14">
            <figure key={q.id} className="animate-rise w-full max-w-4xl text-center">
              <blockquote className={`whitespace-pre-line text-balance break-words font-semibold leading-[1.25] tracking-tight text-white ${sizeOf(q.text.length)}`}>{q.text}</blockquote>
              {q.by && <figcaption className="mt-5 break-words text-sm text-zinc-400 sm:text-base">{q.by}</figcaption>}
            </figure>
          </div>

          <div className="relative flex items-center justify-center gap-2 px-4 pb-6 sm:gap-3 sm:pb-8">
            <RoundButton label="The one before" onClick={back} disabled={at < 1}>
              <ArrowLeft className="h-5 w-5" />
            </RoundButton>
            <RoundButton label={fav ? 'Remove from favorites' : 'Add to favorites'} pressed={fav} onClick={() => favorite(q)}>
              <Heart key={String(fav)} className={`h-5 w-5 ${fav ? 'animate-pop fill-rose-400 text-rose-400' : ''}`} />
            </RoundButton>
            <button
              onClick={shuffle}
              disabled={alone && pool.mine.concat(pool.rest)[0] === q.id}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-zinc-900 shadow-lg shadow-black/30 transition hover:bg-zinc-200 active:scale-[0.97] disabled:opacity-40 sm:px-8"
            >
              <Shuffle className="h-[18px] w-[18px]" strokeWidth={2.4} /> Shuffle
            </button>
            <RoundButton label="Copy" onClick={() => void copy(q)}>
              <Copy className="h-[18px] w-[18px]" />
            </RoundButton>
            <RoundButton label="Write your own" onClick={onWrite}>
              <PenLine className="h-[18px] w-[18px]" />
            </RoundButton>
          </div>
          <p className="relative hidden pb-5 text-center text-xs text-zinc-600 [@media(hover:hover)]:sm:block">Space to shuffle · ← to go back · F to favorite</p>
        </section>
      )}
    </div>
  )
}

function RoundButton({ label, onClick, disabled, pressed, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white active:scale-90 disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  )
}

function Primary({ onClick, icon: Icon, label }: { onClick: () => void; icon: typeof Heart; label: string }) {
  return (
    <button onClick={onClick} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-400 active:scale-[0.98]">
      <Icon className="h-4 w-4" /> {label}
    </button>
  )
}

function Empty({ icon: Icon, title, text, children }: { icon: typeof Heart; title: string; text: string; children?: ReactNode }) {
  return (
    <section className={`${card} flex flex-col items-center px-6 py-14 text-center`}>
      <Icon className="h-7 w-7 text-zinc-500" />
      <p className="mt-3 text-base font-semibold text-white">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-zinc-400">{text}</p>
      {children && <div className="mt-5">{children}</div>}
    </section>
  )
}

// ---- Your own ----

function Mine({ onOpen }: { onOpen: (id: string) => void }) {
  const mine = useStore((s) => s.quotes.mine)
  const list = mine.map((m): Shown => ({ id: m.id, text: m.text, by: m.by, theme: null }))
  return (
    <div className="space-y-4">
      <section className={`${card} p-3 sm:p-4`}>
        <QuoteForm
          save="Add"
          onSave={(text, by) => store().changeQuotes((q) => addQuote(q, uid(), text, by))}
        />
      </section>
      {list.length === 0 ? (
        <Empty icon={PenLine} title="Your own words go here" text="A promise to yourself, something someone once told you, a line from a song. They’ll come up when you shuffle." />
      ) : (
        <QuoteList list={list} onOpen={onOpen} editable />
      )}
    </div>
  )
}

/** Writing one, or changing it. Enter saves; Shift + Enter starts a new line. */
function QuoteForm({ text: text0 = '', by: by0 = '', save, onSave, onCancel }: { text?: string; by?: string; save: string; onSave: (text: string, by: string) => void; onCancel?: () => void }) {
  const [text, setText] = useState(text0)
  const [by, setBy] = useState(by0)
  const submit = () => {
    if (!text.trim()) return
    onSave(text, by)
    setText('')
    setBy('')
  }
  const field = 'w-full rounded-xl border border-white/10 bg-black/30 px-3.5 text-white outline-none transition placeholder:text-zinc-500 hover:border-white/20 focus:border-brand-400/60 focus:ring-2 focus:ring-brand-500/20'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onCancel) onCancel()
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (e.target as HTMLElement).tagName === 'TEXTAREA') {
          e.preventDefault()
          submit()
        }
      }}
      className="space-y-2"
    >
      <textarea
        autoFocus={!!onCancel}
        rows={2}
        maxLength={MAX_QUOTE}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Your words"
        placeholder="Write the words you want to hear…"
        className={`${field} field-sizing-content block max-h-60 min-h-[4.5rem] resize-none py-2.5 text-base leading-relaxed`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <input value={by} maxLength={MAX_QUOTE_BY} onChange={(e) => setBy(e.target.value)} aria-label="Who said it (optional)" placeholder="Who said it (optional)" className={`${field} h-10 min-w-0 flex-[1_1_9rem] text-sm`} />
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-10 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
            Cancel
          </button>
        )}
        <button disabled={!text.trim()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-400 active:scale-[0.98] disabled:opacity-40">
          {onCancel ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <Plus className="h-4 w-4" strokeWidth={2.5} />} {save}
        </button>
      </div>
    </form>
  )
}

// ---- Favorites ----

function Favorites({ list, onOpen, onShuffle }: { list: Shown[]; onOpen: (id: string) => void; onShuffle: () => void }) {
  const [, setSource] = useView<Source>('quotes-source', 'both', oneOf(SOURCES))
  if (!list.length)
    return (
      <Empty icon={Heart} title="No favorites yet" text="Tap the heart on any words you want to keep. They’ll all be here.">
        <Primary onClick={onShuffle} icon={Shuffle} label="Start shuffling" />
      </Empty>
    )
  return (
    <QuoteList
      list={list}
      onOpen={onOpen}
      action={
        list.length > 1 && (
          <Primary
            icon={Shuffle}
            label="Shuffle these"
            onClick={() => {
              setSource('favorites')
              onOpen(pickNext(poolOf(store().quotes, 'favorites', 'all'), undefined, seen) ?? list[0].id)
            }}
          />
        )
      }
    />
  )
}

// ---- A list of them ----

function QuoteList({ list, onOpen, editable, action }: { list: Shown[]; onOpen: (id: string) => void; editable?: boolean; action?: ReactNode }) {
  const quotes = useStore((s) => s.quotes)
  const [find, setFind] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const searchable = list.length > 8
  const words = searchable ? find.trim().toLowerCase() : ''
  const shown = words ? list.filter((q) => `${q.text} ${q.by}`.toLowerCase().includes(words)) : list
  return (
    <div className="space-y-4">
      {(searchable || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {action}
          {searchable && (
            <label className="relative block min-w-0 flex-[1_1_12rem] sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                value={find}
                onChange={(e) => setFind(e.target.value)}
                aria-label="Search these words"
                placeholder="Search"
                className="h-10 w-full rounded-xl border border-white/10 bg-black/30 pl-9 pr-9 text-sm text-white outline-none transition placeholder:text-zinc-500 focus:border-brand-400/60 focus:ring-2 focus:ring-brand-500/20"
              />
              {find && (
                <button type="button" onClick={() => setFind('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-zinc-500 hover:bg-white/10 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
          )}
        </div>
      )}
      {shown.length === 0 && <p className="px-1 text-sm text-zinc-500">Nothing matches “{find.trim()}”.</p>}
      <ul className="gap-3 sm:columns-2 xl:columns-3">
        {shown.map((q) => {
          const fav = isFav(quotes, q.id)
          const look = themeOf(q.theme)
          return (
            <li key={q.id} className={`${card} mb-3 break-inside-avoid p-4 transition hover:border-white/15`}>
              {editing === q.id ? (
                <QuoteForm
                  text={q.text}
                  by={q.by}
                  save="Save"
                  onCancel={() => setEditing(null)}
                  onSave={(text, by) => {
                    store().changeQuotes((s) => editQuote(s, q.id, text, by))
                    setEditing(null)
                  }}
                />
              ) : (
                <>
                  <button onClick={() => onOpen(q.id)} title="Show it big" className="block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60">
                    <span className="block whitespace-pre-line break-words text-[15px] font-medium leading-relaxed text-zinc-50">{q.text}</span>
                    {q.by && <span className="mt-1.5 block break-words text-[13px] text-zinc-400">{q.by}</span>}
                  </button>
                  <div className="-mb-1.5 -mr-1.5 mt-2 flex items-center">
                    <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 text-xs text-zinc-500">
                      {!editable && (
                        <>
                          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: look?.color ?? '#5b8cff' }} />
                          <span className="truncate">{look?.label ?? 'Written by you'}</span>
                        </>
                      )}
                    </span>
                    <SmallButton label="Copy" onClick={() => void copy(q)}>
                      <Copy className="h-3.5 w-3.5" />
                    </SmallButton>
                    {editable && (
                      <>
                        <SmallButton label="Edit" onClick={() => setEditing(q.id)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </SmallButton>
                        <SmallButton label="Delete" onClick={() => remove(q.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </SmallButton>
                      </>
                    )}
                    <SmallButton label={fav ? 'Remove from favorites' : 'Add to favorites'} pressed={fav} onClick={() => favorite(q)}>
                      <Heart className={`h-4 w-4 ${fav ? 'fill-rose-400 text-rose-400' : ''}`} />
                    </SmallButton>
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function SmallButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} aria-pressed={pressed} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/10 hover:text-white active:scale-90">
      {children}
    </button>
  )
}

/** Deletes one of yours (from favorites too), with Undo. */
function remove(id: string) {
  const { quotes, changeQuotes } = store()
  const gone = quotes.mine.find((m) => m.id === id)
  const fav = quotes.favs.find((f) => f.id === id)
  if (!gone) return
  changeQuotes((q) => removeQuote(q, id))
  toast.undo('Deleted.', () =>
    changeQuotes((q) => (q.mine.some((m) => m.id === id) ? q : { mine: [...q.mine, gone].sort((a, b) => b.createdAt - a.createdAt), favs: fav ? [...q.favs, fav] : q.favs })),
  )
}
