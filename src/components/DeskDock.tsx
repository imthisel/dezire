import { useEffect, useState, type ButtonHTMLAttributes } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { useStore } from '../store'
import { CopyModeModal, ModesModal } from './Modes'
import { openTab, useTabBar } from './MobileNav'
import { TAB_LOOK, editTabBar, moveTab } from './TabBarEditor'
import { DropLine } from './DropLine'
import { useDragId, useSortable } from '../sortable'
import type { TabId } from '../lib/prefs'

/**
 * The phone's tab bar on bigger screens: a small dock at the bottom, centred on the page, with the same tabs
 * (Settings → Layout → Dock on computers, off at first). Icons only, the open page with its name; Alt + 1…9 opens them too.
 * While it's shown it sets `--dock` on the page, so bars that sit at the bottom (copy, selection) move up above it.
 */
export function DeskDock() {
  const on = useStore((s) => s.prefs.dock)
  const sidebar = useStore((s) => s.sidebar)
  const { tabs, isOn } = useTabBar()
  const [modal, setModal] = useState<null | 'needs' | 'copy'>(null)
  const shown = on && tabs.length > 0
  // Hold a tab and drag it left or right to put it anywhere in the dock.
  const drag = useDragId()

  useEffect(() => {
    if (!shown) return
    const root = document.documentElement
    root.style.setProperty('--dock', '3.75rem')
    return () => void root.style.removeProperty('--dock')
  }, [shown])

  // Alt + 1…9: the tab in that place.
  useEffect(() => {
    if (!shown) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || useStore.getState().modal) return
      const n = /^Digit([1-9])$/.exec(e.code)?.[1]
      const id = n ? tabs[Number(n) - 1] : undefined
      if (!id) return
      e.preventDefault()
      openTab(id, () => setModal('needs'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown, tabs])

  return (
    <>
      {shown && (
        <div
          className={`pointer-events-none fixed inset-x-0 bottom-3 z-30 hidden justify-center px-4 transition-[padding] duration-200 ease-out print:hidden sm:flex ${sidebar ? 'lg:pl-[17rem]' : ''}`}
        >
          <nav
            aria-label="Quick tabs"
            className="animate-rise pointer-events-auto flex items-center gap-0.5 rounded-2xl border border-white/[0.08] bg-[#0b0c11]/80 p-1 opacity-80 shadow-xl shadow-black/40 backdrop-blur-xl transition-opacity duration-200 focus-within:opacity-100 hover:opacity-100"
          >
            {tabs.map((id, i) => {
              const t = TAB_LOOK[id]
              const name = t.name ?? t.label
              const current = isOn(id)
              return (
                <DockTab
                  key={id}
                  id={id}
                  index={i}
                  tabs={tabs}
                  drag={drag}
                  onClick={() => openTab(id, () => setModal('needs'))}
                  aria-current={current ? 'page' : undefined}
                  aria-label={name}
                  aria-keyshortcuts={i < 9 ? `Alt+${i + 1}` : undefined}
                  className={`group relative flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 ${
                    current ? 'bg-indigo-500/15 px-3 text-indigo-200' : 'w-9 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                  }`}
                >
                  <t.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={current ? 2.3 : 2} />
                  {current && <span className="animate-fade whitespace-nowrap">{name}</span>}
                  {!current && !drag.dragId && <Tip label={name} keys={i < 9 ? `Alt ${i + 1}` : undefined} />}
                </DockTab>
              )
            })}
            <span aria-hidden className="mx-1 h-5 w-px bg-white/[0.08]" />
            <button
              onClick={editTabBar}
              aria-label="Edit tabs"
              className="group relative grid h-9 w-7 place-items-center rounded-xl text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <Tip label="Edit tabs" />
            </button>
          </nav>
        </div>
      )}
      {modal === 'needs' && <ModesModal startAdding="needs" onCopy={() => setModal('copy')} onClose={() => setModal(null)} />}
      {modal === 'copy' && <CopyModeModal onClose={() => setModal(null)} />}
    </>
  )
}

/** One tab in the dock: a button that can also be held and dragged along the dock to move it. */
function DockTab({ id, index, tabs, drag, className, children, ...rest }: {
  id: TabId
  index: number
  tabs: TabId[]
  drag: ReturnType<typeof useDragId>
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const sort = useSortable({ id, index, ids: () => tabs, ...drag, onMove: (x, to) => moveTab(x, to, tabs), axis: 'x' })
  return (
    <button {...rest} {...sort.zone} {...sort.handle('button')} className={`${className} ${sort.dragging ? 'opacity-30' : ''}`}>
      <DropLine at={sort.dropAt} axis="x" />
      {children}
    </button>
  )
}

/** A small label above a dock button, on hover or keyboard focus. */
function Tip({ label, keys }: { label: string; keys?: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 translate-y-1 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#14161f] px-2 py-1 text-[11px] font-medium text-zinc-200 opacity-0 shadow-lg shadow-black/40 transition duration-150 group-hover:translate-y-0 group-hover:opacity-100 group-hover:delay-300 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
    >
      {label}
      {keys && <kbd className="rounded bg-white/[0.07] px-1 font-sans text-[10px] text-zinc-500">{keys}</kbd>}
    </span>
  )
}
