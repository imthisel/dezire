import { useCallback, useMemo } from 'react'
import { create } from './lib/createStore'
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware'
import type { Category, Expense, ExpenseBook, ExpenseCategory, Goal, GoalArea, GoalAreaDef, IncomeSource, Item, LifeGoal, LifePlan, ItemKind, ItemLink, ModeKind, MonthData, NeedItem, NeedsPlan, PlanStep, ModeData, ModeInfo, Result, RunningCosts, SourceKind, SourceStage, Task, TaskKind, TaskType, Trend, VehicleSale, VehicleType, WalletLink } from './lib/types'
import {
  DEFAULT_GOAL_AREAS, DEFAULT_KINDS, GOAL_COLORS, GOAL_ICONS, KIND_COLORS, KIND_ICONS, SOURCE_KINDS, SOURCE_STAGES, UNKNOWN_AREA, UNKNOWN_KIND,
  guessAreaIcon, guessIcon,
} from './lib/meta'
import { DEFAULT_CURRENCIES, fmt, fmtAlt, parseCurrencies, type AltCurrency, type Currencies, type Currency } from './lib/money'
import { currentYear, labelOfKey, END_YEAR, START_YEAR, indexOf, indexOfKey, keyOf, resolveRange, setYearRange, clampYear } from './lib/time'
import { computeAll, netCost, spendLimit, type MonthCalc } from './lib/calc'
import { cleanRunning } from './lib/running'
import { cleanPaint } from './lib/paint'
import {
  DEFAULT_EXPENSE_CATS, MAX_CAT_NAME, MAX_ITEM_NAME, MAX_PLACE_NAME, clampDate, guessExpenseIcon, isDate, parseExpenseCats, parseExpenses, parsePlaces,
  todayKey, uniq,
} from './lib/expenses'
import { parseLinks } from './lib/links'
import { isSent, modeKind, parseNeeds, spentDay, starterNeeds, unlinkedCopy, unlinkedMonths, wantsCategory } from './lib/needs'
import { DEFAULT_DEVICE, DEFAULT_PREFS, MOVED_TO_ACCOUNT, live, parseDevice, parsePrefs, type DevicePrefs, type Prefs } from './lib/prefs'
import { DEFAULT_SCHOOL, parseSchool, type School } from './lib/school'
import { EMPTY_WALLET, comesOff, parseWallet, settle, type Wallet } from './lib/wallet'
import { copyInto } from './lib/copyExpenses'
import { parseWalletLink } from './lib/planWallet'
import { cleanForward, guessEmoji, parseForward, type Forward, type ForwardPatch } from './lib/forward'
import { EMPTY_QUOTES, parseQuotes, type Quotes } from './lib/quotes'
import { DEFAULT_TASK_KINDS, MAX_TASK_KIND_NAME, TASK_COLORS, UNKNOWN_TASK_KIND, cleanTask, guessTaskIcon, parseTaskKinds, parseTasks, type TaskInput } from './lib/tasks'

export type Clip = { mode: 'copy' | 'cut'; fromKey: string; item: Item }
export type ModalState =
  | { type: 'item'; key: string; editId?: string }
  /** `group`: several picked items going together (`id` and `key` are then the first of them). `copy`: starts on Copy. */
  | { type: 'move'; key: string; id: string; group?: string[]; copy?: boolean }
  | { type: 'goal'; year: number; editId?: string; area?: GoalArea; lifeId?: string }
  /** Add (no `editId`) or edit a life goal. `text` / `area`: what a new one starts with. */
  | { type: 'life'; editId?: string; text?: string; area?: GoalArea }
  | { type: 'kinds' }
  /** `openId`: the area to show unfolded. `add`: start with the cursor in the new-area box. */
  | { type: 'goalAreas'; openId?: string; add?: boolean }
  /** Add (no `editId`) or edit an expense. `date`: the day a new one starts on. */
  | { type: 'expense'; editId?: string; date?: string }
  /** Add (no `editId`) or edit something in a week of a Needs mode. `date`: the day a new one starts on. */
  | { type: 'need'; editId?: string; date?: string }
  /** Add (no `editId`) or edit a task. The rest is what a new one starts with (e.g. the time dragged out on the calendar). */
  | { type: 'task'; editId?: string; entry?: TaskType; date?: string; start?: number | null; duration?: number; kind?: string; title?: string }
  /** Add (no `editId`) or edit a School task. `column` / `due` / `subject`: what a new one starts with. */
  | { type: 'school'; editId?: string; column?: string; due?: string; subject?: string }
  /** Looking forward: add one (`title` prefilled) or edit one */
  | { type: 'forward'; editId?: string; title?: string }
  /** Money on hand: add money, take some out, or say how much you have now. */
  | { type: 'wallet'; mode: 'add' | 'out' | 'move' | 'set'; account?: string; editId?: string }
  /** Sending Needs items to Expenses: which money account paid (see PayFrom). `what`: how to name them, like “Rice”. */
  | { type: 'pay'; ids: string[]; what?: string }
  /** Marking Wants items spent: the details of the expense they become (see WantSpent). `what`: how to name them, like “Rolex”. */
  | { type: 'spent'; ids: string[]; what?: string }
  /** Which wallet the Wants mode in use is compared with */
  | { type: 'planWallet' }
  /** Copying expenses into another expense mode. `from`: the mode to copy from. `month` ("2027-03"): already picked. */
  | { type: 'copyExpenses'; from?: string; month?: string }
  | null
export type PhoneCols = 1 | 2 | 3
export type View = 'planner' | 'life' | 'plan' | 'favorites' | 'assets' | 'expenses' | 'calendar' | 'forward' | 'quotes' | 'school' | 'grades' | 'journal' | 'help' | 'settings'
/** Assets page: which kind of item, and which years */
export type AssetCat = 'all' | Category
/** `month` (0–11) is used by the 'month' mode: one of the year's setups (see `setupMonths`). */
export type AssetPeriod = { mode: 'all' | 'year' | 'range' | 'month'; from: number; to: number; month: number }
/** Setups, by month ("2027-06"): vehicle id → the property it's kept at in that setup. Each setup stands on its own. */
export type Layouts = Record<string, Record<string, string>>
export type SourcePatch = Partial<Omit<IncomeSource, 'id' | 'createdAt' | 'steps'>>
export type MonthField = 'goal' | 'budget' | 'earned' | 'netWorthGoal'
/** Where to drop an item in a month's list: next to item `id`. Missing = at the end. */
export type DropAt = { id: string; after: boolean }
export type KindPatch = Partial<Omit<ItemKind, 'id'>>
export type AreaPatch = Partial<Omit<GoalAreaDef, 'id'>>
/**
 * Marking Wants items spent: what their expenses say. `date`: today by default, or the month's last day for past months.
 * `category`: the Wants one by default. `name` and `amount` are for one item on its own, which then takes them too.
 */
export type SpendInput = { account?: string; date?: string; book?: string; category?: string; place?: string; notes?: string; name?: string; amount?: number; /** See ExpenseInput */ takeOff?: boolean }
/**
 * What's typed when adding / editing an expense: only the date and amount are needed. `takeOff`: whether it comes off the
 * money when it's dated before the balance was last set (not said: see settle).
 */
export type ExpenseInput = { date: string; amount: number; name?: string; category?: string; place?: string; notes?: string; account?: string; takeOff?: boolean }
export type ExpenseCatPatch = Partial<Omit<ExpenseCategory, 'id'>>
export type TaskKindPatch = Partial<Omit<TaskKind, 'id'>>
export type ItemInput = { name: string; category: Category; trend: Trend; price: number; rate: number; notes?: string; links?: ItemLink[]; propertyId?: string; vehicleType?: VehicleType; color?: string; running?: RunningCosts; sells?: VehicleSale }

const OK: Result = { ok: true }
/** Short ids: there can be thousands of expenses and items, and they all live in one saved document. */
const shortId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
/** Tidies what was typed for an expense. */
function cleanExpense(d: ExpenseInput) {
  return {
    date: isDate(d.date) ? clampDate(d.date) : todayKey(),
    amount: Math.max(0, Math.round((Number(d.amount) || 0) * 100) / 100),
    name: (d.name ?? '').trim().slice(0, MAX_ITEM_NAME),
    category: d.category ?? '',
    place: (d.place ?? '').trim().slice(0, MAX_PLACE_NAME),
    notes: (d.notes ?? '').slice(0, 2000),
    // Only when it's given, so edits from elsewhere (e.g. a Needs item) keep the account it was paid from.
    ...(d.account !== undefined ? { account: d.account.slice(0, 64) } : {}),
  }
}
/** A copy of `list` with the entry `id` moved to position `to` (or `list` itself when nothing moves). */
function moveTo<T extends { id: string }>(list: T[], id: string, to: number): T[] {
  const from = list.findIndex((x) => x.id === id)
  const at = Math.max(0, Math.min(list.length - 1, to))
  if (from < 0 || from === at) return list
  const next = [...list]
  next.splice(at, 0, ...next.splice(from, 1))
  return next
}
const fail = (error: string): Result => ({ ok: false, error })

export const emptyMonth = (): MonthData => ({ goal: 0, budget: 0, netWorthGoal: null, earned: null, items: [] })

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)

/**
 * Would an item costing `price` (its net cost, see `netCost`) push the month `key` past the money it has to spend (the money left going into
 * the month, capped by its budget)? A month with no budget isn't a problem by itself. Such items are still
 * allowed — they just get flagged in red so they can be moved.
 */
export function fitCheck(
  months: Record<string, MonthData>,
  key: string,
  price: number,
  excludeId?: string,
): { left: number; warning: string | null } {
  const m = { ...emptyMonth(), ...months[key] }
  // Money left before this month's items (doesn't depend on them, so excluding one changes nothing).
  const available = planOf(months)[indexOfKey(key)].available
  const spent = m.items.filter((i) => i.id !== excludeId).reduce((s, i) => s + netCost(i), 0)
  const after = spent + price
  const p = (n: number) => fmt(n, useStore.getState().currency.main.symbol)
  const why: string[] = []
  if (m.budget > 0 && after > m.budget + 1e-9) why.push(`this goes ${p(after - m.budget)} over the ${p(m.budget)} budget`)
  if (after > available + 1e-9) {
    why.push(available > 0 ? `this goes ${p(after - available)} over the ${p(available)} money left` : 'there is no money left')
  }
  return {
    left: spendLimit(m, available) - spent,
    warning: why.length ? `Not enough in ${labelOfKey(key)}: ${why.join(', and ')}. Marked red — move it to another month.` : null,
  }
}

/** Kinds that no longer exist, and what they became. "Other" was merged into "Status & Other". */
const OLD_CATEGORY: Record<string, Category> = { other: 'status' }
/** An item's kind, brought up to date and checked against `kinds` (unknown kinds go to the first one). */
const toCategory = (c: unknown, kinds: ItemKind[] = DEFAULT_KINDS): Category => {
  const id = OLD_CATEGORY[c as string] ?? c
  return kinds.some((k) => k.id === id) ? (id as Category) : kinds[0].id
}

export const MAX_KIND_NAME = 32

/** Cleans up item kinds coming from a backup file or the cloud. null = none saved (use the starter kinds). */
function parseKinds(list: unknown): ItemKind[] | null {
  if (!Array.isArray(list)) return null
  const seen = new Set<string>()
  const kinds: ItemKind[] = []
  for (const x of list as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || typeof x.label !== 'string' || seen.has(x.id)) continue
    seen.add(x.id)
    kinds.push({
      id: x.id,
      label: x.label.trim().slice(0, MAX_KIND_NAME) || 'Untitled',
      hint: typeof x.hint === 'string' ? x.hint.slice(0, 80) : '',
      icon: typeof x.icon === 'string' && x.icon in KIND_ICONS ? x.icon : 'box',
      color: typeof x.color === 'string' && x.color in KIND_COLORS ? x.color : 'slate',
    })
  }
  return kinds.length ? kinds : null
}

export const MAX_AREA_NAME = 40

/**
 * Cleans up goal areas coming from a backup file or the cloud. Older saves only have `areaLabels`
 * (custom names for the four fixed areas): those become the starter areas with the names applied.
 */
function parseGoalAreas(list: unknown, oldLabels?: unknown): GoalAreaDef[] {
  if (Array.isArray(list)) {
    const seen = new Set<string>()
    const areas: GoalAreaDef[] = []
    for (const x of list as Record<string, unknown>[]) {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || typeof x.label !== 'string' || seen.has(x.id)) continue
      seen.add(x.id)
      areas.push({
        id: x.id,
        label: x.label.trim().slice(0, MAX_AREA_NAME) || 'Untitled',
        hint: typeof x.hint === 'string' ? x.hint.slice(0, 80) : '',
        icon: typeof x.icon === 'string' && x.icon in GOAL_ICONS ? x.icon : 'target',
        color: typeof x.color === 'string' && x.color in GOAL_COLORS ? x.color : 'slate',
      })
    }
    if (areas.length) return areas
  }
  const labels = oldLabels && typeof oldLabels === 'object' ? (oldLabels as Record<string, unknown>) : {}
  return DEFAULT_GOAL_AREAS.map((a) => {
    const l = labels[a.id]
    return typeof l === 'string' && l.trim() ? { ...a, label: l.trim().slice(0, MAX_AREA_NAME) } : a
  })
}

/**
 * Drops links between items that no longer make sense: only a vehicle can be kept, and only at a property;
 * only a vehicle can sell an old one, which has to be a different vehicle, sold for only one.
 */
function cleanLinks(months: Record<string, MonthData>) {
  const kindOf = new Map<string, Category>()
  for (const m of Object.values(months)) for (const i of m.items) kindOf.set(i.id, i.category)
  const seller = new Map<string, string>()
  for (const k of Object.keys(months).sort()) for (const i of months[k].items) if (i.sells && !seller.has(i.sells.id)) seller.set(i.sells.id, i.id)
  const placeOk = (i: Item) => !i.propertyId || (i.category === 'vehicle' && kindOf.get(i.propertyId) === 'property')
  const saleOk = (i: Item) => !i.sells || (i.category === 'vehicle' && i.sells.id !== i.id && kindOf.get(i.sells.id) === 'vehicle' && seller.get(i.sells.id) === i.id)
  const out = { ...months }
  for (const [k, m] of Object.entries(months)) {
    if (m.items.every((i) => placeOk(i) && saleOk(i))) continue
    out[k] = {
      ...m,
      items: m.items.map((i) => (placeOk(i) && saleOk(i) ? i : { ...i, ...(placeOk(i) ? {} : { propertyId: undefined }), ...(saleOk(i) ? {} : { sells: undefined }) })),
    }
  }
  return out
}

/** Saved months from an older version, with item kinds brought up to date. */
function migrateMonths(months: unknown) {
  if (!months || typeof months !== 'object') return months
  return Object.fromEntries(
    Object.entries(months as Record<string, MonthData>).map(([k, m]) => [
      k,
      m && Array.isArray(m.items) ? { ...m, items: m.items.map((i) => ({ ...i, category: toCategory(i.category) })) } : m,
    ]),
  )
}

const num = (v: unknown) => Math.max(0, Number(v) || 0)

/** Longest note a yearly goal can have. */
export const MAX_GOAL_NOTE = 4000

export const EMPTY_LIFE: LifePlan = { vision: '', goals: [] }
/** Oldest age a life goal can be set for. */
export const MAX_AGE = 120
function cleanAge(n: unknown) {
  if (n == null || n === '') return null
  const a = Math.round(Number(n))
  return !Number.isFinite(a) || a < 1 ? null : Math.min(MAX_AGE, a)
}

/** Cleans up life goals from a backup file, the cloud or this device. Without `areas`, any area is kept as it is. */
function parseLife(raw: unknown, areas?: GoalAreaDef[]): LifePlan {
  if (!raw || typeof raw !== 'object') return EMPTY_LIFE
  const r = raw as Record<string, unknown>
  const fallback = areas?.[areas.length - 1]?.id
  const goals = Array.isArray(r.goals)
    ? r.goals
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && typeof x.text === 'string' && !!x.text.trim())
        .map((x): LifeGoal => {
          const known = typeof x.area === 'string' && (!areas || areas.some((a) => a.id === x.area))
          return {
            id: typeof x.id === 'string' && x.id ? x.id : uid(),
            text: String(x.text).trim(),
            why: typeof x.why === 'string' ? x.why : '',
            area: known ? (x.area as string) : (fallback ?? String(x.area ?? '')),
            byAge: cleanAge(x.byAge),
            done: !!x.done,
            doneAt: x.done ? Number(x.doneAt) || null : null,
            createdAt: Number(x.createdAt) || Date.now(),
          }
        })
    : []
  return { vision: typeof r.vision === 'string' ? r.vision : '', goals }
}

/** Cleans up income plans coming from a backup file or the cloud. */
function parseSources(list: unknown): IncomeSource[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({
      id: typeof x.id === 'string' && x.id ? x.id : uid(),
      name: typeof x.name === 'string' ? x.name : '',
      kind: SOURCE_KINDS.includes(x.kind as SourceKind) ? (x.kind as SourceKind) : 'other',
      stage: SOURCE_STAGES.includes(x.stage as SourceStage) ? (x.stage as SourceStage) : 'idea',
      monthlyGoal: num(x.monthlyGoal),
      price: num(x.price),
      costPerSale: num(x.costPerSale),
      monthlyCosts: num(x.monthlyCosts),
      steps: Array.isArray(x.steps)
        ? (x.steps as Partial<PlanStep>[])
            .filter((st) => !!st && typeof st.text === 'string' && !!st.text.trim())
            .map((st) => ({ id: st.id || uid(), text: st.text!.trim(), done: !!st.done }))
        : [],
      notes: typeof x.notes === 'string' ? x.notes : '',
      createdAt: Number(x.createdAt) || Date.now(),
    }))
}

