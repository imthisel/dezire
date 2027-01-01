/*
 * Motivation (Time → Motivation): words to shuffle through, from the ready-made ones (lib/quoteLibrary), your own, or both,
 * and the ones you marked as favorites. Only yours and the list of favorites are saved with the account.
 */
import { READY, THEMES, hash, type ThemeId } from './quoteLibrary'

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
export interface Quotes {
  mine: MyQuote[]
  favs: FavQuote[]
}
export const EMPTY_QUOTES: Quotes = { mine: [], favs: [] }

export const MAX_QUOTE = 600
export const MAX_QUOTE_BY = 80

/** Any quote, as it's shown. `theme`: null for yours. */
export interface Shown {
  id: string
  text: string
  by: string
  theme: ThemeId | null
}

const READY_BY_ID = new Map(READY.map((q) => [q.id, q]))
export const themeOf = (id: ThemeId | null) => THEMES.find((t) => t.id === id)

const asShown = (q: MyQuote): Shown => ({ id: q.id, text: q.text, by: q.by, theme: null })
export function findQuote(q: Quotes, id: string | undefined): Shown | undefined {
  if (!id) return undefined
  const ready = READY_BY_ID.get(id)
  if (ready) return ready
  const mine = q.mine.find((m) => m.id === id)
  return mine && asShown(mine)
}
/** Favorites, the latest first. */
export const favorites = (q: Quotes): Shown[] => [...q.favs].sort((a, b) => b.at - a.at).flatMap((f) => findQuote(q, f.id) ?? [])
export const isFav = (q: Quotes, id: string) => q.favs.some((f) => f.id === id)

// ---- Changes (each returns a new Quotes) ----

const clean = (text: string, by: string) => ({ text: text.trim().slice(0, MAX_QUOTE), by: by.trim().replace(/^[-–—~]\s*/, '').slice(0, MAX_QUOTE_BY) })

export const addQuote = (q: Quotes, id: string, text: string, by: string): Quotes => ({ ...q, mine: [{ id, ...clean(text, by), createdAt: Date.now() }, ...q.mine] })
export const editQuote = (q: Quotes, id: string, text: string, by: string): Quotes => ({ ...q, mine: q.mine.map((m) => (m.id === id ? { ...m, ...clean(text, by) } : m)) })
export const removeQuote = (q: Quotes, id: string): Quotes => ({ mine: q.mine.filter((m) => m.id !== id), favs: q.favs.filter((f) => f.id !== id) })
export const toggleFav = (q: Quotes, id: string): Quotes => ({ ...q, favs: isFav(q, id) ? q.favs.filter((f) => f.id !== id) : [...q.favs, { id, at: Date.now() }] })

// ---- Shuffling ----

export type Source = 'both' | 'ready' | 'mine' | 'favorites'
export const SOURCES: Source[] = ['both', 'ready', 'mine', 'favorites']
export type Theme = ThemeId | 'all'
export const THEME_IDS: Theme[] = ['all', ...THEMES.map((t) => t.id)]

/** What there is to shuffle through: yours apart from the rest, so yours aren't lost among hundreds. */
export interface Pool {
  mine: string[]
  rest: string[]
}
export function poolOf(q: Quotes, source: Source, theme: Theme): Pool {
  if (source === 'favorites') return { mine: [], rest: favorites(q).map((f) => f.id) }
  return {
    mine: source === 'ready' ? [] : q.mine.map((m) => m.id),
    rest: source === 'mine' ? [] : READY.filter((r) => theme === 'all' || r.theme === theme).map((r) => r.id),
  }
}

/** The day's own pick: the same all day, another one tomorrow. */
export function pickOfDay(pool: Pool, day: string): string | undefined {
  const all = pool.rest.length ? pool.rest : pool.mine
  return all[hash(day) % all.length]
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

/** Cleans up what's in a backup file, the cloud or this device. Favorites this version doesn't know are kept. */
export function parseQuotes(raw: unknown): Quotes {
  if (!raw || typeof raw !== 'object') return EMPTY_QUOTES
  const r = raw as { mine?: unknown; favs?: unknown }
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
  }
}
