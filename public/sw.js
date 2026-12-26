/*
 * Makes Dizayr open with no internet. Caches the app itself (page, scripts, styles, fonts).
 * Your data is handled separately by Firebase, which keeps it on the device and uploads offline edits
 * as soon as you're back online.
 *
 * - The page: tries the network first (so new versions show up), falls back to the saved copy after a few seconds
 *   or when offline.
 * - Built files in /assets/: their names change with every version, so a saved copy is always right.
 * - Fonts and other files: served from the saved copy and refreshed in the background.
 * Firebase (sign-in, data) is never touched here.
 */

const SHELL = 'dizayr-shell-v2'
const RUNTIME = 'dizayr-runtime-v2'
const PAGE = '/'
// Found by address alone: a "Vary" header would otherwise hide a saved script from the page asking for it.
const SAVED = { ignoreVary: true }
const NETWORK_WAIT = 2500

self.addEventListener('install', (event) => {
  event.waitUntil(saveShell().catch(() => {}))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== RUNTIME) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

// "Update now" in the app: save the newest version first, so the reload opens it even on a slow connection.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'update') return
  event.waitUntil(
    saveShell()
      .catch(() => {})
      .then(() => event.ports[0]?.postMessage('done')),
  )
})

// Clicking a reminder (see src/reminders.ts): back to the app, opening it if it's closed.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (open[0]) return open[0].focus()
      return self.clients.openWindow(PAGE)
    })(),
  )
})

/** Files the page needs, read from its HTML. */
const assetsIn = (html) =>
  [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('/__/') && !u.startsWith('//'))

/**
 * Saves the page and everything it loads; drops built files the new page no longer uses.
 * The page is only saved once every built file it needs is: a half-finished download (the connection dropped) keeps the
 * previous version, which still opens, instead of a page whose files are missing.
 */
async function saveShell(res) {
  const page = res ?? (await fetch(PAGE, { cache: 'no-store' }))
  if (!page.ok || page.redirected) return
  const html = await page.clone().text()
  if (!/<div id="root">/.test(html)) return // not the app's page (an error page, a captive Wi-Fi portal…)
  const cache = await caches.open(SHELL)
  const urls = assetsIn(html)
  const got = await Promise.all(urls.map((u) => cache.match(u, SAVED).then((hit) => !!hit || cache.add(u).then(() => true)).catch(() => !u.startsWith('/assets/'))))
  if (got.includes(false)) return
  await cache.put(PAGE, page)
  await saveFonts(html).catch(() => {})
  const keep = new Set(urls.map((u) => new URL(u, self.location.origin).href))
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (path.startsWith('/assets/') && !keep.has(req.url)) await cache.delete(req)
  }
}

/** The fonts too, so the first time offline already looks right. Only the files for Latin letters; others are kept as they're used. */
async function saveFonts(html) {
  const href = /href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, '&')
  if (!href) return
  const cache = await caches.open(RUNTIME)
  const hit = await cache.match(href, SAVED)
  const res = hit && hit.type !== 'opaque' ? hit : await fetch(href)
  if (!res.ok) return
  const css = await res.clone().text()
  if (res !== hit) await cache.put(href, res)
  const files = new Set([...css.matchAll(/\/\* latin \*\/[^}]*?url\((https:[^)]+)\)/g)].map((m) => m[1]))
  await Promise.all([...files].map(async (u) => (await cache.match(u, SAVED)) || cache.add(u)))
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/__/')) return // Firebase sign-in
    if (url.pathname === '/version.json' || url.pathname.startsWith('/api/')) return // always fresh
    if (req.mode === 'navigate') return event.respondWith(page(req))
    if (url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(req, SHELL))
    return event.respondWith(staleWhileRevalidate(req, RUNTIME, event))
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    return event.respondWith(staleWhileRevalidate(req, RUNTIME, event))
  }
})

/** The page: network first (with a time limit, for weak connections), then the saved copy. */
async function page(req) {
  const cache = await caches.open(SHELL)
  // No connection at all: the saved copy at once.
  if (!self.navigator.onLine) {
    const saved = await cache.match(PAGE, SAVED)
    if (saved) return saved
  }
  const network = fetch(req).then((res) => {
    // The legal pages are the app's page with their own title: the one kept for offline is always the home page.
    const legal = /^\/(terms|privacy|refunds)\/?$/.test(new URL(req.url).pathname)
    if (res.ok) saveShell(legal ? undefined : res.clone()).catch(() => {})
    return res
  })
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT))
  try {
    const res = await Promise.race([network, timeout])
    // A server error with a saved copy to fall back on: the saved copy.
    if (res && (res.ok || !(await cache.match(PAGE, SAVED)))) return res
  } catch {
    // offline
  }
  const saved = await cache.match(PAGE, SAVED)
  if (saved) {
    network.catch(() => {})
    return saved
  }
  return network // nothing saved yet: keep waiting for the network
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name)
  const hit = await cache.match(req, SAVED)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok) cache.put(req, res.clone())
  return res
}

async function staleWhileRevalidate(req, name, event) {
  const cache = await caches.open(name)
  const hit = await cache.match(req, SAVED)
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone())
      return res
    })
    .catch(() => undefined)
  if (hit) {
    event.waitUntil(fresh)
    return hit
  }
  return (await fresh) ?? Response.error()
}
