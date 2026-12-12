import { create } from 'zustand'
import { getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut as fbSignOut, type User } from 'firebase/auth'
import { doc, getDoc, getDocFromCache, onSnapshot, runTransaction, serverTimestamp, type DocumentReference, type DocumentSnapshot } from 'firebase/firestore'
import { auth, db, googleProvider } from './lib/firebase'
import { savedModes, useStore } from './store'
import { DEFAULT_PREFS } from './lib/prefs'
import type { Expense } from './lib/types'
import { toast } from './toast'
import { stopAccess, watchAccess } from './billing'
import { platform } from './appUpdate'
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

export type SaveStatus = 'saved' | 'saving' | 'offline' | 'error'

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

/** The part of the app's state that belongs to the account. */
export const snapshot = () => {
  const s = useStore.getState()
  const { kinds, goals, goalNotes, life, goalAreas, sources, birthday, currency, expenses, expenseCats, places, tasks, forward, taskKinds, school, wallet, prefs } = s
  const saved = savedModes(s)
  const modes = saved.modes.map((m) => (m.needs ? { ...m, needs: { ...m.needs, items: m.needs.items.map((i) => ({ ...compact(i), ...(i.expenseId ? { expenseId: i.expenseId } : {}) })) } } : m))
  return { ...saved, modes, kinds, goals, goalNotes, life, goalAreas, sources, birthday, currency, expenses: expenses.map(compact), expenseCats, places, tasks, forward, taskKinds, school, wallet, prefs }
}

/** An expense without its empty fields, to keep the saved document small (they come back as '' when loaded). */
const compact = (e: Expense) => {
  const out: Partial<Expense> = { id: e.id, date: e.date, amount: e.amount, createdAt: e.createdAt }
  if (e.name) out.name = e.name
  if (e.category) out.category = e.category
  if (e.place) out.place = e.place
  if (e.notes) out.notes = e.notes
  if (e.account) out.account = e.account
  return out
}

/** Stops the running sync after a last save. Resolves false when changes are left that only this device has. */
let stopSync: (() => Promise<boolean>) | null = null
let started = false

