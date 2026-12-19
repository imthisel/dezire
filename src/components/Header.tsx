import { useEffect, useRef, useState } from 'react'
import { Download, Eye, EyeOff, Menu, MoreHorizontal, PanelLeftClose, PanelLeftOpen, RotateCcw, Upload } from 'lucide-react'
import { inNeedsMode, useStore } from '../store'
import { downloadBackup, readBackup, restoreBackup } from '../backup'
import { goHome } from '../nav'
import { toast } from '../toast'
import { AccountMenu, SaveIndicator } from './AccountMenu'
import { CurrencyMenu } from './CurrencyMenu'
import { ModeSwitcher } from './Modes'
import { PremiumBadge } from './Plans'
import { toggleSidebar, useDocked } from './Sidebar'
import { BrandLogo } from './BrandLogo'

export function Header() {
  const docked = useDocked()
  const sidebar = useStore((s) => s.sidebar)
  const symbol = useStore((s) => s.currency.main.symbol)
  const prefs = useStore((s) => s.prefs)
  const masked = useStore((s) => s.device.masked)
  const needs = useStore(inNeedsMode)
  const fileRef = useRef<HTMLInputElement>(null)
  // Tablets and phones give the tools their own rows; with everything hidden those rows go too.
  const anyTool = !prefs.hideCurrency || !prefs.hideBackup || !prefs.hideReset || prefs.privacyButton

  // Phones: money tools and modes have nothing to do with the journal, so its page starts right away.
  const journal = useStore((s) => s.view === 'journal')

  const range = useStore((s) => s.yearRange).replace('-', ' – ')

  function reset() {
    if (confirm('Delete ALL money goals, budgets, items, expenses, life goals, yearly goals, income plans, tasks, year and setup notes and your birthday? You can undo this right after.')) {
      const s = useStore.getState()
      const before = { ...s }
      s.resetAll()
      toast.undo('Everything was cleared.', () => useStore.setState(before))
    }
  }

  const btn =
    'inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm font-medium text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white'

  const tools = (phone: boolean) => (
    <>
      {!phone && !prefs.hideModes && <ModeSwitcher phone={false} />}
      {!prefs.hideCurrency && <CurrencyMenu phone={phone} />}
      {prefs.privacyButton && (
        <button
          className={`${btn} ${masked ? 'border-indigo-400/40 text-indigo-200' : ''} ${phone ? 'h-10 w-10 px-0' : 'w-9 px-0'}`}
          onClick={() => useStore.getState().setDevice({ masked: !masked })}
          title={masked ? 'Show amounts' : 'Hide amounts'}
          aria-label={masked ? 'Show amounts' : 'Hide amounts'}
          aria-pressed={masked}
        >
          {masked ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      )}
      {phone && (!prefs.hideBackup || !prefs.hideReset) && (
        <DataMenu backup={!prefs.hideBackup} clear={!prefs.hideReset} onImport={() => fileRef.current?.click()} onClear={reset} btn={btn} />
      )}
      {!phone && !prefs.hideBackup && (
        <>
      <button className={`${btn} ${phone ? 'h-10 w-10 px-0' : ''}`} onClick={downloadBackup} title="Download a backup of all your data" aria-label="Export backup">
        <Download className="h-4 w-4" /> {!phone && <span className="hidden min-[1400px]:inline">Export</span>}
      </button>
      <button className={`${btn} ${phone ? 'h-10 w-10 px-0' : ''}`} onClick={() => fileRef.current?.click()} title="Restore from a backup file" aria-label="Import backup">
        <Upload className="h-4 w-4" /> {!phone && <span className="hidden min-[1400px]:inline">Import</span>}
      </button>
        </>
      )}
      {!phone && !prefs.hideReset && (
        <button
          className={`${btn} hover:border-red-500/40 hover:text-red-300 ${phone ? 'h-10 w-10 px-0' : ''}`}
          onClick={reset}
          title="Clear everything"
          aria-label="Clear everything"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      )}
    </>
  )

  return (
    <header className="mx-auto max-w-[1440px] px-4 pb-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:py-6 lg:px-8">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            onClick={() => toggleSidebar(docked)}
            title={docked && sidebar ? 'Hide sidebar' : 'Show sidebar'}
            aria-label={docked && sidebar ? 'Hide sidebar' : 'Show sidebar'}
            className="-ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-xl text-zinc-400 transition hover:bg-white/5 hover:text-white"
          >
            {docked && sidebar ? <PanelLeftClose className="h-5 w-5" /> : docked ? <PanelLeftOpen className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <a
            href="/"
            onClick={goHome}
            title="Go to Overview"
            className="flex min-w-0 items-center gap-2.5 rounded-2xl transition sm:gap-3 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          >
          <BrandLogo className="h-9 w-9 drop-shadow-[0_6px_18px_rgb(58_109_240/0.3)] sm:h-11 sm:w-11" />
          <div className="min-w-0">
            <h1 className="text-base font-bold leading-tight tracking-tight text-white sm:text-xl">Dizayr</h1>
            <p className="truncate text-xs text-zinc-400">
              {/* Short on phones, where the full line was cut off mid-year (the currency is in the button just below). */}
              <span className="sm:hidden">{needs ? `${symbol} everyday budget` : `${range.replace(/ /g, '')} plan`}</span>
              <span className="hidden sm:inline">{needs ? <>Everyday budget in {symbol}</> : <>Goals, budgets &amp; net worth in {symbol} · {range}</>}</span>
            </p>
          </div>
          </a>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-2 2xl:flex">{tools(false)}</div>
          <PremiumBadge />
          <SaveIndicator />
          <AccountMenu />
        </div>
      </div>

      {/* Tablets and laptops: the tools don't fit beside the logo, so they get their own row */}
      {(anyTool || !prefs.hideModes) && <div className="mt-4 hidden flex-wrap items-center justify-end gap-2 sm:flex 2xl:hidden">{tools(false)}</div>}
      {anyTool && !journal && <div className="mt-3 flex items-center gap-2 sm:hidden">{tools(true)}</div>}
      {/* Phones: the mode in use, on its own row so the name has room */}
      {!prefs.hideModes && !journal && (
        <div className={`${anyTool ? 'mt-2' : 'mt-3'} flex sm:hidden`}>
          <ModeSwitcher phone />
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void readBackup(f).then((info) => info && restoreBackup(info.data))
          e.target.value = ''
        }}
      />
    </header>
  )
}

/** Phones: Export, Import and Clear everything behind one button, so the header row isn't a wall of icons. */
function DataMenu({ backup, clear, onImport, onClear, btn }: { backup: boolean; clear: boolean; onImport: () => void; onClear: () => void; btn: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  const act = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  const row = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition active:bg-white/[0.08]'
  return (
    <div ref={root} className="relative shrink-0">
      <button
        className={`${btn} h-10 w-10 px-0 ${open ? 'border-indigo-400/50 text-white' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Backup and data"
        title="Backup and data"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="animate-menu absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-white/10 bg-[#0e1016] p-1.5 shadow-2xl shadow-black/60">
          {backup && (
            <>
              <button role="menuitem" className={`${row} text-zinc-200`} onClick={act(downloadBackup)}>
                <Download className="h-4 w-4 text-zinc-400" /> Export backup
              </button>
              <button role="menuitem" className={`${row} text-zinc-200`} onClick={act(onImport)}>
                <Upload className="h-4 w-4 text-zinc-400" /> Import backup
              </button>
            </>
          )}
          {clear && (
            <>
              {backup && <div className="mx-2 my-1 h-px bg-white/[0.06]" />}
              <button role="menuitem" className={`${row} text-red-300`} onClick={act(onClear)}>
                <RotateCcw className="h-4 w-4" /> Clear everything
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
