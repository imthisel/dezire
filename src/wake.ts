/**
 * Noticing when an open tab is being looked at again: switched back to, its window clicked, brought back by the browser,
 * or the computer waking from sleep with the tab still on screen (which the browser doesn't announce).
 */

/** Away at least this long: the live connection may well have been cut without saying so. */
const LONG = 30_000
/** Not more often than this for quick switches back and forth. */
const GAP = 10_000
/** While it stays on screen, untouched: now and then too. */
const EVERY = 3 * 60_000
const TICK = 5_000

/** Calls `fn` each time (`long`: after a while away, or asleep). Returns how to stop. */
export function onReturn(fn: (long: boolean) => void) {
  let last = Date.now()
  let tick = Date.now()
  let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0

  const go = (long: boolean) => {
    if (document.visibilityState === 'hidden') return
    if (!long && Date.now() - last < GAP) return
    last = Date.now()
    fn(long)
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    const long = hiddenAt > 0 && Date.now() - hiddenAt > LONG
    hiddenAt = 0
    // A hidden tab's timer runs slowly: that isn't the computer sleeping.
    tick = Date.now()
    go(long)
  }
  const onFocus = () => go(false)
  const onPageShow = (e: PageTransitionEvent) => e.persisted && go(true)
  const timer = setInterval(() => {
    const now = Date.now()
    // The clock jumped while on screen: the computer was asleep.
    const slept = !hiddenAt && now - tick > LONG
    tick = now
    if (slept) go(true)
    else if (now - last >= EVERY) go(false)
  }, TICK)

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('focus', onFocus)
  window.addEventListener('pageshow', onPageShow)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('focus', onFocus)
    window.removeEventListener('pageshow', onPageShow)
  }
}
