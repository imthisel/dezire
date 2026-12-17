import { create } from 'zustand'
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore'
import { db } from './lib/firebase'
import { onBeforeSignOut, useCloud } from './cloud'
import { setBeforeUpdate } from './appUpdate'
import { todayKey } from './lib/expenses'
import { toast } from './toast'
import {
  DAY_FIELDS,
  DEFAULT_TEMPLATE,
  carryFrom,
  parseDay,
  parseField,
  parseSummaries,
  parseTemplate,
  summaryOf,
  type Day,
  type DayField,
  type Summary,
  type Template,
} from './lib/journal'

/**
 * Saving the Journal. Built so nothing written is ever lost:
 * - One cloud document per day (users/{uid}/journal/{YYYY-MM-DD}), one for the format (journalMeta/template) and one small
 *   summary per month for the calendar (journalMeta/m-YYYY-MM). No document ever grows past a day's worth, so the journal
 *   can run to 2070 for every account without hitting Firestore's size limit.
 * - Only the parts of a day that changed are written (merged into the document), so two devices editing different parts
 *   of the same day never overwrite each other. Each part carries the time it was edited (`edited`).
 * - Every edit is also kept on this device straight away (a draft in localStorage) until the cloud confirms it. If the tab
 *   is closed, the laptop sleeps or a save fails, the draft is put back and saved the next time the app opens here.
 * - Firestore's own offline queue (IndexedDB) holds writes made without internet and sends them once back online.
 * - A failed save is retried, waiting a little longer each time, and right away when the connection comes back.
 */

export type JournalStatus = 'saved' | 'saving' | 'offline' | 'error'

type Entry = {
  day: Day
  /** Saved in the cloud already (false: a new day, made from the day before it, not written yet) */
  exists: boolean
  /** When each part was last edited (ms), from the cloud */
  edited: Record<string, number>
}

type State = {
  uid: string | null
  template: Template
  templateLoaded: boolean
  days: Record<string, Entry>
  /** "YYYY-MM" → day of month ("07") → summary */
  months: Record<string, Record<string, Summary>>
  status: JournalStatus
  error: string | null
}

const initial = (uid: string | null): State => ({ uid, template: DEFAULT_TEMPLATE, templateLoaded: false, days: {}, months: {}, status: 'saved', error: null })

export const useJournal = create<State>(() => initial(null))
const get = useJournal.getState
const set = useJournal.setState

let uid: string | null = null
let unsubTemplate: Unsubscribe | null = null
const dayWatch = new Map<string, { n: number; off: Unsubscribe }>()
const monthWatch = new Map<string, { n: number; off: Unsubscribe }>()

/** Parts edited here and not sent yet: day → fields. */
const pending = new Map<string, Set<DayField>>()
/** Parts sent and not confirmed yet ("day|field" → how many saves carry it). While either holds a part, the cloud's copy of it doesn't replace what's here. */
const sent = new Map<string, number>()
let templatePending = false
let templateSent = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let failures = 0
let inflight = 0
let warned = false
const waiting = new Set<() => void>()

const SAVE_DELAY = 700

const base = () => ['users', uid!] as const
const dayRef = (key: string) => doc(db!, ...base(), 'journal', key)
const templateRef = () => doc(db!, ...base(), 'journalMeta', 'template')
const monthRef = (ym: string) => doc(db!, ...base(), 'journalMeta', `m-${ym}`)

const held = (key: string, f: DayField) => !!pending.get(key)?.has(f) || (sent.get(`${key}|${f}`) ?? 0) > 0

/** The format a day is shown with: a past day keeps its own (if it has one); today and later follow the current one. */
export function templateFor(key: string, s: State = get()): Template {
  const own = s.days[key]?.day.template
  return key < todayKey() && own ? own : s.template
}

// ---- Drafts: every edit, kept on this device until the cloud has it ----

const DRAFT = 'dz-jd:'
type Draft = { f: Partial<Record<DayField, { v: unknown; at: number }>> }
type TemplateDraft = { v: Template; at: number }
const draftKey = (key: string) => `${DRAFT}${uid}:${key}`

