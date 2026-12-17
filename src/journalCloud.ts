import { create } from 'zustand'
import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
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
import { localDays, localFlush, localGet, localPrevDay, localPut, queued } from './lib/journalLocal'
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
 * Saving the Journal: this device first, then the cloud.
 *
 * - Everything is kept on this device (IndexedDB, see lib/journalLocal.ts): a day opens straight from there, in a few
 *   milliseconds, and the cloud's copy follows in the background. A new day is made from the last day kept here, with no
 *   wait on the server.
 * - In the cloud, one document per day (users/{uid}/journal/{YYYY-MM-DD}), one for the format (journalMeta/template) and
 *   one small summary per month for the calendar (journalMeta/m-YYYY-MM), so nothing ever outgrows a document, however
 *   many years are written, and each account only ever reads the days it opens.
 * - Only the parts of a day that changed are written (merged), each with the time it was edited (`edited`), so two
 *   devices editing different parts never overwrite each other; for the same part, the newest edit wins.
 * - Each part edited here is marked on this device until the cloud confirms it. Closing the tab, going offline, or the
 *   cloud turning the save down (no access, rules not published yet) loses nothing: the journal keeps working here, and
 *   everything marked is sent once the cloud takes it again (checked now and then, and when back online).
 */

export type JournalStatus = 'saved' | 'saving' | 'offline' | 'local' | 'error'

type Entry = {
  day: Day
  /** Saved in the cloud already (false: a new day, made from the day before it, or not confirmed yet) */
  exists: boolean
  /** When each part was last edited (ms), from the cloud */
  edited: Record<string, number>
}
/** A day as kept on this device: with the time each part not yet in the cloud was edited. */
type Rec = Entry & { dirty: Partial<Record<DayField, number>> }
type TemplateRec = { t: Template; dirty: number; editedAt: number }

type State = {
  uid: string | null
  template: Template
  days: Record<string, Entry>
  /** "YYYY-MM" → day of month ("07") → summary */
  months: Record<string, Record<string, Summary>>
  status: JournalStatus
  /** The cloud is turning the journal down for now: it's kept on this device and sent once it's taken again. */
  blocked: boolean
}

const initial = (uid: string | null): State => ({ uid, template: DEFAULT_TEMPLATE, days: {}, months: {}, status: 'saved', blocked: false })

export const useJournal = create<State>(() => initial(null))
const get = useJournal.getState
const set = useJournal.setState

let uid: string | null = null
/** The format is known (from this device or the cloud), not just the default. */
let templateKnown = false
let blocked = false

type Watch = { n: number; off: Unsubscribe | null }
let templateWatch: Unsubscribe | null = null
const dayWatch = new Map<string, Watch>()
const monthWatch = new Map<string, Watch>()

/** Parts edited here and not sent yet: day → field → when edited. */
const pending = new Map<string, Map<DayField, number>>()
/** Parts sent and not confirmed yet ("day|field"). */
const sent = new Map<string, { n: number; at: number }>()
let templateAt = 0
let templateSent = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let probeTimer: ReturnType<typeof setTimeout> | undefined
let probeWait = 20_000
let lastProbe = 0
let failures = 0
let inflight = 0
let warned = false
const waiting = new Set<() => void>()

const SAVE_DELAY = 700
/** Days written in one go (a batch allows 500 writes: each day is one, plus its month). */
const BATCH_DAYS = 200

const base = () => ['users', uid!] as const
const dayRef = (key: string) => doc(db!, ...base(), 'journal', key)
const templateRef = () => doc(db!, ...base(), 'journalMeta', 'template')
const monthRef = (ym: string) => doc(db!, ...base(), 'journalMeta', `m-${ym}`)
const localDay = (key: string) => `${uid}:d:${key}`

const held = (key: string, f: DayField) => !!pending.get(key)?.has(f) || (sent.get(`${key}|${f}`)?.n ?? 0) > 0
const denied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied'

/** The format a day is shown with: a past day keeps its own (if it has one); today and later follow the current one. */
export function templateFor(key: string, s: State = get()): Template {
  const own = s.days[key]?.day.template
  return key < todayKey() && own ? own : s.template
}