const warned = (key: string, price: number, months: Record<string, MonthData>, excludeId?: string): Result => {
  const { warning } = fitCheck(months, key, price, excludeId)
  return warning && live.budgetWarnings ? { ok: true, warning } : OK
}

export interface State {
  months: Record<string, MonthData>
  /** Main currency (what amounts are in) and the alternative one they're also shown in */
  currency: Currencies
  year: number
  /** The years the planner covers right now, as "2026-2040" (see lib/time; follows Settings and the real date). Pages redraw when it changes. */
  yearRange: string
  /** Overview shows the whole plan, or only the selected year */
  dashMode: 'plan' | 'year'
  clipboard: Clip | null
  modal: ModalState
  /** Yearly goals, keyed by year ("2027") */
  goals: Record<string, Goal[]>
  /** A note for each year's goals, keyed by year ("2027"). Shared by every mode, like the goals. */
  goalNotes: Record<string, string>
  /** Life goals: the very final ones, and the vision above them */
  life: LifePlan
  setLifeVision: (text: string) => void
  /** Returns the new goal's id */
  addLifeGoal: (g: Pick<LifeGoal, 'text' | 'area'> & Partial<Pick<LifeGoal, 'why' | 'byAge'>>) => string
  updateLifeGoal: (id: string, patch: Partial<Pick<LifeGoal, 'text' | 'why' | 'area' | 'byAge' | 'done'>>) => void
  /** Deletes a life goal; the yearly goals linked to it stay, unlinked. */
  removeLifeGoal: (id: string) => void
  /** Moves a life goal to position `to` among `within` (the ids shown together, in order). */
  moveLifeGoal: (id: string, to: number, within: string[]) => void
  setGoalNote: (year: number, text: string) => void
  /** The areas goals can belong to (always at least one), in the order they're shown */
  goalAreas: GoalAreaDef[]
  /** Adds an area named `label` with a fitting icon and an unused colour. Returns its id. */
  addArea: (label: string) => string
  /** Adds back one of the starter areas that was deleted. */
  restoreArea: (id: string) => void
  updateArea: (id: string, patch: AreaPatch) => void
  /** Moves an area to position `to` in the list. */
  moveArea: (id: string, to: number) => void
  /** Deletes an area. Its goals (in every year) move to area `moveTo` (needed when it has any). The last area can't be deleted. */
  removeArea: (id: string, moveTo?: string) => Result
  /** Income plan: the ways I'm going to make the money */
  sources: IncomeSource[]
  /** The kinds items can be (always at least one), in the order they're shown */
  kinds: ItemKind[]
  /** Adds a kind named `label` with a fitting icon and an unused colour. Returns its id. */
  addKind: (label: string) => string
  /** Adds back one of the starter kinds that was deleted. */
  restoreKind: (id: string) => void
  updateKind: (id: string, patch: KindPatch) => void
  /** Moves a kind to position `to` in the list. */
  moveKind: (id: string, to: number) => void
  /** Deletes a kind. Its items move to kind `moveTo` (needed when it has any). The last kind can't be deleted. */
  removeKind: (id: string, moveTo?: string) => Result
  /** "YYYY-MM-DD", for showing my age on my birth month. null = not set. */
  birthday: string | null
  /** Free text for each year, keyed by year ("2027"), shown at the top of the year. Each mode has its own (see `modes`). */
  yearNotes: Record<string, string>
  setYearNote: (year: number, text: string) => void
  setBirthday: (b: string | null) => void

  /** Which page is showing */
  view: View
  /** The page Settings was opened from, to go back to */
  prevView: View
  /** Sidebar shown on wide screens (remembered) */
  sidebar: boolean
  /** Sidebar slid open on small screens (not remembered) */
  drawer: boolean
  /** Phones: show every month card unfolded instead of just the current one (remembered) */
  openAllMonths: boolean
  setOpenAllMonths: (on: boolean) => void
  /** Charts and Overview cards folded away for a simpler look, e.g. 'networth', 'assets' (remembered) */
  hiddenCharts: string[]
  toggleChart: (id: string) => void
  /** Overview cards blurred so their amounts can't be read, e.g. 'w-networth' (remembered) */
  blurred: string[]
  toggleBlur: (id: string) => void
  setBlurred: (ids: string[], on: boolean) => void
  /** The blurred card being held open to peek at (not remembered) */
  peeking: string | null
  /** Settings that follow the account (saved with the plan, the same on every device). See lib/prefs. */
  prefs: Prefs
  setPrefs: (patch: Partial<Prefs>) => void
  /** Settings that stay on this device. See lib/prefs. */
  device: DevicePrefs
  setDevice: (patch: Partial<DevicePrefs>) => void
  /** Phones: how many columns the month and item grids show (pinch to change; remembered) */
  phoneCols: PhoneCols
  setPhoneCols: (cols: PhoneCols) => void
  /** Columns of months on a Needs page, on every screen size: 3 is zoomed all the way out, 1 all the way in. */
  needsCols: PhoneCols
  setNeedsCols: (cols: PhoneCols) => void
  setView: (v: View) => void
  assetCat: AssetCat
  assetPeriod: AssetPeriod
  setAssetCat: (c: AssetCat) => void
  /** The kind Assets opens on (only one; null = All). Remembered. */
  assetFavorite: Category | null
  setAssetFavorite: (c: Category | null) => void
  setAssetPeriod: (p: Partial<AssetPeriod>) => void
  setSidebar: (open: boolean) => void
  setDrawer: (open: boolean) => void

  setYear: (y: number) => void
  setMainCurrency: (patch: Partial<Currency>) => void
  setAltCurrency: (patch: Partial<AltCurrency>) => void
  setDashMode: (m: 'plan' | 'year') => void
  openModal: (m: ModalState) => void
  closeModal: () => void

  setMonthField: (key: string, field: MonthField, value: number | null) => void
  setMonthNotes: (key: string, notes: string) => void
  fillYear: (year: number, goal: number | null, budget: number | null, onlyEmpty: boolean) => void

  addItem: (key: string, data: ItemInput) => Result
  updateItem: (key: string, id: string, data: ItemInput) => Result
  removeItem: (key: string, id: string) => void
  /** Makes exactly `vehicleIds` the vehicles kept at property `propertyId` (others kept there are unassigned). */
  setVehiclesAt: (propertyId: string, vehicleIds: string[]) => void
  /** Keeps one vehicle at property `propertyId` (null = not kept anywhere). */
  keepVehicleAt: (vehicleId: string, propertyId: string | null) => void
  /** Vehicle setups: where each vehicle is kept, one separate version per setup month (see `setupMonths`) */
  layouts: Layouts
  /** Free text for each setup, keyed by its month ("2027-06"), shown with that setup only */
  setupNotes: Record<string, string>
  /** The properties marked as favorites in each setup, by setup month. Each setup has its own (see `modes`). */
  setupFavorites: Record<string, string[]>

  /**
   * Modes: separate versions of the plan, each with its own months (goals, budgets, items, so its own net worth and
   * assets), its own setups and its own year notes. Everything else (calendar, expenses, goals, income plan…) is shared.
   * The first of each kind is its main one (for Wants, always id 'main'; see `setMainMode`). `months`, `layouts`, `setupNotes`
   * and `yearNotes` above hold the mode in use; `modeData` holds the others.
   */
  modes: ModeInfo[]
  modeId: string
  modeData: Record<string, ModeData>
  /** Opens another mode. */
  switchMode: (id: string) => void
  /** Adds a mode, empty or as a copy of the one in use (same kind only), and opens it. Returns its id. */
  addMode: (name: string, copy: boolean, kind?: ModeKind) => string
  /** Chooses the real money the mode in use is compared with (null: none). */
  setModeWallet: (link: WalletLink | null) => void
  /** Changes the budgets of the Needs mode in use. */
  setNeeds: (patch: Partial<NeedsPlan>) => void
  /** One month's budget, in place of the usual one (null: back to the usual one). */
  setNeedMonthBudget: (key: string, amount: number | null) => void
  addNeed: (id: string) => void
  /** Takes a category out of what's offered when adding (what's in it stays). Returns how to undo it. */
  removeNeed: (id: string) => () => void
  /** Adds an item to the Needs mode in use. It stays out of Expenses unless `send` is set. */
  addNeedItem: (data: ExpenseInput, send?: boolean) => string
  /** Changes an item, and its expense when it's in Expenses. */
  updateNeedItem: (id: string, data: ExpenseInput) => void
  /** Deletes an item, and its expense when it's in Expenses. */
  removeNeedItem: (id: string) => { item: NeedItem; wasSent: boolean; undo: () => void } | undefined
  /** Sends items to Expenses, or takes them back out (they stay in Needs). Says how many changed and how to undo it. */
  /** `account`: the money account it was paid from, for items that don't say yet. */
  /** `book`: the expense mode they go to (default: the one in use). */
  setNeedsSent: (ids: string[], on: boolean, account?: string, book?: string, takeOff?: boolean) => { count: number; undo: () => void }
  /** Makes items from existing expenses. `keep`: they stay in Expenses, linked; otherwise they move out of it. */
  importNeedItems: (expenseIds: string[], keep: boolean) => { count: number; undo: () => void }
  /** Replaces another mode's plan with a copy of the one in use, which stays open. Returns how to undo it. */
  copyModeOver: (id: string) => () => void
  renameMode: (id: string, name: string) => void
  /** Makes a mode the main one of its kind, trading places with the one that was. */
  setMainMode: (id: string) => void
  /** Deletes a mode and everything in it (not the main Wants one, which everything falls back to). */
  removeMode: (id: string) => void
  setSetupNote: (monthKey: string, text: string) => void
  /** Marks or unmarks a property as a favorite in one setup. Returns whether it now is one. */
  toggleSetupFavorite: (monthKey: string, propertyId: string) => boolean
  /** Puts a vehicle at a property in one setup (null = take it off / not placed). */
  /**
   * Puts a vehicle at a property in one setup (null = at none). A setup with nothing of its own yet starts as
   * `copy` (what it shows: a copy of the setup before it, see `placementAt`), so the rest stay where they were.
   */
  setKeptAt: (monthKey: string, vehicleId: string, propertyId: string | null, copy?: Record<string, string>) => void
  /** Empties a setup. */
  resetLayout: (monthKey: string) => void
  /** Makes setup `to` a copy of `placements` (vehicle id → property id). */
  fillLayout: (monthKey: string, placements: Record<string, string>) => void
  /** Stars / unstars an item. Returns whether it is now a favorite. */
  toggleFavorite: (key: string, id: string) => boolean
  transferItem: (fromKey: string, id: string, toKey: string, mode: 'copy' | 'move', at?: DropAt) => Result
  /** Moves / copies several items (wherever they are) into one month, keeping the order they're shown in. */
  transferItems: (ids: string[], toKey: string, mode: 'copy' | 'move', at?: DropAt) => Result

  /** Deletes several items at once, wherever they are. Returns how to undo it. */
  removeItems: (ids: string[]) => () => void
  copyToClipboard: (key: string, id: string, mode: 'copy' | 'cut') => void
  pasteInto: (key: string) => Result
  clearClipboard: () => void
  /**
   * Marks Wants items (in the mode in use) as already spent on, or not. Marking adds a linked expense to Expenses;
   * unmarking removes it. The items stay in their months either way. Returns how many changed and how to undo it.
   */
  setItemsSpent: (ids: string[], on: boolean, pay?: SpendInput) => { count: number; /** The expenses made */ expenses: string[]; undo: () => void }

  addGoal: (year: number, area: GoalArea, text: string, lifeId?: string, notes?: string) => void
  /** `notes: ''` removes the note. */
  updateGoal: (year: number, id: string, patch: Partial<Pick<Goal, 'text' | 'area' | 'done' | 'lifeId' | 'notes'>>) => void
  removeGoal: (year: number, id: string) => void
  /** Moves a goal into `area`, next to goal `at` (or to the end of that area). */
  moveGoal: (year: number, id: string, area: GoalArea, at?: DropAt) => void
  /** Copies this year's unfinished goals into the next year (skipping ones already there). Returns how many were copied. */
  carryOverGoals: (year: number) => number

  addSource: (kind: SourceKind) => string
  updateSource: (id: string, patch: SourcePatch) => void
  removeSource: (id: string) => void
  /** Moves a plan to position `to` in the list. */
  moveSource: (id: string, to: number) => void
  addStep: (sourceId: string, text: string) => void
  updateStep: (sourceId: string, stepId: string, patch: Partial<Omit<PlanStep, 'id'>>) => void
  removeStep: (sourceId: string, stepId: string) => void
  /** Moves a step to position `to` in its plan's list. */
  moveStep: (sourceId: string, stepId: string, to: number) => void

  /** Expenses: money spent, day by day */
  expenses: Expense[]
  /** Spending categories (Food, Bills…), in the order they're shown */
  expenseCats: ExpenseCategory[]
  /** Places the user saved as ones they go to often, in order */
  places: string[]
  addExpense: (data: ExpenseInput) => string
  updateExpense: (id: string, data: ExpenseInput) => void
  /** Deletes an expense and returns it (so it can be put back). */
  removeExpense: (id: string) => Expense | undefined
  /** Puts back a deleted expense. */
  restoreExpense: (e: Expense) => void
  /** Adds a category with a fitting icon and an unused colour. Returns its id. */
  addExpenseCat: (label: string) => string
  /** Adds back one of the starter categories that was deleted. */
  restoreExpenseCat: (id: string) => void
  updateExpenseCat: (id: string, patch: ExpenseCatPatch) => void
  moveExpenseCat: (id: string, to: number) => void
  /** Deletes a category. Its expenses move to `moveTo`, or to no category. */
  removeExpenseCat: (id: string, moveTo?: string) => void
  addPlace: (name: string) => void
  removePlace: (name: string) => void
  /** Renames a place, in your saved places and in every expense that used it. Returns how many expenses changed. */
  renamePlace: (from: string, to: string) => number

  /** Calendar & to-dos */
  tasks: Task[]
  /** Kinds of tasks (School, Work…), each with its own colour, in the order they're shown (always at least one) */
  taskKinds: TaskKind[]
  addTask: (data: TaskInput) => string
  /** Changes some of a task's fields (e.g. its time, when dragged on the calendar). */
  updateTask: (id: string, patch: Partial<TaskInput>) => void
  /** Deletes a task and returns it (so it can be put back). */
  removeTask: (id: string) => Task | undefined
  restoreTask: (t: Task) => void
  /** Ticks a task off or back on. Repeating tasks are ticked one day (`day`) at a time. Returns whether it is now done. */
  toggleTask: (id: string, day?: string) => boolean
  /** Adds a kind of task with a fitting icon and an unused colour. Returns its id. */
  addTaskKind: (label: string) => string
  /** Adds back one of the starter kinds that was deleted. */
  restoreTaskKind: (id: string) => void
  updateTaskKind: (id: string, patch: TaskKindPatch) => void
  moveTaskKind: (id: string, to: number) => void
  /** Deletes a kind. Its tasks move to `moveTo` (or the first kind left). The last kind can't be deleted. */
  removeTaskKind: (id: string, moveTo?: string) => Result

  /** Looking forward: the things you can't wait for (see lib/forward) */
  forward: Forward[]
  /** Adds one (its emoji guessed from the title unless given). Returns its id. */
  addForward: (title: string, more?: ForwardPatch) => string
  updateForward: (id: string, patch: ForwardPatch) => void
  /** Deletes one and returns it (so it can be put back). */
  removeForward: (id: string) => Forward | undefined
  restoreForward: (f: Forward) => void
  /** Puts these ones in this order (the rest keep their places). */
  reorderForward: (ids: string[]) => void

  /** Motivation: the words you wrote and your favorites (see lib/quotes) */
  quotes: Quotes
  /** Changes them with one of the helpers in lib/quotes (they return a new Quotes). */
  changeQuotes: (change: (q: Quotes) => Quotes) => void

  /** School: subjects, deadlines and a board of what's to do and done */
  school: School
  /** Changes School with one of the helpers in lib/school (they return a new School). */
  changeSchool: (change: (s: School) => School) => void
  /** Money on hand (see lib/wallet): what you said you have, and money added or taken out since */
  wallet: Wallet
  changeWallet: (change: (w: Wallet) => Wallet) => void

  /**
   * Expense modes: separate sets of expenses, each with its own money (wallets). The first is the main one (id 'main').
   * `expenses` and `wallet` above hold the one in use; `bookData` holds the others. Categories and places are shared.
   * Items linked to an expense (Wants marked spent, Needs sent) find it in whichever mode it's in.
   */
  books: ExpenseBook[]
  bookId: string
  bookData: Record<string, BookData>
  /** Opens another expense mode. */
  switchBook: (id: string) => void
  /** Adds an expense mode and opens it. It starts blank, or with `keep`: a copy of the expenses of the one in use, kept off its money. Returns its id. */
  addBook: (name: string, keep?: boolean) => string
  renameBook: (id: string, name: string) => void
  /** Deletes an expense mode with its expenses and money (not the main one). */
  removeBook: (id: string) => void
  /** Takes the kept (not counted) expenses out of an expense mode. Returns how many. */
  clearKept: (id: string) => number
  /** Replaces the expenses and money of an expense mode (nothing happens if it's gone). */
  setMoney: (book: string, data: BookData) => void
  /** Copies one mode's expenses in these months ("2027-03") into another, skipping what's already there. `count`: they come off its money. */
  copyExpenses: (from: string, to: string, months: ReadonlySet<string>, count: boolean) => { count: number; undo: () => void }

