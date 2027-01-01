import { addDays, startOfWeek } from './expenses'
import { sameData } from './merge'

/**
 * The Journal: one page per day, kept in the cloud as one document per day (users/{uid}/journal/{YYYY-MM-DD}), plus one
 * document for the page's format (headings and the daily habits), so it never outgrows a single document, however many
 * years are written. See journalCloud.ts for how it's saved.
 *
 * What a new day starts with:
 * - cleared: sleep, the journal, grateful for, and the daily habits' ticks
 * - Extras, as they were on the last day written
 * - things to do, weekly goals and monthly goals. A day ends each day, a week on Saturday (unless it starts on another day
 *   in Settings), and a month with the month. What was ticked by then shows for one more day, week or month, marked as done
 *   in the one before (`did`), then it's cleared. What wasn't stays, with a small note of when it's from (`late`), until it is. Clearing a day keeps its unfinished
 *   things to do, unfinished goals and its Extras too, so they always reach the next day.
 * - your own sections: a checklist's unfinished items stay (as to-dos do); bullet points and notes start empty, unless
 *   the section is set to carry over
 * - the format (headings, subheadings, the list of daily habits, your own sections) is shared, so every day from today on follows the newest one.
 *   A past day keeps the format it had (a copy is saved with it while it's today).
 */

/** The last year the journal goes to. */
export const JOURNAL_LAST_YEAR = 2070

/**
 * `late`: the last day written before its day, week or month ended without it being done (missing: not late).
 * `did`: it was done in the day, week or month before this one; the last day written in that one. Gone when this one ends.
 */
export type Check = { id: string; text: string; done: boolean; sub: Check[]; late?: string; did?: string }
export type Habit = { id: string; text: string; sub: { id: string; text: string }[] }
export type Nap = { id: string; start: string; end: string }
/** Times are "HH:MM" (24-hour), '' when not set. */
export type Sleep = { bed: string; wake: string; naps: Nap[] }

export type Titles = {
  sleep: string
  journal: string
  journalSub: string
  goals: string
  grateful: string
  todo: string
  weekly: string
  monthly: string
  habits: string
  extra: string
  extraSub: string
}
/** A section of your own: a checklist, bullet points, or free notes. `keep`: what's in it carries over to the next day. */
export type SectionKind = 'checklist' | 'bullets' | 'notes'
export type Section = { id: string; title: string; kind: SectionKind; keep?: boolean }
export const SECTIONS_MAX = 20
export type Template = { titles: Titles; habits: Habit[]; sections: Section[] }

export type Day = {
  sleep: Sleep
  /** Rich text (sanitized HTML) */
  journal: string
  /** When the journal was last typed in (ms): a new time stamp goes in after 5 minutes without typing. 0 = never. */
  typedAt: number
  grateful: string
  todo: Check[]
  weekly: Check[]
  monthly: Check[]
  /** Ids of the daily habits (and their sub-tasks) ticked this day */
  habitsDone: string[]
  extra: string
  /** Your own sections' contents, by section id: a checklist's items, or rich text (bullet points, notes). */
  custom: Record<string, Check[] | string>
  /** The format this day had, kept once it's in the past. Missing: it follows the current one. */
  template?: Template
}
export type DayField = keyof Day

/**
 * What the calendar shows for a day, without loading it: minutes slept (-1: not filled in), whether anything is written,
 * habits ticked of how many, and `a`: how many parts of the journal were worked on that day (0: nothing done).
 */
export type Summary = { s: number; w: 0 | 1; hd: number; ht: number; a: number; b?: number }

export const STAMP_GAP = 5 * 60_000

export const DEFAULT_TITLES: Titles = {
  sleep: 'Sleep',
  journal: 'Journal',
  journalSub: 'How was your day? Write down whatever is on your mind.',
  goals: 'Grateful For + Goals:',
  grateful: 'Grateful for',
  todo: 'Things to do for today',
  weekly: 'Weekly goals',
  monthly: 'Monthly goals',
  habits: 'Daily habits',
  extra: 'Extras',
  extraSub: 'Notes, lists and tables that stay with you from day to day.',
}