// ---- This device's copy ----

function dirtyOf(key: string): Partial<Record<DayField, number>> {
  const out: Partial<Record<DayField, number>> = {}
  for (const [f, at] of pending.get(key) ?? []) out[f] = at
  for (const f of DAY_FIELDS) {
    const s = sent.get(`${key}|${f}`)
    if (s && s.n > 0) out[f] = Math.max(out[f] ?? 0, s.at)
  }
  return out
}

/** Keeps a day on this device (only one that's written: a day only made from the one before it isn't kept). */
function keepDay(key: string) {
  const e = get().days[key]
  if (!e || !uid) return
  const dirty = dirtyOf(key)
  if (!e.exists && !Object.keys(dirty).length) return
  localPut(localDay(key), { day: e.day, exists: e.exists, edited: e.edited, dirty } satisfies Rec)
}

function keepTemplate(editedAt = 0) {
  if (!uid) return
  localPut(`${uid}:t`, { t: get().template, dirty: templateAt, editedAt } satisfies TemplateRec)
}

// ---- Start and stop ----

function startJournal(u: string) {
  if (uid === u) return
  stopJournal()
  uid = u
  set(initial(u))
  void boot(u)
}

async function boot(u: string) {
  // The format and today, from this device: the page opens on them at once.
  const t = queued<TemplateRec>(`${u}:t`) ?? (await localGet<TemplateRec>(`${u}:t`))
  if (uid !== u) return
  if (t) {
    templateKnown = true
    set({ template: parseTemplate(t.t) })
    if (t.dirty) templateAt = t.dirty
  }
  attachTemplate()
  void loadDay(todayKey())
  const ym = todayKey().slice(0, 7)
  void localGet<Record<string, Summary>>(`${u}:m:${ym}`).then((x) => {
    if (x && uid === u && !get().months[ym]) set((s) => ({ months: { ...s.months, [ym]: parseSummaries(x) } }))
  })

  // Anything edited here that the cloud never got: marked to be sent again.
  for (const [key, r] of await localDays<Rec>(u)) {
    if (uid !== u) return
    const dirty = Object.entries(r.dirty ?? {}) as [DayField, number][]
    if (!dirty.length) continue
    if (!get().days[key]) set((s) => ({ days: { ...s.days, [key]: toEntry(r) } }))
    const p = pending.get(key) ?? new Map<DayField, number>()
    for (const [f, at] of dirty) if (DAY_FIELDS.includes(f) && !p.has(f)) p.set(f, at)
    pending.set(key, p)
  }
  await migrateDrafts(u)
  if (uid === u && (pending.size || templateAt)) saveSoon()
}

const toEntry = (r: Partial<Rec>): Entry => ({ day: parseDay(r.day), exists: r.exists === true, edited: r.edited ?? {} })

function stopJournal() {
  void localFlush()
  templateWatch?.()
  templateWatch = null
  for (const w of [...dayWatch.values(), ...monthWatch.values(), ...yearWatch.values()]) w.off?.()
  dayWatch.clear()
  monthWatch.clear()
  yearWatch.clear()
  pending.clear()
  sent.clear()
  templateAt = 0
  templateSent = 0
  templateKnown = false
  blocked = false
  probeWait = 20_000
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  clearTimeout(probeTimer)
  failures = 0
  uid = null
  set(initial(null))
}

// The journal follows whoever is signed in, from the moment they are (it opens from this device without waiting on the plan).
useCloud.subscribe((s) => {
  const u = s.user?.uid ?? null
  if (u && u !== uid) startJournal(u)
  else if (!u && uid) stopJournal()
})

// ---- When the cloud turns the journal down ----

/** The cloud won't take the journal right now: keep working here, and check back now and then. */
function block() {
  if (blocked) return
  blocked = true
  templateWatch?.()
  templateWatch = null
  for (const w of [...dayWatch.values(), ...monthWatch.values(), ...yearWatch.values()]) {
    w.off?.()
    w.off = null
  }
  set({ blocked: true, status: 'local' })
  probeSoon()
}

