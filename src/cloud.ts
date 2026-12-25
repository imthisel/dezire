import { create } from 'zustand'
import { getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut as fbSignOut, type User } from 'firebase/auth'
import { doc, getDoc, getDocFromCache, onSnapshot, runTransaction, serverTimestamp, type DocumentData, type DocumentReference, type DocumentSnapshot } from 'firebase/firestore'
import { auth, db, googleProvider, popupResolver, readFresh, reconnect, withTimeout } from './lib/firebase'
import { onReturn } from './wake'
import { savedData, seenData, separateDuplicates, useStore } from './store'
import { DEFAULT_PREFS } from './lib/prefs'
import { toast } from './toast'
import { stopAccess, watchAccess } from './billing'
import { platform, setBeforeUpdate } from './appUpdate'
import { startGoogleRedirect } from './googleRedirect'
import { leaveSettings } from './settingsNav'
import { clearHistory, quietly } from './history'
import { mergeSchool, parseSchool, unstamped, type School } from './lib/school'
import { merge3, sameData } from './lib/merge'
import { dropPending, keepPending, pendingFor } from './lib/pending'

/** Whose School is kept in this browser, so it's only ever merged into that same account. */
const OWNER_KEY = 'dizayr-school-owner'
const owner = () => {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}
const setOwner = (uid: string | null) => {
  try {
    if (uid) localStorage.setItem(OWNER_KEY, uid)
    else localStorage.removeItem(OWNER_KEY)
  } catch {
    // Not remembered: School is then replaced instead of merged on the next start.
  }
}
const same = (a: School, b: School) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** `syncing`: opened with this device's copy; checking the cloud for anything newer. */
export type SaveStatus = 'saved' | 'saving' | 'syncing' | 'offline' | 'error'

interface CloudState {
  user: User | null
  /** false until we know who is signed in and their data has been loaded */
  ready: boolean
  status: SaveStatus
  loadError: string | null
}

export const useCloud = create<CloudState>(() => ({ user: null, ready: false, status: 'saved', loadError: null }))

/** Identifies this browser tab, so it can ignore its own saves when they come back from the server. */
const clientId = Math.random().toString(36).slice(2)
const SAVE_DELAY = 800

/** The part of the app's state that belongs to the account, as it's saved. */
export const snapshot = () => savedData(useStore.getState())

/** Told when the cloud answers again after being out of reach (the journal saves what's waiting then). */
const serverBack: (() => void)[] = []
export const onServerBack = (fn: () => void) => {
  serverBack.push(fn)
}

/** Stops the running sync after a last save. Resolves false when changes are left that only this device has. */
let stopSync: (() => Promise<boolean>) | null = null
let started = false

export function startCloud() {
  if (!auth || !db || started) return
  started = true
  // Back from a same-tab sign-in that didn't go through: say so (a successful one arrives through onAuthStateChanged).
  getRedirectResult(auth, popupResolver).catch((e) => {
    console.error(e)
    toast.error('Sign-in didn’t go through. Please try again.')
  })
  // Couldn't load with no internet: tried again by itself once it's back.
  window.addEventListener('online', () => useCloud.getState().loadError && retryLoad())
  onAuthStateChanged(auth, (user) => {
    void stopSync?.()
    stopSync = null
    stopAccess()
    if (!user) return useCloud.setState({ user: null, ready: true, loadError: null })
    keepStorage()
    useCloud.setState({ user, ready: false, loadError: null })
    // The account's data is only loaded and saved while it may be used: during the free trial, or on a plan.
    watchAccess(user, (allowed) => {
      if (useCloud.getState().user?.uid !== user.uid) return
      if (allowed) void connect(user)
      else {
        void stopSync?.()
        stopSync = null
      }
    })
  })
}

/**
 * Asks the browser to keep this site's storage (the sign-in and the offline copy) instead of clearing it when it
 * tidies up, so you stay signed in. Chrome, Edge and Safari decide quietly; Firefox would show a question, so it's skipped there.
 */
function keepStorage() {
  if (/firefox/i.test(navigator.userAgent)) return
  void navigator.storage?.persisted?.().then((kept) => kept || navigator.storage.persist?.()).catch(() => {})
}

/** How long to wait for the server at start-up before opening with the copy saved on this device. */
const SERVER_WAIT = 2500

/**
 * The account's data: from the server when it answers quickly, otherwise the copy Firebase keeps on this device
 * (which already includes edits made offline). Live updates from the server follow either way.
 */
