import { create } from './lib/createStore'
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
  type DocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { db, withTimeout } from './lib/firebase'
import { merge3 } from './lib/merge'
import { mergeHtml } from './lib/mergeText'
import { onBeforeSignOut, onServerBack, useCloud } from './cloud'
import { setBeforeUpdate } from './appUpdate'
import { addDays, todayKey } from './lib/expenses'
import { toast } from './toast'
import { localDays, localFlush, localGet, localNextFormat, localPrevDay, localPut, localScan, queued } from './lib/journalLocal'
import {
  DAY_FIELDS,
  DEFAULT_TEMPLATE,
  addMissing,
  carriedOf,
  carryFrom,
  emptyDay,
  followDay,
  hasWriting,
  listFilled,
  parseDay,
  parseField,
  parseSummaries,
  parseTemplate,
  summaryOf,
  type Carried,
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
 * - Only the parts of a day that changed are written (merged), so two devices editing different parts never touch each
 *   other's. When both changed the same part (one of them offline, say), the two are put together: every save is a
 *   transaction that reads the cloud's copy first and merges this device's changes into it, against the version they were
 *   built on (`bases`). Writing keeps the lines of both (lib/mergeText.ts), lists keep the tasks of both (lib/merge.ts).
 *   Only where both set the very same thing (the same bedtime) does the newest edit win. So whichever device is online
 *   first saves first, and the other's changes are added when it gets there.
 * - `edited` (per part) only ever goes up, so a copy that arrives late is never taken for a newer one.
 * - Nothing is ever lost: when two devices changed the same part, both versions from before they were put together are
 *   saved for good in users/{uid}/journalHistory (create-only in the rules: it can't be changed or deleted from the
 *   browser), kept on this device first, and included in the backup download.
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
type Rec = Entry & {
  dirty: Partial<Record<DayField, number>>
  /** For each of those, the version it was edited from (what the cloud had, as far as this device knew) */
  base?: Partial<Record<DayField, unknown>>
  /** Saves tried and not confirmed: the time and value each was sent with (see `tried`) */
  tried?: Partial<Record<DayField, Try[]>>
  /** Parts that replace the cloud's instead of being merged into it (a restored backup) */
  force?: DayField[]
  /** What was carried over to it from the day before (see `followPrev`) */
  made?: Partial<Carried>
}
type Try = { at: number; v: unknown }
/** `base`: the format the change not sent yet was made from. */
type TemplateRec = { t: Template; dirty: number; editedAt: number; since?: string; base?: Template | null }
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
/** The version each part being edited here started from ("day|field" → value): what a save merges against. */
const bases = new Map<string, unknown>()
/**
 * Saves sent whose answer never came ("day|field"): the cloud may have taken one anyway. Finding its time there, the next
 * save knows that version is this device's own, so it's never added a second time.
 */
const tried = new Map<string, Try[]>()
/** Parts that replace the cloud's version (a restored backup). */
const forced = new Set<string>()
/** What each day here was started from: the parts carried over from the day before it (see `followPrev`). */
const made = new Map<string, Partial<Carried>>()
let templateAt = 0
/** When the format known here was changed (the cloud's time for it), and the one a change not sent yet was made from. */
let templateSeen = 0
let templateBase: Template | null = null
let templateTried: { at: number; t: Template } | null = null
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
/** A save was asked for while another was on its way: it goes right after. */
let again = false
/** Goes up each time the journal stops, so a save from before that never touches what came after. */
let epoch = 0
let warned = false
const waiting = new Set<() => void>()

/**
 * A save the cloud turned down (the rules don't allow it, e.g. firestore.rules not published since a new part of the day
 * was added) is not the same as the cloud being out of reach: this device still reads the cloud and takes in every other
 * device's changes. Only what was turned down waits here, and everything else keeps syncing:
 * - `solo`: after a save of several things was turned down, they go one per save, to find which one the cloud won't take.
 * - `parked`: what was turned down on its own (a day's key, TEMPLATE for the format, `f:` + day for a format from before).
 *   Kept on this device and tried again now and then (waiting longer each time), and when back on screen or online.
 */
const parked = new Set<string>()
const TEMPLATE = 'template'
let solo = false
/**
 * A day with monthly goals was turned down (rules from before monthly goals: they turn the whole day down). Days are then
 * sent without them, so everything else on them still syncs; the monthly goals wait here (still marked as not sent) and
 * are tried again with the others that were turned down.
 */
let monthlyRefused = false
let parkedAt = 0
let parkWait = 20_000
let parkTimer: ReturnType<typeof setTimeout> | undefined

const SAVE_DELAY = 700
/** Days written in one go (a transaction allows 500 writes: each day is one, plus its month). */
const BATCH_DAYS = 30
/** Roughly how much text goes in one save (a request to the cloud can be at most 10 MiB). */
const BATCH_BYTES = 4_000_000
/** A save with no answer after this long is tried again (a connection that went dead without saying so). */
const SAVE_WAIT = 20_000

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
const KEEP = new Set<string>(['sleep', 'journal', 'grateful', 'todo', 'weekly', 'monthly', 'habitsDone', 'extra', 'custom'])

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

/** Marks a part as edited from the version it has now, unless it already was edited (then from the version before that). */
function markBase(key: string, f: DayField) {
  const k = `${key}|${f}`
  const e = get().days[key]
  if (e && !bases.has(k) && !held(key, f)) bases.set(k, e.day[f])
}

const WRITING = new Set<DayField>(['journal', 'grateful', 'extra'])
const TOO_LONG = 890_000

/** Two versions of one part, put together. `mineNewer`: whose wins where both set the same thing. */
function mergeField(f: DayField, base: unknown, mine: unknown, theirs: unknown, mineNewer: boolean): unknown {
  if (f === 'typedAt') return Math.max(Number(mine) || 0, Number(theirs) || 0)
  if (WRITING.has(f)) {
    const out = mergeHtml(base as string | undefined, String(mine ?? ''), String(theirs ?? ''), !mineNewer)
    // Too big for one day put together: the newest (the other is in the history).
    return out.length > TOO_LONG ? (mineNewer ? mine : theirs) : out
  }
  // Your own sections: each one put together on its own, writing as writing, a checklist as a list.
  if (f === 'custom') {
    const b = (base ?? {}) as Record<string, unknown>
    const m = (mine ?? {}) as Record<string, unknown>
    const t = (theirs ?? {}) as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const id of new Set([...Object.keys(m), ...Object.keys(t)])) {
      const [x, y, z] = [b[id], m[id], t[id]]
      if (typeof y === 'string' || typeof z === 'string') {
        const html = mergeHtml(typeof x === 'string' ? x : undefined, typeof y === 'string' ? y : '', typeof z === 'string' ? z : '', !mineNewer)
        out[id] = html.length > TOO_LONG ? (mineNewer ? y : z) : html
      } else out[id] = mineNewer ? merge3(x, y, z) : merge3(x, z, y)
    }
    return parseField('custom', out)
  }
  const from = base === undefined && f === 'sleep' ? emptyDay().sleep : base
  return parseField(f, mineNewer ? merge3(from, mine, theirs) : merge3(from, theirs, mine))
}

