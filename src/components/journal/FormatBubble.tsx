import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Baseline, Bold, ChevronDown, Eraser, Highlighter, Italic, Strikethrough, Underline, type LucideIcon } from 'lucide-react'

/**
 * The formatting bar of the journal: it only shows over selected text, in any writing area or heading of the journal
 * (anything marked `data-rich`). `data-rich="block"` areas also get Normal / Heading / Subheading.
 */

const TEXT_COLORS = [
  ['Default', ''],
  ['White', '#ffffff'],
  ['Grey', '#a1a1aa'],
  ['Red', '#f87171'],
  ['Orange', '#fb923c'],
  ['Yellow', '#facc15'],
  ['Green', '#4ade80'],
  ['Teal', '#2dd4bf'],
  ['Blue', '#60a5fa'],
  ['Violet', '#a78bfa'],
  ['Pink', '#f472b6'],
] as const
const HIGHLIGHTS = [
  ['None', 'transparent'],
  ['Yellow', 'rgba(250, 204, 21, 0.35)'],
  ['Orange', 'rgba(251, 146, 60, 0.35)'],
  ['Red', 'rgba(248, 113, 113, 0.35)'],
  ['Green', 'rgba(74, 222, 128, 0.3)'],
  ['Blue', 'rgba(96, 165, 250, 0.35)'],
  ['Violet', 'rgba(167, 139, 250, 0.35)'],
  ['Pink', 'rgba(244, 114, 182, 0.35)'],
] as const
const SIZES = [
  ['Small', '2', 13],
  ['Normal', '3', 15],
  ['Large', '5', 20],
  ['Huge', '6', 26],
] as const
const BLOCKS = [
  ['Normal text', '<div>', 'text-[14px]'],
  ['Heading', '<h2>', 'text-[17px] font-bold'],
  ['Subheading', '<h3>', 'text-[15px] font-semibold'],
] as const

type Panel = null | 'size' | 'color' | 'hl' | 'block'

const coarse = () => window.matchMedia('(pointer: coarse)').matches