export const DEFAULT_TEMPLATE: Template = { titles: DEFAULT_TITLES, habits: [], sections: [] }

export const emptyDay = (): Day => ({
  sleep: { bed: '', wake: '', naps: [] },
  journal: '',
  typedAt: 0,
  grateful: '',
  todo: [],
  weekly: [],
  monthly: [],
  habitsDone: [],
  extra: '',
  custom: {},
})

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

/** What isn't done yet in a list: ticked items (and empty ones) are gone. */
export const openItems = (list: Check[]): Check[] =>
  list.filter((c) => !c.done && (c.text.trim() || c.sub.length)).map((c) => ({ ...c, sub: c.sub.filter((s) => !s.done && s.text.trim()).map((s) => ({ ...s })) }))

/** Ticked or not. Unticking something done before means it wasn't: it's open again, late since then. */
export function tick(c: Check, done: boolean, sub = false): Check {
  const { did, ...rest } = c
  if (done) return { ...c, done }
  return { ...rest, done, ...(did && !sub ? { late: c.late ?? did } : {}) }
}

/** A list without what was done in its own day, week or month (what was done in the one before isn't its progress). */
export const clearTicked = (list: Check[]): Check[] =>
  list.filter((c) => (!c.done || c.did) && (c.text.trim() || c.sub.length)).map((c) => (c.done ? c : { ...c, sub: c.sub.filter((s) => s.text.trim() && (!s.done || s.did)) }))

/**
 * A list once its day, week or month is over: what isn't done stays, marked late. `next`: the one starting comes right
 * after it, so what was done in it shows once more, under the rest. What already did is gone.
 */
function closeList(list: Check[], lastDay: string, next = false): Check[] {
  const did = (c: Check) => (c.done ? { ...c, did: lastDay } : { ...c })
  const again = (c: Check) => !c.done || (next && !c.did)
  const kept = list.filter((c) => (c.text.trim() || c.sub.length) && again(c))
  const subs = (c: Check) => c.sub.filter((s) => s.text.trim() && again(s)).map(did)
  return [...kept.filter((c) => !c.done).map((c) => ({ ...c, sub: subs(c), late: c.late ?? lastDay })), ...kept.filter((c) => c.done).map((c) => ({ ...did(c), sub: subs(c) }))]
}

const monthAfter = (k: string) => addDays(`${k.slice(0, 7)}-28`, 4).slice(0, 7)

/** The new day `key`, carrying over what stays from `prev`, the last day written before it (`prevKey`). */
export function carryFrom(prev: Day | null, prevKey: string, key: string, sections: Section[] = []): Day {
  const d = emptyDay()
  if (!prev) return d
  const sameWeek = startOfWeek(prevKey) === startOfWeek(key)
  const sameMonth = prevKey.slice(0, 7) === key.slice(0, 7)
  const custom: Day['custom'] = {}
  for (const sec of sections) {
    const v = prev.custom[sec.id]
    if (v === undefined) continue
    if (Array.isArray(v)) custom[sec.id] = sec.keep ? structuredClone(v) : closeList(v, prevKey)
    else if (sec.keep) custom[sec.id] = v
  }
  return {
    ...d,
    custom,
    todo: closeList(prev.todo, prevKey, addDays(prevKey, 1) === key),
    weekly: sameWeek ? structuredClone(prev.weekly) : closeList(prev.weekly, prevKey, addDays(startOfWeek(prevKey), 7) === startOfWeek(key)),
    monthly: sameMonth ? structuredClone(prev.monthly) : closeList(prev.monthly, prevKey, monthAfter(prevKey) === key.slice(0, 7)),
    extra: prev.extra,
  }
}