function readJSON<T>(k: string): T | null {
  try {
    const raw = localStorage.getItem(k)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
function writeJSON(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
const removeKey = (k: string) => {
  try {
    localStorage.removeItem(k)
  } catch {
    // Nothing to do.
  }
}

/** Drafts waiting to be written to this device (written together, a moment after typing, or at once when the page is left). */
const draftQueue = new Map<string, Partial<Record<DayField, { v: unknown; at: number }>>>()
let templateDraft: TemplateDraft | null = null
let draftTimer: ReturnType<typeof setTimeout> | undefined
let warnedStorage = false

function writeDrafts() {
  clearTimeout(draftTimer)
  if (!uid) return
  let ok = true
  for (const [key, f] of draftQueue) {
    const k = draftKey(key)
    const cur = readJSON<Draft>(k) ?? { f: {} }
    ok = writeJSON(k, { f: { ...cur.f, ...f } }) && ok
  }
  draftQueue.clear()
  if (templateDraft) ok = writeJSON(draftKey('template'), templateDraft) && ok
  templateDraft = null
  if (!ok && !warnedStorage) {
    warnedStorage = true
    console.warn('Journal: this device’s storage is full, so unsaved writing is only kept until the cloud has it.')
  }
}
const draftSoon = () => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(writeDrafts, 150)
}

/** Forgets the parts of a draft the cloud now has (anything edited again since stays). */
function dropDraft(key: string, fields: DayField[], upTo: number) {
  const k = draftKey(key)
  const cur = readJSON<Draft>(k)
  if (!cur) return
  for (const f of fields) if ((cur.f[f]?.at ?? 0) <= upTo) delete cur.f[f]
  if (Object.keys(cur.f).length) writeJSON(k, cur)
  else removeKey(k)
}

// ---- Start and stop ----

function startJournal(u: string) {
  if (uid === u || !db) return
  stopJournal()
  uid = u
  set(initial(u))
  unsubTemplate = onSnapshot(
    templateRef(),
    (snap) => {
      if (templatePending || templateSent > 0) return set({ templateLoaded: true })
      set({ template: snap.exists() ? parseTemplate(snap.data()) : DEFAULT_TEMPLATE, templateLoaded: true })
    },
    (e) => fail(e, true),
  )
  void recoverDrafts(u)
}

function stopJournal() {
  writeDrafts()
  unsubTemplate?.()
  unsubTemplate = null
  for (const w of dayWatch.values()) w.off()
  for (const w of monthWatch.values()) w.off()
  dayWatch.clear()
  monthWatch.clear()
  pending.clear()
  sent.clear()
  templatePending = false
  templateSent = 0
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  failures = 0
  uid = null
  set(initial(null))
}

// The journal follows whoever is signed in, once their account has loaded (so it's only read while they have access).
useCloud.subscribe((s) => {
  const u = s.user && s.ready && !s.loadError ? s.user.uid : null
  if (u && u !== uid) startJournal(u)
  else if (!s.user && uid) stopJournal()
})

function fail(e: unknown, reading = false) {
  console.error('Journal', e)
  const code = (e as { code?: string }).code ?? ''
  if (reading && code === 'permission-denied') set({ error: 'Your journal can’t be opened right now. Check your plan, or try again in a moment.' })
  else if (reading) set({ error: 'Couldn’t load your journal. Check your internet connection.' })
}

// ---- Days ----

/** Keeps a day up to date with the cloud while it's on screen. Returns the function that stops it. */
export function watchDay(key: string): () => void {
  if (!uid || !db) return () => {}
  const w = dayWatch.get(key)
  if (w) {
    w.n++
  } else {
    const off = onSnapshot(
      dayRef(key),
      (snap) => {
        if (!uid) return
        if (!snap.exists()) {
          if (!get().days[key]) void derive(key)
          return
        }
        take(key, snap.data())
      },
      (e) => fail(e, true),
    )
    dayWatch.set(key, { n: 1, off })
  }
  return () => {
    const x = dayWatch.get(key)
    if (!x) return
    if (--x.n > 0) return
    x.off()
    dayWatch.delete(key)
    // A day that was only made from the day before it (never written) is made again next time, so it carries the newest.
    const e = get().days[key]
    if (e && !e.exists && !pending.has(key)) {
      const days = { ...get().days }
      delete days[key]
      set({ days })
    }
  }
}

/** The cloud's copy of a day, taken in: anything edited here that isn't confirmed yet stays as it is here. */
function take(key: string, data: DocumentData) {
  const remote = parseDay(data)
  const cur = get().days[key]
  const day = { ...remote }
  if (cur) for (const f of DAY_FIELDS) if (held(key, f)) (day as Record<string, unknown>)[f] = cur.day[f]
  if (!('template' in data) && !(cur && held(key, 'template'))) delete day.template
  set((s) => ({ days: { ...s.days, [key]: { day, exists: true, edited: parseEdited(data.edited) } } }))
}

const parseEdited = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === 'number')) as Record<string, number> : {}

