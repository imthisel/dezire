/*
 * Motivation (Time → Motivation): words to shuffle through, from the ready-made ones (lib/quoteLibrary: everyday words, books
 * and the Bible), your own, or all of them, and the ones you marked as favorites. Only yours, the list of favorites and what
 * you changed about the ready-made ones are saved with the account.
 */
import { BIBLE_TOPICS } from './quoteBible'
import { BOOK_TOPICS } from './quoteBooks'
import { READY, THEMES, hash, type Kind, type ReadyQuote } from './quoteLibrary'

/** One you wrote. */
export interface MyQuote {
  id: string
  text: string
  /** Who said it ('' = nobody in particular) */
  by: string
  createdAt: number
}
/** A favorite: the id of a ready-made one or one of yours, and when it was marked. */
export interface FavQuote {
  id: string
  at: number
}
/** What you changed about a ready-made one: only the parts that are different. `hidden`: it doesn't come up any more. */
export interface QuoteEdit extends Partial<QuoteText> {
  id: string
  hidden?: boolean
}
export interface Quotes {
  mine: MyQuote[]
  favs: FavQuote[]
  edits: QuoteEdit[]
}
export const EMPTY_QUOTES: Quotes = { mine: [], favs: [], edits: [] }

/** The parts of a quote that can be typed. */
export interface QuoteText {
  text: string
  by: string
  book: string
  context: string
}

export const MAX_QUOTE = 600
export const MAX_QUOTE_BY = 80
export const MAX_QUOTE_CONTEXT = 500

/** Any quote, as it's shown: with your changes in it. */
export interface Shown extends QuoteText {
  id: string
  kind: Kind | 'mine'
  topic: string
  /** Where it's from, in words and as a color: “Books · Habits” */
  label: string
  color: string
  edited?: boolean
  hidden?: boolean
}

const MINE_COLOR = '#5b8cff'
export const KIND_LABEL: Record<Shown['kind'], string> = { words: 'Words', books: 'Books', bible: 'Bible', mine: 'Written by you' }
/** The groups in each kind of ready-made words. */
export const TOPICS: Record<Kind, { id: string; label: string; color: string }[]> = { words: THEMES, books: BOOK_TOPICS, bible: BIBLE_TOPICS }

const READY_BY_ID = new Map(READY.map((q) => [q.id, q]))
const PARTS = ['text', 'by', 'book', 'context'] as const

const asMine = (q: MyQuote): Shown => ({ id: q.id, kind: 'mine', topic: 'mine', text: q.text, by: q.by, book: '', context: '', label: KIND_LABEL.mine, color: MINE_COLOR })
function asShown(r: ReadyQuote, edit: QuoteEdit | undefined): Shown {
  const topic = TOPICS[r.kind].find((t) => t.id === r.topic)!
  return {
    id: r.id, kind: r.kind, topic: r.topic,
    text: edit?.text ?? r.text, by: edit?.by ?? r.by, book: edit?.book ?? r.book ?? '', context: edit?.context ?? r.context ?? '',
    label: r.kind === 'words' ? topic.label : `${KIND_LABEL[r.kind]} · ${topic.label}`, color: topic.color,
    edited: !!edit && PARTS.some((p) => edit[p] !== undefined), hidden: edit?.hidden,
  }
}
export function findQuote(q: Quotes, id: string | undefined): Shown | undefined {
  if (!id) return undefined
  const ready = READY_BY_ID.get(id)
  if (ready) return asShown(ready, q.edits.find((e) => e.id === id))
  const mine = q.mine.find((m) => m.id === id)
  return mine && asMine(mine)
}
/** Every quote there is: yours first, then the ready-made ones by kind and topic. The hidden ones are in it too. */
export function allQuotes(q: Quotes): Shown[] {
  const edits = new Map(q.edits.map((e) => [e.id, e]))
  return [...q.mine.map(asMine), ...READY.map((r) => asShown(r, edits.get(r.id)))]
}
/** Favorites, the latest first. */
export const favorites = (q: Quotes): Shown[] => [...q.favs].sort((a, b) => b.at - a.at).flatMap((f) => findQuote(q, f.id) ?? [])
export const isFav = (q: Quotes, id: string) => q.favs.some((f) => f.id === id)

// ---- Changes (each returns a new Quotes) ----

const clean = (text: string, by: string) => ({ text: text.trim().slice(0, MAX_QUOTE), by: by.trim().replace(/^[-–—~]\s*/, '').slice(0, MAX_QUOTE_BY) })

export const addQuote = (q: Quotes, id: string, text: string, by: string): Quotes => ({ ...q, mine: [{ id, ...clean(text, by), createdAt: Date.now() }, ...q.mine] })
export const editQuote = (q: Quotes, id: string, text: string, by: string): Quotes => ({ ...q, mine: q.mine.map((m) => (m.id === id ? { ...m, ...clean(text, by) } : m)) })
export const removeQuote = (q: Quotes, id: string): Quotes => ({ ...q, mine: q.mine.filter((m) => m.id !== id), favs: q.favs.filter((f) => f.id !== id) })
export const toggleFav = (q: Quotes, id: string): Quotes => ({ ...q, favs: isFav(q, id) ? q.favs.filter((f) => f.id !== id) : [...q.favs, { id, at: Date.now() }] })

