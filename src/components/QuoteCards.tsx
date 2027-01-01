import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, CircleHelp, Copy, Eye, EyeOff, Heart, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { BIBLE_VERSION } from '../lib/quoteBible'
import {
  MAX_QUOTE, MAX_QUOTE_BY, MAX_QUOTE_CONTEXT, editQuote, editReady, hideReady, isFav, removeQuote, resetReady, toggleFav,
  type QuoteText, type Shown,
} from '../lib/quotes'
import { toast } from '../toast'
import { card } from './Dashboard'

/*
 * Motivation: how a quote looks in a list, where it's from, what it means there, and changing it. Used by every tab.
 */

const store = useStore.getState
const change = (fn: Parameters<ReturnType<typeof store>['changeQuotes']>[0]) => store().changeQuotes(fn)

// ---- What can be done with one ----

export function favorite(q: Shown) {
  const was = isFav(store().quotes, q.id)
  change((s) => toggleFav(s, q.id))
  if (was) toast.undo('Removed from favorites.', () => change((s) => (isFav(s, q.id) ? s : toggleFav(s, q.id))))
}

export async function copyQuote(q: Shown) {
  const from = [q.by, q.book].filter(Boolean).join(', ')
  try {
    await navigator.clipboard.writeText(from ? `“${q.text}”\n— ${from}` : q.text)
    toast.success('Copied.')
  } catch {
    toast.error('Couldn’t copy it. Select the text and copy it instead.')
  }
}

/** Deletes one of yours (from favorites too), with Undo. */
function remove(id: string) {
  const { quotes } = store()
  const gone = quotes.mine.find((m) => m.id === id)
  const fav = quotes.favs.find((f) => f.id === id)
  if (!gone) return
  change((q) => removeQuote(q, id))
  toast.undo('Deleted.', () =>
    change((q) => (q.mine.some((m) => m.id === id) ? q : { ...q, mine: [...q.mine, gone].sort((a, b) => b.createdAt - a.createdAt), favs: fav ? [...q.favs, fav] : q.favs })),
  )
}

function hide(q: Shown) {
  change((s) => hideReady(s, q.id, !q.hidden))
  if (q.hidden) toast.success('Back in the shuffle.')
  else toast.undo('Hidden. It won’t come up when you shuffle.', () => change((s) => hideReady(s, q.id, false)))
}

// ---- Where it's from ----

/** The book and who wrote it, the verse, or who said it, with what it means there behind a question mark. */
export function Cite({ q, big }: { q: Shown; big?: boolean }) {
  if (!q.by && !q.book && !q.context) return null
  const main = q.book || q.by
  return (
    <span data-cite className={`flex flex-col ${big ? 'mt-6 items-center text-sm sm:text-base' : 'mt-2.5 text-[13px]'}`}>
      <span className={`flex max-w-full items-center gap-1 ${big ? 'justify-center' : ''}`}>
        <span className={`min-w-0 break-words ${q.book || q.kind === 'bible' ? 'font-medium text-zinc-200' : 'text-zinc-400'}`}>{main || 'Context'}</span>
        {q.context && <ContextTip q={q} big={big} />}
      </span>
      {q.book && q.by && <span className={`break-words text-zinc-500 ${big ? 'mt-0.5 text-[13px] sm:text-sm' : ''}`}>{q.by}</span>}
    </span>
  )
}

const TIP_WIDTH = 320
const GAP = 10