/** The parts of a day that come from the one before it. */
export const CARRIED = ['todo', 'weekly', 'monthly', 'extra', 'custom'] as const satisfies readonly (keyof Day)[]
export type Carried = Pick<Day, (typeof CARRIED)[number]>
export const carriedOf = (d: Day): Carried => ({ todo: d.todo, weekly: d.weekly, monthly: d.monthly, extra: d.extra, custom: d.custom })
type MergeText = (base: string | undefined, mine: string, theirs: string) => string

/**
 * A carried list, brought up to date with the day before it. `base`: what it was started from, `prev`: the list on the day
 * before now, `fresh`: what that carries over. Added there: added here. Changed or ticked there: the same here, if it
 * wasn't touched here. Never undone: what was edited, ticked or deleted here. Nothing goes away unless it was ticked.
 */
export function followList(cur: Check[], base: Check[], prev: Check[], fresh: Check[]): Check[] {
  const [was, now, before, here] = [base, fresh, prev, cur].map((l) => new Map(l.map((c) => [c.id, c])))
  const out: Check[] = []
  for (const c of cur) {
    const untouched = was.has(c.id) && sameData(was.get(c.id), c)
    if (untouched && now.has(c.id)) out.push(now.get(c.id)!)
    else if (!(untouched && before.get(c.id)?.done)) out.push(c)
  }
  return [...out, ...fresh.filter((c) => !here.has(c.id) && !was.has(c.id))]
}

/** Same for carried writing. It's never emptied from the day before. */
function followText(cur: string, base: string, fresh: string, merge: MergeText): string {
  if (cur === fresh || base === fresh || !hasWriting(fresh)) return cur
  return cur === base ? fresh : merge(base, cur, fresh)
}

/**
 * What changes on a day already started, so it has everything the day before it (`prev`) carries over: that day may have
 * been written on since, or its newest copy may have arrived late. `made`: what the day was started from, as far as this
 * device knows. `touched`: a part was edited on the day itself (one that wasn't is still just what it was started from).
 */
export function followDay(cur: Day, made: Partial<Carried>, touched: (f: keyof Carried) => boolean, prev: Day, fresh: Day, merge: MergeText): Partial<Carried> {
  const base = <K extends keyof Carried>(f: K): Carried[K] | undefined => (touched(f) ? made[f] : cur[f])
  const out: Partial<Carried> = {}
  for (const f of ['todo', 'weekly', 'monthly'] as const) {
    const b = base(f)
    if (b) out[f] = followList(cur[f], b, prev[f], fresh[f])
  }
  const extra = base('extra')
  if (extra !== undefined) out.extra = followText(cur.extra, extra, fresh.extra, merge)
  const own = base('custom')
  if (own) {
    const custom = { ...cur.custom }
    for (const [id, f] of Object.entries(fresh.custom)) {
      const [c, b, p] = [cur.custom[id], own[id], prev.custom[id]]
      if (Array.isArray(f)) custom[id] = followList(Array.isArray(c) ? c : [], Array.isArray(b) ? b : [], Array.isArray(p) ? p : [], f)
      else custom[id] = followText(typeof c === 'string' ? c : '', typeof b === 'string' ? b : '', f, merge)
    }
    out.custom = custom
  }
  for (const f of CARRIED) if (f in out && sameData(out[f], cur[f])) delete out[f]
  return out
}

/** A list with what's missing from it added at the end (nothing twice: not by id, nor the same words). */
export function addMissing(cur: Check[], from: Check[]): Check[] {
  const kept = cur.filter((c) => c.text.trim() || c.sub.length)
  const word = (c: Check) => c.text.trim().toLowerCase()
  const ids = new Set(kept.flatMap((c) => [c.id, ...c.sub.map((s) => s.id)]))
  const words = new Set(kept.map(word).filter(Boolean))
  const add = from.filter((c) => !ids.has(c.id) && !words.has(word(c)))
  return add.length ? [...kept, ...add] : cur
}

// ---- Reading saved data (from the cloud, a draft or a backup): anything odd is cleaned up, never trusted ----

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '')
const time = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '')
const HTML_MAX = 900_000