const withEdit = (q: Quotes, edit: QuoteEdit): Quotes => {
  const rest = q.edits.filter((e) => e.id !== edit.id)
  const says = edit.hidden || PARTS.some((p) => edit[p] !== undefined)
  return { ...q, edits: says ? [...rest, edit] : rest }
}
/** Changes a ready-made one. Only what's different from the original is kept, so typing the original back undoes it. */
export function editReady(q: Quotes, id: string, next: QuoteText): Quotes {
  const r = READY_BY_ID.get(id)
  if (!r || !next.text.trim()) return q
  const typed: QuoteText = { ...clean(next.text, next.by), book: next.book.trim().slice(0, MAX_QUOTE_BY), context: next.context.trim().slice(0, MAX_QUOTE_CONTEXT) }
  const edit: QuoteEdit = { id, ...(q.edits.find((e) => e.id === id)?.hidden ? { hidden: true } : {}) }
  for (const p of PARTS) if (typed[p] !== (r[p] ?? '')) edit[p] = typed[p]
  return withEdit(q, edit)
}
/** A ready-made one the way it came. */
export const resetReady = (q: Quotes, id: string): Quotes => withEdit(q, { id, ...(q.edits.find((e) => e.id === id)?.hidden ? { hidden: true } : {}) })
/** Takes a ready-made one out of the shuffle, or puts it back. It stays in All quotes, and in favorites if it's one. */
export function hideReady(q: Quotes, id: string, hidden: boolean): Quotes {
  const { hidden: _was, ...edit } = q.edits.find((e) => e.id === id) ?? { id }
  return withEdit(q, hidden ? { ...edit, hidden } : edit)
}

// ---- Shuffling ----

export type Source = 'both' | 'ready' | 'books' | 'bible' | 'mine' | 'favorites'
export const SOURCES: Source[] = ['both', 'ready', 'books', 'bible', 'mine', 'favorites']
/** The groups a source can be narrowed down to. Mixed goes by the everyday words' themes, which books and verses have too. */
export const topicsOf = (s: Source) => (s === 'both' || s === 'ready' ? TOPICS.words : s === 'books' || s === 'bible' ? TOPICS[s] : [])
const KIND_OF: Partial<Record<Source, Kind>> = { ready: 'words', books: 'books', bible: 'bible' }

/** What there is to shuffle through: yours apart from the rest, so yours aren't lost among hundreds. */
export interface Pool {
  mine: string[]
  rest: string[]
}
/** `topic`: one of topicsOf(source), or 'all'. */
export function poolOf(q: Quotes, source: Source, topic: string): Pool {
  if (source === 'favorites') return { mine: [], rest: favorites(q).map((f) => f.id) }
  const mine = q.mine.map((m) => m.id)
  if (source === 'mine') return { mine, rest: [] }
  const hidden = new Set(q.edits.filter((e) => e.hidden).map((e) => e.id))
  const kind = KIND_OF[source]
  const fits = (r: ReadyQuote) => (!kind || r.kind === kind) && (topic === 'all' || (kind ? r.topic : r.theme) === topic) && !hidden.has(r.id)
  return { mine: kind ? [] : mine, rest: READY.filter(fits).map((r) => r.id) }
}

/** The day's own pick: the same all day, another one tomorrow. Hiding or writing others doesn't change it. */
export function pickOfDay(pool: Pool, day: string): string | undefined {
  const all = pool.rest.length ? pool.rest : pool.mine
  let best: string | undefined
  let top = -1
  for (const id of all) {
    const h = hash(`${id} ${day}`)
    if (h > top) (top = h), (best = id)
  }
  return best
}

/**
 * Another one at random. Nothing comes back until the rest of its group has been seen (`seen` keeps track, and is changed
 * here). When mixed, yours come up more than their share: about 1 in 12 with one written, up to 1 in 3.
 */
export function pickNext(pool: Pool, current: string | undefined, seen: Set<string>): string | undefined {
  const { mine, rest } = pool
  const share = mine.length / (mine.length + rest.length || 1)
  const useMine = mine.length > 0 && (!rest.length || Math.random() < Math.max(share, Math.min(1 / 3, mine.length / 12)))
  const draw = (group: string[]) => {
    const others = group.filter((id) => id !== current)
    let left = others.filter((id) => !seen.has(id))
    if (!left.length) {
      for (const id of group) seen.delete(id)
      left = others
    }
    return left[Math.floor(Math.random() * left.length)]
  }
  const id = useMine ? (draw(mine) ?? draw(rest)) : (draw(rest) ?? draw(mine))
  if (id) seen.add(id)
  return id ?? current
}

// ---- Loading ----

/** Cleans up what's in a backup file, the cloud or this device. Favorites and changes this version doesn't know the quote of are kept. */
export function parseQuotes(raw: unknown): Quotes {
  if (!raw || typeof raw !== 'object') return EMPTY_QUOTES
  const r = raw as { mine?: unknown; favs?: unknown; edits?: unknown }
  const list = (v: unknown) => {
    const seen = new Set<string>()
    return (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> & { id: string } => {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || seen.has(x.id)) return false
      seen.add(x.id)
      return true
    })
  }
  return {
    mine: list(r.mine)
      .filter((x) => typeof x.text === 'string' && !!x.text.trim())
      .map((x) => ({ id: x.id, ...clean(x.text as string, typeof x.by === 'string' ? x.by : ''), createdAt: Number(x.createdAt) || 0 })),
    favs: list(r.favs).map((x) => ({ id: x.id, at: Number(x.at) || 0 })),
    edits: list(r.edits).flatMap((x) => {
      const edit: QuoteEdit = { id: x.id, ...(x.hidden === true ? { hidden: true } : {}) }
      for (const p of PARTS) {
        const v = x[p]
        if (typeof v === 'string' && (p !== 'text' || v.trim())) edit[p] = v.slice(0, p === 'text' ? MAX_QUOTE : p === 'context' ? MAX_QUOTE_CONTEXT : MAX_QUOTE_BY)
      }
      return Object.keys(edit).length > 1 ? [edit] : []
    }),
  }
}
