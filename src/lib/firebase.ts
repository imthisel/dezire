import { initializeApp } from 'firebase/app'
import { type Auth, browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import { disableNetwork, enableNetwork, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, runTransaction, type DocumentReference, type DocumentSnapshot } from 'firebase/firestore'

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname)

/** Values come from .env.local (locally) or the hosting provider's environment variables. */
const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  // When deployed, sign-in runs through this site's own /__/auth (passed through to Firebase by worker/index.ts).
  // Mobile browsers partition storage per site, so a sign-in on firebaseapp.com loses its state
  // ("missing initial state") when it comes back here.
  authDomain: isLocal ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN : location.host,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const firebaseConfigured = Object.values(config).every(Boolean)

const app = firebaseConfigured ? initializeApp(config) : null

/**
 * Stays signed in on this device until you sign out: the sign-in is kept in the browser's lasting storage
 * (IndexedDB, or localStorage where that isn't available), never only for the open tab.
 */
const signedInHere = (() => {
  try {
    return localStorage.getItem('dizayr-school-owner') !== null
  } catch {
    return false
  }
})()
/**
 * Opening never waits on the connection. Firebase checks a kept sign-in with the server before saying who's signed in:
 * here it's told there's no answer, so the sign-in is kept as it is when offline, and the check is done right after
 * (see startCloud). The data itself is always guarded by the server.
 */
const realFetch = globalThis.fetch
// (Not where Google comes back to, /auth: signing in there needs these answers.)
if (app && signedInHere && location.pathname !== '/auth') {
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    // Once it's known who is signed in, everything goes through (the data needs a valid sign-in straight away).
    if (auth?.currentUser || !/\/(identitytoolkit|securetoken)\.googleapis\.com\//.test(url)) return realFetch.call(globalThis, input, init)
    return Promise.reject(new TypeError('Checked after opening'))
  }
}
export const auth: Auth | null = app
  ? initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      // Its helper page is loaded at the start on phones and Safari, which also holds up opening: only when not signed in
      // here yet, to have it ready for the sign-in (cloud.ts passes it along whenever it's needed).
      ...(signedInHere ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
    })
  : null
if (auth && signedInHere) void auth.authStateReady().finally(() => (globalThis.fetch = realFetch))
export const popupResolver = browserPopupRedirectResolver
export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

/** Firestore with an offline cache, so edits made without internet are kept and uploaded later. */
export const db = app
  ? initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    })
  : null

/** `p`, or an error like the cloud's own ("deadline-exceeded") when there's no answer within `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, no) => {
    t = setTimeout(() => no(Object.assign(new Error('No answer from the server'), { code: 'deadline-exceeded' })), ms)
  })
  return Promise.race([p, late]).finally(() => clearTimeout(t))
}

/**
 * A document straight from the server. Firebase's own getDocFromServer doesn't do this while the document is also being
 * listened to: it answers with what the live connection last said, so a connection that went dead without saying so
 * is never found out. A transaction's read is a request of its own (stopped after the read: nothing is written).
 */
export async function readFresh(ref: DocumentReference): Promise<DocumentSnapshot> {
  let snap: DocumentSnapshot | undefined
  const enough = new Error('Read')
  await withTimeout(
    runTransaction(ref.firestore, async (tx) => {
      snap = await tx.get(ref)
      throw enough
    }),
    10_000,
  ).catch((e) => {
    if (e !== enough) throw e
  })
  return snap!
}

let reconnecting: Promise<void> | null = null
/** Drops the live connection and opens a new one: everything listened to picks up whatever it missed. */
export function reconnect(): Promise<void> {
  if (!db) return Promise.resolve()
  return (reconnecting ??= disableNetwork(db)
    .catch(() => {})
    .then(() => enableNetwork(db!))
    .catch((e) => console.error(e))
    .finally(() => (reconnecting = null)))
}
