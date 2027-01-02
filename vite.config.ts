import { execSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Which version of the app this is: the commit it was built from (Cloudflare's builds give it on every deploy), so each push is a new
 * version. Written into the app and into /version.json, which the app checks to offer the update (see src/appUpdate.ts).
 */
function commit() {
  // Only a real commit id counts: a branch name such as "main" would be the same on every build, and the app would never
  // see a new version. Failing both, the build time, which is different every time.
  const sha = (v: string | undefined) => (v && /^[0-9a-f]{7,40}$/i.test(v.trim()) ? v.trim().slice(0, 7).toLowerCase() : null)
  let git: string | undefined
  try {
    git = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()
  } catch {
    // not a git checkout
  }
  return sha(process.env.WORKERS_CI_COMMIT_SHA) ?? sha(git) ?? Date.now().toString(36)
}
const version = commit()
const builtAt = new Date().toISOString()

const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, builtAt }) })
  },
})

/**
 * /terms, /privacy and /refunds are the app's page with their own title, description and address, so search engines
 * don't take them for copies of the home page (Cloudflare serves terms.html at /terms).
 */
const LEGAL_HEADS = {
  terms: ['Terms of Service', 'The terms for using Dizayr: accounts, the free trial, subscriptions, Lifetime access and cancelling.'],
  privacy: ['Privacy Policy', 'What Dizayr keeps about you, where it is stored, who can see it, and how to download or delete it.'],
  refunds: ['Refund Policy', 'How refunds work at Dizayr: a 14-day money-back guarantee, and how to ask for one.'],
} as const

const legalPages = (): Plugin => ({
  name: 'legal-pages',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const index = bundle['index.html']
    if (index?.type !== 'asset') throw new Error('legal-pages: no index.html in the build')
    const html = String(index.source)
    for (const [path, [title, text]] of Object.entries(LEGAL_HEADS)) {
      let page = html
      const swap = (from: RegExp, to: string) => {
        if (!from.test(page)) throw new Error(`legal-pages: ${from} isn't in index.html any more`)
        page = page.replace(from, to)
      }
      swap(/<title>[^<]*<\/title>/, `<title>${title} · Dizayr</title>`)
      swap(/(<meta name="description" content=")[^"]*/, `$1${text}`)
      swap(/(<link rel="canonical" href=")[^"]*/, `$1https://dizayr.com/${path}`)
      swap(/(<meta property="og:url" content=")[^"]*/, `$1https://dizayr.com/${path}`)
      swap(/(<meta property="og:title" content=")[^"]*/, `$1${title} · Dizayr`)
      swap(/(<meta property="og:description" content=")[^"]*/, `$1${text}`)
      this.emitFile({ type: 'asset', fileName: `${path}.html`, source: page })
    }
  },
})

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), versionFile(), legalPages()],
  define: {
    __APP_VERSION__: JSON.stringify(command === 'build' ? version : 'dev'),
    __APP_BUILT__: JSON.stringify(builtAt),
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries apart from the app: they rarely change, so an update only downloads the app's own file again.
        codeSplitting: {
          groups: [
            { name: 'firebase', test: /node_modules[\\/](@firebase|firebase|idb)[\\/]/ },
            { name: 'vendor', test: /node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  // Always the same address: each address (localhost:5173, localhost:5174…) keeps its own sign-in,
  // so a different port would mean signing in again. If 5173 is taken, it says so instead of moving.
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}))