/**
 * What a part edited here becomes with the cloud's version of it (`theirs`, saved at `theirsAt`). `knownAt`: the time of
 * the cloud's version this device last had, `at`: when it was edited here. `both`: both sides had changed it.
 */
function combine(key: string, f: DayField, mine: unknown, theirs: unknown, theirsAt: number, knownAt: number, at: number): { value: unknown; both: boolean } {
  const k = `${key}|${f}`
  if (norm(f, mine) === norm(f, theirs)) return { value: theirs, both: false }
  const own = tried.get(k)?.find((t) => t.at === theirsAt)
  let base = own ? own.v : bases.get(k)
  let known = !!own || bases.has(k)
  // Edited before bases were kept: if the cloud's hasn't changed since, it's what this was edited from.
  if (!known && theirsAt <= knownAt) {
    base = theirs
    known = true
  }
  if (known && norm(f, base) === norm(f, theirs)) return { value: mine, both: false }
  if (forced.has(k)) {
    archive(key, f, theirs, theirsAt, 'replaced')
    return { value: mine, both: false }
  }
  if (known && norm(f, base) === norm(f, mine)) return { value: theirs, both: false }
  archive(key, f, mine, at, 'older')
  archive(key, f, theirs, theirsAt, 'replaced')
  return { value: mergeField(f, known ? base : undefined, mine, theirs, at >= theirsAt), both: KEEP.has(f) }
}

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
  const base: Rec['base'] = {}
  const tries: Rec['tried'] = {}
  const force: DayField[] = []
  for (const f of Object.keys(dirty) as DayField[]) {
    const k = `${key}|${f}`
    if (bases.has(k)) base[f] = bases.get(k)
    if (tried.has(k)) tries[f] = tried.get(k)
    if (forced.has(k)) force.push(f)
  }
  localPut(localDay(key), { day: e.day, exists: e.exists, edited: e.edited, dirty, base, tried: tries, force, made: made.get(key) } satisfies Rec)
}