export function FormatBubble() {
  const [at, setAt] = useState<{ x: number; y: number; below: boolean; block: boolean } | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [states, setStates] = useState({ bold: false, italic: false, underline: false, strike: false })
  const host = useRef<HTMLElement | null>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const update = () => {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount || sel.isCollapsed) {
        // A click inside the bar keeps the selection; anything else hides it.
        if (!bubble.current?.matches(':hover')) {
          setAt(null)
          setPanel(null)
        }
        return
      }
      const el = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('[data-journal] [data-rich]') ?? null
      const h = el(sel.anchorNode)
      if (!h || h !== el(sel.focusNode)) return setAt(null)
      host.current = h
      const r = sel.getRangeAt(0).getBoundingClientRect()
      if (!r.width && !r.height) return setAt(null)
      // Phones show their own copy / paste menu above a selection: this goes under it.
      const below = coarse() || r.top < 70
      setAt({ x: r.left + r.width / 2, y: below ? r.bottom + 10 : r.top - 10, below, block: h.dataset.rich === 'block' })
      setStates({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
      })
    }
    const hide = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null)
    document.addEventListener('selectionchange', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    window.addEventListener('keydown', hide)
    return () => {
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      window.removeEventListener('keydown', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (bubble.current) setWidth(bubble.current.offsetWidth)
  }, [at?.block, panel, !!at])

  if (!at) return null

  const run = (cmd: string, arg?: string) => {
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(cmd, false, arg)
    // The writing area saves what changed.
    host.current?.dispatchEvent(new Event('input', { bubbles: true }))
    setStates({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      strike: document.queryCommandState('strikeThrough'),
    })
  }
  const pick = (cmd: string, arg: string) => {
    run(cmd, arg)
    setPanel(null)
  }
  const half = width / 2 || 160
  const left = Math.max(8 + half, Math.min(at.x, window.innerWidth - 8 - half))

  return (
    <div
      ref={bubble}
      role="toolbar"
      aria-label="Formatting"
      // Keeps the selection while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
      style={{ left, top: at.y, transform: `translate(-50%, ${at.below ? '0' : '-100%'})` }}
      className="animate-fade fixed z-[80] max-w-[calc(100vw-16px)] rounded-xl border border-white/10 bg-[#14161e]/95 p-1 shadow-2xl shadow-black/60 backdrop-blur-xl"
    >
      <div className="flex items-center gap-0.5">
        {at.block && (
          <>
            <Toggle on={panel === 'block'} label="Text style" onClick={() => setPanel(panel === 'block' ? null : 'block')}>
              <span className="flex items-center gap-0.5 px-1 text-[12px] font-semibold">
                Style <ChevronDown className="h-3 w-3" />
              </span>
            </Toggle>
            <Sep />
          </>
        )}
        <Toggle on={panel === 'size'} label="Text size" onClick={() => setPanel(panel === 'size' ? null : 'size')}>
          <span className="flex items-center gap-0.5 px-1 text-[12px] font-semibold">
            Aa <ChevronDown className="h-3 w-3" />
          </span>
        </Toggle>
        <Btn icon={Bold} label="Bold (Ctrl+B)" on={states.bold} onClick={() => run('bold')} />
        <Btn icon={Italic} label="Italic (Ctrl+I)" on={states.italic} onClick={() => run('italic')} />
        <Btn icon={Underline} label="Underline (Ctrl+U)" on={states.underline} onClick={() => run('underline')} />
        <Btn icon={Strikethrough} label="Strikethrough" on={states.strike} onClick={() => run('strikeThrough')} />
        <Sep />
        <Toggle on={panel === 'color'} label="Text colour" onClick={() => setPanel(panel === 'color' ? null : 'color')}>
          <Baseline className="h-4 w-4" />
        </Toggle>
        <Toggle on={panel === 'hl'} label="Highlight" onClick={() => setPanel(panel === 'hl' ? null : 'hl')}>
          <Highlighter className="h-4 w-4" />
        </Toggle>
        <Btn icon={Eraser} label="Clear formatting" onClick={() => run('removeFormat')} />
      </div>

      {panel === 'block' && (
        <div className="mt-1 flex gap-1 border-t border-white/[0.06] pt-1">
          {BLOCKS.map(([name, tag, cls]) => (
            <button key={tag} type="button" onClick={() => pick('formatBlock', tag)} className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-zinc-200 hover:bg-white/[0.07] ${cls}`}>
              {name}
            </button>
          ))}
        </div>
      )}
      {panel === 'size' && (
        <div className="mt-1 flex gap-1 border-t border-white/[0.06] pt-1">
          {SIZES.map(([name, size, px]) => (
            <button key={size} type="button" onClick={() => pick('fontSize', size)} className="flex-1 rounded-lg px-2 py-1 text-zinc-200 hover:bg-white/[0.07]" style={{ fontSize: px }}>
              {name}
            </button>
          ))}
        </div>
      )}
      {(panel === 'color' || panel === 'hl') && (
        <div className="mt-1 flex flex-wrap gap-1 border-t border-white/[0.06] pt-1.5">
          {(panel === 'color' ? TEXT_COLORS : HIGHLIGHTS).map(([name, c]) => (
            <button
              key={name}
              type="button"
              title={name}
              aria-label={name}
              onClick={() => (panel === 'color' ? pick('foreColor', c || '#e4e4e7') : pick('hiliteColor', c))}
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 transition hover:scale-110 hover:border-white/30"
              style={panel === 'hl' && c !== 'transparent' ? { background: c } : undefined}
            >
              {panel === 'color' ? (
                <span className="text-sm font-bold" style={{ color: c || '#e4e4e7' }}>
                  A
                </span>
              ) : c === 'transparent' ? (
                <span className="text-[9px] text-zinc-400">None</span>
              ) : null}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const Sep = () => <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-white/[0.08]" />

function Btn({ icon: Icon, label, onClick, on }: { icon: LucideIcon; label: string; onClick: () => void; on?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition ${on ? 'bg-indigo-500/25 text-indigo-200' : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'}`}
    >
      <Icon className="h-4 w-4" />
    </button>
  )
}

function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={on}
      onClick={onClick}
      className={`grid h-8 min-w-8 shrink-0 place-items-center rounded-lg transition ${on ? 'bg-white/[0.1] text-white' : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'}`}
    >
      {children}
    </button>
  )
}