async function load(ref: DocumentReference): Promise<DocumentSnapshot> {
  const cached = () => getDocFromCache(ref)
  if (!navigator.onLine) return cached().catch(() => getDoc(ref))
  const server = getDoc(ref)
  const slow = new Promise<null>((resolve) => setTimeout(() => resolve(null), SERVER_WAIT))
  try {
    const snap = await Promise.race([server, slow])
    if (snap) return snap
  } catch {
    // Server unreachable: use this device's copy below.
  }
  try {
    return await cached()
  } catch {
    return server // Nothing on this device yet: the server is the only place it can come from.
  }
}

/**
 * How the saved document is written now (see firestore.rules, which require it):
 * 3 = every save is a transaction that merges against what this version of the app saw (seenData), and carries `rev`.
 * Rules that require 3 turn down every older copy of the app, and any save queued offline by one, so they can never
 * write over newer data.
 */
const SAVE_VERSION = 3

/** The cloud's copy: the plan and its revision (each save is one more than the one before; null = saved before revisions). */
type Saved = { data: unknown; rev: number | null }
/** The plan in a cloud document, with any item that's in two places made two separate items (see separateDuplicates). */
const dataOf = (d: DocumentData | undefined): unknown => separateDuplicates(d?.data as unknown)
const revOf = (d: DocumentData | undefined): number | null => (typeof d?.rev === 'number' && Number.isFinite(d.rev) ? d.rev : null)

/** A new number for each sign-in (or access regained), so a sync that's been replaced stops. */
let session = 0

/** Saves what's left before an update reloads the app (set while a sync runs). */
let flush: (() => Promise<void>) | null = null
setBeforeUpdate(() => flush?.() ?? Promise.resolve())

/** A save with no answer after this long is tried again (a connection that went dead without saying so). */
const SAVE_WAIT = 25_000

/**
 * The account's data, kept in step with the cloud, without ever losing changes:
 * - Every save is a transaction: it reads what's in the cloud, and if anything changed since this device last had it
 *   (another device saved), merges the two (see lib/merge.ts) before writing. One copy never simply replaces another.
 * - The merge is against the cloud's copy as this version of the app sees it (seenData in store.ts): anything a newer
 *   version added that this one doesn't know is kept exactly as it is, never taken for something deleted.
 * - Every save carries a revision one above the one it read (the rules check it), so what comes back from the server is
 *   taken in order: an older copy arriving late is ignored instead of showing an old version.
 * - Another device's changes arriving while this one has unsaved changes are merged in too, never dropped.
 * - Changes not saved yet are kept on this device (lib/pending.ts) until they are, so closing the tab, going offline or a
 *   failed save loses nothing: they're merged in the next time the app opens here.
 * - An open tab never stays behind: each time it's looked at again (and now and then while it's on screen) it checks with
 *   the server itself, and replaces a live connection that went dead without saying so (after sleep, or a change of Wi-Fi).
 * - A failed save is tried again, waiting a little longer each time, and right away when the connection comes back.
 */
