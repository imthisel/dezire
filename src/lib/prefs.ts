import { FIRST_YEAR, MIN_START } from './time'
import { DEFAULT_SIDE_COLORS, parseSideColors, type SideColors } from './sideColors'

/**
 * Settings. Two kinds:
 * - `Prefs` follow the account: saved with the plan and the same on every device, the installed app and the website alike.
 *   That's nearly everything, including how things look and the choices pages remember (`views`).
 * - `DevicePrefs` stay on this device, only where they can't mean anything elsewhere: reminders (each device asks for
 *   permission to notify), when a backup was last downloaded here, and the quick hide-amounts switch.
 */

export type Accent = 'indigo' | 'violet' | 'blue' | 'teal' | 'rose' | 'orange'
export type WeekStart = 0 | 1 | 6
export type Clock = '12' | '24'
export type TextSize = 'small' | 'default' | 'large'
/** The page the app opens on. `last`: wherever you left off. */
export type StartPage = 'last' | 'planner' | 'life' | 'calendar' | 'quotes' | 'journal' | 'school' | 'grades' | 'expenses' | 'assets' | 'favorites' | 'plan'
/** Days between backup reminders. 0 = never. */
export type BackupEvery = 0 | 7 | 30
/** Places that can be taken out of the side menu and the phone's tab bar. */
export type NavId = 'life' | 'favorites' | 'calendar' | 'journal' | 'school' | 'expenses' | 'setups' | 'assets' | 'plan'
/** Parts of a setup's page (Wants → Setups) that can be hidden. */
export type SetupPart = 'vehicles' | 'totals' | 'homes' | 'others' | 'note' | 'favorites' | 'summary' | 'running' | 'years' | 'filters'
/** The side menu's blocks, which can be put in any order. */
export type SideBlock = 'wants' | 'needs' | 'plan' | 'calendar' | 'journal' | 'school' | 'expenses'
/** What a tab of the tab bar can open. More is always added after them on phones. */
export type TabId = 'wants' | 'needs' | 'goals' | 'setups' | 'life' | 'school' | 'grades' | 'expenses' | 'calendar' | 'quotes' | 'journal' | 'assets' | 'favorites' | 'plan'

export type Prefs = {
  accent: Accent
  weekStart: WeekStart
  clock: Clock
  /** Minutes a new event starts with */
  eventLength: number
  /** Say so when a new or moved item doesn't fit its month (it's still marked red on the month) */
  budgetWarnings: boolean
  /** Short messages confirming what you just did, like “Added to expenses” (errors, warnings and reminders always show) */
  confirmations: boolean
  /** New versions of Dizayr open by themselves at a quiet moment, instead of the “A new version is ready” banner */
  autoUpdate: boolean
  /** Buttons taken out of the header */
  hideBackup: boolean
  hideReset: boolean
  hideCurrency: boolean
  hideModes: boolean
  /** The quick show / hide amounts button in the header */
  privacyButton: boolean
  /** Places taken out of the side menu and the tab bar */
  hiddenNav: NavId[]
  /** Parts of a setup's page that aren't shown */
  hiddenSetup: SetupPart[]
  /** The order of the side menu's blocks, top to bottom */
  sideOrder: SideBlock[]
  /** The colour of each side menu block's icon */
  sideColors: SideColors
  /** The tab bar's tabs, left to right: phones show the first `TAB_MAX` (More follows them), the dock on computers all of them */
  tabBar: TabId[]
  /** The tab bar's tabs also as a small dock at the bottom on computers and tablets */
  dock: boolean
  /** School deadlines also show on the Calendar page */
  schoolOnCalendar: boolean
  /** Time's to-dos also show on School's calendar (events stay on Time's Calendar) */
  timeTasksOnSchool: boolean
  /** The first year your plan covers. Accounts from before this setting start in 2026; new ones in the year they began. */
  yearStart: number
  /** The last year your plan covers. 0 = automatic: always `AUTO_AHEAD` years after the current one (see lib/time). */
  yearEnd: number
  textSize: TextSize
  /** Almost no animation, even if the system doesn't ask for that */
  calm: boolean
  /** No frosted-glass blur (smoother on older devices) */
  solid: boolean
  /** The soft coloured light behind the pages */
  glow: boolean
  startPage: StartPage
  /** Always open with amounts hidden */
  maskOnOpen: boolean
  backupEvery: BackupEvery
  /** Where money comes from, offered when adding money (Your money). null: the starter ones */
  moneySources: string[] | null
  /** Choices the pages remember (a view, a layout, what's folded open): see `useView` in store.ts. */
  views: Views
}

/** A page's remembered choice, by name (e.g. 'journal-layout'): plain values only, kept small. */
export type Views = Record<string, ViewValue>
export type ViewValue = string | number | boolean | null | ViewValue[] | { [k: string]: ViewValue }

