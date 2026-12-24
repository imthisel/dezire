import type { ReactNode } from 'react'
import { GripVertical } from 'lucide-react'
import { useSortable, type useDragId } from '../sortable'

/** Where a dragged entry will land in a sortable list (see sortable.ts): a glowing line on that side of the entry. Its parent needs `relative`. */
export function DropLine({ at, axis = 'y' }: { at: null | 'above' | 'below'; axis?: 'x' | 'y' }) {
  if (!at) return null
  const side = axis === 'x' ? (at === 'above' ? '-left-[3px]' : '-right-[3px]') : at === 'above' ? '-top-[3px]' : '-bottom-[3px]'
  const shape = axis === 'x' ? 'inset-y-1 w-0.5' : 'inset-x-1 h-0.5'
  return <span aria-hidden className={`pointer-events-none absolute z-10 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)] ${shape} ${side}`} />
}

type Sort = ReturnType<typeof useSortable>

/**
 * One entry of a list that can be put in any order by holding and dragging it (see sortable.ts), for lists drawn in
 * a loop. `children` gets `grip` (props for what's held: the whole row, or a handle when the row has fields to type in).
 */
export function SortItem({ id, index, ids, drag, onMove, className = '', children }: {
  id: string
  index: number
  ids: () => string[]
  drag: ReturnType<typeof useDragId>
  onMove: (id: string, to: number) => void
  className?: string
  children: (s: { grip: ReturnType<Sort['handle']>; dragging: boolean }) => ReactNode
}) {
  const sort = useSortable({ id, index, ids, ...drag, onMove })
  return (
    <li {...sort.zone} className={`relative ${sort.dragging ? 'opacity-40' : ''} ${className}`}>
      <DropLine at={sort.dropAt} />
      {children({ grip: sort.handle('li'), dragging: sort.dragging })}
    </li>
  )
}

/** A small handle to hold, for rows whose own surface is taken by fields. */
export function Grip({ grip, label, small }: { grip: object; label: string; small?: boolean }) {
  return (
    <span {...grip} title="Hold and drag to move" aria-label={label} className={`grid ${small ? 'h-7' : 'h-9'} w-5 shrink-0 cursor-grab touch-none place-items-center rounded-md text-zinc-600 transition hover:text-zinc-300 active:cursor-grabbing`}>
      <GripVertical className="h-4 w-4" />
    </span>
  )
}