  importData: (data: unknown) => Result
  resetAll: () => void
}

// The app used to be called Dezire, then Obssezion, Obseszion, Viszionary and Dezayr: what a browser saved under an old name carries over once.
try {
  const KEY = 'dizayr-goal-planner-v1'
  for (const oldKey of ['dezayr-goal-planner-v1', 'viszionary-goal-planner-v1', 'obseszion-goal-planner-v1', 'obssezion-goal-planner-v1', 'dezire-goal-planner-v1']) {
    const old = localStorage.getItem(oldKey)
    if (old && !localStorage.getItem(KEY)) localStorage.setItem(KEY, old)
    if (old) localStorage.removeItem(oldKey)
  }
  // Remembered choices (calendar view, expense period…) too.
  for (const prefix of ['dezayr-', 'viszionary-', 'obseszion-']) {
    for (const oldKey of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
      const key = 'dizayr-' + oldKey.slice(prefix.length)
      if (localStorage.getItem(key) === null) localStorage.setItem(key, localStorage.getItem(oldKey)!)
      localStorage.removeItem(oldKey)
    }
  }
} catch {
  // Storage blocked: nothing to carry over.
}

// Modes (see `modes` in State): the main plan's id, and the starting values. Defined before the store, which uses them.
export const MAIN_MODE = 'main'
export const MAX_MODE_NAME = 32
const mainMode = (): ModeInfo => ({ id: MAIN_MODE, name: 'Main', createdAt: 0 })
const emptyMode = (): ModeData => ({ months: {}, layouts: {}, setupNotes: {}, setupFavorites: {}, yearNotes: {} })
export const MAIN_BOOK = 'main'
export type BookData = { expenses: Expense[]; wallet: Wallet }
const mainBook = (): ExpenseBook => ({ id: MAIN_BOOK, name: 'Main', createdAt: 0 })
/** A separate copy of the plan in use, so changing one never touches the other. */
// A copy never keeps the links to Expenses: those purchases belong to the original.
const copyOfPlan = (s: ModeData): ModeData => ({ months: unlinkedMonths(structuredClone(s.months)), layouts: structuredClone(s.layouts), setupNotes: { ...s.setupNotes }, setupFavorites: structuredClone(s.setupFavorites), yearNotes: { ...s.yearNotes } })

/**
 * Saves to this browser a moment after the last change instead of on every one. The whole state is written each time,
 * and with years of items, expenses and tasks that's slow enough to make clicks and typing stutter.
 * Anything not yet written is saved right away when the tab is hidden or closed.
 */