async function connect(user: User) {
  const mine = ++session
  // A sync from before (access lost and regained, Try again): stopped first. Its unsaved changes are kept on this device
  // and merged in below.
  const prev = stopSync
  stopSync = null
  if (prev) await prev().catch(() => false)
  const uid = user.uid
  const ref = doc(db!, 'users', uid)
  const recordKey = `${uid}:${clientId}`
  let stopped = false
  /** Still the sync for the signed-in account (not signed out, switched or replaced). */
  const live = () => !stopped && mine === session && useCloud.getState().user?.uid === uid

  let applyingRemote = false
  /** The cloud version this device's data is built on. undefined = not known (or none yet). */
  let base: unknown = undefined
  /** The same, as this version of the app sees it: what a save merges against. */
  let baseSeen: unknown = undefined
  /** The newest revision taken in here: anything at or below it is already included. */
  let seenRev = 0
  /** The server has answered at least once (not only this device's copy). */
  let confirmed = false
  /** This device has changes the cloud doesn't have yet. */
  let dirty = false
  /** Counts changes made here, to tell whether any came in while a save was on its way. */
  let edits = 0
  let saving: Promise<void> | null = null
  /** Another device's version that arrived while a save was on its way. */
  let arrived: Saved | undefined = undefined
  /** Records of unsaved changes from before (or other tabs) that were merged in at start: forgotten once saved. */
  let inherited: string[] = []
  let failures = 0
  /** The last saves sent: if one's answer never came but the cloud has it, it's known to be this tab's own. */
  let attempts: { rev: number; sent: unknown }[] = []
  let wasOffline = false
  let warnedTooBig = false
  /** Saves the way firestore.rules expect now (version and revision). Turned off while the rules are still from before. */
  let modern = true
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let keepTimer: ReturnType<typeof setTimeout> | undefined

  const setBase = (v: unknown) => {
    base = v
    baseSeen = v === undefined ? undefined : seenData(v)
  }
  const idle = (): SaveStatus => (confirmed || !navigator.onLine ? 'saved' : 'syncing')

  /** Shows `data` here (another device's version, or a merge), without it counting as a change made here. */
  const apply = (data: unknown) => {
    applyingRemote = true
    let schoolAhead = false
    try {
      const o = owner()
      const localSchool = o === null || o === uid ? useStore.getState().school : null
      quietly(() => unstamped(() => useStore.getState().importData(data)))
      // School tasks only on this device (e.g. from before this kind of sync) are kept and sent up.
      if (localSchool) {
        const remote = useStore.getState().school
        const merged = mergeSchool(localSchool, remote)
        if (!same(merged, remote)) {
          quietly(() => unstamped(() => useStore.setState({ school: merged })))
          schoolAhead = true
        }
      }
      setOwner(uid)
      clearHistory()
    } finally {
      applyingRemote = false
    }
    if (schoolAhead) markDirty()
  }

  /** Writes this tab's unsaved changes, with the version they're built on, to the device (or forgets them once saved). */
  const keep = (local?: unknown) => {
    clearTimeout(keepTimer)
    if (!dirty) return dropPending(recordKey)
    const old = inherited.filter((k) => k !== recordKey)
    return keepPending(recordKey, { uid, base: baseSeen ?? null, seen: true, app: __APP_VERSION__, local: local ?? snapshot(), at: Date.now() }).then(async (kept) => {
      // The records from before are part of this one now. Left there, something added offline and then deleted on a later
      // visit (still offline) would come back.
      if (!kept || !old.length) return
      inherited = inherited.filter((k) => !old.includes(k))
      await Promise.all(old.map(dropPending))
    })
  }
  const keepSoon = () => {
    clearTimeout(keepTimer)
    keepTimer = setTimeout(() => live() && void keep(), 300)
  }

  const markDirty = () => {
    dirty = true
    edits++
    useCloud.setState({ status: navigator.onLine ? 'saving' : 'offline' })
    keepSoon()
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void save(), SAVE_DELAY)
  }

  const save = (): Promise<void> => {
    if (saving) return saving
    if (!dirty || !live()) return Promise.resolve()
    clearTimeout(saveTimer)
    clearTimeout(retryTimer)
    const run = async () => {
      const sent = snapshot()
      const sentSeen = baseSeen
      const sentEdits = edits
      useCloud.setState({ status: navigator.onLine ? 'saving' : 'offline' })
      try {
        const out = await writeAny(sent, sentSeen)
        attempts = []
        setBase(out.data)
        // The transaction read the newest copy: this is the latest revision there is.
        seenRev = out.rev ?? 0
        confirmed = true
        // Anything that arrived meanwhile is already in it (it read the cloud as it was when it went in).
        if (arrived && (arrived.rev === null || arrived.rev <= seenRev)) arrived = undefined
        failures = 0
        const changedHere = edits !== sentEdits
        if (!live()) {
          dirty = changedHere
          return
        }
        // Before apply(), which can find more to save (School tasks only on this device) and say so.
        dirty = changedHere
        if (!sameData(baseSeen, sent)) {
          // Other devices' changes came in with this save: show them here too, keeping anything changed meanwhile.
          apply(changedHere ? mergeData(sent, snapshot(), out.data) : out.data)
        }
        if (inherited.length) {
          await Promise.all(inherited.filter((k) => k !== recordKey).map(dropPending))
          inherited = []
        }
        await keep()
        if (dirty) saveTimer = setTimeout(() => void save(), SAVE_DELAY)
        useCloud.setState({ status: dirty ? 'saving' : 'saved' })
        if (wasOffline && !dirty) toast.success('Back online · your changes are saved.')
        if (!dirty) wasOffline = false
      } catch (e) {
        console.error('Save failed', e)
        failures++
        const code = (e as { code?: string }).code ?? ''
        const offline = !navigator.onLine || code === 'unavailable' || code === 'deadline-exceeded'
        if (offline) wasOffline = true
        useCloud.setState({ status: offline ? 'offline' : 'error' })
        if (!offline && !warnedTooBig && /size|too large|exceed/i.test(String((e as Error)?.message ?? ''))) {
          warnedTooBig = true
          toast.error('Your plan has grown too big to save in one piece. Your changes are kept on this device: please contact us from Help.')
        }
        // Nothing is lost: the changes stay on this device until a save goes through.
        await keep(live() ? undefined : sent)
        if (live()) retryTimer = setTimeout(() => void save(), Math.min(navigator.onLine ? 15_000 : 60_000, 2000 * 2 ** Math.min(failures - 1, 5)))
      }
    }
    saving = run().finally(() => {
      saving = null
      // Another device's version came in while a save was on its way and isn't in it: take it in now.
      if (arrived !== undefined) {
        const r = arrived
        arrived = undefined
        receive(r)
      }
    })
    return saving
  }

  /** One save: reads the cloud's copy, merges this device's changes into it, and writes the result with the next revision. */
  const write = (sent: unknown, seen: unknown, withRev: boolean) => {
    /** Given up on (no answer): it must not write any more. */
    let over = false
    const work = runTransaction(db!, async (tx): Promise<Saved> => {
      if (over) throw Object.assign(new Error('Given up'), { code: 'cancelled' })
      const cur = await tx.get(ref)
      const d = cur.exists() ? cur.data() : undefined
      const remote = dataOf(d)
      // Merged even when nothing else changed: what this version of the app doesn't know is then kept from the cloud.
      // The cloud's copy is a save of this tab's whose answer never came: what's changed since is judged on that one.
      const own = d?.clientId === clientId ? attempts.find((a) => a.rev === revOf(d)) : undefined
      const data = remote === undefined ? sent : mergeData(own ? own.sent : seen, sent, remote)
      const rev = (revOf(d) ?? 0) + 1
      attempts = [...attempts.filter((a) => a.rev !== rev), { rev, sent }].slice(-3)
      tx.set(ref, withRev ? { data, clientId, updatedAt: serverTimestamp(), v: SAVE_VERSION, rev, app: __APP_VERSION__.slice(0, 40) } : { data, clientId, updatedAt: serverTimestamp() })
      return { data, rev: withRev ? rev : null }
    })
    return withTimeout(work, SAVE_WAIT).catch((e) => {
      over = true
      throw e
    })
  }
  /** Saves the way the rules expect: turned down (rules from before or after this version), tried the other way once. */
  const writeAny = async (sent: unknown, seen: unknown): Promise<Saved> => {
    try {
      return await write(sent, seen, modern)
    } catch (e) {
      if ((e as { code?: string }).code !== 'permission-denied') throw e
      const out = await write(sent, seen, !modern)
      modern = !modern
      return out
    }
  }

  /** Another device's version, from the cloud. */
  const receive = (r: Saved) => {
    if (!live()) return
    // Already have this one or a newer one (a copy that arrived late): showing it would go back to an old version.
    if (r.rev !== null && r.rev <= seenRev) return
    if (saving) {
      arrived = r
      return
    }
    seenRev = r.rev ?? 0
    if (base !== undefined && sameData(r.data, base)) return
    if (!dirty) {
      apply(r.data)
      setBase(r.data)
      return
    }
    // Changes here aren't in the cloud yet: merge them with what came in (never replace them).
    const merged = mergeData(baseSeen, snapshot(), r.data)
    apply(merged)
    setBase(r.data)
    markDirty()
  }

  /** The server answered (the live connection, a save or a direct read): what's shown is now known to be the latest. */
  const confirm = () => {
    if (confirmed) return
    confirmed = true
    if (useCloud.getState().status === 'syncing') useCloud.setState({ status: 'saved' })
  }

  // ---- Start: the cloud's copy, with any changes this device never got to save merged in ----
  const records = await pendingFor(uid)
  let snap: DocumentSnapshot
  try {
    snap = await load(ref)
  } catch (e) {
    console.error(e)
    if (!live()) return
    useCloud.setState({
      ready: true,
      loadError: navigator.onLine
        ? 'Could not load your data. Check your internet connection and try again.'
        : "You're offline, and your data isn't saved on this device yet. Connect to the internet once and Dizayr will work offline after that.",
    })
    return
  }
  if (!live()) return
  confirmed = !snap.metadata.fromCache
  const first = snap.exists() ? snap.data() : undefined
  const remote = dataOf(first)
  seenRev = revOf(first) ?? 0
  let data = remote
  // Each record is merged against the version it was built on, when known; otherwise nothing is removed.
  for (const [, r] of records) if (r.local != null) data = data === undefined ? r.local : mergeData(r.seen && r.base != null ? r.base : undefined, r.local, data)
  inherited = records.map(([k]) => k)
  if (data !== undefined) {
    apply(data)
    // What's in the cloud: the next save merges against it.
    setBase(remote)
    if (!sameData(data, remote)) markDirty()
    // Settings the account has no copy of yet (they used to stay on each device): this device's, sent up.
    else if (!sameData(snapshot().prefs, (seenData(remote) as { prefs?: unknown } | undefined)?.prefs)) markDirty()
    else if (inherited.length) void Promise.all(inherited.map(dropPending)).then(() => (inherited = []))
  } else if (!snap.metadata.fromCache) {
    // First sign-in: whatever was already in this browser becomes the account's starting data.
    // A new account's years start now (or at the earliest month already planned here), not at Dizayr's first year.
    const planned = Object.keys(useStore.getState().months).map((k) => Number(k.slice(0, 4))).filter((y) => y > 0)
    quietly(() => unstamped(() => useStore.getState().setPrefs({ yearStart: Math.min(new Date().getFullYear(), ...planned) })))
    setOwner(uid)
    markDirty()
  }
  // Otherwise this device has no copy yet and the server didn't answer in time: its answer arrives below.

  const unsubStore = useStore.subscribe((s, prev) => {
    if (applyingRemote) return
    if (s.months === prev.months && s.kinds === prev.kinds && s.goals === prev.goals && s.goalNotes === prev.goalNotes && s.life === prev.life && s.goalAreas === prev.goalAreas && s.sources === prev.sources && s.birthday === prev.birthday && s.yearNotes === prev.yearNotes && s.currency === prev.currency && s.expenses === prev.expenses && s.expenseCats === prev.expenseCats && s.places === prev.places && s.layouts === prev.layouts && s.setupNotes === prev.setupNotes && s.setupFavorites === prev.setupFavorites && s.modes === prev.modes && s.modeData === prev.modeData && s.tasks === prev.tasks && s.forward === prev.forward && s.taskKinds === prev.taskKinds && s.school === prev.school && s.wallet === prev.wallet && s.books === prev.books && s.bookData === prev.bookData && s.prefs === prev.prefs) return
    markDirty()
  })

  // Live updates from the same account on other devices and tabs. Only the server's word counts (not this device's copy).
  let away = true
  const unsubRemote = onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (s) => {
      if (s.metadata.fromCache) away = true
      if (s.metadata.hasPendingWrites || s.metadata.fromCache) return
      confirm()
      if (away) {
        // The cloud answers again (the browser doesn't always say when the connection is back): save what's waiting now.
        away = false
        failures = 0
        if (dirty) setTimeout(() => void save(), 0)
        else if (useCloud.getState().status === 'offline') useCloud.setState({ status: 'saved' })
        for (const fn of serverBack) fn()
      }
      if (!s.exists()) {
        seenRev = 0
        // A brand-new account whose first answer came from this device's copy: this device's data starts it.
        if (base === undefined && !dirty) markDirty()
        return
      }
      const d = s.data()
      if (d.clientId === clientId) return // this tab's own save
      receive({ data: dataOf(d), rev: revOf(d) })
    },
    (e) => console.error(e),
  )

  let checking = false
  /**
   * Makes sure this tab has the latest. `long`: after a while away or asleep, straight to a new live connection (the
   * journal's too), which brings whatever was missed. Otherwise the server is asked, and the connection is only replaced
   * when it turns out to have missed something, or there's no answer.
   */
  const refresh = async (long: boolean) => {
    if (!navigator.onLine || !live() || checking) return
    checking = true
    try {
      if (long && !saving) void reconnect()
      const s = await readFresh(ref)
      if (!live()) return
      confirm()
      const d = s.exists() ? s.data() : undefined
      if (!d || d.clientId === clientId) return
      const missed = (revOf(d) ?? 0) > seenRev
      receive({ data: dataOf(d), rev: revOf(d) })
      if (missed && !long && !saving) void reconnect()
    } catch {
      // No answer: a new connection, which delivers it once it can. (A save on its way is left alone: it reads the latest.)
      if (live() && !long && !saving) void reconnect()
    } finally {
      checking = false
    }
  }

  // Hidden or closed: save now, and keep the changes on this device in case the save can't finish first.
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      if (!dirty) return
      void keep()
      void save()
      return
    }
    if (dirty) {
      failures = 0
      void save()
    }
  }
  const onPageHide = () => dirty && void keep()
  const onOnline = () => {
    failures = 0
    // Nothing waiting: no longer "offline" (the server is asked for anything newer below).
    if (!dirty) useCloud.setState({ status: idle() })
    void save()
    void refresh(true)
  }
  const onOffline = () => useCloud.setState({ status: 'offline' })
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  const stopReturn = onReturn((long) => void refresh(long))

  const flushNow = async () => {
    if (!dirty || !live()) return
    await keep()
    await save()
  }
  flush = flushNow

  stopSync = async () => {
    unsubStore()
    unsubRemote()
    if (flush === flushNow) flush = null
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    stopReturn()
    clearTimeout(saveTimer)
    clearTimeout(keepTimer)
    // Taken now: once this returns, what's here may already be another account's.
    const last = dirty ? snapshot() : null
    if (saving) await saving
    if (dirty && live()) await save()
    stopped = true
    clearTimeout(retryTimer)
    if (dirty && last) await keepPending(recordKey, { uid, base: baseSeen ?? null, seen: true, app: __APP_VERSION__, local: last, at: Date.now() })
    return !dirty
  }
  useCloud.setState({ ready: true, status: dirty ? (navigator.onLine ? 'saving' : 'offline') : idle() })
}

