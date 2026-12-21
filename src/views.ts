import { useCallback } from 'react'
import { useStore, type State } from './store'
import { quietly } from './history'
import type { ViewValue, Views } from './lib/prefs'

/**
 * The choices pages remember (a calendar's view, the journal's layout, which side menu blocks are open…), kept with the
 * account in `prefs.views` so they're the same on every device: phone and computer, installed app and website. They're
 * saved and merged with the rest of the settings (see cloud.ts), and change on screen as soon as another device changes them.
 *
 * Only what can't mean anything on another device stays on each one (see DevicePrefs in lib/prefs.ts), plus where you
 * are right now (the page, the year, a filter) and what was last picked in a form.
 */

const views = (): Views => useStore.getState().prefs.views

/** Remembers a choice for every device. */
export function setView(name: string, value: ViewValue) {
  const cur = views()
  if (JSON.stringify(cur[name]) === JSON.stringify(value)) return
  // Not a step of Undo: it's how a page is shown, not a change to the plan.
  quietly(() => useStore.getState().setPrefs({ views: { ...views(), [name]: value } }))
}

/** A remembered choice (`fallback` when there's none yet, or it isn't one `ok` takes). */
export function readView<T extends ViewValue>(name: string, fallback: T, ok: (v: unknown) => boolean): T {
  const v = views()[name]
  return v !== undefined && ok(v) ? (v as T) : fallback
}

/** A remembered choice, kept up to date when another device changes it. */
export function useView<T extends ViewValue>(name: string, fallback: T, ok: (v: unknown) => boolean): readonly [T, (v: T) => void] {
  const raw = useStore((s) => s.prefs.views[name])
  const value = raw !== undefined && ok(raw) ? (raw as T) : fallback
  const set = useCallback((v: T) => setView(name, v), [name])
  return [value, set] as const
}

/** One of `options`. */
export const oneOf =
  <T extends ViewValue>(options: readonly T[]) =>
  (v: unknown) =>
    options.includes(v as T)
export const isBool = (v: unknown) => typeof v === 'boolean'
export const isStrings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string')
export const isFlags = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'boolean')

// ---- Settings the app keeps in its own state: mirrored into `views` both ways ----

const FIELDS = {
  hiddenCharts: isStrings,
  blurred: isStrings,
  phoneCols: oneOf([1, 2, 3]),
  needsCols: oneOf([1, 2, 3]),
  openAllMonths: isBool,
  sidebar: isBool,
  assetFavorite: (v: unknown) => v === null || typeof v === 'string',
} satisfies Partial<Record<keyof State, (v: unknown) => boolean>>
type Field = keyof typeof FIELDS
const NAMES = Object.keys(FIELDS) as Field[]
const nameOf = (f: Field) => `s:${f}`
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Choices pages used to keep in this browser only (localStorage), brought into the account once: a device's own choice
 * is kept until the account has one for it.
 */
const LEGACY: { key: string; name: string; read: (raw: string) => unknown }[] = [
  { key: 'dz-journal-layout', name: 'journal-layout', read: (r) => (r === '2' ? 2 : 1) },
  { key: 'dz-journal-cal', name: 'journal-cal', read: (r) => (r === 'year' ? 'year' : 'month') },
  { key: 'dz-life-view', name: 'life-view', read: (r) => (r === 'timeline' ? 'timeline' : 'areas') },
  { key: 'dizayr-expense-period', name: 'expense-period', read: (r) => r },
  { key: 'dizayr-calendar-view', name: 'calendar-view', read: (r) => JSON.parse(r) },
  { key: 'dizayr-hidden-task-kinds', name: 'calendar-hidden-kinds', read: (r) => JSON.parse(r) },
  { key: 'dizayr-school-sort', name: 'school-sort', read: (r) => r },
  { key: 'dizayr-school-cal-done', name: 'school-cal-done', read: (r) => r },
  { key: 'dizayr-school-cal-mode', name: 'school-cal-mode', read: (r) => r },
  { key: 'dizayr-needs-open', name: 'needs-open', read: (r) => JSON.parse(r) },
  { key: 'dz-sidebar-open', name: 'sidebar-open', read: (r) => JSON.parse(r) },
  { key: 'dz-setup-years', name: 'setup-years', read: (r) => Number(r) },
  { key: 'dz-plan-open', name: 'plan-open', read: (r) => JSON.parse(r) },
]
const MIGRATED = 'dz-views-migrated'

function migrateLegacy() {
  try {
    if (localStorage.getItem(MIGRATED)) return
    const patch: Views = {}
    for (const { key, name, read } of LEGACY) {
      const raw = localStorage.getItem(key)
      if (raw === null || views()[name] !== undefined) continue
      try {
        const v = read(raw) as ViewValue
        if (v !== undefined && v !== null && !(typeof v === 'number' && !Number.isFinite(v))) patch[name] = v
      } catch {
        // Unreadable: the default it is.
      }
    }
    if (Object.keys(patch).length) quietly(() => useStore.getState().setPrefs({ views: { ...patch, ...views() } }))
    localStorage.setItem(MIGRATED, '1')
  } catch {
    // No localStorage: nothing to bring in.
  }
}

/** The app's own copy of each mirrored setting, from the account's (when it has one). */
function pull() {
  const s = useStore.getState()
  const patch: Partial<State> = {}
  for (const f of NAMES) {
    const v = s.prefs.views[nameOf(f)]
    if (v !== undefined && FIELDS[f](v) && !same(v, s[f])) (patch as Record<string, unknown>)[f] = v
  }
  if (Object.keys(patch).length) useStore.setState(patch)
}

/** The account's copy of each mirrored setting, from the app's (changed here, or the account has none yet). */
function push() {
  const s = useStore.getState()
  const next = { ...s.prefs.views }
  let changed = false
  for (const f of NAMES) {
    if (same(next[nameOf(f)], s[f])) continue
    next[nameOf(f)] = s[f] as ViewValue
    changed = true
  }
  if (changed) quietly(() => useStore.getState().setPrefs({ views: next }))
}

let started = false
/** Starts keeping the remembered choices with the account. Call once at start-up. */
export function startViews() {
  if (started) return
  started = true
  migrateLegacy()
  pull()
  // Settings the account has no copy of yet: this device's.
  if (NAMES.some((f) => views()[nameOf(f)] === undefined)) push()
  useStore.subscribe((s, prev) => {
    const fromAccount = s.prefs.views !== prev.prefs.views
    // From another device (or Reset settings): shown here.
    if (fromAccount) pull()
    // Changed here, or the account lost its copy (Reset settings, signed out): to the account, after whatever is changing
    // it now has finished (so it's saved as a change made here).
    const missing = NAMES.some((f) => views()[nameOf(f)] === undefined)
    if (fromAccount ? missing : NAMES.some((f) => s[f] !== prev[f])) queueMicrotask(push)
  })
}