function lazyStorage<S>(delay = 500): PersistStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    clearTimeout(timer)
    if (!pending) return
    const { name, value } = pending
    pending = null
    try {
      localStorage.setItem(name, JSON.stringify(value))
    } catch {
      // Storage full or blocked: the cloud copy still has everything.
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())
  }
  // When the browser is idle, so the write never lands in the middle of an animation.
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 0))
  return {
    getItem: (name) => {
      try {
        const raw = localStorage.getItem(name)
        return raw ? (JSON.parse(raw) as StorageValue<S>) : null
      } catch {
        return null
      }
    },
    setItem: (name, value) => {
      pending = { name, value }
      clearTimeout(timer)
      timer = setTimeout(() => idle(flush), delay)
    },
    removeItem: (name) => {
      pending = null
      clearTimeout(timer)
      try {
        localStorage.removeItem(name)
      } catch {
        // Nothing to remove.
      }
    },
  }
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      months: {},
      currency: DEFAULT_CURRENCIES,
      expenses: [],
      expenseCats: DEFAULT_EXPENSE_CATS,
      places: [],
      year: currentYear(),
      yearRange: `${START_YEAR}-${END_YEAR}`,
      dashMode: 'plan',
      clipboard: null,
      modal: null,
      goals: {},
      goalNotes: {},
      life: EMPTY_LIFE,
      setLifeVision: (vision) => set((s) => ({ life: { ...s.life, vision } })),
      addLifeGoal: (g) => {
        const goal: LifeGoal = {
          id: uid(), text: g.text.trim(), why: (g.why ?? '').trim(), area: g.area, byAge: cleanAge(g.byAge), done: false, doneAt: null, createdAt: Date.now(),
        }
        set((s) => ({ life: { ...s.life, goals: [...s.life.goals, goal] } }))
        return goal.id
      },
      updateLifeGoal: (id, patch) =>
        set((s) => ({
          life: {
            ...s.life,
            goals: s.life.goals.map((g) => {
              if (g.id !== id) return g
              const next = { ...g, ...patch }
              if ('byAge' in patch) next.byAge = cleanAge(patch.byAge)
              if ('text' in patch) next.text = (patch.text ?? '').trim() || g.text
              if ('why' in patch) next.why = (patch.why ?? '').trim()
              if ('done' in patch) next.doneAt = patch.done ? (g.done ? g.doneAt : Date.now()) : null
              return next
            }),
          },
        })),
      removeLifeGoal: (id) =>
        set((s) => {
          // Yearly goals linked to it stay, unlinked (only the years that had one are copied).
          let goals = s.goals
          for (const [y, list] of Object.entries(s.goals)) {
            if (!list.some((g) => g.lifeId === id)) continue
            if (goals === s.goals) goals = { ...s.goals }
            goals[y] = list.map((g) => {
              if (g.lifeId !== id) return g
              const { lifeId: _gone, ...rest } = g
              return rest
            })
          }
          return { goals, life: { ...s.life, goals: s.life.goals.filter((g) => g.id !== id) } }
        }),
      moveLifeGoal: (id, to, within) =>
        set((s) => {
          const list = s.life.goals
          const goal = list.find((g) => g.id === id)
          if (!goal) return {}
          const rest = list.filter((g) => g.id !== id)
          const others = within.filter((x) => x !== id)
          let i: number
          if (to < others.length) i = rest.findIndex((g) => g.id === others[to])
          else {
            // After the last one shown together.
            const last = others.length ? rest.findIndex((g) => g.id === others[others.length - 1]) : -1
            i = last < 0 ? rest.length : last + 1
          }
          if (i < 0) i = rest.length
          rest.splice(i, 0, goal)
          return { life: { ...s.life, goals: rest } }
        }),
      setGoalNote: (year, text) =>
        set((s) => {
          const { [year]: _old, ...rest } = s.goalNotes
          return { goalNotes: text ? { ...rest, [year]: text } : rest }
        }),
      goalAreas: DEFAULT_GOAL_AREAS,
      sources: [],
      kinds: DEFAULT_KINDS,
      birthday: null,
      setBirthday: (b) => set({ birthday: b && /^\d{4}-\d{2}-\d{2}$/.test(b) ? b : null }),
      yearNotes: {},
      setYearNote: (year, text) =>
        set((s) => {
          const { [year]: _old, ...rest } = s.yearNotes
          return { yearNotes: text ? { ...rest, [year]: text } : rest }
        }),
      view: 'planner',
      prevView: 'planner',
      sidebar: true,
      drawer: false,
      openAllMonths: false,
      setOpenAllMonths: (openAllMonths) => set({ openAllMonths }),
      hiddenCharts: [],
      toggleChart: (id) =>
        set((s) => ({ hiddenCharts: s.hiddenCharts.includes(id) ? s.hiddenCharts.filter((c) => c !== id) : [...s.hiddenCharts, id] })),
      blurred: [],
      toggleBlur: (id) => set((s) => ({ blurred: s.blurred.includes(id) ? s.blurred.filter((c) => c !== id) : [...s.blurred, id] })),
      setBlurred: (ids, on) => set((s) => ({ blurred: on ? [...new Set([...s.blurred, ...ids])] : s.blurred.filter((c) => !ids.includes(c)) })),
      peeking: null,
      prefs: DEFAULT_PREFS,
      setPrefs: (patch) => set((s) => ({ prefs: parsePrefs({ ...s.prefs, ...patch }) })),
      device: DEFAULT_DEVICE,
      setDevice: (patch) => set((s) => ({ device: parseDevice({ ...s.device, ...patch }) })),
      phoneCols: 1,
      setPhoneCols: (phoneCols) => set({ phoneCols }),
      needsCols: 3,
      setNeedsCols: (needsCols) => set({ needsCols }),

      setView: (view) => set((s) => ({ view, prevView: view === 'settings' && s.view !== 'settings' ? s.view : s.prevView })),
      assetCat: 'all',
      assetPeriod: { mode: 'all', from: currentYear(), to: Math.min(END_YEAR, currentYear() + 4), month: new Date().getMonth() },
      setAssetCat: (assetCat) => set({ assetCat }),
      assetFavorite: null,
      setAssetFavorite: (assetFavorite) => set({ assetFavorite }),
      setAssetPeriod: (p) =>
        set((s) => {
          const clamp = (y: number) => Math.min(END_YEAR, Math.max(START_YEAR, y))
          const next = { ...s.assetPeriod, ...p }
          const from = clamp(Math.min(next.from, next.to))
          const to = clamp(Math.max(next.from, next.to))
          const month = Math.min(11, Math.max(0, Math.round(Number(next.month ?? new Date().getMonth()) || 0)))
          return { assetPeriod: { mode: next.mode, from, to, month } }
        }),
      setSidebar: (sidebar) => set({ sidebar }),
      setDrawer: (drawer) => set({ drawer }),

      setYear: (year) => set({ year: Math.min(END_YEAR, Math.max(START_YEAR, year)) }),
      setMainCurrency: (patch) => set((s) => ({ currency: parseCurrencies({ ...s.currency, main: { ...s.currency.main, ...patch } }) })),
      setAltCurrency: (patch) => set((s) => ({ currency: parseCurrencies({ ...s.currency, alt: { ...s.currency.alt, ...patch } }) })),
      setDashMode: (dashMode) => set({ dashMode }),
      openModal: (modal) => {
        // Editing an expense that's in another expense mode (e.g. from a Wants item): open that mode first.
        if (modal?.type === 'expense' && modal.editId) {
          const s = get()
          const book = s.expenses.some((e) => e.id === modal.editId) ? null : Object.entries(s.bookData).find(([, d]) => d.expenses.some((e) => e.id === modal.editId))?.[0]
          if (book && s.books.some((b) => b.id === book)) s.switchBook(book)
        }
        set({ modal })
      },
      closeModal: () => set({ modal: null }),

      setMonthField: (key, field, value) =>
        set((s) => {
          const m = s.months[key] ?? emptyMonth()
          const v = field === 'earned' || field === 'netWorthGoal' ? value : (value ?? 0)
          return { months: { ...s.months, [key]: { ...m, [field]: v } } }
        }),

      setMonthNotes: (key, notes) =>
        set((s) => ({ months: { ...s.months, [key]: { ...(s.months[key] ?? emptyMonth()), notes } } })),

      fillYear: (year, goal, budget, onlyEmpty) =>
        set((s) => {
          const next = { ...s.months }
          for (let mo = 0; mo < 12; mo++) {
            const key = keyOf(indexOf(year, mo))
            const m = next[key] ?? emptyMonth()
            next[key] = {
              ...m,
              goal: goal !== null && (!onlyEmpty || m.goal === 0) ? goal : m.goal,
              budget: budget !== null && (!onlyEmpty || m.budget === 0) ? budget : m.budget,
            }
          }
          return { months: next }
        }),

      addKind: (label) => {
        const { kinds } = get()
        const name = label.trim().slice(0, MAX_KIND_NAME) || 'New kind'
        const used = new Set(kinds.map((k) => k.color))
        const colors = Object.keys(KIND_COLORS)
        const color = colors.find((c) => !used.has(c)) ?? colors[kinds.length % colors.length]
        const kind: ItemKind = { id: uid(), label: name, hint: '', icon: guessIcon(name), color }
        set({ kinds: [...kinds, kind] })
        return kind.id
      },

      restoreKind: (id) =>
        set((s) => {
          const kind = DEFAULT_KINDS.find((k) => k.id === id)
          return kind && !s.kinds.some((k) => k.id === id) ? { kinds: [...s.kinds, kind] } : {}
        }),

      updateKind: (id, patch) =>
        set((s) => ({
          kinds: s.kinds.map((k) =>
            k.id === id
              ? {
                  ...k,
                  ...patch,
                  label: patch.label === undefined ? k.label : patch.label.trim().slice(0, MAX_KIND_NAME) || k.label,
                  hint: patch.hint === undefined ? k.hint : patch.hint.slice(0, 80),
                }
              : k,
          ),
        })),

      moveKind: (id, to) =>
        set((s) => {
          const from = s.kinds.findIndex((k) => k.id === id)
          if (from < 0 || from === to) return {}
          const kinds = [...s.kinds]
          const [kind] = kinds.splice(from, 1)
          kinds.splice(Math.max(0, Math.min(kinds.length, to)), 0, kind)
          return { kinds }
        }),

      removeKind: (id, moveTo) => {
        const { kinds, months, assetCat } = get()
        if (kinds.length <= 1) return fail('You need at least one kind of item.')
        const used = Object.values(months).some((m) => m.items.some((i) => i.category === id))
        if (used && (!moveTo || moveTo === id || !kinds.some((k) => k.id === moveTo))) return fail('Pick a kind to move its items to first.')
        let next = months
        if (used) {
          next = { ...months }
          for (const [k, m] of Object.entries(months)) {
            if (m.items.some((i) => i.category === id)) next[k] = { ...m, items: m.items.map((i) => (i.category === id ? { ...i, category: moveTo! } : i)) }
          }
          next = cleanLinks(next)
        }
        set({
          kinds: kinds.filter((k) => k.id !== id),
          months: next,
          ...(assetCat === id ? { assetCat: 'all' as const } : {}),
          ...(get().assetFavorite === id ? { assetFavorite: null } : {}),
        })
        return OK
      },

      addItem: (key, data) => {
        const { months } = get()
        const m = months[key] ?? emptyMonth()
        const item: Item = { ...data, id: uid(), createdAt: Date.now() }
        set({ months: { ...months, [key]: { ...m, items: [...m.items, item] } } })
        return { ...warned(key, netCost(item), months), id: item.id }
      },

      setVehiclesAt: (propertyId, vehicleIds) =>
        set((s) => {
          const want = new Set(vehicleIds)
          const months = { ...s.months }
          for (const [k, m] of Object.entries(months)) {
            let changed = false
            const items = m.items.map((i) => {
              if (i.category !== 'vehicle') return i
              const here = i.propertyId === propertyId
              if (want.has(i.id) && !here) return (changed = true), { ...i, propertyId }
              if (!want.has(i.id) && here) return (changed = true), { ...i, propertyId: undefined }
              return i
            })
            if (changed) months[k] = { ...m, items }
          }
          return { months }
        }),

      layouts: {},
      setupNotes: {},
      setupFavorites: {},
      modes: [mainMode()],
      modeId: MAIN_MODE,
      modeData: {},
      switchMode: (id) =>
        set((s) => {
          if (id === s.modeId || !s.modes.some((m) => m.id === id)) return {}
          // Modes saved before they had their own year notes don't have `yearNotes`.
          const next = { ...emptyMode(), ...s.modeData[id] }
          const { [id]: _opened, ...rest } = s.modeData
          return {
            modeId: id,
            months: next.months,
            layouts: next.layouts,
            setupNotes: next.setupNotes,
            setupFavorites: next.setupFavorites,
            yearNotes: next.yearNotes,
            modeData: { ...rest, [s.modeId]: { months: s.months, layouts: s.layouts, setupNotes: s.setupNotes, setupFavorites: s.setupFavorites, yearNotes: s.yearNotes } },
            // Something cut in the other mode can't be moved from here; a copy still pastes.
            clipboard: s.clipboard?.mode === 'cut' ? null : s.clipboard,
          }
        }),
      addMode: (name, copy, kind = 'wants') => {
        const s = get()
        const from = s.modes.find((m) => m.id === s.modeId)
        const sameKind = copy && modeKind(from) === kind
        const mode: ModeInfo = {
          id: uid(),
          name: name.trim().slice(0, MAX_MODE_NAME) || `Mode ${s.modes.length + 1}`,
          createdAt: Date.now(),
          ...(kind === 'needs' ? { kind, needs: sameKind && from?.needs ? unlinkedCopy(from.needs) : starterNeeds(s.expenseCats) } : {}),
          ...(sameKind && kind === 'wants' && from?.wallet ? { wallet: from.wallet } : {}),
        }
        const data = sameKind && kind === 'wants' ? copyOfPlan(s) : emptyMode()
        set({ modes: [...s.modes, mode], modeData: { ...s.modeData, [mode.id]: data } })
        get().switchMode(mode.id)
        return mode.id
      },
      copyModeOver: (id) => {
        const s = get()
        if (id === s.modeId || !s.modes.some((m) => m.id === id)) return () => {}
        const before = { ...emptyMode(), ...s.modeData[id] }
        const made = s.modes.find((m) => m.id === id)?.createdAt
        const needsBefore = s.modes.find((m) => m.id === id)?.needs
        const needsNow = s.modes.find((m) => m.id === s.modeId)?.needs
        const withNeeds = (list: ModeInfo[], needs: NeedsPlan | undefined) => (needs ? list.map((m) => (m.id === id ? { ...m, needs: structuredClone(needs) } : m)) : list)
        set({ modeData: { ...s.modeData, [id]: copyOfPlan(s) }, modes: withNeeds(s.modes, needsNow && unlinkedCopy(needsNow)) })
        return () =>
          set((now) => {
            // Gone, or another mode has this id now that the main one changed.
            if (now.modes.find((m) => m.id === id)?.createdAt !== made) return {}
            const modes = withNeeds(now.modes, needsBefore)
            // It may have been opened since, and then its plan is the one in use.
            return now.modeId === id ? { ...before, modes } : { modeData: { ...now.modeData, [id]: before }, modes }
          })
      },
      setModeWallet: (link) =>
        set((s) => ({
          modes: s.modes.map((m) => {
            if (m.id !== s.modeId) return m
            const { wallet: _before, ...rest } = m
            return link ? { ...rest, wallet: link } : rest
          }),
        })),
      setNeeds: (patch) => set((s) => ({ modes: changeNeeds(s, (n) => ({ ...n, ...patch })) })),
      setNeedMonthBudget: (key, amount) =>
        set((s) => ({
          modes: changeNeeds(s, (n) => {
            const { [key]: _old, ...rest } = n.monthBudgets
            return { ...n, monthBudgets: amount === null ? rest : { ...rest, [key]: Math.max(0, amount) } }
          }),
        })),
      addNeed: (id) => set((s) => ({ modes: changeNeeds(s, (n) => (n.cats.includes(id) ? n : { ...n, cats: [...n.cats, id] })) })),
      removeNeed: (id) => {
        const before = get().modes.find((m) => m.id === get().modeId)?.needs
        set((s) => ({ modes: changeNeeds(s, (n) => ({ ...n, cats: n.cats.filter((c) => c !== id) })) }))
        return () => before && set((s) => ({ modes: changeNeeds(s, () => before) }))
      },
      addNeedItem: (data, send) => {
        const item: NeedItem = { id: shortId(), ...cleanExpense(data), createdAt: Date.now() }
        set((s) => ({ modes: changeNeeds(s, (n) => ({ ...n, items: [...n.items, item] })) }))
        if (send) get().setNeedsSent([item.id], true)
        return item.id
      },
      updateNeedItem: (id, data) =>
        set((s) => {
          const clean = cleanExpense(data)
          const link = currentItems(s).find((i) => i.id === id)?.expenseId
          return {
            modes: changeNeeds(s, (n) => ({ ...n, items: n.items.map((i) => (i.id === id ? { ...i, ...clean } : i)) })),
            ...(link ? mapAllExpenses(s, (l) => (l.some((e) => e.id === link) ? l.map((e) => (e.id === link ? settle(walletOf(s, link), { ...e, ...clean }, undefined, e) : e)) : l)) : {}),
          }
        }),
      removeNeedItem: (id) => {
        const s = get()
        const item = currentItems(s).find((i) => i.id === id)
        if (!item) return undefined
        const mode = s.modeId
        const gone = item.expenseId ? findExpenses(s, new Set([item.expenseId])) : []
        set((now) => ({
          modes: changeNeeds(now, (n) => ({ ...n, items: n.items.filter((i) => i.id !== id) })),
          ...(gone.length ? dropExpenses(now, new Set([item.expenseId!])) : {}),
        }))
        const undo = () =>
          set((now) =>
            now.modeId !== mode
              ? {}
              : {
                  modes: changeNeeds(now, (n) => ({ ...n, items: [...n.items, item] })),
                  ...putBackExpenses(now, gone),
                },
          )
        return { item, wasSent: gone.length > 0, undo }
      },
      setNeedsSent: (ids, on, account, book, takeOff) => {
        const s = get()
        const inExpenses = allExpenseIds(s)
        const wanted = new Set(ids)
        const changing = currentItems(s).filter((i) => wanted.has(i.id) && isSent(i, inExpenses) !== on)
        const changed = changing.map((i) => i.id)
        // Taking them out and back in doesn't make ones that weren't coming off the money start to.
        const back = on || findExpenses(s, new Set(changing.map((i) => i.expenseId))).some((t) => comesOff(bookOf(s, t.book).wallet, t.expense))
        if (changing.length) {
          const links = new Map(changing.map((i) => [i.id, shortId()]))
          const gone = new Set(changing.map((i) => i.expenseId))
          // Paid from: the item's own account, else the one just picked.
          const paid = (i: NeedItem) => (on && !i.account && account ? { account } : {})
          const made: Expense[] = changing.map(({ expenseId: _old, late: _late, ...i }) => settle(bookOf(s, book).wallet, { ...i, ...paid(i), id: links.get(i.id)!, createdAt: Date.now() }, takeOff))
          set((now) => ({
            modes: changeNeeds(now, (n) => ({
              ...n,
              items: n.items.map((i) => {
                if (!links.has(i.id)) return i
                const { expenseId: _old, ...rest } = i
                return on ? { ...rest, ...paid(i), expenseId: links.get(i.id) } : rest
              }),
            })),
            ...(on ? addToBook(now, book, made) : dropExpenses(now, gone)),
          }))
        }
        return { count: changed.length, undo: () => void get().setNeedsSent(changed, !on, undefined, book, back) }
      },
      importNeedItems: (expenseIds, keep) => {
        const s = get()
        const wanted = new Set(expenseIds)
        const picked = s.expenses.filter((e) => wanted.has(e.id))
        const mode = s.modeId
        const items: NeedItem[] = picked.map((e) => ({ ...e, id: shortId(), ...(keep ? { expenseId: e.id } : {}) }))
        const made = new Set(items.map((i) => i.id))
        set((now) => ({
          modes: changeNeeds(now, (n) => ({ ...n, items: [...n.items, ...items] })),
          ...(keep ? {} : { expenses: now.expenses.filter((e) => !wanted.has(e.id)) }),
        }))
        const undo = () =>
          set((now) => {
            if (now.modeId !== mode) return {}
            const here = new Set(now.expenses.map((e) => e.id))
            return {
              modes: changeNeeds(now, (n) => ({ ...n, items: n.items.filter((i) => !made.has(i.id)) })),
              ...(keep ? {} : { expenses: [...now.expenses, ...picked.filter((e) => !here.has(e.id))] }),
            }
          })
        return { count: items.length, undo }
      },
      renameMode: (id, name) =>
        set((s) => ({ modes: s.modes.map((m) => (m.id === id ? { ...m, name: name.trim().slice(0, MAX_MODE_NAME) || m.name } : m)) })),
      setMainMode: (id) =>
        set((s) => {
          const mode = s.modes.find((m) => m.id === id)
          const main = s.modes.find((m) => modeKind(m) === modeKind(mode))
          if (!mode || !main || main.id === id) return {}
          // Trading places keeps the same modes open on a plan with a limit, since the first ones of each kind are.
          if (main.id !== MAIN_MODE) return { modes: s.modes.map((m) => (m.id === id ? main : m.id === main.id ? mode : m)) }
          // The main Wants mode is saved at the top of the plan under its fixed id, so the two trade ids as well.
          const traded = (x: string) => (x === id ? MAIN_MODE : x === MAIN_MODE ? id : x)
          return {
            modes: s.modes.map((m) => (m.id === id ? { ...main, id } : m.id === MAIN_MODE ? { ...mode, id: MAIN_MODE } : m)),
            modeId: traded(s.modeId),
            modeData: Object.fromEntries(Object.entries(s.modeData).map(([k, v]) => [traded(k), v])),
          }
        }),
      removeMode: (id) => {
        if (id === MAIN_MODE) return
        const s = get()
        if (s.modeId === id) {
          const kind = modeKind(s.modes.find((m) => m.id === id))
          s.switchMode(s.modes.find((m) => m.id !== id && modeKind(m) === kind)?.id ?? MAIN_MODE)
        }
        set((s) => {
          const { [id]: _gone, ...rest } = s.modeData
          return { modes: s.modes.filter((m) => m.id !== id), modeData: rest }
        })
      },
      setSetupNote: (monthKey, text) =>
        set((s) => {
          const { [monthKey]: _old, ...rest } = s.setupNotes
          return { setupNotes: text ? { ...rest, [monthKey]: text } : rest }
        }),
      toggleSetupFavorite: (monthKey, propertyId) => {
        const list = get().setupFavorites[monthKey] ?? []
        const now = !list.includes(propertyId)
        const next = now ? [...list, propertyId] : list.filter((id) => id !== propertyId)
        set((s) => {
          const { [monthKey]: _old, ...rest } = s.setupFavorites
          return { setupFavorites: next.length ? { ...rest, [monthKey]: next } : rest }
        })
        return now
      },
      setKeptAt: (monthKey, vehicleId, propertyId, copy) =>
        set((s) => {
          const { [vehicleId]: _old, ...rest } = s.layouts[monthKey] ?? copy ?? {}
          return { layouts: { ...s.layouts, [monthKey]: propertyId ? { ...rest, [vehicleId]: propertyId } : rest } }
        }),
      fillLayout: (monthKey, placements) => set((s) => ({ layouts: { ...s.layouts, [monthKey]: { ...placements } } })),
      resetLayout: (monthKey) =>
        set((s) => {
          if (!s.layouts[monthKey]) return {}
          const { [monthKey]: _gone, ...rest } = s.layouts
          return { layouts: rest }
        }),

      keepVehicleAt: (vehicleId, propertyId) =>
        set((s) => {
          for (const [k, m] of Object.entries(s.months)) {
            const at = m.items.findIndex((i) => i.id === vehicleId && i.category === 'vehicle')
            if (at < 0) continue
            const items = [...m.items]
            items[at] = { ...items[at], propertyId: propertyId ?? undefined }
            return { months: { ...s.months, [k]: { ...m, items } } }
          }
          return {}
        }),

      updateItem: (key, id, data) => {
        const { months } = get()
        const m = months[key] ?? emptyMonth()
        // Marked spent: its expense (in whichever expense mode) keeps the same name and amount.
        const link = m.items.find((i) => i.id === id)?.expenseId
        const paid = { name: data.name.trim().slice(0, MAX_ITEM_NAME), amount: Math.max(0, netCost(data)) }
        set((s) => ({
          months: { ...months, [key]: { ...m, items: m.items.map((i) => (i.id === id ? { ...i, ...data } : i)) } },
          ...(link ? mapAllExpenses(s, (l) => (l.some((e) => e.id === link) ? l.map((e) => (e.id === link ? { ...e, ...paid } : e)) : l)) : {}),
        }))
        return warned(key, netCost(data), months, id)
      },

      toggleFavorite: (key, id) => {
        const m = get().months[key]
        const item = m?.items.find((i) => i.id === id)
        if (!m || !item) return false
        const favorite = !item.favorite
        set((s) => ({
          months: {
            ...s.months,
            [key]: { ...m, items: m.items.map((i) => (i.id === id ? { ...i, favorite } : i)) },
          },
        }))
        return favorite
      },

      removeItem: (key, id) =>
        set((s) => {
          const m = s.months[key]
          if (!m) return {}
          const clipboard = s.clipboard?.mode === 'cut' && s.clipboard.item.id === id ? null : s.clipboard
          const link = m.items.find((i) => i.id === id)?.expenseId
          const months = { ...s.months, [key]: { ...m, items: m.items.filter((i) => i.id !== id) } }
          // Vehicles kept at a deleted property are no longer kept anywhere; a deleted vehicle is no longer sold for another.
          for (const [k, mo] of Object.entries(months)) {
            if (mo.items.some((i) => i.propertyId === id || i.sells?.id === id)) {
              months[k] = {
                ...mo,
                items: mo.items.map((i) => (i.propertyId === id ? { ...i, propertyId: undefined } : i)).map((i) => (i.sells?.id === id ? { ...i, sells: undefined } : i)),
              }
            }
          }
          return { months, clipboard, ...(link ? dropExpenses(s, new Set([link])) : {}) }
        }),

      transferItem: (fromKey, id, toKey, mode, at) => {
        const { months } = get()
        const src = months[fromKey]
        const item = src?.items.find((i) => i.id === id)
        if (!src || !item) return fail('That item no longer exists.')
        if (mode === 'move' && at?.id === id) return OK
        const next = { ...months }
        if (mode === 'move') next[fromKey] = { ...src, items: src.items.filter((i) => i.id !== id) }
        const dest = next[toKey] ?? emptyMonth()
        const moved = mode === 'move' ? item : { ...unlinked(item), id: uid(), createdAt: Date.now() }
        const items = [...dest.items]
        const ti = at ? items.findIndex((i) => i.id === at.id) : -1
        if (ti < 0) items.push(moved)
        else items.splice(ti + (at!.after ? 1 : 0), 0, moved)
        next[toKey] = { ...dest, items }
        set({ months: next })
        // Reordering inside the same month doesn't change what it spends
        if (mode === 'move' && fromKey === toKey) return OK
        return warned(toKey, netCost(moved), months)
      },

      transferItems: (ids, toKey, mode, at) => {
        const { months } = get()
        const want = new Set(ids)
        // In the order they're shown: by month, then by place in the month
        const picked = Object.keys(months)
          .sort()
          .flatMap((key) => months[key].items.filter((i) => want.has(i.id)).map((item) => ({ key, item })))
        if (!picked.length) return fail('Those items no longer exist.')
        if (picked.length === 1) return get().transferItem(picked[0].key, picked[0].item.id, toKey, mode, at)
        if (mode === 'move' && at && want.has(at.id)) return OK
        const next = { ...months }
        if (mode === 'move') for (const { key } of picked) next[key] = { ...next[key], items: next[key].items.filter((i) => !want.has(i.id)) }
        const dest = next[toKey] ?? emptyMonth()
        const moved = picked.map(({ item }) => (mode === 'move' ? item : { ...unlinked(item), id: uid(), createdAt: Date.now() }))
        const items = [...dest.items]
        const ti = at ? items.findIndex((i) => i.id === at.id) : -1
        if (ti < 0) items.push(...moved)
        else items.splice(ti + (at!.after ? 1 : 0), 0, ...moved)
        next[toKey] = { ...dest, items }
        set({ months: next })
        // Only what wasn't already in that month adds to what it spends
        const added = picked.reduce((sum, p) => sum + (mode === 'copy' ? p.item.price : p.key !== toKey ? netCost(p.item) : 0), 0)
        return added ? warned(toKey, added, months) : OK
      },

      removeItems: (ids) => {
        const want = new Set(ids)
        const { months: before, modeId } = get()
        // Their months, and the months of any vehicles kept at a deleted property.
        // (and of any vehicles that sold a deleted one)
        const linked = (i: Item) => (!!i.propertyId && want.has(i.propertyId)) || (!!i.sells && want.has(i.sells.id))
        const touched = Object.keys(before).filter((k) => before[k].items.some((i) => want.has(i.id) || linked(i)))
        // Ones marked spent take their expense with them, as a Needs item does (and undo brings it back).
        const links = new Set(touched.flatMap((k) => before[k].items.filter((i) => want.has(i.id) && i.expenseId).map((i) => i.expenseId!)))
        const gone = findExpenses(get(), links)
        set((s) => {
          const months = { ...s.months }
          for (const k of touched) {
            months[k] = {
              ...months[k],
              items: months[k].items
                .filter((i) => !want.has(i.id))
                .map((i) => (i.propertyId && want.has(i.propertyId) ? { ...i, propertyId: undefined } : i))
                .map((i) => (i.sells && want.has(i.sells.id) ? { ...i, sells: undefined } : i)),
            }
          }
          return {
            months,
            clipboard: s.clipboard?.mode === 'cut' && want.has(s.clipboard.item.id) ? null : s.clipboard,
            ...(gone.length ? dropExpenses(s, links) : {}),
          }
        })
        return () =>
          set((s) => {
            if (s.modeId !== modeId) return {}
            const months = { ...s.months }
            for (const k of touched) {
              // Back in their places, keeping anything changed or added since.
              const now = new Map((s.months[k]?.items ?? []).map((i) => [i.id, i]))
              const had = before[k].items
              const back = had.flatMap((i) => {
                if (want.has(i.id)) return [i]
                const cur = now.get(i.id)
                if (!cur) return []
                return [{
                  ...cur,
                  ...(i.propertyId && want.has(i.propertyId) ? { propertyId: i.propertyId } : {}),
                  ...(i.sells && want.has(i.sells.id) ? { sells: i.sells } : {}),
                }]
              })
              const added = [...now.values()].filter((i) => !had.some((h) => h.id === i.id))
              months[k] = { ...(s.months[k] ?? before[k]), items: [...back, ...added] }
            }
            return { months, ...putBackExpenses(s, gone) }
          })
      },

      copyToClipboard: (key, id, mode) => {
        const item = get().months[key]?.items.find((i) => i.id === id)
        if (item) set({ clipboard: { mode, fromKey: key, item } })
      },

      pasteInto: (toKey) => {
        const { clipboard, months } = get()
        if (!clipboard) return fail('Nothing copied yet.')
        const stillThere = months[clipboard.fromKey]?.items.some((i) => i.id === clipboard.item.id)
        if (clipboard.mode === 'cut' && stillThere) {
          const r = get().transferItem(clipboard.fromKey, clipboard.item.id, toKey, 'move')
          if (r.ok) set({ clipboard: null })
          return r
        }
        const dest = months[toKey] ?? emptyMonth()
        const copy = { ...unlinked(clipboard.item), id: uid(), createdAt: Date.now() }
        set({
          months: { ...months, [toKey]: { ...dest, items: [...dest.items, copy] } },
          clipboard: clipboard.mode === 'cut' ? null : clipboard,
        })
        return warned(toKey, clipboard.item.price, months)
      },

      clearClipboard: () => set({ clipboard: null }),

      setItemsSpent: (ids, on, pay) => {
        const s = get()
        const inExpenses = allExpenseIds(s)
        const want = new Set(ids)
        const changing = Object.entries(s.months).flatMap(([key, m]) => m.items.filter((i) => want.has(i.id) && isSent(i, inExpenses) !== on).map((item) => ({ key, item })))
        if (!changing.length) return { count: 0, expenses: [], undo: () => {} }

        const links = new Map(changing.map((c) => [c.item.id, shortId()]))
        const gone = new Set(changing.map((c) => c.item.expenseId))
        const taken = on ? [] : findExpenses(s, gone)
        const today = todayKey()
        const one = changing.length === 1
        const category = pay?.category ?? wantsCategory(s.expenseCats)
        const made: Expense[] = changing.map(({ key, item }) => settle(bookOf(s, pay?.book).wallet, {
          id: links.get(item.id)!,
          ...cleanExpense({
            date: pay?.date ?? spentDay(key, today),
            amount: (one ? pay?.amount : undefined) ?? Math.max(0, netCost(item)),
            name: (one ? pay?.name : undefined) ?? item.name,
            category,
            place: pay?.place,
            notes: pay?.notes,
            account: pay?.account,
          }),
          createdAt: Date.now(),
        }, pay?.takeOff))
        /** An item changed by the name and price really paid, when they were typed. Its expense and it stay the same. */
        const asPaid = (i: Item): Item => ({
          ...i,
          ...(one && pay?.name?.trim() ? { name: made[0].name } : {}),
          ...(one && pay?.amount !== undefined ? { price: priceFor(i, made[0].amount) } : {}),
        })
        set((now) => ({
          months: mapItemsIn(now.months, (i) => {
            if (!links.has(i.id)) return i
            const { expenseId: _old, ...rest } = i
            return on ? { ...asPaid(rest), expenseId: links.get(i.id) } : rest
          }),
          ...(on ? addToBook(now, pay?.book, made) : dropExpenses(now, gone)),
        }))

        // Puts each item back as it was (its name, price and expense), unless it was changed again or is gone since.
        const undo = () =>
          set((now) => {
            const was = new Map(changing.map((c) => [c.item.id, c.item]))
            const back = new Set<string | undefined>()
            const months = mapItemsIn(now.months, (i) => {
              const old = was.get(i.id)
              if (!old || i.expenseId !== (on ? links.get(i.id) : undefined)) return i
              back.add(on ? i.expenseId : old.expenseId)
              const { expenseId: _now, ...rest } = i
              if (!on) return { ...rest, expenseId: old.expenseId }
              const paid = asPaid(old)
              return { ...rest, ...(rest.name === paid.name ? { name: old.name } : {}), ...(rest.price === paid.price ? { price: old.price } : {}) }
            })
            return { months, ...(on ? dropExpenses(now, back) : putBackExpenses(now, taken.filter((t) => back.has(t.expense.id)))) }
          })
        return { count: changing.length, expenses: on ? made.map((e) => e.id) : [], undo }
      },

      addGoal: (year, area, text, lifeId, notes) =>
        set((s) => {
          const linked = lifeId && s.life.goals.some((l) => l.id === lifeId) ? { lifeId } : {}
          const note = notes?.trim() ? { notes: notes.slice(0, MAX_GOAL_NOTE) } : {}
          const goal: Goal = { id: uid(), text: text.trim(), area, done: false, createdAt: Date.now(), ...linked, ...note }
          return { goals: { ...s.goals, [year]: [...(s.goals[year] ?? []), goal] } }
        }),

      updateGoal: (year, id, patch) =>
        set((s) => ({
          goals: {
            ...s.goals,
            [year]: (s.goals[year] ?? []).map((g) => {
              if (g.id !== id) return g
              const next = { ...g, ...patch }
              // An empty note isn't kept (nothing to show, nothing to save).
              if (patch.notes !== undefined && !patch.notes.trim()) delete next.notes
              else if (next.notes) next.notes = next.notes.slice(0, MAX_GOAL_NOTE)
              return next
            }),
          },
        })),

      moveGoal: (year, id, area, at) =>
        set((s) => {
          const list = s.goals[year] ?? []
          const goal = list.find((g) => g.id === id)
          if (!goal || at?.id === id) return {}
          const rest = list.filter((g) => g.id !== id)
          let i = at ? rest.findIndex((g) => g.id === at.id) : -1
          if (i < 0) {
            // End of the area: right after its last goal.
            const last = rest.map((g) => g.area).lastIndexOf(area)
            i = last < 0 ? rest.length : last + 1
          } else if (at!.after) i++
          rest.splice(i, 0, { ...goal, area })
          return { goals: { ...s.goals, [year]: rest } }
        }),

      removeGoal: (year, id) =>
        set((s) => ({ goals: { ...s.goals, [year]: (s.goals[year] ?? []).filter((g) => g.id !== id) } })),

      carryOverGoals: (year) => {
        const { goals } = get()
        const next = goals[year + 1] ?? []
        const seen = new Set(next.map((g) => `${g.area}|${g.text.toLowerCase()}`))
        const copies = (goals[year] ?? [])
          .filter((g) => !g.done && !seen.has(`${g.area}|${g.text.toLowerCase()}`))
          .map((g) => ({ ...g, id: uid(), createdAt: Date.now() }))
        if (copies.length) set({ goals: { ...goals, [year + 1]: [...next, ...copies] } })
        return copies.length
      },

      addArea: (label) => {
        const { goalAreas } = get()
        const name = label.trim().slice(0, MAX_AREA_NAME) || 'New area'
        const used = new Set(goalAreas.map((a) => a.color))
        const colors = Object.keys(GOAL_COLORS)
        const color = colors.find((c) => !used.has(c)) ?? colors[goalAreas.length % colors.length]
        const area: GoalAreaDef = { id: uid(), label: name, hint: '', icon: guessAreaIcon(name), color }
        set({ goalAreas: [...goalAreas, area] })
        return area.id
      },

      restoreArea: (id) =>
        set((s) => {
          const area = DEFAULT_GOAL_AREAS.find((a) => a.id === id)
          return area && !s.goalAreas.some((a) => a.id === id) ? { goalAreas: [...s.goalAreas, area] } : {}
        }),

      updateArea: (id, patch) =>
        set((s) => ({
          goalAreas: s.goalAreas.map((a) =>
            a.id === id
              ? {
                  ...a,
                  ...patch,
                  label: patch.label === undefined ? a.label : patch.label.trim().slice(0, MAX_AREA_NAME) || a.label,
                  hint: patch.hint === undefined ? a.hint : patch.hint.slice(0, 80),
                }
              : a,
          ),
        })),

      moveArea: (id, to) =>
        set((s) => {
          const from = s.goalAreas.findIndex((a) => a.id === id)
          if (from < 0 || from === to) return {}
          const goalAreas = [...s.goalAreas]
          const [area] = goalAreas.splice(from, 1)
          goalAreas.splice(Math.max(0, Math.min(goalAreas.length, to)), 0, area)
          return { goalAreas }
        }),

      removeArea: (id, moveTo) => {
        const { goalAreas, goals, life } = get()
        if (goalAreas.length <= 1) return fail('You need at least one goal area.')
        const usedByLife = life.goals.some((g) => g.area === id)
        const used = usedByLife || Object.values(goals).some((list) => list.some((g) => g.area === id))
        if (used && (!moveTo || moveTo === id || !goalAreas.some((a) => a.id === moveTo))) return fail('Pick an area to move its goals to first.')
        let next = goals
        if (used) {
          next = { ...goals }
          for (const [y, list] of Object.entries(goals)) {
            if (list.some((g) => g.area === id)) next[y] = list.map((g) => (g.area === id ? { ...g, area: moveTo! } : g))
          }
        }
        set({
          goalAreas: goalAreas.filter((a) => a.id !== id),
          goals: next,
          ...(usedByLife ? { life: { ...life, goals: life.goals.map((g) => (g.area === id ? { ...g, area: moveTo! } : g)) } } : {}),
        })
        return OK
      },

      addSource: (kind) => {
        const source: IncomeSource = {
          id: uid(), name: '', kind, stage: 'idea', monthlyGoal: 0, price: 0, costPerSale: 0, monthlyCosts: 0,
          steps: [], notes: '', createdAt: Date.now(),
        }
        set((s) => ({ sources: [...s.sources, source] }))
        return source.id
      },

      updateSource: (id, patch) =>
        set((s) => ({ sources: s.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),

      removeSource: (id) => set((s) => ({ sources: s.sources.filter((x) => x.id !== id) })),
      moveSource: (id, to) => set((s) => ({ sources: moveTo(s.sources, id, to) })),

      addStep: (sourceId, text) => {
        const clean = text.trim()
        if (!clean) return
        set((s) => ({
          sources: s.sources.map((x) =>
            x.id === sourceId ? { ...x, steps: [...x.steps, { id: uid(), text: clean, done: false }] } : x,
          ),
        }))
      },

      updateStep: (sourceId, stepId, patch) =>
        set((s) => ({
          sources: s.sources.map((x) =>
            x.id === sourceId ? { ...x, steps: x.steps.map((st) => (st.id === stepId ? { ...st, ...patch } : st)) } : x,
          ),
        })),

      moveStep: (sourceId, stepId, to) =>
        set((s) => ({ sources: s.sources.map((x) => (x.id === sourceId ? { ...x, steps: moveTo(x.steps, stepId, to) } : x)) })),
      removeStep: (sourceId, stepId) =>
        set((s) => ({
          sources: s.sources.map((x) => (x.id === sourceId ? { ...x, steps: x.steps.filter((st) => st.id !== stepId) } : x)),
        })),

      addExpense: (data) => {
        const e = settle(get().wallet, { id: shortId(), ...cleanExpense(data), createdAt: Date.now() }, data.takeOff)
        set((s) => ({ expenses: [...s.expenses, e] }))
        return e.id
      },
      updateExpense: (id, data) =>
        set((s) => {
          const clean = cleanExpense(data)
          // An item sent here from Needs stays the same as its expense.
          // A Wants item marked spent follows its name and amount (its price becomes what was really paid).
          const want = (i: Item) => (i.expenseId === id ? { ...i, name: clean.name || i.name, price: priceFor(i, clean.amount) } : i)
          return {
            expenses: s.expenses.map((e) => (e.id === id ? settle(s.wallet, { ...e, ...clean }, data.takeOff, e) : e)),
            modes: mapNeedItems(s.modes, (i) => (i.expenseId === id ? { ...i, ...clean } : i)),
            ...mapWantItems(s, want),
          }
        }),
      removeExpense: (id) => {
        const e = get().expenses.find((x) => x.id === id)
        if (e) set((s) => ({ expenses: s.expenses.filter((x) => x.id !== id) }))
        return e
      },
      restoreExpense: (e) => set((s) => (s.expenses.some((x) => x.id === e.id) ? {} : { expenses: [...s.expenses, e] })),

      addExpenseCat: (label) => {
        const cats = get().expenseCats
        const name = label.trim().slice(0, MAX_CAT_NAME) || 'New category'
        const used = new Set(cats.map((c) => c.color))
        const colors = Object.keys(KIND_COLORS)
        const color = colors.find((c) => !used.has(c)) ?? colors[cats.length % colors.length]
        const cat: ExpenseCategory = { id: uid(), label: name, icon: guessExpenseIcon(name), color, items: [] }
        set({ expenseCats: [...cats, cat] })
        return cat.id
      },
      restoreExpenseCat: (id) =>
        set((s) => {
          const cat = DEFAULT_EXPENSE_CATS.find((c) => c.id === id)
          return cat && !s.expenseCats.some((c) => c.id === id) ? { expenseCats: [...s.expenseCats, cat] } : {}
        }),
      updateExpenseCat: (id, patch) =>
        set((s) => ({
          expenseCats: s.expenseCats.map((c) =>
            c.id === id
              ? {
                  ...c,
                  ...patch,
                  label: patch.label === undefined ? c.label : patch.label.slice(0, MAX_CAT_NAME) || c.label,
                  items: patch.items === undefined ? c.items : uniq(patch.items.map((i) => i.trim().slice(0, MAX_ITEM_NAME))),
                }
              : c,
          ),
        })),
      moveExpenseCat: (id, to) => set((s) => ({ expenseCats: moveTo(s.expenseCats, id, to) })),
      removeExpenseCat: (id, to) =>
        set((s) => {
          const target = to && to !== id && s.expenseCats.some((c) => c.id === to) ? to : ''
          return {
            expenseCats: s.expenseCats.filter((c) => c.id !== id),
            ...mapAllExpenses(s, (l) => (l.some((e) => e.category === id) ? l.map((e) => (e.category === id ? { ...e, category: target } : e)) : l)),
            modes: mapNeedItems(s.modes, (i) => (i.category === id ? { ...i, category: target } : i)),
          }
        }),
      addPlace: (name) =>
        set((s) => {
          const p = name.trim().slice(0, MAX_PLACE_NAME)
          return p && !s.places.some((x) => x.toLowerCase() === p.toLowerCase()) ? { places: [...s.places, p] } : {}
        }),
      removePlace: (name) => set((s) => ({ places: s.places.filter((x) => x.toLowerCase() !== name.trim().toLowerCase()) })),
      renamePlace: (from, to) => {
        const name = to.trim().slice(0, MAX_PLACE_NAME)
        const old = from.trim().toLowerCase()
        if (!name || !old || name === from) return 0
        const { places, expenses } = get()
        const used = expenses.filter((e) => e.place.toLowerCase() === old).length
        // Renamed to a place that's already saved: they become one (uniq keeps the first). Every expense mode follows.
        set({
          places: uniq(places.map((p) => (p.toLowerCase() === old ? name : p))),
          ...mapAllExpenses(get(), (l) => (l.some((e) => e.place.toLowerCase() === old) ? l.map((e) => (e.place.toLowerCase() === old ? { ...e, place: name } : e)) : l)),
          modes: mapNeedItems(get().modes, (i) => (i.place.toLowerCase() === old ? { ...i, place: name } : i)),
        })
        return used
      },

      wallet: EMPTY_WALLET,
      changeWallet: (change) =>
        set((s) => {
          const wallet = change(s.wallet)
          return wallet === s.wallet ? {} : { wallet }
        }),

      books: [mainBook()],
      bookId: MAIN_BOOK,
      bookData: {},
      switchBook: (id) =>
        set((s) => {
          if (id === s.bookId || !s.books.some((b) => b.id === id)) return {}
          const { [id]: next, ...rest } = s.bookData
          return {
            bookId: id,
            expenses: next?.expenses ?? [],
            wallet: next?.wallet ?? EMPTY_WALLET,
            bookData: { ...rest, [s.bookId]: { expenses: s.expenses, wallet: s.wallet } },
          }
        }),
      addBook: (name, keep = false) => {
        const s = get()
        const book: ExpenseBook = { id: shortId(), name: name.trim().slice(0, MAX_MODE_NAME) || `Mode ${s.books.length + 1}`, createdAt: Date.now() }
        // Kept: the same expenses, as copies that never touch the new mode's money (and aren't linked to any item).
        const expenses: Expense[] = keep ? s.expenses.map(({ account: _a, offOn: _o, ...e }) => ({ ...e, id: shortId(), kept: true, copyOf: e.copyOf ?? e.id })) : []
        set({ books: [...s.books, book], bookData: { ...s.bookData, [book.id]: { expenses, wallet: EMPTY_WALLET } } })
        get().switchBook(book.id)
        return book.id
      },
      renameBook: (id, name) =>
        set((s) => ({ books: s.books.map((b) => (b.id === id ? { ...b, name: name.trim().slice(0, MAX_MODE_NAME) || b.name } : b)) })),
      removeBook: (id) => {
        if (id === MAIN_BOOK) return
        const s = get()
        if (!s.books.some((b) => b.id === id)) return
        if (s.bookId === id) s.switchBook(s.books.find((b) => b.id !== id)?.id ?? MAIN_BOOK)
        set((now) => {
          const { [id]: _gone, ...rest } = now.bookData
          return { books: now.books.filter((b) => b.id !== id), bookData: rest }
        })
      },
      clearKept: (id) => {
        const s = get()
        const list = id === s.bookId ? s.expenses : (s.bookData[id]?.expenses ?? [])
        const n = list.filter((e) => e.kept).length
        if (!n) return 0
        const left = list.filter((e) => !e.kept)
        if (id === s.bookId) set({ expenses: left })
        else set({ bookData: { ...s.bookData, [id]: { ...s.bookData[id], expenses: left } } })
        return n
      },
      setMoney: (book, { expenses, wallet }) =>
        set((s) => (book === s.bookId ? { expenses, wallet } : s.books.some((b) => b.id === book) ? { bookData: { ...s.bookData, [book]: { expenses, wallet } } } : {})),
      copyExpenses: (from, to, months, count) => {
        const s = get()
        const has = (id: string) => s.books.some((b) => b.id === id)
        if (from === to || !has(from) || !has(to)) return { count: 0, undo: () => {} }
        const old = bookOf(s, to)
        const { added, expenses, wallet } = copyInto(bookOf(s, from).expenses, old, months, count)
        if (!added.length) return { count: 0, undo: () => {} }
        set(to === s.bookId ? { expenses, wallet } : { bookData: { ...s.bookData, [to]: { expenses, wallet } } })
        const ids = new Set<string | undefined>(added.map((e) => e.id))
        const undo = () =>
          set((now) => {
            const next = { ...now, ...dropExpenses(now, ids) }
            // Money tracking that only started for these stops again, unless it's been changed since.
            if (wallet !== old.wallet && bookOf(now, to).wallet === wallet) {
              if (to === now.bookId) next.wallet = old.wallet
              else next.bookData = { ...next.bookData, [to]: { ...next.bookData[to], wallet: old.wallet } }
            }
            return { expenses: next.expenses, wallet: next.wallet, bookData: next.bookData }
          })
        return { count: added.length, undo }
      },

      school: DEFAULT_SCHOOL,
      changeSchool: (change) =>
        set((s) => {
          const school = change(s.school)
          return school === s.school ? {} : { school }
        }),

      quotes: EMPTY_QUOTES,
      changeQuotes: (change) => set((s) => ({ quotes: change(s.quotes) })),

      forward: [],
      addForward: (title, more = {}) => {
        const clean = cleanForward({ title, ...more })
        const f: Forward = { id: uid(), title: clean.title!, emoji: clean.emoji ?? guessEmoji(clean.title!), date: clean.date ?? '', notes: clean.notes ?? '', done: false, createdAt: Date.now() }
        set((s) => ({ forward: [...s.forward, f] }))
        return f.id
      },
      updateForward: (id, patch) => set((s) => ({ forward: s.forward.map((f) => (f.id === id ? { ...f, ...cleanForward(patch) } : f)) })),
      removeForward: (id) => {
        const f = get().forward.find((x) => x.id === id)
        if (f) set((s) => ({ forward: s.forward.filter((x) => x.id !== id) }))
        return f
      },
      restoreForward: (f) => set((s) => (s.forward.some((x) => x.id === f.id) ? {} : { forward: [...s.forward, f] })),
      reorderForward: (ids) =>
        set((s) => {
          const byId = new Map(s.forward.map((f) => [f.id, f]))
          const want = [...new Set(ids)].filter((id) => byId.has(id))
          const slots = new Set(want)
          let i = 0
          return { forward: s.forward.map((f) => (slots.has(f.id) ? byId.get(want[i++])! : f)) }
        }),

      tasks: [],
      taskKinds: DEFAULT_TASK_KINDS,
      addTask: (data) => {
        const t: Task = { id: uid(), ...cleanTask(data), done: false, doneOn: [], createdAt: Date.now() }
        set((s) => ({ tasks: [...s.tasks, t] }))
        return t.id
      },
      updateTask: (id, patch) =>
        set((s) => ({
          tasks: s.tasks.map((t) => {
            if (t.id !== id) return t
            const next = { ...t, ...cleanTask({ ...t, ...patch }) }
            // A task that stops repeating forgets the days it was ticked off.
            return next.repeat ? next : { ...next, doneOn: [] }
          }),
        })),
      removeTask: (id) => {
        const t = get().tasks.find((x) => x.id === id)
        if (t) set((s) => ({ tasks: s.tasks.filter((x) => x.id !== id) }))
        return t
      },
      restoreTask: (t) => set((s) => (s.tasks.some((x) => x.id === t.id) ? {} : { tasks: [...s.tasks, t] })),
      toggleTask: (id, day) => {
        const t = get().tasks.find((x) => x.id === id)
        if (!t) return false
        const next: Task =
          t.repeat && day ? { ...t, doneOn: t.doneOn.includes(day) ? t.doneOn.filter((k) => k !== day) : [...t.doneOn, day].sort() } : { ...t, done: !t.done }
        set((s) => ({ tasks: s.tasks.map((x) => (x.id === id ? next : x)) }))
        return next.repeat && day ? next.doneOn.includes(day) : next.done
      },
      addTaskKind: (label) => {
        const kinds = get().taskKinds
        const name = label.trim().slice(0, MAX_TASK_KIND_NAME) || 'New kind'
        const used = new Set(kinds.map((k) => k.color))
        const colors = Object.keys(TASK_COLORS)
        const color = colors.find((c) => !used.has(c)) ?? colors[kinds.length % colors.length]
        const kind: TaskKind = { id: uid(), label: name, icon: guessTaskIcon(name), color }
        set({ taskKinds: [...kinds, kind] })
        return kind.id
      },
      restoreTaskKind: (id) =>
        set((s) => {
          const kind = DEFAULT_TASK_KINDS.find((k) => k.id === id)
          return kind && !s.taskKinds.some((k) => k.id === id) ? { taskKinds: [...s.taskKinds, kind] } : {}
        }),
      updateTaskKind: (id, patch) =>
        set((s) => ({
          taskKinds: s.taskKinds.map((k) =>
            k.id === id ? { ...k, ...patch, label: patch.label === undefined ? k.label : patch.label.trim().slice(0, MAX_TASK_KIND_NAME) || k.label } : k,
          ),
        })),
      moveTaskKind: (id, to) => set((s) => ({ taskKinds: moveTo(s.taskKinds, id, to) })),
      removeTaskKind: (id, to) => {
        const { taskKinds, tasks } = get()
        if (taskKinds.length <= 1) return fail('You need at least one kind of task.')
        const left = taskKinds.filter((k) => k.id !== id)
        const target = to && left.some((k) => k.id === to) ? to : left[0].id
        set({
          taskKinds: left,
          tasks: tasks.some((t) => t.kind === id) ? tasks.map((t) => (t.kind === id ? { ...t, kind: target } : t)) : tasks,
        })
        return OK
      },

      importData: (data) => {
        try {
          const next = readSaved(data, get())
          if (!next) return fail('That file is not a Dizayr backup.')
          set({ ...next, clipboard: null })
          return OK
        } catch {
          return fail('Could not read that file.')
        }
      },

      resetAll: () => set({ ...emptyData(), clipboard: null, modal: null }),
    }),
    {
      name: 'dizayr-goal-planner-v1',
      version: 8,
      storage: lazyStorage(),
      partialize: (s) => ({
        months: s.months,
        kinds: s.kinds,
        goals: s.goals,
        goalNotes: s.goalNotes,
        life: s.life,
        goalAreas: s.goalAreas,
        sources: s.sources,
        birthday: s.birthday,
        yearNotes: s.yearNotes,
        currency: s.currency,
        expenses: s.expenses,
        expenseCats: s.expenseCats,
        places: s.places,
        layouts: s.layouts,
        setupNotes: s.setupNotes,
        setupFavorites: s.setupFavorites,
        modes: s.modes,
        modeId: s.modeId,
        modeData: s.modeData,
        tasks: s.tasks,
        forward: s.forward,
        quotes: s.quotes,
        taskKinds: s.taskKinds,
        school: s.school,
        wallet: s.wallet,
        books: s.books,
        bookId: s.bookId,
        bookData: s.bookData,
        year: s.year,
        dashMode: s.dashMode,
        // Settings has its own address, so a reload finds it again from there.
        view: s.view === 'settings' ? s.prevView : s.view,
        sidebar: s.sidebar,
        openAllMonths: s.openAllMonths,
        hiddenCharts: s.hiddenCharts,
        blurred: s.blurred,
        prefs: s.prefs,
        device: s.device,
        phoneCols: s.phoneCols,
        needsCols: s.needsCols,
        assetCat: s.assetCat,
        assetPeriod: s.assetPeriod,
        assetFavorite: s.assetFavorite,
      }),
      // v0 had a selectable currency; amounts are now always pesos.
      // v1 had an "Other" item kind; it's now part of "Status & Other".
      // v2 had a fixed list of item kinds; they're now the starter kinds, which can be changed.
      // v3 had four fixed goal areas with optional custom names; they're now the starter areas, which can be changed.
      // v4 had a fixed peso → US dollar rate (`usdRate`); it's now the main + alternative currency settings.
      // v5 didn't tell events and to-dos apart (`type`).
      // v6 had one set of year notes for every mode; they now belong to the main plan, and each mode has its own.
      // v7 kept the only setting (hide Export and Import) on its own; it's now part of `prefs`.
      migrate: (persisted, version) => {
        const { currency, usdRate, areaLabels, hideBackupButtons, ...rest } = (persisted ?? {}) as Record<string, unknown>
        if (version < 8 && hideBackupButtons === true) rest.prefs = { ...DEFAULT_PREFS, hideBackup: true }
        if (version < 7 && rest.modeId && rest.modeId !== MAIN_MODE) {
          const modeData = (rest.modeData ?? {}) as Record<string, ModeData>
          rest.modeData = { ...modeData, [MAIN_MODE]: { ...emptyMode(), ...modeData[MAIN_MODE], yearNotes: parseYearNotes(rest.yearNotes) } }
          rest.yearNotes = {}
        }
        return {
          months: {},
          year: currentYear(),
          dashMode: 'plan',
          ...rest,
          kinds: parseKinds(rest.kinds) ?? DEFAULT_KINDS,
          goalAreas: parseGoalAreas(rest.goalAreas, areaLabels),
          ...(rest.months ? { months: migrateMonths(rest.months) } : {}),
          ...(rest.tasks ? { tasks: parseTasks(rest.tasks) } : {}),
          ...(rest.assetCat === 'other' ? { assetCat: 'status' } : {}),
          currency: parseCurrencies(currency, usdRate),
        } as Pick<State, 'months' | 'kinds' | 'goalAreas' | 'currency' | 'year' | 'dashMode'>
      },
      // Settings added in a later version get their defaults, and old ones are checked.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>
        return {
          ...current,
          ...p,
          // Settings that used to stay on each device (in `device`) follow the account now: this device's are kept.
          prefs: parsePrefs({ ...movedFrom(p.device), ...(p.prefs && typeof p.prefs === 'object' ? p.prefs : {}) }),
          device: parseDevice(p.device),
          school: parseSchool(p.school),
          forward: parseForward(p.forward),
          quotes: parseQuotes(p.quotes),
          wallet: parseWallet(p.wallet),
          ...parseBooksHere(p),
          life: parseLife(p.life),
          blurred: Array.isArray(p.blurred) ? p.blurred.filter((id): id is string => typeof id === 'string') : [],
          peeking: null,
          ...(p.modes ? { modes: p.modes.map((m) => ({ ...m, ...(m.needs ? { needs: parseNeeds(m.needs) } : {}), ...(m.wallet ? { wallet: parseWalletLink(m.wallet) } : {}) })) } : {}),
        }
      },
    },
  ),
)