export function startCloud() {
  if (!auth || !db || started) return
  started = true
  // Back from a same-tab sign-in that didn't go through: say so (a successful one arrives through onAuthStateChanged).
  getRedirectResult(auth).catch((e) => {
    console.error(e)
    toast.error('Sign-in didn’t go through. Please try again.')
  })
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
const SERVER_WAIT = 4000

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

/** How the saved document is written now: rules that require it keep old copies of the app from saving over newer data. */
const SAVE_VERSION = 2

/** A new number for each sign-in (or access regained), so a sync that's been replaced stops. */
let session = 0

/**
 * The account's data, kept in step with the cloud, without ever losing changes:
 * - Every save is a transaction: it reads what's in the cloud, and if anything changed since this device last had it
 *   (another device saved), merges the two (see lib/merge.ts) before writing. One copy never simply replaces another.
 * - Another device's changes arriving while this one has unsaved changes are merged in too, never dropped.
 * - Changes not saved yet are kept on this device (lib/pending.ts) until they are, so closing the tab, going offline or a
 *   failed save loses nothing: they're merged in the next time the app opens here.
 * - A failed save is tried again, waiting a little longer each time, and right away when the connection comes back.
 */
async function connect(user: User) {
  const mine = ++session
  const uid = user.uid
  const ref = doc(db!, 'users', uid)
  const recordKey = `${uid}:${clientId}`
  let stopped = false
  /** Still the sync for the signed-in account (not signed out, switched or replaced). */
  const live = () => !stopped && mine === session && useCloud.getState().user?.uid === uid

  let applyingRemote = false
  /** The cloud version this device's data is built on: what a save merges against. undefined = not known (or none yet). */
  let base: unknown = undefined
  /** This device has changes the cloud doesn't have yet. */
  let dirty = false
  /** Counts changes made here, to tell whether any came in while a save was on its way. */
  let edits = 0
  let saving: Promise<void> | null = null
  /** Another device's version that arrived while a save was on its way. */
  let arrived: unknown = undefined
  /** Records of unsaved changes from before (or other tabs) that were merged in at start: forgotten once saved. */
  let inherited: string[] = []
  let failures = 0
  let wasOffline = false
  let warnedTooBig = false
  /** Writes the version field (until rules that don't know it yet turn it down: then without it, as before). */
  let withVersion = true
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let keepTimer: ReturnType<typeof setTimeout> | undefined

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
    return keepPending(recordKey, { uid, base: base ?? null, local: local ?? snapshot(), at: Date.now() }).then(() => undefined)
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
      const sentBase = base
      const sentEdits = edits
      useCloud.setState({ status: navigator.onLine ? 'saving' : 'offline' })
      try {
        let out: unknown
        try {
          out = await write(sent, sentBase)
        } catch (e) {
          // Rules from before the version field: save as before (the merge still protects the data).
          if ((e as { code?: string }).code !== 'permission-denied' || !withVersion) throw e
          withVersion = false
          out = await write(sent, sentBase)
        }
        base = out
        // The save read the cloud as it was when it went in: anything that arrived meanwhile is already in it.
        arrived = undefined
        failures = 0
        const changedHere = edits !== sentEdits
        if (!live()) {
          dirty = changedHere
          return
        }
        if (!sameData(out, sent)) {
          // Other devices' changes came in with this save: show them here too, keeping anything changed meanwhile.
          const next = changedHere ? mergeData(sent, snapshot(), out) : out
          apply(next)
          dirty = changedHere && !sameData(next, out)
        } else dirty = changedHere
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
        if (live()) retryTimer = setTimeout(() => void save(), Math.min(60_000, 2000 * 2 ** Math.min(failures - 1, 5)))
      }
    }
    saving = run().finally(() => {
      saving = null
      // Another device's version came in while a save that didn't go through was on its way: take it in now.
      if (arrived !== undefined) {
        const r = arrived
        arrived = undefined
        receive(r)
      }
    })
    return saving
  }

  /** One save: reads the cloud's copy, merges this device's changes into it when it moved on, and writes the result. */
  const write = (sent: unknown, sentBase: unknown) =>
    runTransaction(db!, async (tx) => {
      const cur = await tx.get(ref)
      const remote = cur.exists() ? (cur.data().data as unknown) : undefined
      const data = remote === undefined || (sentBase !== undefined && sameData(remote, sentBase)) ? sent : mergeData(sentBase, sent, remote)
      tx.set(ref, { data, clientId, updatedAt: serverTimestamp(), ...(withVersion ? { v: SAVE_VERSION } : {}) })
      return data
    })

  /** Another device's version, from the cloud. */
  const receive = (remote: unknown) => {
    if (!live()) return
    if (saving) {
      arrived = remote
      return
    }
    if (base !== undefined && sameData(remote, base)) return
    if (!dirty) {
      apply(remote)
      base = remote
      return
    }
    // Changes here aren't in the cloud yet: merge them with what came in (never replace them).
    const merged = mergeData(base, snapshot(), remote)
    apply(merged)
    base = remote
    markDirty()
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
  const remote = snap.exists() ? (snap.data().data as unknown) : undefined
  let data = remote
  for (const [, r] of records) if (r.local != null) data = data === undefined ? r.local : mergeData(r.base ?? undefined, r.local, data)
  inherited = records.map(([k]) => k)
  if (data !== undefined) {
    apply(data)
    // What's in the cloud: the next save merges against it.
    base = remote
    if (!sameData(data, remote)) markDirty()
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
    if (s.months === prev.months && s.kinds === prev.kinds && s.goals === prev.goals && s.goalNotes === prev.goalNotes && s.life === prev.life && s.goalAreas === prev.goalAreas && s.sources === prev.sources && s.birthday === prev.birthday && s.yearNotes === prev.yearNotes && s.currency === prev.currency && s.expenses === prev.expenses && s.expenseCats === prev.expenseCats && s.places === prev.places && s.layouts === prev.layouts && s.setupNotes === prev.setupNotes && s.setupFavorites === prev.setupFavorites && s.modes === prev.modes && s.modeData === prev.modeData && s.tasks === prev.tasks && s.forward === prev.forward && s.taskKinds === prev.taskKinds && s.school === prev.school && s.wallet === prev.wallet && s.prefs === prev.prefs) return
    markDirty()
  })

  // Live updates from the same account on other devices and tabs. Only the server's word counts (not this device's copy).
  const unsubRemote = onSnapshot(
    ref,
    { includeMetadataChanges: true },
    (s) => {
      if (s.metadata.hasPendingWrites || s.metadata.fromCache) return
      if (!s.exists()) {
        // A brand-new account whose first answer came from this device's copy: this device's data starts it.
        if (base === undefined && !dirty) markDirty()
        return
      }
      const d = s.data()
      if (d.clientId === clientId) return // this tab's own save
      receive(d.data)
    },
    (e) => console.error(e),
  )

  // Hidden or closed: save now, and keep the changes on this device in case the save can't finish first.
  const onHide = () => {
    if (document.visibilityState !== 'hidden' || !dirty) return
    void keep()
    void save()
  }
  const onPageHide = () => dirty && void keep()
  const onOnline = () => {
    failures = 0
    void save()
  }
  const onOffline = () => useCloud.setState({ status: 'offline' })
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)

  stopSync = async () => {
    unsubStore()
    unsubRemote()
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    clearTimeout(saveTimer)
    clearTimeout(keepTimer)
    // Taken now: once this returns, what's here may already be another account's.
    const last = dirty ? snapshot() : null
    if (saving) await saving
    if (dirty && live()) await save()
    stopped = true
    clearTimeout(retryTimer)
    if (dirty && last) await keepPending(recordKey, { uid, base: base ?? null, local: last, at: Date.now() })
    return !dirty
  }
  useCloud.setState({ ready: true, status: dirty ? (navigator.onLine ? 'saving' : 'offline') : 'saved' })
}

/** Merges saved data (see lib/merge.ts). School has its own merge, by each task's time and what was deleted. */
function mergeData(base: unknown, local: unknown, remote: unknown): unknown {
  const out = merge3(base, local, remote)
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
    await signInWithPopup(auth, googleProvider)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'auth/popup-blocked') return isLocal() ? signInWithRedirect(auth, googleProvider) : startGoogleRedirect()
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

/** Signs out and clears this browser, so the next person to sign in here never sees this account's data. */
export async function signOut() {
  if (!auth) return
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
