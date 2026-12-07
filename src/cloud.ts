import { create } from 'zustand'
import { getRedirectResult, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut as fbSignOut, type User } from 'firebase/auth'
import { doc, getDoc, getDocFromCache, onSnapshot, serverTimestamp, setDoc, waitForPendingWrites, type DocumentReference, type DocumentSnapshot } from 'firebase/firestore'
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

let stopSync: (() => Promise<void>) | null = null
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

async function connect(user: User) {
  const ref = doc(db!, 'users', user.uid)
  let applyingRemote = false
  /** This device has School changes the cloud's copy is missing: save once autosave is running. */
  let schoolAhead = false
  let queueSave = () => {
    schoolAhead = true
  }

  /**
   * Another device's version replaces what's here (undoing past it would quietly throw its changes away),
   * except School, which is merged: tasks only on this device (not saved yet, or saved over by a device with an
   * old copy) are kept, and sent back up.
   */
  const apply = (data: unknown) => {
    applyingRemote = true
    try {
      const o = owner()
      const mine = o === null || o === user.uid ? useStore.getState().school : null
      quietly(() => unstamped(() => useStore.getState().importData(data)))
      if (mine) {
        const remote = useStore.getState().school
        const merged = mergeSchool(mine, remote)
        if (!same(merged, remote)) {
          quietly(() => unstamped(() => useStore.setState({ school: merged })))
          queueSave()
        }
      }
      setOwner(user.uid)
      clearHistory()
    } finally {
      applyingRemote = false
    }
  }

  /** While this device is about to save, another device's School changes are merged in (instead of being saved over). */
  const mergeRemoteSchool = (data: unknown) => {
    const raw = data && typeof data === 'object' ? (data as { school?: unknown }).school : undefined
    if (raw === undefined) return
    const local = useStore.getState().school
    const merged = mergeSchool(local, parseSchool(raw))
    if (!same(merged, local)) quietly(() => unstamped(() => useStore.setState({ school: merged })))
  }

  try {
    const snap = await load(ref)
    if (useCloud.getState().user?.uid !== user.uid) return // signed out or switched while loading
    if (snap.exists()) apply(snap.data().data)
    // First sign-in: whatever was already in this browser becomes the account's starting data.
    else {
      // A new account's years start now (or at the earliest month already planned here), not at Dizayr's first year.
      const planned = Object.keys(useStore.getState().months).map((k) => Number(k.slice(0, 4))).filter((y) => y > 0)
      quietly(() => unstamped(() => useStore.getState().setPrefs({ yearStart: Math.min(new Date().getFullYear(), ...planned) })))
      await setDoc(ref, { data: snapshot(), clientId, updatedAt: serverTimestamp() })
      setOwner(user.uid)
    }
  } catch (e) {
    console.error(e)
    useCloud.setState({
      ready: true,
      loadError: navigator.onLine
        ? 'Could not load your data. Check your internet connection and try again.'
        : "You're offline, and your data isn't saved on this device yet. Connect to the internet once and Dizayr will work offline after that.",
    })
    return
  }

  // Autosave: write a moment after the last change.
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  const save = async () => {
    clearTimeout(timer)
    if (!pending) return
    pending = false
    useCloud.setState({ status: navigator.onLine ? 'saving' : 'offline' })
    try {
      await setDoc(ref, { data: snapshot(), clientId, updatedAt: serverTimestamp() })
      if (!pending) useCloud.setState({ status: 'saved' })
    } catch (e) {
      console.error(e)
      useCloud.setState({ status: 'error' })
    }
  }
  // Edits made with no connection; once back online and uploaded, say so.
  let offlineEdits = false
  const unsubStore = useStore.subscribe((s, prev) => {
    if (applyingRemote) return
    if (s.months === prev.months && s.kinds === prev.kinds && s.goals === prev.goals && s.goalNotes === prev.goalNotes && s.life === prev.life && s.goalAreas === prev.goalAreas && s.sources === prev.sources && s.birthday === prev.birthday && s.yearNotes === prev.yearNotes && s.currency === prev.currency && s.expenses === prev.expenses && s.expenseCats === prev.expenseCats && s.places === prev.places && s.layouts === prev.layouts && s.setupNotes === prev.setupNotes && s.setupFavorites === prev.setupFavorites && s.modes === prev.modes && s.modeData === prev.modeData && s.tasks === prev.tasks && s.forward === prev.forward && s.taskKinds === prev.taskKinds && s.school === prev.school && s.wallet === prev.wallet && s.prefs === prev.prefs) return
    pending = true
    if (!navigator.onLine) offlineEdits = true
    useCloud.setState({ status: navigator.onLine ? 'saving' : 'offline' })
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY)
  })

  // Live updates from the same account on other devices / tabs.
  const unsubRemote = onSnapshot(ref, (snap) => {
    if (snap.metadata.hasPendingWrites || !snap.exists()) return
    const d = snap.data()
    if (d.clientId === clientId) return
    if (!pending) apply(d.data)
    else mergeRemoteSchool(d.data)
  })

  // Don't lose the last edit when the tab is closed or hidden.
  const flush = () => document.visibilityState === 'hidden' && void save()
  const onOnline = () => {
    useCloud.setState((s) => (s.status === 'offline' ? { status: 'saving' } : {}))
    void save()
    // Firebase uploads the edits it kept while offline by itself; wait for that to finish.
    waitForPendingWrites(db!)
      .then(() => {
        if (useCloud.getState().user?.uid !== user.uid) return
        if (!pending) useCloud.setState({ status: 'saved' })
        if (offlineEdits) toast.success('Back online · your offline changes are saved.')
        offlineEdits = false
      })
      .catch(() => {})
  }
  const onOffline = () => useCloud.setState({ status: 'offline' })
  queueSave = () => {
    pending = true
    clearTimeout(timer)
    timer = setTimeout(save, SAVE_DELAY)
  }
  if (schoolAhead) queueSave()
  document.addEventListener('visibilitychange', flush)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)

  stopSync = async () => {
    unsubStore()
    unsubRemote()
    document.removeEventListener('visibilitychange', flush)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    await save()
  }
  useCloud.setState({ ready: true, status: navigator.onLine ? 'saved' : 'offline' })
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
  await stopSync?.()
  stopSync = null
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
