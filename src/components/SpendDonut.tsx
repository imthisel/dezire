import { useState } from 'react'
import { FitText } from './FitText'

export type Slice = { id: string; label: string; value: number; color: string }

/** The colour of a `bg-…` class (e.g. a category's bar), for drawing with. */
export const barColor = (bar: string) => `var(--color-${bar.replace('bg-', '')})`

const R = 41
const at = (turn: number) => {
  const a = turn * 2 * Math.PI - Math.PI / 2
  return `${(50 + R * Math.cos(a)).toFixed(3)} ${(50 + R * Math.sin(a)).toFixed(3)}`
}
/** Part of the ring, from `a` to `b` (in turns, 0 – 1, clockwise from the top). */
const arc = (a: number, b: number) => `M ${at(a)} A ${R} ${R} 0 ${b - a > 0.5 ? 1 : 0} 1 ${at(b)}`
/** The space between two slices, in turns. */
const GAP = 0.006

/**
 * Where the money went, as a ring: one slice each, with the total in the middle (or the slice pointed at, or `picked`).
 * The list next to it has the same names and amounts, so nothing depends on colour alone.
 */
export function SpendDonut({ slices, picked, onPick, money, caption, className = '' }: {
  slices: Slice[]
  /** What the middle shows and which slice is lit, when one is chosen (`slice`: the slice it's in, if that isn't its own). */
  picked?: { slice: string; label: string; value: number } | null
  onPick?: (id: string) => void
  money: (n: number) => string
  /** Under the total, e.g. "14 expenses" */
  caption: string
  className?: string
}) {
  const [hover, setHover] = useState<string | null>(null)
  const total = slices.reduce((n, s) => n + s.value, 0)
  const over = slices.find((s) => s.id === hover)
  const shown = over ? { slice: over.id, label: over.label, value: over.value } : picked
  const share = shown && total > 0 ? (shown.value / total) * 100 : 0

  let from = 0
  return (
    <div className={`relative aspect-square ${className}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full" role="img" aria-label={slices.map((s) => `${s.label} ${Math.round((s.value / total) * 100)}%`).join(', ')}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="rgb(255 255 255 / 0.05)" strokeWidth="12" />
        {slices.map((s) => {
          const a = from
          from += s.value / total
          // A slice that's all of it is a whole ring; tiny ones stay wide enough to see.
          const d = slices.length === 1 ? arc(0, 0.9999) : arc(a + GAP / 2, Math.max(a + GAP / 2 + 0.003, from - GAP / 2))
          const lit = shown?.slice === s.id
          return (
            <path
              key={s.id}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={lit ? 15 : 12}
              opacity={shown && !lit ? 0.3 : 1}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(s.id)}
              onPointerLeave={() => setHover(null)}
              onClick={() => onPick?.(s.id)}
              className={`transition-[opacity,stroke-width] duration-200 ${onPick ? 'cursor-pointer' : ''}`}
            />
          )
        })}
      </svg>
      <div className="pointer-events-none absolute inset-[19%] flex flex-col items-center justify-center text-center">
        <p className="max-w-full truncate text-xs font-medium text-zinc-400">{shown ? shown.label : 'Total'}</p>
        <FitText key={shown?.value ?? total} className="mt-0.5 w-full text-xl font-bold tabular-nums tracking-tight text-white">
          {money(shown ? shown.value : total)}
        </FitText>
        <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">{shown ? `${share > 0 && share < 1 ? 'under 1' : Math.round(share)}% of it all` : caption}</p>
      </div>
    </div>
  )
}
