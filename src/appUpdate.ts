import { create } from './lib/createStore'
import { toast } from './toast'
import { live } from './lib/prefs'

/**
 * Installing Dizayr as an app, and keeping it up to date.
 *
 * - Every deploy has a version (the commit it was built from), written into the app and into /version.json.
 *   The app compares the two when it opens, when it comes back to the screen, and every 15 minutes. When the site has a
 *   newer version than the one running (e.g. the app was left open, or opened offline):
 *   - just opened and not touched yet, or back on screen after a while: it updates by itself (unsaved changes are saved
 *     first), so an installed app never keeps running an old version;
 *   - in the middle of something: it offers "Update now" instead of interrupting. With Settings → Help & support → Update
 *     automatically on, there's no offer: it waits for a quiet moment (see `watchForQuiet`) and updates then.
 * - A file of an old version that's no longer on the site (after a deploy) reloads into the new version.
 * - After an update, a short "Dizayr was updated" note confirms it (inside the app only, not on the About page).
 * - Install: browsers that can install (Chrome, Edge, Android…) hand over an install prompt, kept here for the
 *   Download buttons; elsewhere (iPhone, Safari, Firefox) the buttons show the steps instead.
 * Saved data is untouched by all of this: it lives in the account and in this browser's storage, as before.
 */

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

export type Platform = 'ios' | 'android' | 'desktop'

interface AppState {
  /** The version running now */
  version: string
  builtAt: string
  /** A newer version is on the site */
  update: { version: string; builtAt: string } | null
  /** Hidden for now ("Later"); shown again on the next check that finds an update */
  snoozed: boolean
  checking: boolean
  /** Running as an installed app (its own window / home screen icon) */
  installed: boolean
  /** The browser offered to install (one tap) */
  canInstall: boolean
  /** The "how to install" window is open */
  guideOpen: boolean
}

export const useApp = create<AppState>(() => ({
  version: __APP_VERSION__,
  builtAt: __APP_BUILT__,
  update: null,
  snoozed: false,
  checking: false,
  installed: false,
  canInstall: false,
  guideOpen: false,
}))

let installPrompt: InstallPrompt | null = null
const SEEN = 'dizayr-app-version'
const EVERY = 15 * 60_000
/** Updating by itself: within this long of opening (before anything is touched), or back after this long away. */
const FRESH = 20_000
const AWAY = 60_000
/** The version an automatic update last went to in this tab, so it's never tried twice for the same version (no loops). */
const TRIED = 'dizayr-auto-update'
const openedAt = Date.now()
let touched = false
let hiddenAt = 0

/** Saves what's left before an update reloads (set by cloud.ts, which can't be imported here). */
/** Saves to finish before an update reloads the app (the plan, the journal). */
const beforeUpdates: (() => Promise<void>)[] = []
export const setBeforeUpdate = (fn: () => Promise<void>) => {
  beforeUpdates.push(fn)
}
const beforeUpdate = () => Promise.all(beforeUpdates.map((fn) => fn().catch(() => {}))).then(() => undefined)

export const platform = (): Platform => {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return 'desktop'
}

const standalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: window-controls-overlay)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Starts watching for installs and updates. Call once at start-up. */
export function startApp() {
  useApp.setState({ installed: standalone() })
  matchMedia('(display-mode: standalone)').addEventListener?.('change', () => useApp.setState({ installed: standalone() }))

  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep the browser's offer for the Download buttons instead of its own banner.
    e.preventDefault()
    installPrompt = e as InstallPrompt
    useApp.setState({ canInstall: true })
  })
  window.addEventListener('appinstalled', () => {
    installPrompt = null
    useApp.setState({ canInstall: false, installed: true, guideOpen: false })
    toast.success('Dizayr is installed. Open it from your home screen or apps.')
  })

  if (__APP_VERSION__ === 'dev') return

  // Just updated: say so (not on the very first visit, and not on the About page, where it means nothing to visitors).
  try {
    const seen = localStorage.getItem(SEEN)
    if (seen && seen !== __APP_VERSION__)
      setTimeout(() => {
        if (!document.querySelector('.about')) toast.success('Dizayr was updated to the latest version.')
      }, 1200)
    localStorage.setItem(SEEN, __APP_VERSION__)
  } catch {
    // Not remembered; fine.
  }

  // Once anything is touched, an update waits to be asked for (until the app is away for a while).
  for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => (touched = true), { once: true, capture: true, passive: true })

  void checkForUpdate()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    const away = hiddenAt > 0 && Date.now() - hiddenAt > AWAY
    hiddenAt = 0
    void checkForUpdate(false, away)
  })
  window.addEventListener('online', () => void checkForUpdate())
  setInterval(() => document.visibilityState === 'visible' && void checkForUpdate(), EVERY)
  watchForQuiet()
}

/**
 * A file of the running version that isn't on the site any more (a newer version was deployed while this one was open,
 * or opened from this device's copy): reload into the new version instead of breaking. Once per tab, so it can't loop.
 */