/** Checks again later, waiting longer each time (only while the journal is open or has something to send). */
function probeSoon() {
  clearTimeout(probeTimer)
  probeTimer = setTimeout(probe, probeWait)
  probeWait = Math.min(probeWait * 2, 10 * 60_000)
}

function probe() {
  clearTimeout(probeTimer)
  if (!blocked || !uid || !db) return
  const needed = dayWatch.size > 0 || pending.size > 0 || templateAt > 0
  if (!needed || !navigator.onLine) return probeSoon()
  lastProbe = Date.now()
  const me = uid
  getDocFromServer(templateRef())
    .then(() => uid === me && unblock())
    .catch(() => uid === me && probeSoon())
}

function unblock() {
  if (!blocked) return
  blocked = false
  probeWait = 20_000
  set({ blocked: false })
  attachTemplate()
  for (const key of dayWatch.keys()) attachDay(key)
  for (const ym of monthWatch.keys()) attachMonth(ym)
  for (const y of yearWatch.keys()) attachYear(y)
  if (pending.size || templateAt) save()
  else settle()
}

/** Opening the journal while it's turned down: try again now (at most every half minute). */
const probeNow = () => blocked && Date.now() - lastProbe > 30_000 && probe()

// ---- The format ----

function attachTemplate() {
  if (!uid || !db || blocked) return
  templateWatch?.()
  templateWatch = onSnapshot(
    templateRef(),
    (snap) => {
      const cloudAt = snap.exists() ? Number(snap.data().editedAt) || 0 : 0
      // A change here not sent yet, older than the cloud's: the cloud's is newer, so it wins.
      if (templateAt && !templateSent && cloudAt > templateAt) templateAt = 0
      if (templateAt || templateSent) return
      if (!snap.exists() && snap.metadata.fromCache) return
      templateKnown = true
      set({ template: snap.exists() ? parseTemplate(snap.data()) : DEFAULT_TEMPLATE })
      keepTemplate(cloudAt)
    },
    (e) => (denied(e) ? block() : console.error('Journal format', e)),
  )
}

/** Changes the format: every day from today on follows it. On a past day, only that day changes. */
export function editTemplate(key: string, next: Template) {
  if (!uid) return
  if (key < todayKey()) return editDay(key, { template: next })
  set({ template: next })
  templateKnown = true
  templateAt = Date.now()
  keepTemplate()
  // Today keeps a copy of the format it had, for when it's in the past.
  const today = todayKey()
  if (get().days[today]?.exists) {
    pending.set(today, (pending.get(today) ?? new Map()).set('template', templateAt))
    keepDay(today)
  }
  saveSoon()
}

// ---- Days ----

/** Opens a day from this device (at once), or makes it from the last day before it. The cloud's copy follows. */
async function loadDay(key: string) {
  const me = uid
  if (!me || get().days[key]) return
  const rec = queued<Rec>(localDay(key)) ?? (await localGet<Rec>(localDay(key)))
  if (uid !== me || get().days[key]) return
  if (rec) return set((s) => ({ days: { ...s.days, [key]: toEntry(rec) } }))

  // A new day: from the last one before it on this device (or edited here just now).
  const found = await localPrevDay<Rec>(me, key)
  let prevKey = found?.[0] ?? ''
  let prev = found ? parseDay(found[1].day) : null
  for (const [k, e] of Object.entries(get().days))
    if (k < key && k > prevKey && (e.exists || pending.has(k))) {
      prevKey = k
      prev = e.day
    }
  if (uid !== me || get().days[key]) return
  set((s) => ({ days: { ...s.days, [key]: { day: carryFrom(prev), exists: false, edited: {} } } }))
  void checkPrev(key, prevKey)
}

/**
 * In the background: is there a later day in the cloud than the one this new day was made from (written on another
 * device)? Then it's made from that one instead, as long as nothing has been changed on it yet.
 */
