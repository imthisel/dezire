import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { useStore } from '../store'
import { TOPICS, allQuotes, type Shown } from '../lib/quotes'
import type { Kind } from '../lib/quoteLibrary'
import { QuoteGrid } from './QuoteCards'

/*
 * Motivation → All quotes: every quote in one place, by where it's from and what it's about, to read, change or hide.
 */

type Which = 'all' | 'mine' | Kind
const WHICH: { id: Which; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'words', label: 'Words' },
  { id: 'books', label: 'Books' },
  { id: 'bible', label: 'Bible' },
  { id: 'mine', label: 'Mine' },
]
type State = 'edited' | 'hidden'

export const has = (q: Shown, words: string) => `${q.text} ${q.by} ${q.book} ${q.label} ${q.context}`.toLowerCase().replace(/’/g, "'").includes(words)
export const searchWords = (typed: string) => typed.trim().toLowerCase().replace(/’/g, "'")

export function QuoteBrowser({ onOpen }: { onOpen: (id: string) => void }) {
  const quotes = useStore((s) => s.quotes)
  const all = useMemo(() => allQuotes(quotes), [quotes])
  const [which, setWhich] = useState<Which>('all')
  const [topic, setTopic] = useState('all')
  const [state, setState] = useState<State | null>(null)
  const [find, setFind] = useState('')
  const words = useDeferredValue(searchWords(find))

  const edited = all.filter((q) => q.edited).length
  const hidden = all.filter((q) => q.hidden).length
  // The last one put back (or reset) takes its filter with it.
  if ((state === 'edited' && !edited) || (state === 'hidden' && !hidden)) setState(null)
  const only = state
  const shown = useMemo(
    () => all.filter((q) => (which === 'all' || q.kind === which) && (topic === 'all' || q.topic === topic) && (!only || q[only]) && (!words || has(q, words))),
    [all, which, topic, only, words],
  )
  const groups = useMemo(() => {
    const by = new Map<string, Shown[]>()
    for (const q of shown) by.set(q.label, [...(by.get(q.label) ?? []), q])
    return [...by]
  }, [shown])
  const count = (w: Which) => (w === 'all' ? all.length : all.filter((q) => q.kind === w).length)
  const tabs = WHICH.filter((w) => w.id !== 'mine' || quotes.mine.length > 0)

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Show"
            value={which}
            onPick={(w) => {
              setWhich(w)
              setTopic('all')
              setState(null)
            }}
            options={tabs.map((w) => ({ ...w, n: count(w.id) }))}
          />
          <SearchBox value={find} onChange={setFind} placeholder="Search words, books, verses…" />
        </div>
        <ChipRow label="Narrow down">
          {which !== 'all' && which !== 'mine' && [{ id: 'all', label: 'Everything', color: '' }, ...TOPICS[which]].map((t) => <Chip key={t.id} on={topic === t.id} onClick={() => setTopic(t.id)} color={t.color} label={t.label} />)}
          {edited > 0 && <Chip on={only === 'edited'} onClick={() => setState(only === 'edited' ? null : 'edited')} label={`Edited ${edited}`} />}
          {hidden > 0 && <Chip on={only === 'hidden'} onClick={() => setState(only === 'hidden' ? null : 'hidden')} label={`Hidden ${hidden}`} />}
        </ChipRow>
      </div>

      {!shown.length && (
        <p className="py-16 text-center text-sm text-zinc-500">
          {find.trim() ? `Nothing matches “${find.trim()}”.` : 'Nothing here with these filters.'}{' '}
          <button
            onClick={() => {
              setFind('')
              setState(null)
              setTopic('all')
            }}
            className="font-medium text-zinc-200 underline decoration-white/20 underline-offset-4 hover:decoration-white/60"
          >
            Show everything
          </button>
        </p>
      )}
      {groups.map(([label, list]) => (
        <section key={label} aria-label={label} className="pb-4 [contain-intrinsic-size:auto_600px] [content-visibility:auto]">
          <h3 className="mb-3 flex items-center gap-2.5 px-1 text-[15px] font-semibold text-white">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: list[0].color }} />
            {label}
            <span className="text-[13px] font-normal tabular-nums text-zinc-500">{list.length}</span>
          </h3>
          <QuoteGrid list={list} onOpen={onOpen} topic={false} />
        </section>
      ))}
    </div>
  )
}

// ---- Parts shared with the shuffle ----

/** One of a few, side by side. Slides sideways on a screen too narrow for it. */
export function Segmented<T extends string>({ label, value, onPick, options }: { label: string; value: T; onPick: (v: T) => void; options: { id: T; label: string; n?: number }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="scrollbar-none flex w-full max-w-full overflow-x-auto rounded-xl border border-white/[0.08] bg-white/[0.02] p-1 sm:w-auto">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onPick(o.id)}
          className={`h-8 flex-1 whitespace-nowrap rounded-lg px-2 text-[13px] font-medium transition sm:px-3 ${value === o.id ? 'bg-white/[0.09] text-white' : 'text-zinc-500 hover:text-zinc-200'}`}
        >
          {o.label}
          {o.n !== undefined && <span className="ml-1.5 hidden text-xs font-normal tabular-nums text-zinc-500 min-[430px]:inline">{o.n}</span>}
        </button>
      ))}
    </div>
  )
}

/** A row of chips: slides sideways on phones, wraps on bigger screens. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="scrollbar-none -mx-4 flex min-w-0 gap-1.5 self-stretch overflow-x-auto px-4 empty:hidden sm:mx-0 sm:flex-wrap sm:px-0">
      {children}
    </div>
  )
}

export function Chip({ on, onClick, label, color }: { on: boolean; onClick: () => void; label: string; color?: string }) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition ${
        on ? 'border-white/25 bg-white/[0.08] text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
      }`}
    >
      {color && <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
      {label}
    </button>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block min-w-0 flex-[1_1_14rem] sm:ml-auto sm:max-w-xs">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search quotes"
        placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-white/10 bg-black/30 pl-9 pr-9 text-base text-white outline-none transition placeholder:text-zinc-500 focus:border-brand-400/60 focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-zinc-500 hover:bg-white/10 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </label>
  )
}