/** A day nobody has written yet: it starts from the last day before it that was (things to do, weekly goals, Extras carry over). */
async function derive(key: string) {
  const me = uid
  let prev: Day | null = null
  let prevKey = ''
  try {
    const q = query(collection(db!, ...base(), 'journal'), where(documentId(), '<', key), orderBy(documentId(), 'desc'), limit(1))
    const res = await getDocs(q)
    const d = res.docs[0]
    if (d) {
      prevKey = d.id
      prev = get().days[d.id]?.exists ? get().days[d.id].day : parseDay(d.data())
    }
  } catch (e) {
    console.error('Journal: could not read the day before', e)
  }
  // A day edited here and not saved yet, between the two, is newer still.
  const local = Object.entries(get().days)
    .filter(([k]) => k < key && k > prevKey && pending.has(k))
    .sort(([a], [b]) => b.localeCompare(a))[0]
  if (local) prev = local[1].day
  if (uid !== me || get().days[key]) return
  set((s) => ({ days: { ...s.days, [key]: { day: carryFrom(prev), exists: false, edited: {} } } }))
}

/** Changes part of a day (saved a moment later). */
export function editDay(key: string, patch: Partial<Day>) {
  const cur = get().days[key]
  if (!cur || !uid) return
  set((s) => ({ days: { ...s.days, [key]: { ...cur, day: { ...cur.day, ...patch } } } }))
  const fields = pending.get(key) ?? new Set<DayField>()
  const at = Date.now()
  const draft = draftQueue.get(key) ?? {}
  for (const f of Object.keys(patch) as DayField[]) {
    fields.add(f)
    draft[f] = { v: patch[f], at }
  }
  pending.set(key, fields)
  draftQueue.set(key, draft)
  draftSoon()
  saveSoon()
}

/** Changes the format: every day from today on follows it. On a past day, only that day changes. */
export function editTemplate(key: string, next: Template) {
  if (!uid) return
  if (key < todayKey()) return editDay(key, { template: next })
  set({ template: next })
  templatePending = true
  templateDraft = { v: next, at: Date.now() }
  // Today keeps a copy of the format it had, for when it's in the past.
  const today = todayKey()
  if (get().days[today]?.exists) pending.set(today, (pending.get(today) ?? new Set()).add('template'))
  draftSoon()
  saveSoon()
}

// ---- Months (for the calendar) ----

export function watchMonth(ym: string): () => void {
  if (!uid || !db) return () => {}
  const w = monthWatch.get(ym)
  if (w) w.n++
  else {
    const off = onSnapshot(
      monthRef(ym),
      (snap) => {
        const cloud = parseSummaries(snap.data()?.days)
        // Days changed here and not saved yet keep their own summary.
        const mine = get().months[ym] ?? {}
        for (const dd of Object.keys(mine)) if (pending.has(`${ym}-${dd}`)) cloud[dd] = mine[dd]
        set((s) => ({ months: { ...s.months, [ym]: cloud } }))
      },
      (e) => console.error('Journal month', e),
    )
    monthWatch.set(ym, { n: 1, off })
  }
  return () => {
    const x = monthWatch.get(ym)
    if (!x || --x.n > 0) return
    x.off()
    monthWatch.delete(ym)
  }
}

// ---- Saving ----

function saveSoon() {
  set({ status: navigator.onLine ? 'saving' : 'offline' })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, SAVE_DELAY)
}

function settle() {
  const busy = pending.size > 0 || templatePending || inflight > 0
  if (!busy) {
    set({ status: 'saved' })
    for (const w of waiting) w()
    waiting.clear()
  } else if (!navigator.onLine) set({ status: 'offline' })
}