/** Settings that used to stay on each device, now with the account: a device's own value is kept until the account has one. */
export const MOVED_TO_ACCOUNT = ['textSize', 'calm', 'solid', 'glow', 'startPage', 'maskOnOpen', 'backupEvery'] as const

export type DevicePrefs = {
  /** Amounts hidden, for using the app around other people */
  masked: boolean
  /** Reminders before timed events and tasks */
  reminders: boolean
  /** Minutes before */
  reminderLead: number
  /** When a backup was last downloaded here (ms) */
  lastBackup: number | null
}

export const DEFAULT_PREFS: Prefs = {
  accent: 'indigo',
  weekStart: 0,
  clock: '12',
  eventLength: 60,
  budgetWarnings: true,
  confirmations: true,
  autoUpdate: false,
  hideBackup: false,
  hideReset: false,
  hideCurrency: false,
  hideModes: false,
  privacyButton: false,
  hiddenNav: [],
  // A setup opens on the essentials: its vehicles, what they add up to, the properties and the note.
  hiddenSetup: ['others', 'favorites', 'summary', 'running', 'years', 'filters'],
  sideOrder: ['wants', 'needs', 'plan', 'calendar', 'journal', 'school', 'expenses'],
  sideColors: DEFAULT_SIDE_COLORS,
  tabBar: ['wants', 'needs', 'school', 'expenses'],
  dock: false,
  schoolOnCalendar: false,
  timeTasksOnSchool: false,
  yearStart: FIRST_YEAR,
  yearEnd: 0,
  textSize: 'default',
  calm: false,
  solid: false,
  glow: true,
  startPage: 'last',
  maskOnOpen: false,
  backupEvery: 0,
  moneySources: null,
  views: {},
}

export const DEFAULT_DEVICE: DevicePrefs = {
  masked: false,
  reminders: false,
  reminderLead: 15,
  lastBackup: null,
}

export const ACCENTS: { id: Accent; label: string; swatch: string }[] = [
  // The id stays 'indigo' (saved settings use it); the colour is the brand blue (see index.css).
  { id: 'indigo', label: 'Dizayr blue', swatch: '#3a6df0' },
  { id: 'violet', label: 'Violet', swatch: '#8b5cf6' },
  { id: 'blue', label: 'Blue', swatch: '#3b82f6' },
  { id: 'teal', label: 'Teal', swatch: '#0d9488' },
  { id: 'rose', label: 'Rose', swatch: '#f43f5e' },
  { id: 'orange', label: 'Orange', swatch: '#ea580c' },
]
export const EVENT_LENGTHS = [15, 30, 45, 60, 90, 120]
export const REMINDER_LEADS = [5, 10, 15, 30, 60]
export const TAB_IDS: TabId[] = ['wants', 'needs', 'goals', 'setups', 'school', 'grades', 'expenses', 'calendar', 'quotes', 'journal', 'assets', 'favorites', 'plan']
/** Tabs a phone shows besides More: any more and the labels get too cramped. The dock on computers shows every tab. */
export const TAB_MAX = 4
export const NAV_IDS: NavId[] = ['life', 'favorites', 'calendar', 'journal', 'school', 'expenses', 'setups', 'assets', 'plan']
export const SETUP_PARTS: SetupPart[] = ['vehicles', 'totals', 'homes', 'others', 'note', 'favorites', 'summary', 'running', 'years', 'filters']
const START_PAGES: StartPage[] = ['last', 'planner', 'life', 'calendar', 'quotes', 'journal', 'school', 'grades', 'expenses', 'assets', 'favorites', 'plan']

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
const oneOf = <T,>(v: unknown, list: readonly T[], fallback: T) => (list.includes(v as T) ? (v as T) : fallback)
const year = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : fallback)
const record = (raw: unknown) => (raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {})