/** The small question mark: what the quote is about where it comes from. Point at it, or press it to keep it open. */
function ContextTip({ q, big }: { q: Shown; big?: boolean }) {
  const [open, setOpen] = useState<'hover' | 'pinned' | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const [at, setAt] = useState<{ left: number; top: number; width: number; arrow: number; above: boolean } | null>(null)
  const close = useCallback(() => setOpen(null), [])
  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(fn, ms)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  // Under where it's from, so the quote stays readable (above when there's no room), and always inside the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !tip.current) return setAt(null)
    const b = button.current.getBoundingClientRect()
    const cite = (button.current.closest('[data-cite]') ?? button.current).getBoundingClientRect()
    const screen = document.documentElement.clientWidth
    const width = Math.min(TIP_WIDTH, screen - 24)
    const middle = b.left + b.width / 2
    const left = Math.min(Math.max(12, middle - width / 2), screen - width - 12)
    const height = tip.current.offsetHeight
    const above = cite.bottom + GAP + height + 12 > window.innerHeight && b.top > height + GAP + 12
    setAt({ left, width, above, top: above ? b.top - height - GAP : cite.bottom + GAP, arrow: middle - left })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !button.current?.contains(e.target as Node) && !tip.current?.contains(e.target as Node) && close()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', close, { passive: true, capture: true })
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', close, { capture: true })
      window.removeEventListener('resize', close)
    }
  }, [open, close])

  const hover = {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && later(() => setOpen((o) => o ?? 'hover'), open ? 0 : 120),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && later(() => setOpen((o) => (o === 'hover' ? null : o)), 220),
  }
  const id = `context-${q.id}`
  return (
    <>
      <button
        ref={button}
        type="button"
        {...hover}
        onClick={() => {
          clearTimeout(timer.current)
          setOpen((o) => (o === 'pinned' ? null : 'pinned'))
        }}
        aria-label="What it means"
        aria-expanded={!!open}
        aria-describedby={open ? id : undefined}
        className={`relative grid shrink-0 place-items-center rounded-full outline-none transition before:absolute before:-inset-2 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-400/60 ${big ? 'h-7 w-7' : 'h-6 w-6'} ${open ? 'text-white' : 'text-zinc-500'}`}
      >
        <CircleHelp className={big ? 'h-[18px] w-[18px]' : 'h-[15px] w-[15px]'} />
      </button>
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            {...hover}
            style={{ left: at?.left ?? 0, top: at?.top ?? 0, width: at?.width ?? Math.min(TIP_WIDTH, document.documentElement.clientWidth - 24), visibility: at ? undefined : 'hidden' }}
            className="animate-fade fixed z-[55] rounded-2xl border border-white/[0.12] bg-[#16181f] p-4 text-left shadow-2xl shadow-black/60"
          >
            {at && (
              <span
                aria-hidden
                style={{ left: Math.min(Math.max(20, at.arrow), at.width - 20) }}
                className={`absolute h-3 w-3 -translate-x-1/2 rotate-45 border-white/[0.12] bg-[#16181f] ${at.above ? '-bottom-[7px] border-b border-r' : '-top-[7px] border-l border-t'}`}
              />
            )}
            <p className="flex items-center gap-2 text-xs font-medium text-zinc-400">
              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: q.color }} />
              <span className="truncate">{q.kind === 'bible' ? q.by : q.book || q.by || 'Context'}</span>
            </p>
            <p className="mt-2 break-words text-sm leading-relaxed text-zinc-100">{q.context}</p>
            {q.kind === 'bible' && !q.edited && <p className="mt-2.5 text-xs text-zinc-500">{BIBLE_VERSION}</p>}
          </div>,
          document.body,
        )}
    </>
  )
}

// ---- Writing one ----

const field = 'w-full rounded-xl border border-white/10 bg-black/30 px-3.5 text-white outline-none transition placeholder:text-zinc-500 hover:border-white/20 focus:border-brand-400/60 focus:ring-2 focus:ring-brand-500/20'

/** Writing one, or changing it (`of`). Enter saves; Shift + Enter starts a new line. */
export function QuoteForm({ of, save, onSave, onCancel, onReset }: { of?: Shown; save: string; onSave: (v: QuoteText) => void; onCancel?: () => void; onReset?: () => void }) {
  const blank = { text: '', by: '', book: '', context: '' }
  const [v, setV] = useState<QuoteText>(of ? { text: of.text, by: of.by, book: of.book, context: of.context } : blank)
  const set = (patch: Partial<QuoteText>) => setV((x) => ({ ...x, ...patch }))
  const submit = () => {
    if (!v.text.trim()) return
    onSave(v)
    setV(blank)
  }
  const byLabel = of?.kind === 'books' ? 'Author' : of?.kind === 'bible' ? 'Where it is in the Bible' : 'Who said it (optional)'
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
        value={v.text}
        onChange={(e) => set({ text: e.target.value })}
        aria-label={of && of.kind !== 'mine' ? 'The quote' : 'Your words'}
        placeholder="Write the words you want to hear…"
        className={`${field} field-sizing-content block max-h-60 min-h-[4.5rem] resize-none py-2.5 text-base leading-relaxed`}
      />
      {of?.kind === 'books' && <input value={v.book} maxLength={MAX_QUOTE_BY} onChange={(e) => set({ book: e.target.value })} aria-label="Book" placeholder="Book" className={`${field} h-10 text-base sm:text-sm`} />}
      {of && of.kind !== 'mine' && (of.kind !== 'words' || of.context) && (
        <>
          <input value={v.by} maxLength={MAX_QUOTE_BY} onChange={(e) => set({ by: e.target.value })} aria-label={byLabel} placeholder={byLabel} className={`${field} h-10 text-base sm:text-sm`} />
          <textarea
            rows={2}
            maxLength={MAX_QUOTE_CONTEXT}
            value={v.context}
            onChange={(e) => set({ context: e.target.value })}
            aria-label="What it means"
            placeholder="What it means (optional)"
            className={`${field} field-sizing-content block max-h-48 min-h-[4rem] resize-none py-2.5 text-base leading-relaxed sm:text-sm`}
          />
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(!of || of.kind === 'mine' || (of.kind === 'words' && !of.context)) && (
          <input value={v.by} maxLength={MAX_QUOTE_BY} onChange={(e) => set({ by: e.target.value })} aria-label={byLabel} placeholder={byLabel} className={`${field} h-10 min-w-0 flex-[1_1_9rem] text-base sm:text-sm`} />
        )}
        {onReset && (
          <button type="button" onClick={onReset} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
            <RotateCcw className="h-3.5 w-3.5" /> Use original
          </button>
        )}
        <span className="ml-auto flex items-center gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} className="h-10 rounded-xl px-3 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
              Cancel
            </button>
          )}
          <button disabled={!v.text.trim()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-400 active:scale-[0.98] disabled:opacity-40">
            {onCancel ? <Check className="h-4 w-4" strokeWidth={2.5} /> : <Plus className="h-4 w-4" strokeWidth={2.5} />} {save}
          </button>
        </span>
      </div>
    </form>
  )
}