function save() {
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  if (!uid || !db) return
  if (!pending.size && !templatePending) return settle()
  const s = get()
  const today = todayKey()
  const now = Date.now()
  const batch = writeBatch(db)
  const carried: [string, DayField[]][] = []
  const monthUpdates: Record<string, Record<string, Summary>> = {}

  for (const [key, fields] of pending) {
    const e = s.days[key]
    if (!e) continue
    // A day's first save writes all of it, so it doesn't depend on the day it was made from.
    const write = new Set<DayField>(e.exists ? fields : DAY_FIELDS)
    const data: Record<string, unknown> = { updatedAt: serverTimestamp() }
    if (key === today && s.templateLoaded) {
      data.template = s.template
      write.delete('template')
    }
    for (const f of write) if (e.day[f] !== undefined) data[f] = e.day[f]
    data.edited = Object.fromEntries([...fields].map((f) => [f, now]))
    batch.set(dayRef(key), data, { merge: true })
    const ym = key.slice(0, 7)
    const summary = summaryOf(e.day, key === today ? s.template : templateFor(key, s))
    ;(monthUpdates[ym] ??= {})[key.slice(8)] = summary
    carried.push([key, [...fields]])
  }
  for (const [ym, days] of Object.entries(monthUpdates)) batch.set(monthRef(ym), { days, updatedAt: serverTimestamp() }, { merge: true })

  const withTemplate = templatePending
  if (withTemplate) batch.set(templateRef(), { titles: s.template.titles, habits: s.template.habits, editedAt: now, updatedAt: serverTimestamp() })

  // Sent: moved from "not sent" to "not confirmed", and the days are now in the cloud.
  pending.clear()
  templatePending = false
  if (withTemplate) templateSent++
  for (const [key, fields] of carried) for (const f of fields) sent.set(`${key}|${f}`, (sent.get(`${key}|${f}`) ?? 0) + 1)
  set((st) => {
    const days = { ...st.days }
    for (const [key] of carried) if (days[key] && !days[key].exists) days[key] = { ...days[key], exists: true }
    const months = { ...st.months }
    for (const [ym, d] of Object.entries(monthUpdates)) months[ym] = { ...months[ym], ...d }
    return { days, months, status: navigator.onLine ? 'saving' : 'offline' }
  })

  const me = uid
  inflight++
  batch
    .commit()
    .then(() => {
      failures = 0
      if (uid !== me) return
      for (const [key, fields] of carried) dropDraft(key, fields, now)
      if (withTemplate) {
        const t = readJSON<TemplateDraft>(draftKey('template'))
        if (t && t.at <= now) removeKey(draftKey('template'))
      }
      if (get().error) set({ error: null })
    })
    .catch((e) => {
      console.error('Journal save failed', e)
      if (uid !== me) return
      // Nothing is lost: the parts go back to "not sent" (and their drafts stay on this device), and it's tried again.
      for (const [key, fields] of carried) {
        const p = pending.get(key) ?? new Set<DayField>()
        for (const f of fields) p.add(f)
        pending.set(key, p)
      }
      if (withTemplate) templatePending = true
      failures++
      const code = (e as { code?: string }).code ?? ''
      const offline = !navigator.onLine || code === 'unavailable' || code === 'deadline-exceeded'
      set({ status: offline ? 'offline' : 'error' })
      if (!offline && !warned) {
        warned = true
        toast.error(
          /size|too large|exceed/i.test(String((e as Error)?.message ?? ''))
            ? 'This journal day is too big to save (very long text or a huge paste). It’s kept on this device: try splitting it up.'
            : 'Your journal couldn’t be saved to the cloud just now. It’s kept on this device and will keep trying.',
        )
      }
      retryTimer = setTimeout(save, Math.min(60_000, 2000 * 2 ** Math.min(failures - 1, 5)))
    })
    .finally(() => {
      inflight--
      for (const [key, fields] of carried)
        for (const f of fields) {
          const k = `${key}|${f}`
          const n = (sent.get(k) ?? 1) - 1
          if (n > 0) sent.set(k, n)
          else sent.delete(k)
        }
      if (withTemplate) templateSent--
      if (uid === me) settle()
    })
}

/** Sends anything waiting now, and waits (up to a few seconds) for the cloud to have it. */
export function flushJournal(wait = 4000): Promise<void> {
  writeDrafts()
  save()
  if (!pending.size && !templatePending && inflight === 0) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const done = () => {
      waiting.delete(done)
      resolve()
    }
    waiting.add(done)
    setTimeout(done, wait)
  })
}

setBeforeUpdate(() => flushJournal())
onBeforeSignOut(() => flushJournal())

if (typeof window !== 'undefined') {
  // Leaving or hiding the page: keep every draft on this device now, and send what's waiting.
  const leave = () => {
    writeDrafts()
    if (pending.size || templatePending) save()
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && leave())
  window.addEventListener('online', () => {
    failures = 0
    if (pending.size || templatePending) save()
  })
  window.addEventListener('offline', () => (pending.size || inflight) && set({ status: 'offline' }))
}