/** Merges saved data (see lib/merge.ts). School has its own merge, by each task's time and what was deleted. */
function mergeData(base: unknown, local: unknown, remote: unknown): unknown {
  // Changes in the cloud are judged on its copy as this version reads it (the same form as base and local).
  const out = merge3(base, local, remote, seenData(remote))
  const ls = (local as { school?: unknown } | null)?.school
  const rs = (remote as { school?: unknown } | null)?.school
  if (out && typeof out === 'object' && !Array.isArray(out) && ls !== undefined && rs !== undefined) {
    ;(out as Record<string, unknown>).school = mergeSchool(parseSchool(ls), parseSchool(rs))
  }
  return out
}

/**
 * Phones and tablets sign in in the same tab, through this site's own /auth (see googleRedirect.ts). A pop-up opens there
 * as a separate tab, and Firebase's own sign-in page keeps its state in sessionStorage; phones can lose either on the way
 * back from Google ("missing initial state"). /auth only exists on the real site, so on localhost the pop-up is kept.
 */
const isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname)
const sameTab = () => platform() !== 'desktop' && !isLocal()

export async function signIn() {
  if (!auth) return
  if (sameTab()) return startGoogleRedirect()
  try {
    await signInWithPopup(auth, googleProvider, popupResolver)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'auth/popup-blocked') return isLocal() ? signInWithRedirect(auth, googleProvider, popupResolver) : startGoogleRedirect()
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return
    throw e
  }
}