async function checkPrev(key: string, prevKey: string) {
  if (!db || !uid || blocked) return
  const me = uid
  try {
    const q = query(collection(db, ...base(), 'journal'), where(documentId(), '<', key), orderBy(documentId(), 'desc'), limit(1))
    const res = await getDocsFromServer(q)
    const d = res.docs[0]
    const e = get().days[key]
    if (uid !== me || !d || d.id <= prevKey || !e || e.exists || pending.has(key)) return
    set((s) => ({ days: { ...s.days, [key]: { ...e, day: carryFrom(parseDay(d.data())) } } }))
  } catch (e) {
    if (denied(e)) block()
  }
}

function attachDay(key: string) {
  const w = dayWatch.get(key)
  if (!w || !uid || !db || blocked) return
  w.off?.()
  w.off = onSnapshot(
    dayRef(key),
    { includeMetadataChanges: false },
    (snap) => {
      if (!uid || !snap.exists()) return
      take(key, snap.data(), !snap.metadata.hasPendingWrites)
    },
    (e) => (denied(e) ? block() : console.error('Journal day', e)),
  )
}

/** Keeps a day up to date while it's on screen. Returns the function that stops it. */
export function watchDay(key: string): () => void {
  if (!uid) return () => {}
  const w = dayWatch.get(key)
  if (w) w.n++
  else {
    dayWatch.set(key, { n: 1, off: null })
    attachDay(key)
  }
  void loadDay(key)
  probeNow()
  return () => {
    const x = dayWatch.get(key)
    if (!x || --x.n > 0) return
    x.off?.()
    dayWatch.delete(key)
    // A day only made from the one before it (never written) is made again next time, so it carries the newest.
    const e = get().days[key]
    if (e && !e.exists && !pending.has(key) && key !== todayKey()) {
      const days = { ...get().days }
      delete days[key]
      set({ days })
    }
  }
}

/** The cloud's copy of a day, taken in: what's edited here and not in the cloud yet stays, unless the cloud's is newer. */
function take(key: string, data: DocumentData, confirmed: boolean) {
  const remote = parseDay(data)
  const edited = parseEdited(data.edited)
  const cur = get().days[key]
  const p = pending.get(key)
  if (p) {
    for (const [f, at] of p) if (!sent.has(`${key}|${f}`) && (edited[f] ?? 0) > at) p.delete(f)
    if (!p.size) pending.delete(key)
  }
  const day = { ...remote }
  if (cur) for (const f of DAY_FIELDS) if (held(key, f)) (day as Record<string, unknown>)[f] = cur.day[f]
  if (!('template' in data) && !(cur && held(key, 'template'))) delete day.template
  set((s) => ({ days: { ...s.days, [key]: { day, exists: confirmed || !!cur?.exists, edited } } }))
  keepDay(key)
}

const parseEdited = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === 'number')) as Record<string, number>) : {}

/** Changes part of a day (kept on this device now, sent to the cloud a moment later). */
export function editDay(key: string, patch: Partial<Day>) {
  const cur = get().days[key]
  if (!cur || !uid) return
  set((s) => ({ days: { ...s.days, [key]: { ...cur, day: { ...cur.day, ...patch } } } }))
  const fields = pending.get(key) ?? new Map<DayField, number>()
  const at = Date.now()
  for (const f of Object.keys(patch) as DayField[]) fields.set(f, at)
  pending.set(key, fields)
  keepDay(key)
  saveSoon()
}

// ---- Months (for the calendar) ----

function attachMonth(ym: string) {
  const w = monthWatch.get(ym)
  if (!w || !uid || !db || blocked) return
  w.off?.()
  w.off = onSnapshot(
    monthRef(ym),
    (snap) => {
      if (!snap.exists() && snap.metadata.fromCache) return
      const cloud = parseSummaries(snap.data()?.days)
      // Days changed here and not in the cloud yet keep their own summary.
      const mine = get().months[ym] ?? {}
      for (const dd of Object.keys(mine)) if (pending.has(`${ym}-${dd}`) || DAY_FIELDS.some((f) => sent.has(`${ym}-${dd}|${f}`))) cloud[dd] = mine[dd]
      set((s) => ({ months: { ...s.months, [ym]: cloud } }))
      localPut(`${uid}:m:${ym}`, cloud)
    },
    (e) => (denied(e) ? block() : console.error('Journal month', e)),
  )
}