// ---- Cards ----

/** Cards packed in columns. `topic`: says what each one is about (not needed under a heading that does). */
export function QuoteGrid({ list, onOpen, topic = true }: { list: Shown[]; onOpen: (id: string) => void; topic?: boolean }) {
  return (
    <ul className="gap-3 sm:columns-2 xl:columns-3">
      {list.map((q) => (
        <QuoteCard key={q.id} q={q} onOpen={onOpen} topic={topic} />
      ))}
    </ul>
  )
}

function QuoteCard({ q, onOpen, topic }: { q: Shown; onOpen: (id: string) => void; topic: boolean }) {
  const fav = useStore((s) => isFav(s.quotes, q.id))
  const [editing, setEditing] = useState(false)
  const mine = q.kind === 'mine'
  const done = (fn?: () => void) => {
    fn?.()
    setEditing(false)
  }
  if (editing)
    return (
      <li className={`${card} mb-3 break-inside-avoid border-brand-400/40 p-3`}>
        <QuoteForm
          of={q}
          save="Save"
          onCancel={() => setEditing(false)}
          onSave={(v) => done(() => change((s) => (mine ? editQuote(s, q.id, v.text, v.by) : editReady(s, q.id, v))))}
          onReset={q.edited ? () => done(() => (change((s) => resetReady(s, q.id)), toast.success('Back to the original.'))) : undefined}
        />
      </li>
    )
  return (
    <li className={`${card} group relative mb-3 flex break-inside-avoid focus-within:z-10 hover:z-10 items-end gap-2 py-3.5 pl-4 pr-2 transition hover:border-white/15 ${q.hidden ? 'border-dashed' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className={q.hidden ? 'opacity-50' : ''}>
          <button onClick={() => onOpen(q.id)} title="Show it big" className="block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60">
            <span className="block whitespace-pre-line break-words text-[15px] font-medium leading-relaxed text-zinc-50">{q.text}</span>
          </button>
          <Cite q={q} />
        </div>
        {(topic || q.edited || q.hidden) && (
          <span className="mt-2.5 flex min-w-0 items-center gap-1.5 text-xs text-zinc-500">
            {topic && (
              <>
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: q.color }} />
                <span className="truncate">{q.label}</span>
              </>
            )}
            {(q.edited || q.hidden) && <span className="shrink-0 rounded-md bg-white/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-zinc-300">{q.hidden ? 'Hidden' : 'Edited'}</span>}
          </span>
        )}
        {/* Touch: a row under the words. With a mouse: on the card being pointed at, so a page of cards stays quiet.
            It hangs over the bottom edge to keep clear of the words; moved with a transform because columns would break a real overhang. */}
        <div className="-mb-1.5 -ml-2.5 mt-1 flex [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:absolute [@media(hover:hover)]:bottom-0 [@media(hover:hover)]:right-11 [@media(hover:hover)]:translate-y-5 [@media(hover:hover)]:m-0 [@media(hover:hover)]:rounded-xl [@media(hover:hover)]:border [@media(hover:hover)]:border-white/10 [@media(hover:hover)]:bg-[#16181f] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:shadow-lg [@media(hover:hover)]:shadow-black/40 [@media(hover:hover)]:transition-opacity [@media(hover:hover)]:group-focus-within:pointer-events-auto [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100">
          <SmallButton label="Copy" onClick={() => void copyQuote(q)}>
            <Copy className="h-3.5 w-3.5" />
          </SmallButton>
          <SmallButton label="Edit" onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" />
          </SmallButton>
          {mine ? (
            <SmallButton label="Delete" onClick={() => remove(q.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </SmallButton>
          ) : (
            <SmallButton label={q.hidden ? 'Put back in the shuffle' : 'Hide from the shuffle'} onClick={() => hide(q)}>
              {q.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </SmallButton>
          )}
        </div>
      </div>
      <span className="-mb-1.5">
        <SmallButton label={fav ? 'Remove from favorites' : 'Add to favorites'} pressed={fav} onClick={() => favorite(q)}>
          <Heart className={`h-4 w-4 ${fav ? 'fill-rose-400 text-rose-400' : ''}`} />
        </SmallButton>
      </span>
    </li>
  )
}

function SmallButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} aria-pressed={pressed} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-zinc-500 transition hover:bg-white/10 hover:text-white active:scale-90">
      {children}
    </button>
  )
}