/** A day from this device, put in with everything on it that the cloud doesn't have yet (together: neither is ever without the other). */
function putBack(key: string, r: Rec) {
  const dirty = (Object.entries(r.dirty ?? {}) as [DayField, number][]).filter(([f]) => DAY_FIELDS.includes(f))
  if (dirty.length) {
    const p = pending.get(key) ?? new Map<DayField, number>()
    for (const [f, at] of dirty) {
      const k = `${key}|${f}`
      p.set(f, at)
      if (r.base && f in r.base) bases.set(k, r.base[f])
      if (r.tried?.[f]) tried.set(k, r.tried[f]!)
      if (r.force?.includes(f)) forced.add(k)
    }
    pending.set(key, p)
  }
  if (r.made) made.set(key, r.made)
  set((s) => ({ days: { ...s.days, [key]: toEntry(r) } }))
}

function keepTemplate(editedAt = templateSeen) {
  if (!uid) return
  templateSeen = editedAt
  localPut(`${uid}:t`, { t: get().template, dirty: templateAt, editedAt, since, base: templateBase } satisfies TemplateRec)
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
    templateSeen = Number(t.editedAt) || 0
    templateBase = t.base ? parseTemplate(t.base) : null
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
  void loadDay(todayKey()).then(() => followPrev(todayKey()))
  const ym = todayKey().slice(0, 7)
  void localGet<Record<string, Summary>>(`${u}:m:${ym}`).then((x) => {
    if (x && uid === u && !get().months[ym]) set((s) => ({ months: { ...s.months, [ym]: parseSummaries(x) } }))
  })

  // Anything edited here that the cloud never got: marked to be sent again.
  for (const [key, r] of await localDays<Rec>(u)) {
    if (uid !== u) return
    if (Object.keys(r.dirty ?? {}).length && !get().days[key]) putBack(key, r)
  }
  await migrateDrafts(u)
  if (uid === u && unsent()) saveSoon()
  void fetchRecent(u)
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
  bases.clear()
  tried.clear()
  forced.clear()
  made.clear()
  following.clear()
  followedAt.clear()
  again = false
  inflight = 0
  epoch++
  templateSeen = 0
  templateBase = null
  templateTried = null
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
  parked.clear()
  solo = false
  monthlyRefused = false
  parkedAt = 0
  parkWait = 20_000
  clearTimeout(parkTimer)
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
  set({ blocked: parked.size > 0 })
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
  templateWatch = onSnapshot(templateRef(), takeTemplate, (e) => (denied(e) ? block() : console.error('Journal format', e)))
}

/** The cloud's format (from the live connection, or asked for directly). */
function takeTemplate(snap: DocumentSnapshot) {
  const cloudAt = snap.exists() ? Number(snap.data().editedAt) || 0 : 0
  // A change here not sent yet: the next save puts the two together.
  if (templateAt || templateSent) return
  // An older copy than the one here (Firebase's own copy on this device can be behind).
  if (cloudAt < templateSeen) return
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
}

/**
 * Asks the server directly for everything on screen (the days, the format, the calendar), in case the live connection
 * went quiet without saying so: phones pause an app that's in the background, and coming back it can take a while for
 * the connection to notice. Used when the app is back on screen after a while, and when the connection comes back.
 */
function refreshWatched() {
  if (!uid || !db || blocked || !navigator.onLine) return
  const me = uid
  const ignore = (e: unknown) => (denied(e) && uid === me ? block() : undefined)
  for (const key of [...dayWatch.keys()])
    getDocFromServer(dayRef(key))
      .then((snap) => {
        if (uid !== me || !snap.exists()) return
        const data = snap.data()
        return loadDay(key).then(() => uid === me && take(key, data))
      })
      .catch(ignore)
  getDocFromServer(templateRef())
    .then((snap) => uid === me && takeTemplate(snap))
    .catch(ignore)
  for (const ym of [...monthWatch.keys()])
    getDocFromServer(monthRef(ym))
      .then((snap) => uid === me && snap.exists() && takeMonth(ym, parseSummaries(snap.data().days)))
      .catch(ignore)
  for (const y of [...yearWatch.keys()])
    getDocsFromServer(query(collection(db, ...base(), 'journalMeta'), where(documentId(), '>=', `m-${y}-01`), where(documentId(), '<=', `m-${y}-12`)))
      .then((res) => {
        if (uid === me) for (const d of res.docs) takeMonth(d.id.slice(2), parseSummaries(d.data().days))
      })
      .catch(ignore)
}