/** Cleans up account settings from a backup file, the cloud or this browser. Anything missing gets its default. */
export function parsePrefs(raw: unknown): Prefs {
  const r = record(raw)
  const d = DEFAULT_PREFS
  return {
    accent: oneOf(r.accent, ACCENTS.map((a) => a.id), d.accent),
    weekStart: oneOf(r.weekStart, [0, 1, 6] as const, d.weekStart),
    clock: oneOf(r.clock, ['12', '24'] as const, d.clock),
    eventLength: oneOf(r.eventLength, EVENT_LENGTHS, d.eventLength),
    budgetWarnings: bool(r.budgetWarnings, d.budgetWarnings),
    confirmations: bool(r.confirmations, d.confirmations),
    autoUpdate: bool(r.autoUpdate, d.autoUpdate),
    hideBackup: bool(r.hideBackup, d.hideBackup),
    hideReset: bool(r.hideReset, d.hideReset),
    hideCurrency: bool(r.hideCurrency, d.hideCurrency),
    hideModes: bool(r.hideModes, d.hideModes),
    privacyButton: bool(r.privacyButton, d.privacyButton),
    hiddenNav: Array.isArray(r.hiddenNav) ? NAV_IDS.filter((id) => (r.hiddenNav as unknown[]).includes(id)) : d.hiddenNav,
    hiddenSetup: Array.isArray(r.hiddenSetup) ? SETUP_PARTS.filter((id) => (r.hiddenSetup as unknown[]).includes(id)) : d.hiddenSetup,
    sideOrder: parseSideOrder(r.sideOrder),
    sideColors: parseSideColors(r.sideColors),
    tabBar: parseTabBar(r.tabBar),
    dock: bool(r.dock, d.dock),
    schoolOnCalendar: bool(r.schoolOnCalendar, d.schoolOnCalendar),
    timeTasksOnSchool: bool(r.timeTasksOnSchool, d.timeTasksOnSchool),
    yearStart: year(r.yearStart, MIN_START, 9999, d.yearStart),
    yearEnd: r.yearEnd === 0 ? 0 : year(r.yearEnd, MIN_START, 9999, d.yearEnd),
    textSize: oneOf(r.textSize, ['small', 'default', 'large'] as const, d.textSize),
    calm: bool(r.calm, d.calm),
    solid: bool(r.solid, d.solid),
    glow: bool(r.glow, d.glow),
    startPage: oneOf(r.startPage, START_PAGES, d.startPage),
    maskOnOpen: bool(r.maskOnOpen, d.maskOnOpen),
    backupEvery: oneOf(r.backupEvery, [0, 7, 30] as const, d.backupEvery),
    moneySources: parseSources(r.moneySources),
    views: parseViews(r.views),
  }
}

/** Money sources, cleaned up: short names, no repeats, at most 40. */
function parseSources(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null
  const out: string[] = []
  for (const v of raw) {
    const n = typeof v === 'string' ? v.trim().slice(0, 60) : ''
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n)
    if (out.length >= 40) break
  }
  return out
}

const VIEW_NAME = /^[a-z0-9:_-]{1,60}$/i
const VIEWS_MAX = 20_000
/** Remembered page choices, cleaned up: plain values under short names, and not too much of it. */
export function parseViews(raw: unknown): Views {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const plain = (v: unknown, depth: number): boolean =>
    v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (depth < 4 && typeof v === 'object' && Object.values(v as object).every((x) => plain(x, depth + 1)))
  const out: Views = {}
  let size = 0
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!VIEW_NAME.test(k) || v === undefined || !plain(v, 0)) continue
    size += k.length + JSON.stringify(v).length
    if (size > VIEWS_MAX) break
    out[k] = v as ViewValue
  }
  return out
}

/** Cleans up this device's settings. Anything missing gets its default. */
export function parseDevice(raw: unknown): DevicePrefs {
  const r = record(raw)
  const d = DEFAULT_DEVICE
  return {
    masked: bool(r.masked, d.masked),
    reminders: bool(r.reminders, d.reminders),
    reminderLead: oneOf(r.reminderLead, REMINDER_LEADS, d.reminderLead),
    lastBackup: Number(r.lastBackup) > 0 ? Number(r.lastBackup) : null,
  }
}

/**
 * The few settings plain helpers need (formatting an amount, working out a week), kept here so those helpers don't have to
 * know about the store. The store keeps them up to date before anything redraws.
 */
export const live = { weekStart: 0 as WeekStart, clock: '12' as Clock, masked: false, budgetWarnings: true, confirmations: true, autoUpdate: false, eventLength: 60 }

/** A saved side menu order, cleaned up: unknown or repeated blocks dropped, any missing ones added where they'd be by default. */
export function parseSideOrder(raw: unknown): SideBlock[] {
  const all = DEFAULT_PREFS.sideOrder
  const out = Array.isArray(raw) ? all.filter((b) => raw.includes(b)).sort((a, b) => raw.indexOf(a) - raw.indexOf(b)) : []
  // A block that's new since the order was saved goes back in after the block it follows by default.
  all.forEach((b, i) => {
    if (out.includes(b)) return
    const after = i === 0 ? -1 : out.indexOf(all[i - 1])
    out.splice(after + 1, 0, b)
  })
  return out
}

/** The order with `id` moved to position `to`. */
export function moveSideBlock(order: SideBlock[], id: SideBlock, to: number): SideBlock[] {
  const rest = order.filter((b) => b !== id)
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, id)
  return rest
}

/**
 * A saved tab bar, cleaned up: unknown or repeated tabs dropped. Nothing saved: the default.
 * Life goals no longer have a tab (they're in the side menu): a Life tab saved before becomes Yearly goals, in its place.
 */
export function parseTabBar(raw: unknown): TabId[] {
  if (!Array.isArray(raw)) return DEFAULT_PREFS.tabBar
  const ids = raw.map((t) => (t === 'life' ? 'goals' : t))
  return ids.filter((t, i): t is TabId => TAB_IDS.includes(t as TabId) && ids.indexOf(t) === i)
}
