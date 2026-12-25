import { memo, useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, Palette, type LucideIcon } from 'lucide-react'
import { PAINTS, PAINT_COLS, isLightPaint, paintName } from '../lib/paint'

/** A small square of a vehicle's colour, shown next to its name. Nothing when no colour was picked. */
export function PaintDot({ color, className = 'h-3 w-3' }: { color?: string; className?: string }) {
  if (!color) return null
  const label = `Colour: ${paintName(color)}`
  // The light edge keeps black visible on the dark page.
  return <span role="img" aria-label={label} title={label} style={{ backgroundColor: color }} className={`inline-block shrink-0 rounded-[4px] ring-1 ring-white/45 ${className}`} />
}

const paintAt = (t: EventTarget) => (t as HTMLElement).closest<HTMLElement>('[data-paint]')?.dataset.paint ?? null

/** The squares. On its own so typing elsewhere in the window doesn't redraw all of them. */
const Squares = memo(function Squares({ value, onPick, onPeek }: { value?: string; onPick: (c: string) => void; onPeek: (c: string | null) => void }) {
  // One Tab stop; the arrow keys move between squares, Enter or Space picks.
  const stop = Math.max(0, value ? PAINTS.indexOf(value) : 0)
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const all = [...e.currentTarget.children] as HTMLElement[]
    const at = all.indexOf(e.target as HTMLElement)
    const col = at % PAINT_COLS
    const to =
      e.key === 'ArrowLeft' && col > 0 ? at - 1
      : e.key === 'ArrowRight' && col < PAINT_COLS - 1 ? at + 1
      : e.key === 'ArrowUp' ? at - PAINT_COLS
      : e.key === 'ArrowDown' ? at + PAINT_COLS
      : null
    if (at < 0 || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    if (to !== null) all[to]?.focus()
  }
  return (
    <div
      role="group"
      aria-label="Colours"
      onClick={(e) => {
        const c = paintAt(e.target)
        if (c) onPick(c)
      }}
      onPointerOver={(e) => e.pointerType === 'mouse' && onPeek(paintAt(e.target))}
      onPointerLeave={() => onPeek(null)}
      onFocus={(e) => e.target.matches(':focus-visible') && onPeek(paintAt(e.target))}
      onBlur={() => onPeek(null)}
      onKeyDown={onKeyDown}
      style={{ gridTemplateColumns: `repeat(${PAINT_COLS}, minmax(0, 1fr))` }}
      className="grid w-full max-w-[340px] shrink-0 gap-px rounded-lg bg-black/40 p-1 sm:w-[306px]"
    >
      {PAINTS.map((c, i) => (
        <button
          key={i}
          type="button"
          data-paint={c}
          tabIndex={i === stop ? 0 : -1}
          aria-label={paintName(c)}
          aria-pressed={c === value}
          style={{ backgroundColor: c }}
          className={`relative aspect-square cursor-pointer rounded-[2px] outline-none hover:z-10 hover:scale-125 hover:ring-1 hover:ring-white focus-visible:z-10 focus-visible:scale-125 focus-visible:ring-2 focus-visible:ring-white ${
            c === value ? 'z-10 scale-125 shadow-[0_0_0_2px_#fff,0_0_0_3.5px_#000]' : ''
          }`}
        />
      ))}
    </div>
  )
})

/** Vehicles: its colour (optional). The squares with a preview beside them until one is picked, then one line that opens them again. */
export function PaintField({ value, onChange, icon: Icon, name }: { value?: string; onChange: (c: string | undefined) => void; icon: LucideIcon; name: string }) {
  const [reopened, setReopened] = useState(false)
  const open = !value || reopened
  const header = useRef<HTMLButtonElement>(null)
  const [peek, setPeek] = useState<string | null>(null)
  // Clicking the picked square again takes the colour off.
  const pick = useCallback(
    (c: string) => {
      onChange(c === value ? undefined : c)
      setReopened(false)
      setPeek(null)
      // The squares fold away: stay at this section, wherever the window was scrolled to.
      if (c !== value) header.current?.focus()
    },
    [onChange, value],
  )
  const shown = peek ?? value
  return (
    <section className="animate-fade">
      <button ref={header} type="button" onClick={() => value && setReopened((o) => !o)} aria-expanded={open} className={`group flex w-full items-center gap-2.5 text-left ${value ? '' : 'cursor-default'}`}>
        <span
          style={value ? { backgroundColor: value } : undefined}
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${value ? `ring-1 ring-white/45 ${isLightPaint(value) ? 'text-black/70' : 'text-white/90'}` : 'bg-white/10 text-zinc-300'}`}
        >
          <Palette className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-zinc-200">Colour</span>
        {value ? (
          <span className="truncate text-xs text-zinc-400">{paintName(value)}</span>
        ) : (
          <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
        )}
        {value && <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-zinc-500 transition-transform group-hover:text-zinc-300 ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div className="animate-fade mt-2.5 flex flex-col gap-3 sm:flex-row">
          <Squares value={value} onPick={pick} onPeek={setPeek} />
          <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-col sm:justify-center sm:text-center">
            <span
              style={shown ? { backgroundColor: shown } : undefined}
              className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl sm:h-24 sm:w-24 ${
                shown ? `ring-1 ring-white/25 ${isLightPaint(shown) ? 'text-black/75' : 'text-white/90'}` : 'border border-dashed border-white/15 text-zinc-600'
              }`}
            >
              <Icon className="h-7 w-7 sm:h-11 sm:w-11" strokeWidth={1.5} />
            </span>
            <span className="min-w-0 flex-1 sm:w-full sm:flex-none">
              <span className="block truncate text-sm font-semibold text-white">{shown ? paintName(shown) : 'Pick a colour'}</span>
              <span className="block truncate text-xs text-zinc-500">{name.trim() || 'Shows next to its name'}</span>
            </span>
            {/* Keeps its place when there's nothing to remove, so the preview doesn't jump */}
            <button
              type="button"
              onClick={() => onChange(undefined)}
              className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white ${value ? '' : 'invisible'}`}
            >
              Remove
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