function parseChecks(v: unknown, depth = 0): Check[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((c) => c && typeof c === 'object')
    .slice(0, 500)
    .map((c) => {
      const r = c as Record<string, unknown>
      const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)
      const late = isDay(r.late) ? { late: r.late } : {}
      const did = r.done === true && isDay(r.did) ? { did: r.did } : {}
      return { id: str(r.id, 40) || newId(), text: str(r.text), done: r.done === true, sub: depth === 0 ? parseChecks(r.sub, 1) : [], ...late, ...did }
    })
}

function parseHabits(v: unknown): Habit[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((h) => h && typeof h === 'object')
    .slice(0, 300)
    .map((h) => {
      const r = h as Record<string, unknown>
      const sub = Array.isArray(r.sub) ? r.sub.filter((s) => s && typeof s === 'object').slice(0, 100) : []
      return {
        id: str(r.id, 40) || newId(),
        text: str(r.text),
        sub: sub.map((s) => ({ id: str((s as Record<string, unknown>).id, 40) || newId(), text: str((s as Record<string, unknown>).text) })),
      }
    })
}

export function parseTemplate(v: unknown): Template {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const t = r.titles && typeof r.titles === 'object' ? (r.titles as Record<string, unknown>) : {}
  const titles = { ...DEFAULT_TITLES }
  for (const k of Object.keys(titles) as (keyof Titles)[]) if (typeof t[k] === 'string') titles[k] = str(t[k], 3000)
  return { titles, habits: parseHabits(r.habits), sections: parseSections(r.sections) }
}

const KINDS: SectionKind[] = ['checklist', 'bullets', 'notes']
function parseSections(v: unknown): Section[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  return v
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const r = x as Record<string, unknown>
      const kind = KINDS.includes(r.kind as SectionKind) ? (r.kind as SectionKind) : 'notes'
      return { id: str(r.id, 40) || newId(), title: str(r.title, 3000), kind, ...(r.keep === true ? { keep: true } : {}) }
    })
    .filter((s) => !seen.has(s.id) && !!seen.add(s.id))
    .slice(0, SECTIONS_MAX)
}

function parseCustom(v: unknown): Day['custom'] {
  const out: Day['custom'] = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 60)) {
    if (!/^[\w-]{1,40}$/.test(k)) continue
    if (Array.isArray(x)) out[k] = parseChecks(x)
    else if (typeof x === 'string') out[k] = str(x, HTML_MAX)
  }
  return out
}

export function parseSleep(v: unknown): Sleep {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const naps = Array.isArray(r.naps) ? r.naps.filter((n) => n && typeof n === 'object').slice(0, 20) : []
  return {
    bed: time(r.bed),
    wake: time(r.wake),
    naps: naps.map((n) => {
      const x = n as Record<string, unknown>
      return { id: str(x.id, 40) || newId(), start: time(x.start), end: time(x.end) }
    }),
  }
}

/** One field of a day, cleaned up. */
export function parseField<K extends DayField>(k: K, v: unknown): Day[K] {
  const out: Record<DayField, () => unknown> = {
    sleep: () => parseSleep(v),
    journal: () => str(v, HTML_MAX),
    typedAt: () => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0),
    grateful: () => str(v, HTML_MAX),
    todo: () => parseChecks(v),
    weekly: () => parseChecks(v),
    monthly: () => parseChecks(v),
    habitsDone: () => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 1000) : []),
    extra: () => str(v, HTML_MAX),
    custom: () => parseCustom(v),
    template: () => (v && typeof v === 'object' ? parseTemplate(v) : undefined),
  }
  return out[k]() as Day[K]
}

export const DAY_FIELDS: DayField[] = ['sleep', 'journal', 'typedAt', 'grateful', 'todo', 'weekly', 'monthly', 'habitsDone', 'extra', 'custom', 'template']

