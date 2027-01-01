import { useEffect, useState, type DragEvent } from 'react'

/**
 * Drag-to-reorder for one entry of a list: shows where a drop would land and moves the dragged entry there.
 * Spread `zone` on the entry, and `handle(...)` on its grip (or on the whole entry: a click still works).
 * With a mouse, press and drag; on touch screens, press and hold, then move (see touchdrag.ts).
 * `dropAt` is 'above' / 'below' for a list going down, and means before / after for one going across (`axis: 'x'`).
 * Every entry of one list shares `dragId` / `setDragId` (see useDragId), so entries of other lists ignore the drag.
 */
export function useSortable({ id, index, ids, dragId, setDragId, onMove, axis = 'y' }: {
  id: string
  index: number
  /** The list's ids, in order */
  ids: () => string[]
  dragId: string | null
  setDragId: (id: string | null) => void
  onMove: (id: string, to: number) => void
  /** 'x': the list runs across (a row of tabs), so the drop side is left / right */
  axis?: 'x' | 'y'
}) {
  const [dropAt, setDropAt] = useState<null | 'above' | 'below'>(null)
  useEffect(() => {
    if (!dragId) setDropAt(null)
  }, [dragId])
  const half = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return (axis === 'x' ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2) ? 'above' : 'below'
  }
  const zone = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!dragId) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropAt(dragId === id ? null : half(e))
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropAt(null),
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!dragId) return
      e.preventDefault()
      e.stopPropagation()
      setDropAt(null)
      if (dragId === id) return
      const from = ids().indexOf(dragId)
      // Position in the list once the dragged entry has been taken out of it (-1: it comes from another list).
      const to = index + (half(e) === 'below' ? 1 : 0) - (from >= 0 && from < index ? 1 : 0)
      if (to !== from) onMove(dragId, to)
      setDragId(null)
    },
  }
  /** Props for the grip. `ghost` picks the element (closest to the grip) shown under the pointer while dragging. */
  const handle = (ghost: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      // Inside another draggable thing (a row in a card that can be dragged too): only the innermost one moves.
      e.stopPropagation()
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
      const el = e.currentTarget.closest(ghost)
      if (el) {
        const r = el.getBoundingClientRect()
        e.dataTransfer.setDragImage(el, e.clientX - r.left, e.clientY - r.top)
      }
      setDragId(id)
    },
    onDragEnd: () => setDragId(null),
  })
  return { dropAt, zone, handle, dragging: dragId === id }
}

/** The entry being dragged in one list (shared by all its entries). */
export function useDragId() {
  const [dragId, setDragId] = useState<string | null>(null)
  return { dragId, setDragId }
}

/** `list` with `id` moved to position `to`. */
export function moveIn<T>(list: T[], id: T, to: number): T[] {
  const from = list.indexOf(id)
  if (from < 0) return list
  const next = [...list]
  next.splice(from, 1)
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id)
  return next
}