export function recoverFromMissingFiles() {
  addEventListener('vite:preloadError', (e) => {
    try {
      if (sessionStorage.getItem('dizayr-reloaded-for-files') === __APP_VERSION__) return
      sessionStorage.setItem('dizayr-reloaded-for-files', __APP_VERSION__)
    } catch {
      return
    }
    e.preventDefault()
    void beforeUpdate()
      .catch(() => {})
      .finally(() => location.reload())
  })
}

/** Nothing is open that an update would interrupt (a window, a menu, typing). */
const quiet = () => !document.querySelector('[role="dialog"], [aria-modal="true"]') && !(document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLSelectElement)

/** May update without asking: just opened and untouched, or back after a while away, with nothing open. Never twice for one version. */
function mayUpdateBySelf(to: string, away: boolean) {
  if (!quiet()) return false
  if (!away && (touched || Date.now() - openedAt > FRESH)) return false
  return firstTry(to)
}

/** Whether `to` hasn't been updated to by itself yet in this tab (and from now on it has). */
function firstTry(to: string) {
  try {
    if (sessionStorage.getItem(TRIED) === to) return false
    sessionStorage.setItem(TRIED, to)
    return true
  } catch {
    return false
  }
}

// ---- Update automatically (the setting) ----

/** Nobody has touched anything for this long: a quiet moment. Longer with the cursor in the journal, where you may be thinking. */
const IDLE = 30_000
const IDLE_WRITING = 5 * 60_000

/** With the setting on, updates to a waiting version once nothing is going on, or while the app is out of sight. */
function watchForQuiet() {
  let lastUsed = Date.now()
  /** Boxes typed in since the app was opened: what's in them may not be saved yet, so they have to be empty or gone. */
  const typed = new Set<HTMLInputElement | HTMLTextAreaElement>()
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove', 'scroll'] as const)
    addEventListener(type, () => (lastUsed = Date.now()), { capture: true, passive: true })
  addEventListener(
    'input',
    (e) => {
      const el = e.target
      if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file)$/.test(el.type))) typed.add(el)
    },
    true,
  )

  const safe = () => {
    // Only in the planner itself: not while signing in, on the About page, or with a window or the checkout open.
    if (!document.querySelector('main[data-view]') || document.querySelector('[role="dialog"], [aria-modal="true"], iframe[class*="paddle"]')) return false
    for (const el of typed) {
      if (!el.isConnected) typed.delete(el)
      else if (el.value.trim()) return false
    }
    if (document.visibilityState === 'hidden') return true
    const writing = document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable
    return Date.now() - lastUsed > (writing ? IDLE_WRITING : IDLE)
  }

  setInterval(() => {
    const { update } = useApp.getState()
    if (live.autoUpdate && update && navigator.onLine && safe() && firstTry(update.version)) void applyUpdate()
  }, 5000)
}

/**
 * Asks the site which version is newest. `manual`: from the Check for updates button, so it always answers.
 * `away`: back on screen after a while, so it may update by itself.
 */
export async function checkForUpdate(manual = false, away = false) {
  if (__APP_VERSION__ === 'dev') {
    if (manual) toast.notice('Updates are checked on the live site, not while developing.')
    return
  }
  if (!navigator.onLine) {
    if (manual) toast.notice('You’re offline. Dizayr will check for updates when you’re back online.')
    return
  }
  useApp.setState({ checking: true })
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) throw new Error(String(res.status))
    const latest = (await res.json()) as { version: string; builtAt: string }
    const newer = latest.version && latest.version !== __APP_VERSION__
    useApp.setState({ update: newer ? latest : null, snoozed: newer && !manual ? useApp.getState().snoozed : false })
    if (manual && !newer) toast.notice('You’re on the latest version.')
    if (newer && !manual && mayUpdateBySelf(latest.version, away)) await applyUpdate()
  } catch {
    if (manual) toast.error('Couldn’t check for updates. Try again in a moment.')
  } finally {
    useApp.setState({ checking: false })
  }
}

/**
 * Opens the newest version: saves any unsaved changes first (they're also kept on this device either way), saves the new
 * version for offline (so even a slow connection opens it), then reloads.
 */
export async function applyUpdate() {
  await Promise.race([beforeUpdate().catch(() => {}), new Promise((r) => setTimeout(r, 5000))])
  const sw = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  const worker = sw?.active
  if (worker) {
    await new Promise<void>((resolve) => {
      const ch = new MessageChannel()
      ch.port1.onmessage = () => resolve()
      worker.postMessage({ type: 'update' }, [ch.port2])
      setTimeout(resolve, 6000)
    })
    await sw.update().catch(() => {})
  }
  location.reload()
}

export const snoozeUpdate = () => useApp.setState({ snoozed: true })

/** Download / Install: the browser's own install window when it offers one, otherwise the steps for this device. */
export async function installApp() {
  if (installPrompt) {
    const p = installPrompt
    installPrompt = null
    useApp.setState({ canInstall: false })
    await p.prompt()
    const { outcome } = await p.userChoice
    if (outcome === 'dismissed') {
      // It can only be used once; the browser offers a new one later.
      toast.info('No problem. You can install Dizayr any time from here.')
    }
    return
  }
  useApp.setState({ guideOpen: true })
}

export const closeGuide = () => useApp.setState({ guideOpen: false })