export function parseDay(v: unknown): Day {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const d = emptyDay()
  for (const k of DAY_FIELDS) {
    if (!(k in r)) continue
    const val = parseField(k, r[k])
    if (val !== undefined) (d as Record<string, unknown>)[k] = val
  }
  return d
}

// ---- Sleep ----

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
/** Minutes from `a` to `b`, going past midnight if `b` is earlier. null unless both are set. */
export function span(a: string, b: string): number | null {
  if (!a || !b) return null
  return (minutesOf(b) - minutesOf(a) + 1440) % 1440
}
export const nightMinutes = (s: Sleep) => span(s.bed, s.wake)
export const napMinutes = (s: Sleep) => s.naps.reduce((n, x) => n + (span(x.start, x.end) ?? 0), 0)
/** All sleep that day, night and naps. null when nothing is filled in. */
export function totalSleep(s: Sleep): number | null {
  const night = nightMinutes(s)
  const naps = s.naps.some((n) => span(n.start, n.end) !== null)
  if (night === null && !naps) return null
  return (night ?? 0) + napMinutes(s)
}
export const hoursLabel = (m: number) => {
  const h = Math.floor(m / 60)
  const r = m % 60
  return h && r ? `${h}h ${r}m` : h ? `${h}h` : `${r}m`
}

// ---- Habits ----

/** Every id that can be ticked, and how many are ticked this day. */
export function habitProgress(habits: Habit[], done: string[]) {
  const set = new Set(done)
  let total = 0
  let ticked = 0
  for (const h of habits) {
    total++
    if (set.has(h.id)) ticked++
  }
  return { total, ticked }
}

/** True when rich text holds any writing (not just empty lines or a time stamp). */
export function hasWriting(html: string) {
  if (!html) return false
  const text = html
    .replace(/<(div|span)[^>]*class="jr-stamp"[^>]*>.*?<\/(div|span)>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
  return text.length > 0 || /<table/i.test(html)
}

/** The parts of a day, by the fields that belong to each: anything edited in one counts as working on it. */
const PARTS: Record<DayField, string> = {
  sleep: 'sleep',
  journal: 'journal',
  typedAt: 'journal',
  grateful: 'grateful',
  todo: 'todo',
  weekly: 'weekly',
  monthly: 'monthly',
  habitsDone: 'habits',
  extra: 'extra',
  custom: 'custom',
  template: 'format',
}
export const PART_COUNT = new Set(Object.values(PARTS)).size

export const listFilled = (list: Check[]) => list.some((c) => c.text.trim() || c.sub.some((s) => s.text.trim()))
/** Whether a part of the day has anything in it now. A part that was edited but is empty again (cleared) isn't progress. */
const FILLED: Record<string, (d: Day) => boolean> = {
  sleep: (d) => !!(d.sleep.bed || d.sleep.wake || d.sleep.naps.length),
  journal: (d) => hasWriting(d.journal),
  grateful: (d) => hasWriting(d.grateful),
  todo: (d) => listFilled(d.todo),
  weekly: (d) => listFilled(d.weekly),
  monthly: (d) => listFilled(d.monthly),
  habits: (d) => d.habitsDone.length > 0,
  extra: (d) => hasWriting(d.extra),
  custom: (d) => Object.values(d.custom).some((v) => (Array.isArray(v) ? listFilled(v) : hasWriting(v))),
  // Changing the headings or habits is the format, not the day's progress.
  format: () => false,
}

/** Nothing written, ticked or filled in on the day (its format aside): a new day, or one that was cleared. */
export const dayIsBlank = (d: Day) => !Object.values(FILLED).some((f) => f(d))

/**
 * `touched`: the fields edited on that day (things carried over from the day before don't count). A part counts as
 * done when it was edited that day and still has something in it, so a cleared day shows no progress.
 */
export function summaryOf(day: Day, template: Template, touched: Iterable<string>): Summary {
  const p = habitProgress(template.habits, day.habitsDone)
  const parts = new Set<string>()
  for (const f of touched) if (f in PARTS && FILLED[PARTS[f as DayField]](day)) parts.add(PARTS[f as DayField])
  // `b`: bedtime, as minutes from noon (so 11pm and 1am sit next to each other), -1 when not filled in.
  const b = day.sleep.bed ? (minutesOf(day.sleep.bed) + 720) % 1440 : -1
  return { s: totalSleep(day.sleep) ?? -1, w: hasWriting(day.journal) || hasWriting(day.grateful) ? 1 : 0, hd: p.ticked, ht: p.total, a: parts.size, b }
}

/** Something was done in the journal that day. */
export const isActive = (s: Summary | undefined) => !!s && s.a > 0
/** How much was done, 0 (nothing) to 4, for the year's heatmap. */
export const levelOf = (s: Summary | undefined) => (!s || s.a <= 0 ? 0 : s.a === 1 ? 1 : s.a <= 3 ? 2 : s.a <= 5 ? 3 : 4)

export function parseSummaries(v: unknown): Record<string, Summary> {
  const out: Record<string, Summary> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{2}$/.test(k) || !raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const n = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)
    const sum = { s: n(r.s, -1), w: (r.w === 1 ? 1 : 0) as 0 | 1, hd: n(r.hd, 0), ht: n(r.ht, 0), a: n(r.a, -1), b: n(r.b, -1) }
    // Saved before `a` was: a day with anything in it counts as one part done.
    if (sum.a < 0) sum.a = sum.w || sum.s >= 0 || sum.hd > 0 ? 1 : 0
    out[k] = sum
  }
  return out
}