export function watchMonth(ym: string): () => void {
  if (!uid) return () => {}
  const me = uid
  const w = monthWatch.get(ym)
  if (w) w.n++
  else {
    monthWatch.set(ym, { n: 1, off: null })
    // The calendar from this device at once.
    if (!get().months[ym])
      void localGet<Record<string, Summary>>(`${me}:m:${ym}`).then((m) => {
        if (m && uid === me && !get().months[ym]) set((s) => ({ months: { ...s.months, [ym]: parseSummaries(m) } }))
      })
    attachMonth(ym)
  }
  return () => {
    const x = monthWatch.get(ym)
    if (!x || --x.n > 0) return
    x.off?.()
    monthWatch.delete(ym)
  }
}

/** Every field worked on that day: edited in the cloud's copy, or here and not sent yet. */
const touchedOf = (key: string, e: Entry) => new Set<string>([...Object.keys(e.edited), ...(pending.get(key)?.keys() ?? []), ...Object.keys(dirtyOf(key))])

const yearWatch = new Map<number, Watch>()

/** A month's summaries from the cloud, keeping those of days changed here that the cloud doesn't have yet. */
function takeMonth(ym: string, cloud: Record<string, Summary>) {
  const mine = get().months[ym] ?? {}
  for (const dd of Object.keys(mine)) if (pending.has(`${ym}-${dd}`) || DAY_FIELDS.some((f) => sent.has(`${ym}-${dd}|${f}`))) cloud[dd] = mine[dd]
  set((s) => ({ months: { ...s.months, [ym]: cloud } }))
  localPut(`${uid}:m:${ym}`, cloud)
}

function attachYear(y: number) {
  const w = yearWatch.get(y)
  if (!w || !uid || !db || blocked) return
  w.off?.()
  // One query for the year's (up to) 12 month summaries; after the first answer, only changes come in.
  const q = query(collection(db, ...base(), 'journalMeta'), where(documentId(), '>=', `m-${y}-01`), where(documentId(), '<=', `m-${y}-12`))
  w.off = onSnapshot(
    q,
    (snap) => {
      if (snap.metadata.fromCache && snap.empty) return
      for (const ch of snap.docChanges()) {
        const ym = ch.doc.id.slice(2)
        takeMonth(ym, ch.type === 'removed' ? {} : parseSummaries(ch.doc.data().days))
      }
    },
    (e) => (denied(e) ? block() : console.error('Journal year', e)),
  )
}

/** Keeps a whole year's calendar up to date while it's on screen (from this device at once, then the cloud). */
export function watchYear(y: number): () => void {
  if (!uid) return () => {}
  const me = uid
  const w = yearWatch.get(y)
  if (w) w.n++
  else {
    yearWatch.set(y, { n: 1, off: null })
    for (let m = 1; m <= 12; m++) {
      const ym = `${y}-${String(m).padStart(2, '0')}`
      if (get().months[ym]) continue
      void localGet<Record<string, Summary>>(`${me}:m:${ym}`).then((x) => {
        if (x && uid === me && !get().months[ym]) set((s) => ({ months: { ...s.months, [ym]: parseSummaries(x) } }))
      })
    }
    attachYear(y)
  }
  return () => {
    const x = yearWatch.get(y)
    if (!x || --x.n > 0) return
    x.off?.()
    yearWatch.delete(y)
  }
}

/** A day's calendar summary, updated here at once (the cloud gets it with the day). */
function summarize(key: string, summary: Summary) {
  const ym = key.slice(0, 7)
  set((s) => ({ months: { ...s.months, [ym]: { ...s.months[ym], [key.slice(8)]: summary } } }))
  localPut(`${uid}:m:${ym}`, get().months[ym])
}

// ---- Saving to the cloud ----

function saveSoon() {
  set({ status: blocked ? 'local' : navigator.onLine ? 'saving' : 'offline' })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, SAVE_DELAY)
}