// ---- The years covered ----

/**
 * Puts the planner on the years from your settings, as they stand on today's date: the range always holds the current
 * year, and "automatic" ends 14 years after it. Runs whenever settings change (here or synced from another device), when
 * the app comes back into view, and every hour, so New Year moves it along even with the app left open.
 */
function syncYears() {
  const { prefs } = useStore.getState()
  const r = resolveRange(prefs.yearStart, prefs.yearEnd)
  if (!setYearRange(r.start, r.end)) return
  useStore.setState((s) => {
    const p = s.assetPeriod
    return {
      yearRange: `${r.start}-${r.end}`,
      year: clampYear(s.year),
      assetPeriod: { ...p, from: clampYear(Math.min(p.from, p.to)), to: clampYear(Math.max(p.from, p.to)) },
    }
  })
}
syncYears()
useStore.subscribe((s, prev) => {
  if (s.prefs.yearStart !== prev.prefs.yearStart || s.prefs.yearEnd !== prev.prefs.yearEnd) syncYears()
})
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && syncYears())
  setInterval(syncYears, 60 * 60 * 1000)
}

/** Cleans up month-by-month vehicle arrangements from a backup file or the cloud. */
function parseLayouts(raw: unknown): Layouts {
  const out: Layouts = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, m] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(k) || !m || typeof m !== 'object') continue
    const one: Record<string, string> = {}
    for (const [v, pid] of Object.entries(m as Record<string, unknown>)) if (typeof pid === 'string') one[v] = pid
    // Kept even when empty: a cleared setup stays cleared instead of copying the one before it.
    out[k] = one
  }
  return out
}