/**
 * Streaks of days with something done, from the summaries of whatever months are loaded ("YYYY-MM" → "DD" → summary).
 * `current` counts back from today (or from yesterday, while today has nothing yet); `best` is the longest in `days`.
 */
export function streaks(months: Record<string, Record<string, Summary>>, today: string, days: string[]) {
  const active = (k: string) => isActive(months[k.slice(0, 7)]?.[k.slice(8)])
  const back = (k: string) => {
    const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)) - 1, 12)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  let k = active(today) ? today : back(today)
  let current = 0
  while (active(k) && current < 50_000) {
    current++
    k = back(k)
  }
  let best = 0
  let run = 0
  for (const d of days) {
    run = active(d) ? run + 1 : 0
    if (run > best) best = run
  }
  return { current, best }
}

/** A good night: 7 hours or more. Sleeping long (over 9 hours) counts as good too. */
export const GOOD_SLEEP = 7 * 60

/**
 * How a week of sleep went, from each night's minutes (null: not filled in) and bedtimes (minutes from noon, -1 unknown).
 * The score (0–100) weighs the average against 8 hours (more is as good), how many nights were 7 hours or more, and how steady bedtime was.
 */
export function sleepWeek(nights: (number | null)[], beds: number[]) {
  const logged = nights.filter((n): n is number => n !== null && n > 0)
  if (!logged.length) return null
  const avg = Math.round(logged.reduce((a, b) => a + b, 0) / logged.length)
  const inRange = logged.filter((n) => n >= GOOD_SLEEP).length
  const known = beds.filter((b) => b >= 0)
  const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0
  const spread = known.length >= 2 ? Math.round(Math.sqrt(known.reduce((a, b) => a + (b - mean) ** 2, 0) / known.length)) : null
  const avgScore = Math.max(0, 1 - Math.max(0, 480 - avg) / 180)
  const rangeScore = inRange / logged.length
  const steadyScore = spread === null ? rangeScore : Math.max(0, 1 - spread / 120)
  const score = Math.round((avgScore * 0.4 + rangeScore * 0.4 + steadyScore * 0.2) * 100)
  const label = score >= 80 ? 'Great' : score >= 60 ? 'Good' : score >= 40 ? 'Fair' : 'Poor'
  return { avg, logged: logged.length, inRange, spread, score, label }
}