function settle() {
  const busy = pending.size > 0 || templateAt > 0 || inflight > 0
  if (blocked) set({ status: 'local' })
  else if (!busy) {
    set({ status: 'saved' })
    for (const w of waiting) w()
    waiting.clear()
  } else if (!navigator.onLine) set({ status: 'offline' })
}

function save() {
  clearTimeout(saveTimer)
  clearTimeout(retryTimer)
  if (!uid || !db) return
  const s = get()
  const today = todayKey()
  // Summaries for the calendar, here at once (also while the cloud is turned down).
  for (const key of pending.keys()) {
    const e = s.days[key]
    if (e) summarize(key, summaryOf(e.day, templateFor(key, s), touchedOf(key, e)))
  }
  if (blocked) return settle()
  if (!pending.size && !templateAt) return settle()

  const now = Date.now()
  const batch = writeBatch(db)
  const carried: [string, [DayField, number][]][] = []
  const monthUpdates: Record<string, Record<string, Summary>> = {}

  for (const [key, fields] of [...pending].slice(0, BATCH_DAYS)) {
    const e = s.days[key]
    if (!e) {
      pending.delete(key)
      continue
    }
    // A day's first save writes all of it, so it doesn't depend on the day it was made from.
    const write = new Set<DayField>(e.exists ? fields.keys() : DAY_FIELDS)
    const data: Record<string, unknown> = { updatedAt: serverTimestamp() }
    if (key === today && templateKnown) {
      data.template = s.template
      write.delete('template')
    }
    for (const f of write) if (e.day[f] !== undefined) data[f] = e.day[f]
    data.edited = Object.fromEntries([...fields.keys()].map((f) => [f, now]))
    batch.set(dayRef(key), data, { merge: true })
    ;(monthUpdates[key.slice(0, 7)] ??= {})[key.slice(8)] = summaryOf(e.day, templateFor(key, s), touchedOf(key, e))
    carried.push([key, [...fields]])
  }
  for (const [ym, days] of Object.entries(monthUpdates)) batch.set(monthRef(ym), { days, updatedAt: serverTimestamp() }, { merge: true })

  const tAt = templateAt
  if (tAt) batch.set(templateRef(), { titles: s.template.titles, habits: s.template.habits, editedAt: tAt, updatedAt: serverTimestamp() })

  // Sent: from "not sent" to "not confirmed".
  for (const [key, fields] of carried) {
    pending.delete(key)
    for (const [f, at] of fields) {
      const k = `${key}|${f}`
      const x = sent.get(k)
      sent.set(k, { n: (x?.n ?? 0) + 1, at: Math.max(x?.at ?? 0, at) })
    }
  }
  if (tAt) {
    templateAt = 0
    templateSent++
  }
  const more = pending.size > 0
  set({ status: navigator.onLine ? 'saving' : 'offline' })

  const me = uid
  const unsend = () => {
    for (const [key, fields] of carried)
      for (const [f] of fields) {
        const k = `${key}|${f}`
        const x = sent.get(k)
        if (!x) continue
        if (x.n > 1) sent.set(k, { ...x, n: x.n - 1 })
        else sent.delete(k)
      }
    if (tAt) templateSent--
  }
  inflight++
  batch
    .commit()
    .then(() => {
      inflight--
      failures = 0
      if (uid !== me) return
      unsend()
      set((st) => {
        const days = { ...st.days }
        for (const [key] of carried) if (days[key] && !days[key].exists) days[key] = { ...days[key], exists: true }
        return { days }
      })
      for (const [key] of carried) keepDay(key)
      if (tAt) keepTemplate(tAt)
      settle()
    })
    .catch((e) => {
      inflight--
      console.error('Journal save failed', e)
      if (uid !== me) return
      unsend()
      // Nothing is lost: the parts go back to "not sent" (still marked on this device), and are sent again later.
      for (const [key, fields] of carried) {
        const p = pending.get(key) ?? new Map<DayField, number>()
        for (const [f, at] of fields) if (!p.has(f)) p.set(f, at)
        pending.set(key, p)
      }
      if (tAt && !templateAt) templateAt = tAt
      if (denied(e)) return block()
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
  // A big restore: the next days go right after.
  if (more) saveTimer = setTimeout(save, 50)
}

/** Keeps everything on this device and sends what's waiting now; waits (up to a few seconds) for the cloud to have it. */
export function flushJournal(wait = 4000): Promise<void> {
  void localFlush()
  save()
  if (blocked || (!pending.size && !templateAt && inflight === 0)) return localFlush()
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
  // Leaving or hiding the page: everything onto this device now, and send what's waiting.
  const leave = () => {
    void localFlush()
    if (pending.size || templateAt) save()
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
    else probeNow()
  })
  window.addEventListener('online', () => {
    failures = 0
    if (blocked) probe()
    else if (pending.size || templateAt) save()
  })
  window.addEventListener('offline', () => !blocked && (pending.size || inflight) && set({ status: 'offline' }))
}

// ---- Writing kept by the first version of the journal (in localStorage), brought in ----

async function migrateDrafts(u: string) {
  const prefix = `dz-jd:${u}:`
  let keys: string[] = []
  try {
    keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix))
  } catch {
    return
  }
  for (const k of keys) {
    if (uid !== u) return
    const key = k.slice(prefix.length)
    try {
      const raw = JSON.parse(localStorage.getItem(k) ?? 'null')
      if (key === 'template' && raw?.v) editTemplate(todayKey(), parseTemplate(raw.v))
      else if (/^\d{4}-\d{2}-\d{2}$/.test(key) && raw?.f) {
        await loadDay(key)
        const patch: Partial<Day> = {}
        for (const [f, v] of Object.entries(raw.f) as [DayField, { v: unknown }][]) if (DAY_FIELDS.includes(f) && v) (patch as Record<string, unknown>)[f] = parseField(f, v.v)
        if (Object.keys(patch).length) editDay(key, patch)
      }
      await localFlush()
      localStorage.removeItem(k)
    } catch (e) {
      console.error('Journal: could not bring in earlier writing', e)
    }
  }
}