/**
 * Signs out of this account and straight into another (Google asks which one). For someone whose free trial is over
 * who has a plan on a different account: that account opens as usual, whatever this device's trial says.
 */
export async function switchAccount() {
  await signOut()
  await signIn()
}

/** Saves that must finish before signing out (the journal, which is saved on its own: see journalCloud.ts). */
const beforeSignOut: (() => Promise<void>)[] = []
export const onBeforeSignOut = (fn: () => Promise<void>) => {
  beforeSignOut.push(fn)
}

/** Signs out and clears this browser, so the next person to sign in here never sees this account's data. */
export async function signOut() {
  if (!auth) return
  await Promise.all(beforeSignOut.map((fn) => fn().catch(() => {})))
  const saved = (await stopSync?.()) ?? true
  stopSync = null
  // Not lost: they're kept on this device and merged in the next time this account signs in here.
  if (!saved) toast.notice('Some changes couldn’t reach the cloud yet (no connection). They’re kept on this device and will be saved the next time you sign in here.')
  await fbSignOut(auth)
  leaveSettings()
  // Not a deletion: the account keeps everything, this browser just forgets it.
  quietly(() =>
    unstamped(() => {
      useStore.getState().resetAll()
      useStore.setState({ prefs: DEFAULT_PREFS })
    }),
  )
  setOwner(null)
  clearHistory() // the next person here can't undo their way into this account
}

export function retryLoad() {
  const user = useCloud.getState().user
  if (!user) return
  useCloud.setState({ ready: false, loadError: null })
  void connect(user)
}