// ---- Putting back what never reached the cloud ----

/** Drafts left on this device (a closed tab, a failed save): each part is put back unless the cloud has a newer one. */
async function recoverDrafts(me: string) {
  let keys: string[] = []
  try {
    keys = Object.keys(localStorage).filter((k) => k.startsWith(`${DRAFT}${me}:`))
  } catch {
    return
  }
  for (const k of keys) {
    if (uid !== me) return
    const key = k.slice(`${DRAFT}${me}:`.length)
    try {
      if (key === 'template') await recoverTemplate(k)
      else if (/^\d{4}-\d{2}-\d{2}$/.test(key)) await recoverDay(key, k)
      else removeKey(k)
    } catch (e) {
      console.error('Journal: could not put back unsaved writing yet', e)
    }
  }
}

async function recoverTemplate(k: string) {
  const d = readJSON<TemplateDraft>(k)
  if (!d) return removeKey(k)
  const snap = await getDoc(templateRef())
  const at = snap.exists() ? Number(snap.data().editedAt) || 0 : 0
  if (d.at <= at) return removeKey(k)
  const t = parseTemplate(d.v)
  set({ template: t, templateLoaded: true })
  templatePending = true
  saveSoon()
}

async function recoverDay(key: string, k: string) {
  const d = readJSON<Draft>(k)
  if (!d?.f || !Object.keys(d.f).length) return removeKey(k)
  if (!get().days[key]) {
    const snap = await getDoc(dayRef(key))
    if (snap.exists()) {
      if (!get().days[key]) take(key, snap.data())
    } else await derive(key)
  }
  const e = get().days[key]
  if (!e) return
  const patch: Partial<Day> = {}
  for (const [f, v] of Object.entries(d.f) as [DayField, { v: unknown; at: number }][]) {
    if (!DAY_FIELDS.includes(f) || !v) continue
    if (v.at > (e.edited[f] ?? 0)) (patch as Record<string, unknown>)[f] = parseField(f, v.v)
  }
  if (!Object.keys(patch).length) return removeKey(k)
  editDay(key, patch)
  toast.success('Journal writing that hadn’t reached the cloud was put back and saved.')
}

// ---- Backup ----

/** Every day of the journal and its format, as one file. */
export async function downloadJournal() {
  if (!uid || !db) return
  await flushJournal()
  try {
    const res = await getDocs(collection(db, ...base(), 'journal'))
    const days: Record<string, Day> = {}
    for (const d of res.docs) days[d.id] = parseDay(d.data())
    const data = { app: 'dizayr-journal', version: 1, exportedAt: new Date().toISOString(), template: get().template, days }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = `dizayr-journal-${todayKey()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    toast.success(`Journal downloaded (${res.size} ${res.size === 1 ? 'day' : 'days'}).`)
  } catch (e) {
    console.error(e)
    toast.error('Couldn’t download your journal. Check your internet connection and try again.')
  }
}

/** Puts a journal file back: the days in it replace those same days (other days aren't touched). */
export async function restoreJournal(file: File) {
  if (!uid || !db) return
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(await file.text())
  } catch {
    return toast.error('That file is not valid JSON.')
  }
  if (raw?.app !== 'dizayr-journal' || !raw.days || typeof raw.days !== 'object') return toast.error('That file is not a Dizayr journal backup.')
  const entries = Object.entries(raw.days as Record<string, unknown>).filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k))
  const now = Date.now()
  try {
    for (let i = 0; i < entries.length; i += 200) {
      const batch = writeBatch(db)
      const months: Record<string, Record<string, Summary>> = {}
      for (const [key, v] of entries.slice(i, i + 200)) {
        const day = parseDay(v)
        batch.set(dayRef(key), { ...day, edited: Object.fromEntries(DAY_FIELDS.map((f) => [f, now])), updatedAt: serverTimestamp() })
        ;(months[key.slice(0, 7)] ??= {})[key.slice(8)] = summaryOf(day, day.template ?? get().template)
      }
      for (const [ym, days] of Object.entries(months)) batch.set(monthRef(ym), { days, updatedAt: serverTimestamp() }, { merge: true })
      await batch.commit()
    }
    if (raw.template) editTemplate(todayKey(), parseTemplate(raw.template))
    toast.success(`Journal restored (${entries.length} ${entries.length === 1 ? 'day' : 'days'}).`)
  } catch (e) {
    console.error(e)
    toast.error('Couldn’t restore the journal. Check your internet connection and try again.')
  }
}