// ---- Backup ----

/** Every day of the journal and its format, as one file (the cloud's days, with anything only on this device). */
export async function downloadJournal() {
  if (!uid || !db) return
  await flushJournal()
  const days: Record<string, Day> = {}
  try {
    if (!blocked) for (const d of (await getDocs(collection(db, ...base(), 'journal'))).docs) days[d.id] = parseDay(d.data())
  } catch (e) {
    console.error(e)
  }
  for (const [key, r] of await localDays<Rec>(uid)) if (!days[key] || Object.keys(r.dirty ?? {}).length) days[key] = parseDay(r.day)
  for (const [key, e] of Object.entries(get().days)) if (e.exists || pending.has(key)) days[key] = e.day
  const n = Object.keys(days).length
  const data = { app: 'dizayr-journal', version: 1, exportedAt: new Date().toISOString(), template: get().template, days }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = `dizayr-journal-${todayKey()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  toast.success(`Journal downloaded (${n} ${n === 1 ? 'day' : 'days'}).`)
}

/** Puts a journal file back: the days in it replace those same days (other days aren't touched). */
export async function restoreJournal(file: File) {
  if (!uid) return
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(await file.text())
  } catch {
    return toast.error('That file is not valid JSON.')
  }
  if (raw?.app !== 'dizayr-journal' || !raw.days || typeof raw.days !== 'object') return toast.error('That file is not a Dizayr journal backup.')
  const entries = Object.entries(raw.days as Record<string, unknown>).filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k))
  const at = Date.now()
  set((s) => {
    const days = { ...s.days }
    for (const [key, v] of entries) days[key] = { day: parseDay(v), exists: s.days[key]?.exists ?? false, edited: s.days[key]?.edited ?? {} }
    return { days }
  })
  for (const [key] of entries) {
    pending.set(key, new Map(DAY_FIELDS.map((f) => [f, at])))
    keepDay(key)
  }
  if (raw.template) editTemplate(todayKey(), parseTemplate(raw.template))
  await localFlush()
  saveSoon()
  toast.success(`Journal restored (${entries.length} ${entries.length === 1 ? 'day' : 'days'}).`)
}