// ---- Modes ----

/** Is the mode in use a Needs mode? */
export const inNeedsMode = (s: Pick<State, 'modes' | 'modeId'>) => modeKind(s.modes.find((m) => m.id === s.modeId)) === 'needs'

/** The Needs plan of the mode in use, without categories that have since been deleted. */
export function useCurrentNeeds() {
  const raw = useStore((s) => s.modes.find((m) => m.id === s.modeId)?.needs)
  const cats = useStore((s) => s.expenseCats)
  return useMemo(() => raw && { ...raw, cats: raw.cats.filter((id) => cats.some((c) => c.id === id)) }, [raw, cats])
}

/** The modes list with the budgets of the mode in use changed. */
const changeNeeds = (s: Pick<State, 'modes' | 'modeId' | 'expenseCats'>, change: (n: NeedsPlan) => NeedsPlan) =>
  s.modes.map((m) => (m.id === s.modeId && m.kind === 'needs' ? { ...m, needs: change(m.needs ?? starterNeeds(s.expenseCats)) } : m))

/** The items of the Needs mode in use. */
const currentItems = (s: Pick<State, 'modes' | 'modeId'>) => s.modes.find((m) => m.id === s.modeId)?.needs?.items ?? []

/** An item without its link to Expenses (a copy of something marked spent starts unmarked) or an old vehicle sold for it (one can be sold only once). */
const unlinked = ({ expenseId: _link, sells: _sale, ...i }: Item): Item => i

/** The price of an item that cost `paid`: what an old vehicle sold for it brought in comes on top (see netCost). */
const priceFor = (i: Pick<Item, 'sells'>, paid: number) => paid + (i.sells?.price ?? 0)

/** Changes items in months. Months where `change` gives every item back as it was stay the same. */
function mapItemsIn(months: Record<string, MonthData>, change: (i: Item) => Item) {
  return Object.fromEntries(
    Object.entries(months).map(([k, m]) => {
      const items = m.items.map(change)
      return [k, items.some((x, n) => x !== m.items[n]) ? { ...m, items } : m]
    }),
  )
}

/** Changes Wants items everywhere: the months in use and every other Wants mode's months. Empty when nothing changed. */
function mapWantItems(s: Pick<State, 'months' | 'modeData'>, change: (i: Item) => Item): Partial<Pick<State, 'months' | 'modeData'>> {
  const mapMonths = (months: Record<string, MonthData>) => {
    let any = false
    const out: Record<string, MonthData> = {}
    for (const [k, m] of Object.entries(months)) {
      const items = m.items.map(change)
      if (items.some((x, n) => x !== m.items[n])) {
        any = true
        out[k] = { ...m, items }
      } else out[k] = m
    }
    return any ? out : null
  }
  const result: Partial<Pick<State, 'months' | 'modeData'>> = {}
  const months = mapMonths(s.months)
  if (months) result.months = months
  let data: Record<string, ModeData> | null = null
  for (const [id, d] of Object.entries(s.modeData)) {
    const m = d?.months && mapMonths(d.months)
    if (m) (data ??= { ...s.modeData })[id] = { ...d, months: m }
  }
  if (data) result.modeData = data
  return result
}

/** Changes items in every Needs mode. `modes` itself comes back when nothing changed, so nothing saves for no reason. */
function mapNeedItems(modes: ModeInfo[], change: (i: NeedItem) => NeedItem) {
  let any = false
  const out = modes.map((m) => {
    if (!m.needs) return m
    const items = m.needs.items.map(change)
    if (items.every((x, n) => x === m.needs!.items[n])) return m
    any = true
    return { ...m, needs: { ...m.needs, items } }
  })
  return any ? out : modes
}

/** Every mode with its data, the one in use included. */
function allModes(s: Pick<State, 'modes' | 'modeId' | 'modeData' | 'months' | 'layouts' | 'setupNotes' | 'setupFavorites' | 'yearNotes'>) {
  const data: Record<string, ModeData> = { ...s.modeData, [s.modeId]: { months: s.months, layouts: s.layouts, setupNotes: s.setupNotes, setupFavorites: s.setupFavorites, yearNotes: s.yearNotes } }
  for (const m of s.modes) data[m.id] = { ...emptyMode(), ...data[m.id] }
  return { list: s.modes, data }
}


// ---- Expense modes ----

type Books = Pick<State, 'expenses' | 'wallet' | 'books' | 'bookId' | 'bookData'>

/** Every expense mode with its data, the one in use included. */
function allBooks(s: Books) {
  const data: Record<string, BookData> = { ...s.bookData, [s.bookId]: { expenses: s.expenses, wallet: s.wallet } }
  for (const b of s.books) data[b.id] = { expenses: data[b.id]?.expenses ?? [], wallet: data[b.id]?.wallet ?? EMPTY_WALLET }
  return { list: s.books, data }
}

/** The ids of every expense, in every expense mode: what tells whether a linked item is spent / sent. */
export function allExpenseIds(s: Pick<State, 'expenses' | 'bookData'>) {
  const ids = new Set(s.expenses.map((e) => e.id))
  for (const d of Object.values(s.bookData)) for (const e of d.expenses) ids.add(e.id)
  return ids
}

/** One expense, in whichever expense mode it's in. */
export function findExpense(s: Pick<State, 'expenses' | 'bookData'>, id: string) {
  return s.expenses.find((e) => e.id === id) ?? Object.values(s.bookData).flatMap((d) => d.expenses).find((e) => e.id === id)
}

/** Changes the expense lists of every expense mode. `change` returns its list itself when nothing changed there; only what changed comes back. */
function mapAllExpenses(s: Pick<State, 'expenses' | 'bookData'>, change: (list: Expense[]) => Expense[]): Partial<Pick<State, 'expenses' | 'bookData'>> {
  const out: Partial<Pick<State, 'expenses' | 'bookData'>> = {}
  const here = change(s.expenses)
  if (here !== s.expenses) out.expenses = here
  let data: Record<string, BookData> | null = null
  for (const [id, d] of Object.entries(s.bookData)) {
    const l = change(d.expenses)
    if (l !== d.expenses) (data ??= { ...s.bookData })[id] = { ...d, expenses: l }
  }
  if (data) out.bookData = data
  return out
}

