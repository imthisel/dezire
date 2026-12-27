import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { applyUpdate } from '../appUpdate'

/*
 * When something on screen breaks, React takes away everything up to the nearest boundary; with none, that's the whole
 * app, leaving a black screen. So each page, dialog and part of the frame has its own: only what broke is replaced, and
 * the rest keeps working.
 */

interface Props {
  children: ReactNode
  /** What broke, for the console */
  name: string
  /** Shown instead (`retry` draws the children again). Nothing when left out. */
  fallback?: (retry: () => void) => ReactNode
  /** A new value tries the children again, e.g. the page that's open. */
  resetKey?: unknown
}

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`[${this.props.name}] stopped working`, error, info.componentStack)
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.retry()
  }

  retry = () => this.setState({ failed: false })

  render() {
    if (!this.state.failed) return this.props.children
    return this.props.fallback?.(this.retry) ?? null
  }
}

/** A page or the inside of a dialog that broke: says so, with ways on. */
function Broken({ what, retry }: { what: string; retry: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center">
      <AlertTriangle className="mx-auto h-6 w-6 text-amber-300" />
      <p className="mt-3 text-base font-semibold text-white">{what} ran into a problem</p>
      <p className="mt-1 text-sm text-zinc-400">The rest of Dizayr still works. Try again, or reload to get the latest version.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button onClick={retry} className="h-10 rounded-xl bg-indigo-500 px-5 text-sm font-semibold text-white transition hover:bg-indigo-400">
          Try again
        </button>
        <button onClick={() => void applyUpdate()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 px-4 text-sm text-zinc-300 transition hover:bg-white/5 hover:text-white">
          <RefreshCw className="h-4 w-4" /> Reload
        </button>
      </div>
    </div>
  )
}

/** Around a page. */
export function PageBoundary({ children, name, resetKey }: { children: ReactNode; name: string; resetKey?: unknown }) {
  return (
    <ErrorBoundary name={name} resetKey={resetKey} fallback={(retry) => <Broken what="This page" retry={retry} />}>
      {children}
    </ErrorBoundary>
  )
}

/** Around what's inside a dialog, so it can still be closed. */
export function DialogBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary name="dialog" fallback={(retry) => <Broken what="This window" retry={retry} />}>
      {children}
    </ErrorBoundary>
  )
}

/** For a dialog that couldn't open at all: `onFail` closes it. */
export function CloseOnFail({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [])
  return null
}

/** Around everything: the last resort. Plain styles, so it shows even if the app's own didn't load. */
export function AppBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      name="app"
      fallback={() => (
        <div role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#07080c', color: '#f4f4f5', fontFamily: 'Inter, system-ui, sans-serif', textAlign: 'center' }}>
          <div>
            <p style={{ fontSize: 18, fontWeight: 600 }}>Dizayr ran into a problem</p>
            <p style={{ margin: '8px 0 20px', fontSize: 14, color: '#a1a1aa' }}>Reload to open it again with the latest version.</p>
            <button onClick={() => void applyUpdate()} style={{ height: 40, padding: '0 20px', borderRadius: 12, border: 0, background: '#6366f1', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              Reload
            </button>
          </div>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}