/** Changes the format: today and every day after it follow it; days before today keep theirs. On a past day, only that day changes. */
export function editTemplate(key: string, next: Template) {
  if (!uid) return
  if (key < todayKey()) return editDay(key, { template: next })
  keepFormatBefore(todayKey())
  if (!templateAt && !templateSent) templateBase = templateKnown ? get().template : null
  set({ template: next })
  templateKnown = true
  templateAt = Date.now()
  keepTemplate()
  // Today keeps a copy of the format it had, for when it's in the past.
  const today = todayKey()
  if (get().days[today]?.exists) {
    markBase(today, 'template')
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
  if (rec) return putBack(key, rec)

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
  startFrom(key, carryFrom(prev, prevKey, key, templateFor(key).sections))
}

/** A new day, made from the one before it. */
function startFrom(key: string, day: Day) {
  made.set(key, carriedOf(day))
  set((s) => ({ days: { ...s.days, [key]: { day, exists: false, edited: {} } } }))
}

/** The last day written before `key`, as this device has it. `mine`: with changes the cloud doesn't have yet. */
async function lastHere(me: string, key: string): Promise<{ key: string; day: Day; mine: boolean } | null> {
  const found = await localPrevDay<Rec>(me, key)
  let best = found ? { key: found[0], day: parseDay(found[1].day), mine: Object.keys(found[1].dirty ?? {}).length > 0 } : null
  for (const [k, e] of Object.entries(get().days))
    if (k < key && (!best || k >= best.key) && (e.exists || pending.has(k))) best = { key: k, day: e.day, mine: Object.keys(dirtyOf(k)).length > 0 }
  return best
}

const following = new Map<string, Promise<void>>()
/** When each day was last brought up to date with the cloud's copy of the day before it. */
const followedAt = new Map<string, number>()

/**
 * Makes sure a day has everything the day before it carries over, whichever copy it was started from: the newest may
 * arrive after the first thing is typed, and the day before can be written on after this one was started (or on another
 * device). A day nothing is written on is simply made again. Today, once written on, gets what's missing put in, and
 * what was edited, ticked or deleted on it stays that way (see followDay). Written days in the past are left as they are.
 */
function followPrev(key: string): Promise<void> {
  const running = following.get(key)
  if (running) return running
  const run = follow(key)
    .catch((e) => console.error('Journal: could not check the day before', e))
    .finally(() => following.get(key) === run && following.delete(key))
  following.set(key, run)
  return run
}

const unwritten = (key: string) => !get().days[key]?.exists && !Object.keys(dirtyOf(key)).length

async function follow(key: string) {
  const me = uid
  if (!me || !get().days[key] || (key !== todayKey() && !unwritten(key))) return
  let cloud: { key: string; day: Day } | null = null
  if (db && !blocked && navigator.onLine)
    try {
      const q = query(collection(db, ...base(), 'journal'), where(documentId(), '<', key), orderBy(documentId(), 'desc'), limit(1))
      const [own, before] = await withTimeout(Promise.all([getDocFromServer(dayRef(key)), getDocsFromServer(q)]), 15_000)
      if (uid !== me) return
      // The day itself first: another device may have started it already.
      if (own.exists()) take(key, own.data())
      const d = before.docs[0]
      if (d) cloud = { key: d.id, day: parseDay(d.data()) }
      followedAt.set(key, Date.now())
    } catch (e) {
      if (uid !== me) return
      if (denied(e)) block()
    }
  // The newest of the two. The same day on both: the cloud's, unless there are changes here it doesn't have yet.
  const here = await lastHere(me, key)
  const e = get().days[key]
  if (uid !== me || !e) return
  const prev = here && (!cloud || here.key > cloud.key || (here.key === cloud.key && here.mine)) ? here : cloud
  if (!prev) return
  const fresh = carryFrom(prev.day, prev.key, key, templateFor(key).sections)
  if (unwritten(key)) return startFrom(key, fresh)
  if (key !== todayKey()) return
  const touched = touchedOf(key, e)
  const patch = followDay(e.day, made.get(key) ?? {}, (f) => touched.has(f), prev.day, fresh, mergeHtml)
  made.set(key, carriedOf(fresh))
  if (Object.keys(patch).length) editDay(key, patch)
  else keepDay(key)
}

/** The parts of a day that can be copied over by hand. */
export type CopyPart = 'todo' | 'weekly' | 'monthly' | 'extra'
const COPY_DAYS = 31

/**
 * Copies what's missing on a day from the latest day before it that has each part (up to a month back). It only adds:
 * nothing on the day is replaced or removed. Gives back how it was, for Undo, or null when nothing was missing.
 */
export async function copyFromBefore(key: string, parts: readonly CopyPart[]): Promise<{ from: string; undo: () => void } | null> {
  const me = uid
  if (!me) return null
  const start = addDays(key, -COPY_DAYS)
  const days = new Map<string, Day>()
  const mine = new Set<string>()
  for (const [k, r] of await localDays<Rec>(me)) {
    if (k < start || k >= key) continue
    days.set(k, parseDay(r.day))
    if (Object.keys(r.dirty ?? {}).length) mine.add(k)
  }
  // The cloud's copies are the newest, except of days with changes here it doesn't have yet.
  if (db && uid === me && !blocked && navigator.onLine)
    try {
      const q = query(collection(db, 'users', me, 'journal'), where(documentId(), '>=', start), where(documentId(), '<', key), orderBy(documentId()))
      for (const d of (await withTimeout(getDocsFromServer(q), 10_000)).docs) if (!mine.has(d.id)) days.set(d.id, parseDay(d.data()))
    } catch {
      // What's kept on this device will do.
    }
  const e = get().days[key]
  if (uid !== me || !e) return null
  const order = [...days.keys()].sort().reverse()
  const patch: Partial<Day> = {}
  let from = ''
  for (const f of parts) {
    const last = order.find((k) => (f === 'extra' ? hasWriting(days.get(k)!.extra) : listFilled(days.get(k)![f])))
    if (!last) continue
    const old = carryFrom(days.get(last)!, last, key)
    if (f === 'extra') {
      const next = hasWriting(e.day.extra) ? mergeHtml(undefined, e.day.extra, old.extra, true) : old.extra
      if (next === e.day.extra) continue
      patch.extra = next
    } else {
      // What was done in the day, week or month before isn't missing: it only shows once more by itself.
      const next = addMissing(e.day[f], old[f].filter((c) => !c.did))
      if (next === e.day[f]) continue
      patch[f] = next
    }
    if (last > from) from = last
  }
  if (!from) return null
  const before = Object.fromEntries(Object.keys(patch).map((f) => [f, e.day[f as CopyPart]])) as Partial<Day>
  editDay(key, patch)
  return { from, undo: () => editDay(key, before) }
}

function attachDay(key: string) {
  const w = dayWatch.get(key)
  if (!w || !uid || !db || blocked) return
  w.off?.()
  w.off = onSnapshot(
    dayRef(key),
    (snap) => {
      if (!uid || !snap.exists()) return
      const me = uid
      const data = snap.data()
      // This device's copy first: it says what's been edited here and how new what's here is.
      void loadDay(key).then(() => uid === me && take(key, data))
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
  void loadDay(key).then(() => followPrev(key))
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

/**
 * The cloud's copy of a day, taken in. What's edited here and not in the cloud yet is put together with it, part by part,
 * and any part older than the one here (a copy that arrived late) is left alone.
 */
function take(key: string, data: DocumentData, own = false) {
  const remote = parseDay(data)
  const theirs = parseEdited(data.edited)
  const cur = get().days[key]
  const p = pending.get(key)
  const day = { ...remote } as Record<string, unknown>
  const edited = { ...theirs }
  let both = false
  if (cur)
    for (const f of DAY_FIELDS) {
      const k = `${key}|${f}`
      const known = cur.edited[f] ?? 0
      const at = theirs[f] ?? 0
      const waiting = p?.get(f)
      // On its way to the cloud now (that save puts them together), or older than what's here.
      if ((sent.get(k)?.n ?? 0) > 0 || at < known || (waiting !== undefined && !(f in data))) {
        if (cur.day[f] === undefined) delete day[f]
        else day[f] = cur.day[f]
        if (known) edited[f] = known
        else delete edited[f]
        continue
      }
      // Edited on another device: what this one started the part from says nothing about what was deleted there.
      if (!own && at > known) delete made.get(key)?.[f as keyof Carried]
      if (waiting === undefined) continue
      const r = combine(key, f, cur.day[f], remote[f], at, known, waiting)
      both ||= r.both
      day[f] = r.value
      if (norm(f, r.value) === norm(f, remote[f])) {
        p!.delete(f)
        forget(k)
      } else bases.set(k, remote[f])
    }
  if (p && !p.size) pending.delete(key)
  set((s) => ({ days: { ...s.days, [key]: { day: day as Day, exists: true, edited } } }))
  keepDay(key)
  if (both) combined()
}

/** A part that's in the cloud now: nothing about its edit needs remembering. */
function forget(k: string) {
  bases.delete(k)
  tried.delete(k)
  forced.delete(k)
}

let combinedAt = 0
/** Both this device and another had changed the same part: said once in a while. */
function combined() {
  if (Date.now() - combinedAt < 60_000) return
  combinedAt = Date.now()
  toast.notice('Your journal was also changed on another device. Both sets of changes were kept and put together.')
  void localFlush()
}

/** Today and the days on screen: brought up to date with the day before them, which may have changed elsewhere meanwhile. */
function refreshNew() {
  if (!uid || blocked || !navigator.onLine) return
  // Coming back to the app over and over: at most once a minute.
  for (const key of new Set([todayKey(), ...dayWatch.keys()])) if (get().days[key] && Date.now() - (followedAt.get(key) ?? 0) > 60_000) void followPrev(key)
}

const RECENT_DAYS = 31
/** The last month's days, kept on this device now and then, so they open with no internet even if they were written elsewhere. */
async function fetchRecent(u: string) {
  const mark = `dz-recent:${u}`
  try {
    if (!db || blocked || !navigator.onLine || Date.now() - Number(localStorage.getItem(mark) ?? 0) < 12 * 3_600_000) return
    const d = new Date()
    d.setDate(d.getDate() - RECENT_DAYS)
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const res = await getDocsFromServer(query(collection(db, 'users', u, 'journal'), where(documentId(), '>=', from), orderBy(documentId())))
    for (const x of res.docs) {
      if (uid !== u) return
      const data = x.data()
      const rec = queued<Rec>(`${u}:d:${x.id}`) ?? (await localGet<Rec>(`${u}:d:${x.id}`))
      if (uid !== u) return
      if (get().days[x.id]) {
        take(x.id, data)
        continue
      }
      const edited = parseEdited(data.edited)
      if (rec && (Object.keys(rec.dirty ?? {}).length || Object.entries(rec.edited ?? {}).some(([f, at]) => (edited[f] ?? 0) < at))) continue
      localPut(`${u}:d:${x.id}`, { day: parseDay(data), exists: true, edited, dirty: {} } satisfies Rec)
    }
    localStorage.setItem(mark, String(Date.now()))
  } catch {
    // Tried again the next time the connection is back or the app opens.
  }
}

const parseEdited = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === 'number')) as Record<string, number>) : {}

/** Changes part of a day (kept on this device now, sent to the cloud a moment later). */
export function editDay(key: string, patch: Partial<Day>) {
  const cur = get().days[key]
  if (!cur || !uid) return
  for (const f of Object.keys(patch) as DayField[]) markBase(key, f)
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
  else if ((parked.size || monthlyRefused) && !inflight) {
    // Only what the cloud turned down is left: it's kept here, and nothing else is waiting on it.
    set({ status: 'local' })
    for (const w of waiting) w()
    waiting.clear()
  }
}

/**
 * The cloud turned a save down (see `parked`). Several things at once: they're sent one by one to find which. One thing:
 * it waits here and is tried again later, while everything else keeps going. The live connection stays as it is, so
 * this device still gets every change made on the others.
 */
function refuse(days: string[], template: boolean, kept: string[], withMonthly: boolean) {
  if (days.length + (template ? 1 : 0) + kept.length > 1) solo = true
  else if (withMonthly && !monthlyRefused) {
    // Most likely the rules from before monthly goals: the rest of each day goes without them.
    monthlyRefused = true
    parkedAt = Date.now()
    console.warn('Journal: the cloud turned down monthly goals (publish the latest firestore.rules). The rest of the journal keeps syncing; they wait on this device.')
    set({ blocked: true })
    clearTimeout(parkTimer)
    parkTimer = setTimeout(unpark, parkWait)
    parkWait = Math.min(parkWait * 2, 10 * 60_000)
  } else {
    for (const key of days) parked.add(key)
    if (template) parked.add(TEMPLATE)
    for (const day of kept) parked.add(`f:${day}`)
    parkedAt = Date.now()
    console.warn('Journal: the cloud turned a save down (are the latest firestore.rules published?). Kept on this device, tried again later.', days, template, kept)
    set({ blocked: true })
    clearTimeout(parkTimer)
    parkTimer = setTimeout(unpark, parkWait)
    parkWait = Math.min(parkWait * 2, 10 * 60_000)
  }
  saveTimer = setTimeout(save, 50)
}

/** Tries again what the cloud turned down. */
function unpark() {
  clearTimeout(parkTimer)
  if ((!parked.size && !monthlyRefused) || !uid) return
  parked.clear()
  monthlyRefused = false
  save()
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
  // One at a time, so an older edit can never land after a newer one.
  if (inflight) {
    again = true
    return
  }

  // What goes in this save: the days waiting (up to a size the cloud takes in one go), the format, formats from before.
  const jobs: { key: string; e: Entry; fields: [DayField, number][] }[] = []
  let bytes = 0
  for (const [key, all] of pending) {
    if (parked.has(key)) continue
    const e = s.days[key]
    if (!e) {
      pending.delete(key)
      continue
    }
    const fields = [...all].filter(([f]) => !(monthlyRefused && f === 'monthly'))
    if (!fields.length) continue
    const size = JSON.stringify(e.day).length * 2
    if (jobs.length && (solo || jobs.length >= BATCH_DAYS || bytes + size > BATCH_BYTES)) break
    bytes += size
    jobs.push({ key, e, fields })
  }
  // One thing per save while finding what the cloud turns down (see `solo`).
  const tAt = parked.has(TEMPLATE) || (solo && jobs.length) ? 0 : templateAt
  const tpl = s.template
  const tplKnown = templateKnown
  const kept =
    solo && (jobs.length || tAt)
      ? []
      : [...formatsDirty].filter(([day]) => !formatsSending.has(day) && formats.has(day) && !parked.has(`f:${day}`)).slice(0, solo ? 1 : 20)
  if (!jobs.length && !tAt && !kept.length) return settle()

  // Sent: from "not sent" to "not confirmed".
  for (const { key, fields } of jobs) {
    // Only the parts going in this save: one left out (monthly goals the cloud turns down) stays waiting.
    const p = pending.get(key)
    for (const [f] of fields) p?.delete(f)
    if (!p?.size) pending.delete(key)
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

  const mine = epoch
  const me = uid
  const tBase = templateBase
  const tSeen = templateSeen
  /** Given up on (no answer): it must not write any more. */
  let over = false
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
  /** This save writes monthly goals (to know what to leave out if the cloud turns it down). */
  let withMonthly = false
  inflight++
  const work = runTransaction(db, async (tx) => {
    if (over || epoch !== mine) throw Object.assign(new Error('Given up'), { code: 'cancelled' })
    // Reads first (the cloud's copy of each day, and of the format), then the writes, all in one go.
    const snaps = await Promise.all(jobs.map((j) => tx.get(dayRef(j.key))))
    const tSnap = tAt ? await tx.get(templateRef()) : null
    const done: Done[] = []
    let both = false
    withMonthly = false
    const months: Record<string, Record<string, Summary>> = {}

    // The format: changes made on two devices are put together too.
    let newTemplate = tpl
    let newTemplateAt = tAt
    if (tAt && tSnap?.exists()) {
      const cloudAt = Number(tSnap.data().editedAt) || 0
      newTemplateAt = Math.max(tAt, cloudAt + 1)
      if (cloudAt > tSeen) {
        const theirs = parseTemplate(tSnap.data())
        const from = templateTried?.at === cloudAt ? templateTried.t : (tBase ?? DEFAULT_TEMPLATE)
        newTemplate = parseTemplate(tAt >= cloudAt ? merge3(from, tpl, theirs) : merge3(from, theirs, tpl))
        archive('format', 'template', tpl, tAt, 'older')
        archive('format', 'template', theirs, cloudAt, 'replaced')
      }
    }
    if (tAt) templateTried = { at: newTemplateAt, t: tpl }

    jobs.forEach(({ key, e, fields }, i) => {
      const cloud = snaps[i].exists() ? snaps[i].data() : null
      const cloudEdited = parseEdited(cloud?.edited)
      const data: Record<string, unknown> = {}
      const edited: Record<string, number> = {}
      if (!cloud) {
        // A day's first save writes all of it, so it doesn't depend on the day it was made from.
        // (Monthly goals and your own sections only once there are some: rules from before them turn the whole day down.)
        const edits = new Set(fields.map(([f]) => f))
        for (const f of DAY_FIELDS)
          if (e.day[f] !== undefined && (f !== 'monthly' || (!monthlyRefused && (e.day.monthly.length || edits.has(f)))) && (f !== 'custom' || Object.keys(e.day.custom).length || edits.has(f)))
            data[f] = e.day[f]
        for (const [f, at] of fields) edited[f] = at
      } else {
        // The day is in the cloud already: only the parts changed here, put together with what's there.
        for (const [f, at] of fields) {
          const theirsAt = cloudEdited[f] ?? 0
          let value: unknown = e.day[f]
          if (f in cloud) {
            const r = combine(key, f, value, parseField(f, cloud[f]), theirsAt, e.edited[f] ?? 0, at)
            value = r.value
            both ||= r.both
          }
          if (value !== undefined) data[f] = value
          edited[f] = Math.max(at, theirsAt + 1)
        }
      }
      for (const [f] of fields) {
        const k = `${key}|${f}`
        tried.set(k, [...(tried.get(k) ?? []).filter((t) => t.at !== edited[f]), { at: edited[f], v: e.day[f] }].slice(-3))
      }
      if (key === today && tplKnown) data.template = newTemplate
      if ('monthly' in data) withMonthly = true
      tx.set(dayRef(key), { ...data, edited, updatedAt: serverTimestamp() }, { merge: true })
      const merged: Record<string, unknown> = { ...(cloud ?? {}), ...data, edited: { ...cloudEdited, ...edited } }
      delete merged.updatedAt
      done.push({ key, merged })
      const touched = new Set([...Object.keys(merged.edited as object), ...(pending.get(key)?.keys() ?? [])])
      ;(months[key.slice(0, 7)] ??= {})[key.slice(8)] = summaryOf(parseDay(merged), templateFor(key, s), touched)
    })
    for (const [ym, days] of Object.entries(months)) tx.set(monthRef(ym), { days, updatedAt: serverTimestamp() }, { merge: true })

    // Your own sections only once there are some (rules from before them turn the format down).
    const own = (t: Template) => (t.sections.length ? { sections: t.sections } : {})
    if (tAt) tx.set(templateRef(), { titles: newTemplate.titles, habits: newTemplate.habits, ...own(newTemplate), editedAt: newTemplateAt, since, updatedAt: serverTimestamp() })
    // Formats from before a change.
    for (const [day] of kept) {
      const t = formats.get(day)!
      tx.set(formatRef(day), { titles: t.titles, habits: t.habits, ...own(t), updatedAt: serverTimestamp() })
    }
    // Earlier versions, and what this save is sending, are on this device before anything in the cloud changes.
    for (const { key } of jobs) keepDay(key)
    await localFlush()
    return { done, both, newTemplate, newTemplateAt }
  })
  withTimeout(work, SAVE_WAIT)
    .then(({ done, both, newTemplate, newTemplateAt }) => {
      if (epoch !== mine) return
      inflight--
      failures = 0
      unsend()
      // Anything edited since was edited from what was just sent.
      for (const { key, e, fields } of jobs)
        for (const [f] of fields) {
          const k = `${key}|${f}`
          forget(k)
          if (pending.get(key)?.has(f)) bases.set(k, e.day[f])
        }
      // This device now matches the cloud (parts edited here since stay, as they're still waiting).
      for (const { key, merged } of done) {
        take(key, merged, true)
        const e = get().days[key]
        if (e) summarize(key, summaryOf(e.day, templateFor(key), touchedOf(key, e)))
      }
      if (tAt) {
        templateTried = null
        // Changed again meanwhile: that change goes on top.
        if (templateAt) set((x) => ({ template: parseTemplate(merge3(tpl, x.template, newTemplate)) }))
        else set({ template: newTemplate })
        templateBase = templateAt ? newTemplate : null
        keepTemplate(newTemplateAt)
      }
      for (const [day, at] of kept) {
        const t = formats.get(day)
        if (formatsDirty.get(day) !== at || !t) continue
        formatsDirty.delete(day)
        localPut(`${me}:f:${day}`, { t, dirty: 0 } satisfies FormatRec)
      }
      if (both) combined()
      sendHistory()
      // Everything the cloud had turned down has gone through: back to saving as usual.
      if (!parked.size && !monthlyRefused) {
        if (!unsent()) {
          solo = false
          parkWait = 20_000
          clearTimeout(parkTimer)
        }
        if (get().blocked && !blocked) set({ blocked: false })
      }
      // What was edited meanwhile, or the next days of a big restore: right after.
      if (unsent() && (again || more || solo)) saveTimer = setTimeout(save, 50)
      again = false
      settle()
    })
    .catch((e) => {
      over = true
      if (epoch !== mine) return
      inflight--
      again = false
      console.error('Journal save failed', e)
      unsend()
      // Nothing is lost: the parts go back to "not sent" (still marked on this device), and are sent again later.
      for (const { key, fields } of jobs) {
        const p = pending.get(key) ?? new Map<DayField, number>()
        for (const [f, at] of fields) if (!p.has(f)) p.set(f, at)
        pending.set(key, p)
        keepDay(key)
      }
      if (tAt && !templateAt) templateAt = tAt
      if (denied(e))
        return refuse(
          jobs.map((j) => j.key),
          !!tAt,
          kept.map(([day]) => day),
          withMonthly,
        )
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
      clearTimeout(retryTimer)
      retryTimer = setTimeout(save, Math.min(navigator.onLine ? 15_000 : 60_000, 2000 * 2 ** Math.min(failures - 1, 5)))
    })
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
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      leave()
    } else {
      probeNow()
      back()
      // Back after a while (a phone pauses an app in the background): the latest from the server, not only what the
      // live connection says, which can be a while noticing it was cut.
      if (hiddenAt && Date.now() - hiddenAt > 30_000) refreshWatched()
      hiddenAt = 0
    }
  })
  // The connection is back (the browser says so, the app is on screen again, or the cloud answers): send what's waiting now.
  const back = () => {
    failures = 0
    if (blocked) return
    // What the cloud turned down: tried again now too (at most every half minute).
    if ((parked.size || monthlyRefused) && Date.now() - parkedAt > 30_000) unpark()
    if (unsent()) save()
    void refreshNew()
    if (uid) void fetchRecent(uid)
  }
  window.addEventListener('online', () => {
    if (blocked) return probe()
    back()
    refreshWatched()
  })
  onServerBack(() => {
    back()
    refreshWatched()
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
    for (const f of DAY_FIELDS) {
      bases.delete(`${key}|${f}`)
      forced.add(`${key}|${f}`)
    }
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