type Taken = { book: string; expense: Expense }
/** The expenses with these ids, and the expense mode each is in (to put back with Undo). */
function findExpenses(s: Books, ids: Set<string | undefined>): Taken[] {
  const out: Taken[] = s.expenses.filter((e) => ids.has(e.id)).map((expense) => ({ book: s.bookId, expense }))
  for (const [book, d] of Object.entries(s.bookData)) for (const expense of d.expenses) if (ids.has(expense.id)) out.push({ book, expense })
  return out
}
/** Deletes expenses by id, in whichever expense mode they're in. */
const dropExpenses = (s: Pick<State, 'expenses' | 'bookData'>, ids: Set<string | undefined>) => mapAllExpenses(s, (l) => (l.some((e) => ids.has(e.id)) ? l.filter((e) => !ids.has(e.id)) : l))
/** Puts deleted expenses back in the expense modes they were in (ones no longer there are skipped). */
function putBackExpenses(s: Books, taken: Taken[]): Partial<Pick<State, 'expenses' | 'bookData'>> {
  const missing = taken.filter((t) => !findExpense(s, t.expense.id))
  return missing.reduce<Partial<Pick<State, 'expenses' | 'bookData'>>>((patch, t) => ({ ...patch, ...addToBook({ ...s, ...patch }, t.book, [t.expense]) }), {})
}
/** An expense mode's expenses and money (default: the one in use; one that's gone: nothing). */
export const bookOf = (s: Pick<State, 'bookId' | 'expenses' | 'wallet' | 'bookData'>, book?: string): BookData =>
  !book || book === s.bookId ? { expenses: s.expenses, wallet: s.wallet } : (s.bookData[book] ?? EMPTY_BOOK)
/** The money an expense comes off: its expense mode's. */
const walletOf = (s: Books, expenseId: string) => bookOf(s, findExpenses(s, new Set([expenseId]))[0]?.book).wallet
const EMPTY_BOOK: BookData = { expenses: [], wallet: EMPTY_WALLET }

/** Adds expenses to an expense mode (default: the one in use; one that's gone: the one in use too). */
function addToBook(s: Books, book: string | undefined, made: Expense[]): Partial<Pick<State, 'expenses' | 'bookData'>> {
  if (!book || book === s.bookId || !s.books.some((b) => b.id === book)) return { expenses: [...s.expenses, ...made] }
  const d = s.bookData[book] ?? { expenses: [], wallet: EMPTY_WALLET }
  return { bookData: { ...s.bookData, [book]: { ...d, expenses: [...d.expenses, ...made] } } }
}

/** The expense modes as they're saved (cloud and backup files): the main one at the top (`expenses`, `wallet`), the others with their data in `books`. */
export function savedBooks(s: Books) {
  const { list, data } = allBooks(s)
  const main = data[MAIN_BOOK] ?? { expenses: [], wallet: EMPTY_WALLET }
  return { expenses: main.expenses, wallet: main.wallet, books: list.map((b) => (b.id === MAIN_BOOK ? { ...b } : { ...b, ...data[b.id] })) }
}

/** Cleans up the expense modes list from a backup file or the cloud. The main one always comes first. */
function parseBooks(raw: unknown): { list: ExpenseBook[]; data: Record<string, BookData> } {
  const list: ExpenseBook[] = []
  const data: Record<string, BookData> = {}
  let main = mainBook()
  for (const x of Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || list.some((b) => b.id === x.id)) continue
    const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, MAX_MODE_NAME) : ''
    if (x.id === MAIN_BOOK) {
      main = { ...main, name: name || main.name }
      continue
    }
    list.push({ id: x.id, name: name || `Mode ${list.length + 2}`, createdAt: Number(x.createdAt) || Date.now() })
    data[x.id] = { expenses: parseExpenses(x.expenses), wallet: parseWallet(x.wallet) }
  }
  return { list: [main, ...list], data }
}

/** The expense modes kept in this browser, checked (the one in use must be in the list). */
function parseBooksHere(p: Partial<State>): Pick<State, 'books' | 'bookId' | 'bookData'> | Record<string, never> {
  if (!Array.isArray(p.books)) return {}
  const ok = p.books.filter((b): b is ExpenseBook => !!b && typeof b.id === 'string' && typeof b.name === 'string')
  const books = ok.some((b) => b.id === MAIN_BOOK) ? [ok.find((b) => b.id === MAIN_BOOK)!, ...ok.filter((b) => b.id !== MAIN_BOOK)] : [mainBook(), ...ok]
  const raw = p.bookData && typeof p.bookData === 'object' ? (p.bookData as Record<string, Partial<BookData>>) : {}
  const bookData: Record<string, BookData> = {}
  for (const b of books) if (raw[b.id]) bookData[b.id] = { expenses: parseExpenses(raw[b.id]!.expenses), wallet: parseWallet(raw[b.id]!.wallet) }
  const bookId = typeof p.bookId === 'string' && books.some((b) => b.id === p.bookId) ? p.bookId : MAIN_BOOK
  delete bookData[bookId]
  return { books, bookId, bookData }
}

/** The account's data with nothing in it (as after signing out). */
export const emptyData = () => ({
  modes: [mainMode()],
  modeId: MAIN_MODE,
  modeData: {},
  tasks: [],
  forward: [],
  quotes: EMPTY_QUOTES,
  taskKinds: DEFAULT_TASK_KINDS,
  school: DEFAULT_SCHOOL,
  wallet: EMPTY_WALLET,
  books: [mainBook()],
  bookId: MAIN_BOOK,
  bookData: {},
  layouts: {},
  setupNotes: {},
  setupFavorites: {},
  expenses: [],
  expenseCats: DEFAULT_EXPENSE_CATS,
  places: [],
  months: {},
  kinds: DEFAULT_KINDS,
  goals: {},
  goalNotes: {},
  life: EMPTY_LIFE,
  goalAreas: DEFAULT_GOAL_AREAS,
  sources: [],
  birthday: null,
  yearNotes: {},
}) satisfies Partial<State>

/**
 * Gives every item its own id again where one id is in two places in a plan (left by an earlier sync bug that kept a
 * moved item in its old month too). The first one, by month, keeps the id; each other copy gets one made from it and its
 * month, the same on every device, so they become separate items and deleting one leaves the other. Works on the saved
 * data itself (anything else in it is untouched) and returns it unchanged when there's nothing to fix.
 */
export function separateDuplicates<T>(data: T): T {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data
  type Raw = Record<string, unknown>
  const isRaw = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
  const fixMonths = (months: unknown) => {
    if (!isRaw(months)) return months
    const seen = new Set<string>()
    let out: Raw | null = null
    for (const key of Object.keys(months).sort()) {
      const m = months[key]
      if (!isRaw(m) || !Array.isArray(m.items)) continue
      let changed = false
      const items = m.items.map((i: unknown) => {
        const id = isRaw(i) && typeof i.id === 'string' && i.id ? i.id : null
        if (!id) return i
        if (!seen.has(id)) {
          seen.add(id)
          return i
        }
        let next = `${id}-${key}`
        for (let n = 2; seen.has(next); n++) next = `${id}-${key}-${n}`
        seen.add(next)
        changed = true
        return { ...(i as Raw), id: next }
      })
      if (changed) (out ??= { ...months })[key] = { ...m, items }
    }
    return out ?? months
  }
  const d = data as Raw
  const months = fixMonths(d.months)
  const modes = Array.isArray(d.modes) ? d.modes.map((x: unknown) => (isRaw(x) && isRaw(x.months) ? (fixMonths(x.months) === x.months ? x : { ...x, months: fixMonths(x.months) }) : x)) : d.modes
  const modesChanged = Array.isArray(d.modes) && (modes as unknown[]).some((x, i) => x !== (d.modes as unknown[])[i])
  if (months === d.months && !modesChanged) return data
  return { ...d, months, ...(modesChanged ? { modes } : {}) } as T
}

/**
 * Reads saved data (the cloud's copy or a backup file) into the app's state, keeping only what this version of the app
 * knows. `cur` fills in what older saves don't have. null: it isn't Dizayr data. Pure: nothing is changed.
 */
export function readSaved(data: unknown, cur: State): Partial<State> | null {
  const d = separateDuplicates(data) as {
    months?: Record<string, Partial<MonthData>>
    usdRate?: number
    currency?: unknown
    goals?: Record<string, Partial<Goal>[]>
    life?: unknown
    goalAreas?: unknown
    areaLabels?: Record<string, unknown>
    sources?: unknown
    birthday?: unknown
    yearNotes?: unknown
    goalNotes?: unknown
    kinds?: unknown
    expenses?: unknown
    expenseCats?: unknown
    places?: unknown
    layouts?: unknown
    setupNotes?: unknown
    setupFavorites?: unknown
    tasks?: unknown
    forward?: unknown
    quotes?: unknown
    taskKinds?: unknown
    school?: unknown
    wallet?: unknown
    books?: unknown
    modes?: unknown
    prefs?: unknown
  }
  if (!d || typeof d !== 'object' || !d.months || typeof d.months !== 'object') {
    return null
  }
  const kinds = parseKinds(d.kinds) ?? DEFAULT_KINDS
  const months = parseMonths(d.months, kinds)
  const goalAreas = parseGoalAreas(d.goalAreas, d.areaLabels)
  const isArea = (a: unknown): a is GoalArea => goalAreas.some((x) => x.id === a)
  const goals: Record<string, Goal[]> = {}
  for (const [year, list] of Object.entries(d.goals ?? {})) {
    if (!/^\d{4}$/.test(year) || !Array.isArray(list)) continue
    goals[year] = list
      .filter((g) => g && typeof g.text === 'string' && g.text.trim())
      .map((g) => ({
        id: g.id || uid(),
        text: String(g.text).trim(),
        area: isArea(g.area) ? g.area : goalAreas[goalAreas.length - 1].id,
        done: !!g.done,
        createdAt: Number(g.createdAt) || Date.now(),
        ...(typeof g.lifeId === 'string' && g.lifeId ? { lifeId: g.lifeId } : {}),
        ...(typeof g.notes === 'string' && g.notes.trim() ? { notes: g.notes.slice(0, MAX_GOAL_NOTE) } : {}),
      }))
  }
  const life = parseLife(d.life, goalAreas)
  const birthday = typeof d.birthday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.birthday) ? d.birthday : null
  // Saves from before Expenses existed don't have them: keep what's here instead of wiping it.
  const spending = {
    expenses: d.expenses === undefined ? cur.expenses : parseExpenses(d.expenses),
    expenseCats: d.expenseCats === undefined ? cur.expenseCats : (parseExpenseCats(d.expenseCats) ?? DEFAULT_EXPENSE_CATS),
    places: d.places === undefined ? cur.places : parsePlaces(d.places),
    tasks: d.tasks === undefined ? cur.tasks : parseTasks(d.tasks),
    forward: d.forward === undefined ? cur.forward : parseForward(d.forward),
    quotes: d.quotes === undefined ? cur.quotes : parseQuotes(d.quotes),
    taskKinds: d.taskKinds === undefined ? cur.taskKinds : (parseTaskKinds(d.taskKinds) ?? DEFAULT_TASK_KINDS),
    school: d.school === undefined ? cur.school : parseSchool(d.school),
    wallet: d.wallet === undefined ? cur.wallet : parseWallet(d.wallet),
  }
  // Expense modes: the main one is saved at the top (as before they existed), the others in `books`.
  const curBooks = allBooks(cur)
  // Saves from before Expenses (or money) existed: the main mode keeps what it has here.
  const mainSpend: BookData = {
    expenses: d.expenses === undefined ? curBooks.data[MAIN_BOOK].expenses : spending.expenses,
    wallet: d.wallet === undefined ? curBooks.data[MAIN_BOOK].wallet : spending.wallet,
  }
  const parsedBooks = d.books === undefined ? null : parseBooks(d.books)
  const bookList = parsedBooks ? parsedBooks.list : cur.books
  const byBook: Record<string, BookData> = { ...(parsedBooks ? parsedBooks.data : curBooks.data), [MAIN_BOOK]: mainSpend }
  const bookId = bookList.some((b) => b.id === cur.bookId) ? cur.bookId : MAIN_BOOK
  const { [bookId]: bookInUse, ...otherBooks } = byBook
  const bookState = { books: bookList, bookId, bookData: otherBooks, expenses: bookInUse?.expenses ?? [], wallet: bookInUse?.wallet ?? EMPTY_WALLET }
  // Modes: the main plan is saved at the top (as before modes existed), the others in `modes`.
  const curAll = allModes(cur)
  const main: ModeData = {
    months,
    layouts: d.layouts === undefined ? curAll.data[MAIN_MODE].layouts : parseLayouts(d.layouts),
    setupNotes: d.setupNotes === undefined ? curAll.data[MAIN_MODE].setupNotes : parseSetupNotes(d.setupNotes),
    setupFavorites: d.setupFavorites === undefined ? curAll.data[MAIN_MODE].setupFavorites : parseSetupFavorites(d.setupFavorites),
    yearNotes: parseYearNotes(d.yearNotes),
  }
  // Saved by a version without modes: keep the other modes here instead of dropping them.
  const parsed = d.modes === undefined ? null : parseModes(d.modes, kinds)
  const list = parsed ? parsed.list : cur.modes
  const byMode: Record<string, ModeData> = parsed ? { ...parsed.data, [MAIN_MODE]: main } : { ...curAll.data, [MAIN_MODE]: main }
  const active = list.some((m) => m.id === cur.modeId) ? cur.modeId : MAIN_MODE
  const { [active]: inUse, ...others } = byMode
  const modeState = { modes: list, modeId: active, modeData: others, months: inUse.months, layouts: inUse.layouts, setupNotes: inUse.setupNotes, setupFavorites: inUse.setupFavorites, yearNotes: inUse.yearNotes }
  // Saved before settings followed the account: keep what's here.
  const prefs = d.prefs === undefined ? cur.prefs : withLocalPrefs(d.prefs, cur.prefs)
  return { ...spending, ...bookState, ...modeState, prefs, kinds, goals, life, goalNotes: parseYearNotes(d.goalNotes), goalAreas, sources: parseSources(d.sources), birthday, currency: d.currency && typeof d.currency === 'object' ? parseCurrencies(d.currency) : parseCurrencies({ ...cur.currency, alt: { ...cur.currency.alt, rate: d.usdRate ?? cur.currency.alt.rate } }) } satisfies Partial<State>
}

/** Settings from before they followed the account (kept in `device`). */
function movedFrom(device: unknown): Partial<Prefs> {
  if (!device || typeof device !== 'object') return {}
  const d = device as Record<string, unknown>
  return Object.fromEntries(MOVED_TO_ACCOUNT.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])) as Partial<Prefs>
}

/**
 * The account's settings, with what the account doesn't have yet kept from here: settings that used to stay on each
 * device (saved by a version from before they moved), and choices remembered on this device that the account has no
 * copy of. They're saved with the next change, so every device ends up with the same.
 */
function withLocalPrefs(raw: unknown, cur: Prefs): Prefs {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = parsePrefs(r)
  const kept = Object.fromEntries(MOVED_TO_ACCOUNT.filter((k) => !(k in r)).map((k) => [k, cur[k]]))
  return { ...out, ...kept, views: { ...cur.views, ...out.views } }
}

/** The part of the app's state that belongs to the account, exactly as it's saved to the cloud. */
export function savedData(s: State) {
  const { kinds, goals, goalNotes, life, goalAreas, sources, birthday, currency, expenseCats, places, tasks, forward, quotes, taskKinds, school, prefs } = s
  const saved = savedModes(s)
  const modes = saved.modes.map((m) => (m.needs ? { ...m, needs: { ...m.needs, items: m.needs.items.map((i) => ({ ...compactExpense(i), ...(i.expenseId ? { expenseId: i.expenseId } : {}) })) } } : m))
  const { expenses, wallet, books } = savedBooks(s)
  return { ...saved, modes, kinds, goals, goalNotes, life, goalAreas, sources, birthday, currency, expenses: expenses.map(compactExpense), expenseCats, places, tasks, forward, quotes, taskKinds, school, wallet, books: books.map((b) => ('expenses' in b ? { ...b, expenses: (b.expenses as Expense[]).map(compactExpense) } : b)), prefs }
}

/** An expense without its empty fields, to keep the saved document small (they come back as '' when loaded). */
function compactExpense(e: Expense) {
  const out: Partial<Expense> = { id: e.id, date: e.date, amount: e.amount, createdAt: e.createdAt }
  if (e.name) out.name = e.name
  if (e.category) out.category = e.category
  if (e.place) out.place = e.place
  if (e.notes) out.notes = e.notes
  if (e.account) out.account = e.account
  if (e.kept) out.kept = true
  if (e.copyOf) out.copyOf = e.copyOf
  if (e.offOn) out.offOn = e.offOn
  if (e.late) out.late = e.late
  return out
}

/**
 * Saved data as this version of the app sees it: read in from a blank start, then saved again. Whatever this version
 * doesn't know (something added by a newer version) is left out, and the rest is in the same form as savedData().
 * Sync merges against this, so an older copy of the app leaves what it doesn't know exactly as it is instead of
 * taking it for something deleted. Data that isn't Dizayr's comes back as it is.
 */
export function seenData(data: unknown): unknown {
  if (!data || typeof data !== 'object') return data
  const blank: State = { ...useStore.getState(), ...emptyData(), prefs: DEFAULT_PREFS, currency: DEFAULT_CURRENCIES }
  try {
    const next = readSaved(data, blank)
    return next ? savedData({ ...blank, ...next }) : data
  } catch {
    return data
  }
}

/**
 * The plan as it's saved (cloud and backup files): the main mode at the top, exactly where it was before modes
 * existed (so older copies of the app still read it), and every other mode with its own data in `modes`.
 */
export function savedModes(s: State) {
  const { list, data } = allModes(s)
  const main = data[MAIN_MODE]
  return {
    months: main.months,
    layouts: main.layouts,
    setupNotes: main.setupNotes,
    setupFavorites: main.setupFavorites,
    yearNotes: main.yearNotes,
    modes: list.map((m) => (m.id === MAIN_MODE ? { ...m } : { ...m, ...data[m.id] })),
  }
}

