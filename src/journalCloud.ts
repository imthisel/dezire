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
  runTransaction,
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
import { localDays, localFlush, localGet, localNextFormat, localPrevDay, localPut, localScan, queued } from './lib/journalLocal'
import {
  DAY_FIELDS,
  DEFAULT_TEMPLATE,
  carryFrom,
  emptyDay,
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
 * - The format (headings and daily habits) is for today and the days after it. The first time it's changed on a day, the
 *   format from before is kept (journalMeta/f-YYYY-MM-DD: the format of the days before that one), so every past day
 *   keeps the headings and habits it had. A past day saved on its own day also keeps its own copy.
 * - Only the parts of a day that changed are written (merged), each with the time it was typed (`edited`), so two
 *   devices editing different parts never overwrite each other. For the same part, the newest edit wins: every save is a
 *   transaction that reads the cloud's copy first, so an edit made offline yesterday and sent today can't write over a
 *   newer one from another device, and a day this device hasn't seen yet never gets its other parts overwritten.
 * - Nothing is ever lost: when two devices changed the same part, the version that isn't kept (older, or overwritten by
 *   a newer edit made without seeing it) is saved for good in users/{uid}/journalHistory (create-only in the rules: it
 *   can't be changed or deleted from the browser), kept on this device first, and included in the backup download.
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
type TemplateRec = { t: Template; dirty: number; editedAt: number; since?: string }
/** A format from before a change: the one the days before `{day}` had (`dirty`: not in the cloud yet). */
type FormatRec = { t: Template; dirty: number }

type State = {
  uid: string | null
  template: Template
  days: Record<string, Entry>
  /** "YYYY-MM" → day of month ("07") → summary */
  months: Record<string, Record<string, Summary>>
  /** Past days (opened) → the format they had, from the formats kept when it was changed */
  past: Record<string, Template>
  status: JournalStatus
  /** The cloud is turning the journal down for now: it's kept on this device and sent once it's taken again. */
  blocked: boolean
}

const initial = (uid: string | null): State => ({ uid, template: DEFAULT_TEMPLATE, days: {}, months: {}, past: {}, status: 'saved', blocked: false })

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
/** The day the current format started (it was last changed): a change on a later day keeps the one from before first. */
let since = ''
/** Formats from before a change, known here: day changed → the format of the days before it. */
const formats = new Map<string, Template>()
/** Of those, the ones not in the cloud yet: day → when kept. */
const formatsDirty = new Map<string, number>()
/** Of those, the ones on their way to the cloud now. */
const formatsSending = new Set<string>()
/** Past days whose format has been looked up (in the cloud too) this time. */
const formatChecked = new Set<string>()
/** Anything here the cloud doesn't have yet. */
const unsent = () => pending.size > 0 || templateAt > 0 || formatsDirty.size > 0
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
/** Days written in one go (a transaction allows 500 writes: each day is one, plus its month). */
const BATCH_DAYS = 30
/** Roughly how much text goes in one save (a request to the cloud can be at most 10 MiB). */
const BATCH_BYTES = 4_000_000

// ---- Earlier versions, never thrown away ----

/** A version of a part of a day that a newer edit replaced (or that lost to one): kept for good. */
type Archive = { day: string; field: string; value: unknown; edited: number; device: string; reason: 'older' | 'replaced' }
/** This device, so the history says where each version came from. */
const DEVICE = (() => {
  try {
    let d = localStorage.getItem('dz-device')
    if (!d) localStorage.setItem('dz-device', (d = `${navigator.platform || 'web'}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 40)))
    return d
  } catch {
    return 'web'
  }
})()
/** Earlier versions kept here and not in the cloud yet: id → version. */
const archives = new Map<string, Archive>()
const archivesSending = new Set<string>()
/** The cloud turned the history down (rules not published yet): tried again after this time. */
let historyWait = 0
const historyRef = (id: string) => doc(db!, ...base(), 'journalHistory', id)

const norm = (f: DayField, v: unknown) => JSON.stringify(parseField(f, v) ?? null)
const blank = (f: DayField, v: unknown) => norm(f, v) === norm(f, emptyDay()[f])
/** Parts worth keeping an earlier version of (not the time stamp or the format copy). */
const KEEP = new Set<string>(['sleep', 'journal', 'grateful', 'todo', 'weekly', 'monthly', 'habitsDone', 'extra'])

/**
 * Keeps an earlier version for good: on this device at once, and in the cloud with the next save. The id comes from the
 * version itself, so keeping the same one twice (a save tried again) makes no copy.
 */
function archive(day: string, field: string, value: unknown, edited: number, reason: Archive['reason']) {
  if (!uid) return
  if (field !== 'template' && (!KEEP.has(field) || blank(field as DayField, value))) return
  const id = `${String(Math.max(0, Math.round(edited))).padStart(13, '0')}-${day}-${field}-${reason}`
  if (archives.has(id)) return
  const a: Archive = { day, field, value: value ?? null, edited, device: DEVICE, reason }
  archives.set(id, a)
  localPut(`${uid}:h:${id}`, { ...a, sent: 0 })
}

/** Sends the earlier versions kept here to the cloud (on their own, so a refusal never holds up the journal). */
function sendHistory() {
  if (!uid || !db || blocked || Date.now() < historyWait) return
  const ids = [...archives.keys()].filter((id) => !archivesSending.has(id)).slice(0, 20)
  if (!ids.length) return
  const batch = writeBatch(db)
  for (const id of ids) {
    batch.set(historyRef(id), { ...archives.get(id)!, keptAt: serverTimestamp() })
    archivesSending.add(id)
  }
  const me = uid
  batch
    .commit()
    .then(() => {
      if (uid !== me) return
      for (const id of ids) {
        const a = archives.get(id)
        archivesSending.delete(id)
        archives.delete(id)
        if (a) localPut(`${me}:h:${id}`, { ...a, sent: 1 })
      }
      if (archives.size) setTimeout(sendHistory, 50)
    })
    .catch((e) => {
      if (uid !== me) return
      for (const id of ids) archivesSending.delete(id)
      // Still kept on this device: tried again later.
      historyWait = Date.now() + (denied(e) ? 10 * 60_000 : 30_000)
      if (denied(e)) console.warn('Journal history: the cloud turned it down (publish firestore.rules). Kept on this device.')
    })
}

const base = () => ['users', uid!] as const
const dayRef = (key: string) => doc(db!, ...base(), 'journal', key)
const templateRef = () => doc(db!, ...base(), 'journalMeta', 'template')
const monthRef = (ym: string) => doc(db!, ...base(), 'journalMeta', `m-${ym}`)
const formatRef = (day: string) => doc(db!, ...base(), 'journalMeta', `f-${day}`)
const localDay = (key: string) => `${uid}:d:${key}`

const held = (key: string, f: DayField) => !!pending.get(key)?.has(f) || (sent.get(`${key}|${f}`)?.n ?? 0) > 0
const denied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied'

/**
 * The format a day is shown with: today and later follow the current one. A past day keeps its own copy (if it was saved
 * on its own day), or the format it had before the format was changed after it.
 */
export function templateFor(key: string, s: State = get()): Template {
  if (key >= todayKey()) return s.template
  return s.days[key]?.day.template ?? s.past[key] ?? s.template
}

const setPast = (key: string, t: Template) => set((s) => ({ past: { ...s.past, [key]: t } }))

/** The first format kept after `key` (from here): the one `key` had. */
function knownAfter(key: string): [string, Template] | null {
  let best: [string, Template] | null = null
  for (const [d, t] of formats) if (d > key && (!best || d < best[0])) best = [d, t]
  return best
}

/** Finds the format a past day had: from this device at once, then the cloud (one small read). */
async function resolveFormat(key: string) {
  const me = uid
  if (!me || key >= todayKey() || formatChecked.has(key)) return
  formatChecked.add(key)
  const local = await localNextFormat<FormatRec>(me, key)
  if (uid !== me) return
  if (local && !formats.has(local[0])) formats.set(local[0], parseTemplate(local[1].t))
  let best = knownAfter(key)
  if (best) setPast(key, best[1])
  if (!db || blocked) return void formatChecked.delete(key)
  try {
    const q = query(collection(db, ...base(), 'journalMeta'), where(documentId(), '>', `f-${key}`), where(documentId(), '<', 'f-9999'), orderBy(documentId()), limit(1))
    const d = (await getDocs(q)).docs[0]
    if (uid !== me || !d) return
    const day = d.id.slice(2)
    if (!formatsDirty.has(day)) {
      const t = parseTemplate(d.data())
      formats.set(day, t)
      localPut(`${me}:f:${day}`, { t, dirty: 0 } satisfies FormatRec)
    }
    best = knownAfter(key)
    if (best) setPast(key, best[1])
  } catch (e) {
    formatChecked.delete(key)
    if (denied(e)) block()
  }
}

/**
 * The format is about to change today: the one from before is kept for the days before today (once a day: changes later
 * the same day only change today's). Past days on screen keep it at once.
 */
function keepFormatBefore(today: string) {
  if (!uid || !templateKnown || since === today) return
  since = today
  if (formats.has(today)) return
  const t = get().template
  const at = Date.now()
  formats.set(today, t)
  formatsDirty.set(today, at)
  localPut(`${uid}:f:${today}`, { t, dirty: at } satisfies FormatRec)
  set((s) => {
    const past = { ...s.past }
    for (const key of new Set([...Object.keys(s.days), ...dayWatch.keys()])) if (key < today && !past[key]) past[key] = t
    return { past }
  })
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
  localPut(`${uid}:t`, { t: get().template, dirty: templateAt, editedAt, since } satisfies TemplateRec)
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
    since = typeof t.since === 'string' ? t.since : ''
  }
  // Formats from before a change that the cloud never got: sent again.
  for (const [day, r] of await localScan<FormatRec>(u, 'f')) {
    if (uid !== u) return
    if (!r.dirty || formats.has(day)) continue
    formats.set(day, parseTemplate(r.t))
    formatsDirty.set(day, r.dirty)
  }
  // Earlier versions the cloud never got: sent again.
  for (const [id, r] of await localScan<Archive & { sent?: number }>(u, 'h')) {
    if (uid !== u) return
    if (!r.sent && !archives.has(id)) archives.set(id, { day: r.day, field: r.field, value: r.value, edited: r.edited, device: r.device, reason: r.reason })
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
  if (uid === u && unsent()) saveSoon()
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
  since = ''
  formats.clear()
  formatsDirty.clear()
  formatsSending.clear()
  formatChecked.clear()
  archives.clear()
  archivesSending.clear()
  historyWait = 0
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
  const needed = dayWatch.size > 0 || unsent()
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
  for (const key of dayWatch.keys()) {
    attachDay(key)
    void resolveFormat(key)
  }
  for (const ym of monthWatch.keys()) attachMonth(ym)
  for (const y of yearWatch.keys()) attachYear(y)
  if (unsent()) save()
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
      const from = snap.exists() && typeof snap.data().since === 'string' ? (snap.data().since as string) : ''
      // Changed on another device on a new day: a format from before was kept there, so past days on screen look again.
      if (from !== since && from) {
        formatChecked.clear()
        for (const key of dayWatch.keys()) void resolveFormat(key)
      }
      since = from || since
      set({ template: snap.exists() ? parseTemplate(snap.data()) : DEFAULT_TEMPLATE })
      keepTemplate(cloudAt)
    },
    (e) => (denied(e) ? block() : console.error('Journal format', e)),
  )
}

/** Changes the format: today and every day after it follow it; days before today keep theirs. On a past day, only that day changes. */
export function editTemplate(key: string, next: Template) {
  if (!uid) return
  if (key < todayKey()) return editDay(key, { template: next })
  keepFormatBefore(todayKey())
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
    if (k < key && k >= prevKey && (e.exists || pending.has(k))) {
      prevKey = k
      prev = e.day
    }
  if (uid !== me || get().days[key]) return
  set((s) => ({ days: { ...s.days, [key]: { day: carryFrom(prev, prevKey, key), exists: false, edited: {} } } }))
  void checkPrev(key, prevKey)
}

/**
 * In the background: is there a later day in the cloud than the one this new day was made from, or a newer copy of it
 * (goals ticked on another device)? Then it's made from that one instead, as long as nothing has been changed on it yet.
 */
async function checkPrev(key: string, prevKey: string) {
  if (!db || !uid || blocked) return
  const me = uid
  try {
    const q = query(collection(db, ...base(), 'journal'), where(documentId(), '<', key), orderBy(documentId(), 'desc'), limit(1))
    const res = await getDocsFromServer(q)
    const d = res.docs[0]
    const e = get().days[key]
    if (uid !== me || !d || d.id < prevKey || !e || e.exists || pending.has(key)) return
    // The same day, with changes here the cloud doesn't have yet: this device's copy is the one to go by.
    if (d.id === prevKey && Object.keys(dirtyOf(prevKey)).length) return
    set((s) => ({ days: { ...s.days, [key]: { ...e, day: carryFrom(parseDay(d.data()), d.id, key) } } }))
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
  void resolveFormat(key)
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
    for (const [f, at] of p)
      if (!sent.has(`${key}|${f}`) && (edited[f] ?? 0) > at) {
        // Another device edited this part later: theirs is shown, and the one typed here is kept in the history.
        if (cur && norm(f, cur.day[f]) !== norm(f, data[f])) {
          archive(key, f, cur.day[f], at, 'older')
          lostHere(f)
        }
        p.delete(f)
      }
    if (!p.size) pending.delete(key)
  }
  const day = { ...remote }
  if (cur) for (const f of DAY_FIELDS) if (held(key, f)) (day as Record<string, unknown>)[f] = cur.day[f]
  if (!('template' in data) && !(cur && held(key, 'template'))) delete day.template
  set((s) => ({ days: { ...s.days, [key]: { day, exists: confirmed || !!cur?.exists, edited } } }))
  keepDay(key)
}

let lostWarned = 0
/** An edit typed here lost to a newer one from another device: said once in a while (it's kept in the history). */
function lostHere(f: string) {
  if (Date.now() - lostWarned < 60_000) return
  lostWarned = Date.now()
  toast.notice(
    `A newer edit from another device replaced the ${f === 'template' ? 'journal format' : `“${f}” part`} you changed here. Your version isn’t lost: it’s kept in the journal’s history (in the backup download).`,
  )
  void localFlush()
}

const parseEdited = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === 'number')) as Record<string, number>) : {}

/** Changes part of a day (kept on this device now, sent to the cloud a moment later). */
export function editDay(key: string, patch: Partial<Day>) {
  const cur = get().days[key]
  if (!cur || !uid) return
  set((s) => {
    const days = { ...s.days, [key]: { ...cur, day: { ...cur.day, ...patch } } }
    // Later days not written on yet were made from this one: they're made again when opened (a goal ticked here is done there).
    for (const [k, e] of Object.entries(days)) if (k > key && !e.exists && !pending.has(k) && !dayWatch.has(k)) delete days[k]
    return { days }
  })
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
  const busy = unsent() || inflight > 0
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
  sendHistory()
  if (!unsent()) return settle()

  // What goes in this save: the days waiting (up to a size the cloud takes in one go), the format, formats from before.
  const jobs: { key: string; e: Entry; fields: [DayField, number][] }[] = []
  let bytes = 0
  for (const [key, fields] of pending) {
    const e = s.days[key]
    if (!e) {
      pending.delete(key)
      continue
    }
    const size = JSON.stringify(e.day).length * 2
    if (jobs.length && (jobs.length >= BATCH_DAYS || bytes + size > BATCH_BYTES)) break
    bytes += size
    jobs.push({ key, e, fields: [...fields] })
  }
  const tAt = templateAt
  const tpl = s.template
  const tplKnown = templateKnown
  const kept = [...formatsDirty].filter(([day]) => !formatsSending.has(day) && formats.has(day)).slice(0, 20)
  if (!jobs.length && !tAt && !kept.length) return settle()

  // Sent: from "not sent" to "not confirmed".
  for (const { key, fields } of jobs) {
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
  for (const [day] of kept) formatsSending.add(day)
  const more = pending.size > 0 || [...formatsDirty.keys()].some((d) => !formatsSending.has(d) && formats.has(d))
  set({ status: navigator.onLine ? 'saving' : 'offline' })

  const me = uid
  const unsend = () => {
    for (const { key, fields } of jobs)
      for (const [f] of fields) {
        const k = `${key}|${f}`
        const x = sent.get(k)
        if (!x) continue
        if (x.n > 1) sent.set(k, { ...x, n: x.n - 1 })
        else sent.delete(k)
      }
    if (tAt) templateSent--
    for (const [day] of kept) formatsSending.delete(day)
  }

  type Done = { key: string; merged: Record<string, unknown> }
  inflight++
  runTransaction(db, async (tx) => {
    // Reads first (the cloud's copy of each day, and of the format), then the writes, all in one go.
    const snaps = await Promise.all(jobs.map((j) => tx.get(dayRef(j.key))))
    const tSnap = tAt ? await tx.get(templateRef()) : null
    const done: Done[] = []
    const lost: string[] = []
    const months: Record<string, Record<string, Summary>> = {}

    jobs.forEach(({ key, e, fields }, i) => {
      const cloud = snaps[i].exists() ? snaps[i].data() : null
      const cloudEdited = parseEdited(cloud?.edited)
      const data: Record<string, unknown> = {}
      const edited: Record<string, number> = {}
      if (!cloud) {
        // A day's first save writes all of it, so it doesn't depend on the day it was made from.
        // (Monthly goals only once there are some: rules from before them turn the whole day down.)
        const edits = new Set(fields.map(([f]) => f))
        for (const f of DAY_FIELDS) if (e.day[f] !== undefined && (f !== 'monthly' || e.day.monthly.length || edits.has(f))) data[f] = e.day[f]
        for (const [f, at] of fields) edited[f] = at
      } else {
        // The day is in the cloud already: only the parts changed here, and only where this edit is the newest.
        for (const [f, at] of fields) {
          const theirs = cloudEdited[f] ?? 0
          const differs = f in cloud && norm(f, cloud[f]) !== norm(f, e.day[f])
          if (theirs > at) {
            // Another device edited this part later: theirs stays, the one typed here goes in the history.
            if (differs) {
              archive(key, f, e.day[f], at, 'older')
              lost.push(f)
            }
            continue
          }
          // This edit is newer, but another device changed this part since this one last saw it: theirs is kept too.
          if (differs && theirs > (e.edited[f] ?? 0)) archive(key, f, cloud[f], theirs, 'replaced')
          if (e.day[f] !== undefined) data[f] = e.day[f]
          edited[f] = at
        }
      }
      if (key === today && tplKnown) data.template = tpl
      tx.set(dayRef(key), { ...data, edited, updatedAt: serverTimestamp() }, { merge: true })
      const merged: Record<string, unknown> = { ...(cloud ?? {}), ...data, edited: { ...cloudEdited, ...edited } }
      delete merged.updatedAt
      done.push({ key, merged })
      const touched = new Set([...Object.keys(merged.edited as object), ...(pending.get(key)?.keys() ?? [])])
      ;(months[key.slice(0, 7)] ??= {})[key.slice(8)] = summaryOf(parseDay(merged), templateFor(key, s), touched)
    })
    for (const [ym, days] of Object.entries(months)) tx.set(monthRef(ym), { days, updatedAt: serverTimestamp() }, { merge: true })

    // The format: the newest change wins too (the other is kept in the history).
    let cloudTemplate: DocumentData | null = null
    if (tAt) {
      const cloudAt = tSnap?.exists() ? Number(tSnap.data().editedAt) || 0 : 0
      if (cloudAt > tAt) {
        cloudTemplate = tSnap!.data()!
        archive('format', 'template', tpl, tAt, 'older')
        lost.push('template')
      } else tx.set(templateRef(), { titles: tpl.titles, habits: tpl.habits, editedAt: tAt, since, updatedAt: serverTimestamp() })
    }
    // Formats from before a change.
    for (const [day] of kept) {
      const t = formats.get(day)!
      tx.set(formatRef(day), { titles: t.titles, habits: t.habits, updatedAt: serverTimestamp() })
    }
    // Earlier versions are on this device before anything in the cloud is replaced.
    await localFlush()
    return { done, lost, cloudTemplate }
  })
    .then(({ done, lost, cloudTemplate }) => {
      inflight--
      failures = 0
      if (uid !== me) return
      unsend()
      // This device now matches the cloud (parts edited here since stay, as they're still waiting).
      for (const { key, merged } of done) {
        take(key, merged, true)
        const e = get().days[key]
        if (e) summarize(key, summaryOf(e.day, templateFor(key), touchedOf(key, e)))
      }
      if (cloudTemplate && !templateAt && !templateSent) {
        set({ template: parseTemplate(cloudTemplate) })
        keepTemplate(Number(cloudTemplate.editedAt) || 0)
      } else if (tAt) keepTemplate(tAt)
      for (const [day, at] of kept) {
        const t = formats.get(day)
        if (formatsDirty.get(day) !== at || !t) continue
        formatsDirty.delete(day)
        localPut(`${me}:f:${day}`, { t, dirty: 0 } satisfies FormatRec)
      }
      if (lost.length) lostHere(lost[0])
      sendHistory()
      settle()
    })
    .catch((e) => {
      inflight--
      console.error('Journal save failed', e)
      if (uid !== me) return
      unsend()
      // Nothing is lost: the parts go back to "not sent" (still marked on this device), and are sent again later.
      for (const { key, fields } of jobs) {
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
  if (blocked || (!unsent() && inflight === 0)) return localFlush()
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
    if (unsent()) save()
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
    else probeNow()
  })
  window.addEventListener('online', () => {
    failures = 0
    if (blocked) probe()
    else if (unsent()) save()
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
  // The formats past days had (kept when it was changed), from the cloud and this device.
  const kept: Record<string, Template> = {}
  try {
    if (!blocked)
      for (const d of (await getDocs(query(collection(db, ...base(), 'journalMeta'), where(documentId(), '>', 'f-'), where(documentId(), '<', 'f-9999')))).docs)
        kept[d.id.slice(2)] = parseTemplate(d.data())
  } catch (e) {
    console.error(e)
  }
  for (const [day, r] of await localScan<FormatRec>(uid, 'f')) kept[day] ??= parseTemplate(r.t)
  for (const [day, t] of formats) kept[day] = t
  // Every earlier version kept (replaced by a newer edit, on any device), from the cloud and this device.
  const history: Record<string, Archive> = {}
  try {
    if (!blocked) for (const d of (await getDocs(collection(db, ...base(), 'journalHistory'))).docs) history[d.id] = d.data() as Archive
  } catch (e) {
    console.error(e)
  }
  for (const [id, r] of await localScan<Archive & { sent?: number }>(uid, 'h')) history[id] ??= { day: r.day, field: r.field, value: r.value, edited: r.edited, device: r.device, reason: r.reason }
  const n = Object.keys(days).length
  const data = { app: 'dizayr-journal', version: 1, exportedAt: new Date().toISOString(), template: get().template, since, formats: kept, days, history }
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
  // The formats past days had: those not known here are put back (the ones here stay).
  if (raw.formats && typeof raw.formats === 'object')
    for (const [day, v] of Object.entries(raw.formats as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > todayKey() || formats.has(day)) continue
      const t = parseTemplate(v)
      formats.set(day, t)
      formatsDirty.set(day, at)
      localPut(`${uid}:f:${day}`, { t, dirty: at } satisfies FormatRec)
    }
  formatChecked.clear()
  set({ past: {} })
  for (const key of dayWatch.keys()) void resolveFormat(key)
  if (raw.template) editTemplate(todayKey(), parseTemplate(raw.template))
  await localFlush()
  saveSoon()
  toast.success(`Journal restored (${entries.length} ${entries.length === 1 ? 'day' : 'days'}).`)
}