/** Cleans up the modes list from a backup file or the cloud. The main mode always comes first. */
function parseModes(raw: unknown, kinds: ItemKind[]): { list: ModeInfo[]; data: Record<string, ModeData> } {
  const list: ModeInfo[] = []
  const data: Record<string, ModeData> = {}
  let main = mainMode()
  if (Array.isArray(raw)) {
    for (const x of raw as Record<string, unknown>[]) {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id) continue
      const name = typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, MAX_MODE_NAME) : ''
      const wallet = parseWalletLink(x.wallet)
      if (x.id === MAIN_MODE) {
        main = { ...main, name: name || 'Main', ...(wallet ? { wallet } : {}) }
        continue
      }
      if (list.some((m) => m.id === x.id)) continue
      list.push({
        id: x.id,
        name: name || `Mode ${list.length + 2}`,
        createdAt: Number(x.createdAt) || Date.now(),
        ...(x.kind === 'needs' ? { kind: 'needs' as const, needs: parseNeeds(x.needs) } : wallet ? { wallet } : {}),
      })
      data[x.id] = {
        months: parseMonths(x.months, kinds),
        layouts: parseLayouts(x.layouts),
        setupNotes: parseSetupNotes(x.setupNotes),
        setupFavorites: parseSetupFavorites(x.setupFavorites),
        yearNotes: parseYearNotes(x.yearNotes),
      }
    }
  }
  return { list: [main, ...list], data }
}

/** Cleans up months (goals, budgets and items) from a backup file or the cloud. */
function parseMonths(raw: unknown, kinds: ItemKind[]): Record<string, MonthData> {
  const months: Record<string, MonthData> = {}
  if (!raw || typeof raw !== 'object') return months
  for (const [key, m] of Object.entries(raw as Record<string, Partial<MonthData> & { items?: Partial<Item>[] & Record<string, any>[] }>)) {
    if (!/^\d{4}-\d{2}$/.test(key) || !m) continue
    months[key] = {
      goal: Number(m.goal) || 0,
      budget: Number(m.budget) || 0,
      netWorthGoal: m.netWorthGoal == null || !Number.isFinite(Number(m.netWorthGoal)) ? null : Number(m.netWorthGoal),
      earned: m.earned == null ? null : Number(m.earned) || 0,
      items: Array.isArray(m.items)
        ? m.items.map((i: Record<string, any>) => ({
            id: i.id || uid(),
            name: String(i.name ?? 'Item'),
            category: toCategory(i.category, kinds),
            trend: (['appreciating', 'depreciating', 'stable'].includes(i.trend) ? i.trend : 'stable') as Trend,
            price: Number(i.price) || 0,
            rate: Number(i.rate) || 0,
            createdAt: Number(i.createdAt) || Date.now(),
            ...(i.favorite ? { favorite: true } : {}),
            ...(typeof i.notes === 'string' && i.notes.trim() ? { notes: i.notes } : {}),
            ...(parseLinks(i.links).length ? { links: parseLinks(i.links) } : {}),
            ...(typeof i.propertyId === 'string' && i.propertyId ? { propertyId: i.propertyId } : {}),
            ...(['car', 'motorcycle', 'other'].includes(i.vehicleType) ? { vehicleType: i.vehicleType as VehicleType } : {}),
            ...(cleanPaint(i.color) ? { color: cleanPaint(i.color) } : {}),
            ...(cleanRunning(i.running) ? { running: cleanRunning(i.running)! } : {}),
            ...(i.sells && typeof i.sells.id === 'string' && i.sells.id && Number(i.sells.price) >= 0
              ? { sells: { id: i.sells.id, price: Number(i.sells.price) || 0 } }
              : {}),
            ...(typeof i.expenseId === 'string' && i.expenseId ? { expenseId: i.expenseId } : {}),
          }))
        : [],
      ...(typeof m.notes === 'string' && m.notes.trim() ? { notes: m.notes } : {}),
    }
  }
  return cleanLinks(months)
}

/** Cleans up setup notes from a backup file or the cloud. */
function parseSetupNotes(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, text] of Object.entries(raw as Record<string, unknown>)) {
    if (/^\d{4}-\d{2}$/.test(k) && typeof text === 'string' && text.trim()) out[k] = text.slice(0, 4000)
  }
  return out
}

/** Cleans up setup favorites from a backup file or the cloud. */
function parseSetupFavorites(raw: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, ids] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(k) || !Array.isArray(ids)) continue
    const list = [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id))]
    if (list.length) out[k] = list
  }
  return out
}

/** Cleans up year notes from a backup file or the cloud. */
function parseYearNotes(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [year, text] of Object.entries(raw as Record<string, unknown>)) {
    if (/^\d{4}$/.test(year) && typeof text === 'string' && text.trim()) out[year] = text
  }
  return out
}

/** Setups happen in the birthday month (June when it isn't set) and in December, every year. */
export const DEFAULT_SETUP_MONTH = 5
export const setupMonths = (birthMonth: number | null) => [...new Set([birthMonth ?? DEFAULT_SETUP_MONTH, 11])].sort((a, b) => a - b)

/** One setup: where each vehicle owned by then is kept, which vehicles each property holds, and which aren't placed. */
export type Parking = {
  /** "2027-06" */
  monthKey: string
  /** vehicle id → property id (only placed vehicles) */
  at: Map<string, string>
  vehiclesAt: Map<string, Placed[]>
  /** Vehicles still yours that this setup doesn't place: they count as sold from this setup on */
  unplaced: Placed[]
  /** Vehicles left off an earlier setup (sold then), with that setup's month. Sold stays sold, even where a later setup placed it. */
  sold: { placed: Placed; since: string }[]
  /** Every vehicle / property owned by then (sold ones included) */
  vehicles: Placed[]
  properties: Placed[]
  /** Where this setup puts each vehicle (vehicle id → property id): its own placements, or the copy it shows */
  own: Record<string, string>
  /** The setup before this one (the closest earlier one with anything saved), if any */
  before: string | null
  /** Set when this setup has nothing of its own yet and shows a copy of `before` */
  copiedFrom: string | null
}

/** True when `pid` is a property already bought by `monthKey`. */
const ownedProperty = (index: ItemIndex, pid: string | undefined, monthKey: string) => {
  const home = pid ? index.byId.get(pid) : undefined
  return !!home && home.item.category === 'property' && home.key <= monthKey
}

/**
 * Reads one setup. A setup with nothing saved of its own yet shows a copy of the setup before it, with any vehicles
 * bought since then where they're usually kept; the first change made to it saves that copy as its own
 * (see `setKeptAt`). Only saved setups sell anything. What carries over from saved setups is selling:
 * a vehicle left off a setup that was arranged (anything placed in it) counts as sold from then on, in every later setup,
 * even ones that had placed it (so selling it at an earlier date overrides later plans). Placing it in the setup it was
 * left off undoes the sale. `setups`: the setup months (0–11); only those count.
 */
export function placementAt(index: ItemIndex, layouts: Layouts, monthKey: string, setups: number[]): Parking {
  const byMonth = (a: Placed, b: Placed) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const vehicles = [...index.byId.values()].filter((p) => p.item.category === 'vehicle' && p.key <= monthKey).sort(byMonth)

  // Selling, setup by setup, up to (not including) this one.
  const soldSince = new Map<string, string>()
  const earlier = Object.keys(layouts)
    .filter((k) => k < monthKey && setups.includes(Number(k.slice(5)) - 1) && Object.keys(layouts[k]).length > 0)
    .sort()
  for (const k of earlier) {
    for (const p of vehicles) {
      if (p.key > k) continue
      if (!soldSince.has(p.item.id) && !ownedProperty(index, layouts[k][p.item.id], k)) soldSince.set(p.item.id, k)
    }
  }

  // The setup before: the closest earlier one with anything saved (a cleared one counts, and copies as cleared).
  const before = Object.keys(layouts).filter((k) => k < monthKey && setups.includes(Number(k.slice(5)) - 1)).sort().pop() ?? null
  const copiedFrom = layouts[monthKey] === undefined ? before : null
  let own = layouts[monthKey] ?? {}
  if (copiedFrom) {
    own = { ...layouts[copiedFrom] }
    // Vehicles bought since that setup go where they're usually kept (left-off ones stay off: they were sold).
    for (const p of vehicles) if (p.key > copiedFrom && !(p.item.id in own) && p.item.propertyId) own[p.item.id] = p.item.propertyId
  }
  const at = new Map<string, string>()
  const vehiclesAt = new Map<string, Placed[]>()
  const unplaced: Placed[] = []
  const sold: Parking['sold'] = []
  for (const p of vehicles) {
    const pid = own[p.item.id]
    // Sold earlier wins over a spot this setup gave it.
    if (soldSince.has(p.item.id)) sold.push({ placed: p, since: soldSince.get(p.item.id)! })
    else if (ownedProperty(index, pid, monthKey)) {
      at.set(p.item.id, pid)
      vehiclesAt.set(pid, [...(vehiclesAt.get(pid) ?? []), p])
    } else unplaced.push(p)
  }
  return { monthKey, at, vehiclesAt, unplaced, sold, vehicles, properties: index.properties.filter((p) => p.key <= monthKey), own, before, copiedFrom }
}

/**
 * Undoes a vehicle's sale from the setup being looked at, however long ago it was sold: it goes to the first favorite
 * property in every arranged setup from the sale on, and in this one. Favorites come in the order they were marked:
 * this setup's first, then the closest setups' (earlier ones before later ones). A setup from before a favorite was
 * bought uses the next one owned by then. Setups that aren't arranged yet sell nothing, so they're left alone, except
 * this one: it starts as a copy of the arranged setup before it, so the other vehicles aren't left off (which would sell them).
 * Returns where it went and how to undo this, or null when there's no favorite to put it in.
 */
export function undoSale(index: ItemIndex, monthKey: string, vehicleId: string, setups: number[]) {
  const { layouts, setupFavorites, modeId } = useStore.getState()
  const favKeys = Object.keys(setupFavorites)
  const order = [
    ...new Set([monthKey, ...favKeys.filter((k) => k < monthKey).sort().reverse(), ...favKeys.filter((k) => k > monthKey).sort()].flatMap((k) => setupFavorites[k] ?? [])),
  ]
  const home = order.find((id) => ownedProperty(index, id, monthKey))
  const here = placementAt(index, layouts, monthKey, setups)
  const sale = here.sold.find((x) => x.placed.item.id === vehicleId)
  if (!home || !sale) return null

  const arranged = Object.keys(layouts).filter((k) => setups.includes(Number(k.slice(5)) - 1) && Object.keys(layouts[k]).length > 0)
  const before = arranged.filter((k) => k < monthKey).sort().pop()
  const seed = before ? layouts[before] : {}
  const next: Layouts = {}
  for (const k of new Set([...arranged.filter((x) => x >= sale.since), monthKey])) {
    const own = layouts[k]?.[vehicleId]
    const spot = order.find((id) => ownedProperty(index, id, k)) ?? (ownedProperty(index, own, k) ? own : index.properties.find((p) => p.key <= k)?.item.id)
    if (!spot) return null
    // This setup, if it's showing a copy of the one before, keeps that copy.
    const base = k === monthKey && here.copiedFrom ? here.own : Object.keys(layouts[k] ?? {}).length ? layouts[k] : seed
    next[k] = { ...base, [vehicleId]: spot }
  }
  useStore.setState({ layouts: { ...layouts, ...next } })

  return {
    home: index.byId.get(home)!.item,
    undo: () =>
      useStore.setState((s) => {
        if (s.modeId !== modeId) return {}
        const back = { ...s.layouts }
        for (const k of Object.keys(next)) {
          if (layouts[k]) back[k] = layouts[k]
          else delete back[k]
        }
        return { layouts: back }
      }),
  }
}

export function useParking(monthKey: string | null, setups: number[]): Parking | null {
  const index = useItemIndex()
  const layouts = useStore((s) => s.layouts)
  const months = setups.join()
  return useMemo(
    () => (monthKey ? placementAt(index, layouts, monthKey, months.split(',').map(Number)) : null),
    [index, layouts, monthKey, months],
  )
}

/** Running totals for every month of the years covered, recomputed only when the data or the years change. */
let planCacheKey: unknown = null
let planCacheYears = ''
let planCache: MonthCalc[] = []
function planOf(months: Record<string, MonthData>) {
  const years = `${START_YEAR}-${END_YEAR}`
  if (months !== planCacheKey || years !== planCacheYears) {
    planCacheKey = months
    planCacheYears = years
    planCache = computeAll(months)
  }
  return planCache
}
export function usePlan() {
  useStore((s) => s.yearRange)
  return planOf(useStore((s) => s.months))
}

export type Placed = { item: Item; key: string }
export type ItemIndex = {
  /** Every item by id */
  byId: Map<string, Placed>
  /** Every Land / Property item, in month order */
  properties: Placed[]
  /** Vehicles kept at each property (by property id), in month order */
  vehiclesAt: Map<string, Placed[]>
  /** Vehicles sold to help pay for another one: old vehicle's id → the vehicle it was sold for */
  soldFor: Map<string, Placed>
}

let indexKey: unknown = null
let indexCache: ItemIndex = { byId: new Map(), properties: [], vehiclesAt: new Map(), soldFor: new Map() }
/** Lookups across all months (which property a vehicle is kept at, and the reverse), rebuilt only when data changes. */
export function useItemIndex(): ItemIndex {
  const months = useStore((s) => s.months)
  if (months !== indexKey) {
    indexKey = months
    const byId = new Map<string, Placed>()
    for (const key of Object.keys(months).sort()) for (const item of months[key].items) byId.set(item.id, { item, key })
    const properties = [...byId.values()].filter((p) => p.item.category === 'property')
    const vehiclesAt = new Map<string, Placed[]>()
    for (const p of byId.values()) {
      const at = p.item.category === 'vehicle' && p.item.propertyId ? byId.get(p.item.propertyId) : undefined
      if (at?.item.category === 'property') vehiclesAt.set(at.item.id, [...(vehiclesAt.get(at.item.id) ?? []), p])
    }
    const soldFor = new Map<string, Placed>()
    for (const p of byId.values()) if (p.item.sells && byId.has(p.item.sells.id) && !soldFor.has(p.item.sells.id)) soldFor.set(p.item.sells.id, p)
    indexCache = { byId, properties, vehiclesAt, soldFor }
  }
  return indexCache
}

/** The user's item kinds, in order. */
export const useKinds = () => useStore((s) => s.kinds)

/** Looks up a kind of task by id (a placeholder if it no longer exists). */
export function useTaskKindOf() {
  const kinds = useStore((s) => s.taskKinds)
  return useMemo(() => {
    const byId = new Map(kinds.map((k) => [k.id, k]))
    return (id: string) => byId.get(id) ?? UNKNOWN_TASK_KIND
  }, [kinds])
}

/** Looks up a kind by id (a placeholder if it no longer exists). */
export function useKindOf() {
  const kinds = useKinds()
  return (id: Category) => kinds.find((k) => k.id === id) ?? UNKNOWN_KIND
}

/** The user's goal areas, in order. */
export const useGoalAreas = () => useStore((s) => s.goalAreas)

/** Looks up a goal area by id (a placeholder if it no longer exists). */
export function useAreaOf() {
  const areas = useGoalAreas()
  return (id: GoalArea) => areas.find((a) => a.id === id) ?? UNKNOWN_AREA
}

/** The main and alternative currency settings. */
export const useCurrency = () => useStore((s) => s.currency)

/** Formats an amount in the main currency: ₱100,000 */
export function useFmt() {
  const symbol = useStore((s) => s.currency.main.symbol)
  const masked = useStore((s) => s.device.masked)
  // The same function until the symbol changes (or amounts are hidden), so lists that depend on it aren't redone on every render.
  return useCallback((n: number, compact = false) => fmt(n, symbol, compact), [symbol, masked])
}

/**
 * Converts a main-currency amount to the alternative currency: ₱100,000 → $1,595.
 * Put the result in an element with the `alt` (block) or `alt-i` (inline) class so it smoothly hides when the alternative currency is turned off.
 */
export function useAlt() {
  const alt = useStore((s) => s.currency.alt)
  const masked = useStore((s) => s.device.masked)
  return useCallback((n: number, compact = false) => fmtAlt(n, alt, compact), [alt, masked])
}

// Lets CSS follow the settings (see index.css), e.g. fading out every alternative-currency amount at once when it's turned off.
if (typeof document !== 'undefined') {
  const root = document.documentElement
  // Set before the first draw, so the page doesn't flash the defaults.
  const opening = useStore.getState()
  if (opening.prefs.maskOnOpen && !opening.device.masked) useStore.setState((s) => ({ device: { ...s.device, masked: true } }))
  if (opening.prefs.startPage !== 'last') useStore.setState({ view: opening.prefs.startPage })
  const sync = () => {
    const { currency, prefs, device } = useStore.getState()
    Object.assign(live, { weekStart: prefs.weekStart, clock: prefs.clock, masked: device.masked, budgetWarnings: prefs.budgetWarnings, confirmations: prefs.confirmations, autoUpdate: prefs.autoUpdate, eventLength: prefs.eventLength })
    root.toggleAttribute('data-alt-off', !currency.alt.show)
    root.dataset.accent = prefs.accent
    root.dataset.text = prefs.textSize
    root.toggleAttribute('data-calm', prefs.calm)
    root.toggleAttribute('data-solid', prefs.solid)
    root.toggleAttribute('data-noglow', !prefs.glow)
  }
  sync()
  useStore.subscribe(sync)
}
