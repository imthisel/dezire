import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Columns3, CornerDownLeft, MoreHorizontal,
  PaintBucket, Rows3, TableCellsMerge, TableCellsSplit, Trash2, type LucideIcon,
} from 'lucide-react'
import {
  CELL_COLORS, canUnmerge, cellsIn, clearCells, colorCells, columnWidths, deleteColumns, deleteRows, distributeColumns, gridOf,
  insertColumn, insertRow, mergeCells, rectBetween, rectOf, resizeColumn, resizeRow, unmergeCell, type Cell, type Rect,
} from './tables'

/** Cells picked by dragging across them (or Shift-clicking): a block of one table. */
export type CellSel = { table: HTMLTableElement; rect: Rect } | null
/** What a table tool works on: the picked block, or the one cell the caret (or right-click) is in. */
export type Target = { table: HTMLTableElement; rect: Rect; cell: Cell }

export type TableAction = { icon: LucideIcon; label: string; run: () => void; danger?: boolean; off?: boolean; gap?: boolean }

/** Anything of the table tools (toolbar, menus): a press there doesn't drop the picked cells. */
export const TABLE_UI = 'data-table-ui'

const cellOf = (n: Node | null): Cell | null => ((n instanceof Element ? n : n?.parentElement)?.closest('td,th') as Cell | null) ?? null

function caretIn(el: HTMLElement, start = false) {
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(start)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(r)
}

/** The picked block when `cell` is in it, otherwise just that cell. */
export function targetOf(cell: Cell, sel: CellSel): Target | null {
  const table = cell.closest('table')
  if (!table) return null
  const g = gridOf(table)
  if (sel && sel.table === table && cellsIn(g, sel.rect).includes(cell)) return { table, rect: sel.rect, cell }
  return { table, rect: rectOf(g, cell), cell }
}

/**
 * Every table tool, for the toolbar and the right-click menu. `done` runs after each change (keeps a line after the
 * table, saves); `drop` lets go of the picked cells.
 */
export function tableActions(t: Target, done: () => void, drop: () => void): { actions: TableAction[]; color: (v: string) => void } {
  const { table, rect, cell } = t
  const many = cellsIn(gridOf(table), rect).length > 1
  const rows = rect.r1 - rect.r0 + 1
  const cols = rect.c1 - rect.c0 + 1
  const change = (fn: () => void, keep = false) => () => {
    fn()
    if (!keep) drop()
    done()
  }
  const plural = (n: number, one: string, more: string) => (n > 1 ? `${n} ${more}` : one)
  return {
    actions: [
      { icon: BetweenHorizontalStart, label: 'Insert row above', run: change(() => insertRow(table, rect.r0)) },
      { icon: BetweenHorizontalEnd, label: 'Insert row below', run: change(() => insertRow(table, rect.r1 + 1)) },
      { icon: BetweenVerticalStart, label: 'Insert column left', run: change(() => insertColumn(table, rect.c0)) },
      { icon: BetweenVerticalEnd, label: 'Insert column right', run: change(() => insertColumn(table, rect.c1 + 1)) },
      {
        icon: TableCellsMerge,
        label: 'Merge cells',
        off: !many,
        gap: true,
        run: change(() => {
          const merged = mergeCells(table, rect)
          if (merged) caretIn(merged)
        }),
      },
      { icon: TableCellsSplit, label: 'Unmerge cells', off: !canUnmerge(cell), run: change(() => unmergeCell(table, cell)) },
      { icon: Columns3, label: 'Distribute columns evenly', run: change(() => distributeColumns(table), true) },
      { icon: Rows3, label: `Delete ${plural(rows, 'row', 'rows')}`, gap: true, run: change(() => deleteRows(table, rect.r0, rect.r1)) },
      { icon: Columns3, label: `Delete ${plural(cols, 'column', 'columns')}`, run: change(() => deleteColumns(table, rect.c0, rect.c1)) },
      {
        icon: CornerDownLeft,
        label: 'Write below the table',
        gap: true,
        run: change(() => {
          const line = document.createElement('div')
          line.appendChild(document.createElement('br'))
          table.after(line)
          caretIn(line, true)
        }),
      },
      { icon: Trash2, label: 'Delete table', danger: true, run: change(() => table.remove()) },
    ],
    color: (v) => {
      colorCells(cellsIn(gridOf(table), rect), v)
      done()
    },
  }
}

type Handle = { kind: 'col' | 'row'; table: HTMLTableElement; i: number; line: { x: number; y: number; w: number; h: number } }
const NEAR = 4

/**
 * The tables of a writing area, worked with the mouse: drag a column's or row's line to resize it (a blue guide shows
 * where), drag across cells (or Shift-click) to pick a block of them, and a toolbar over the table being written in.
 */
export function TableTools({ root, wrap, sel, setSel, done }: { root: RefObject<HTMLDivElement | null>; wrap: RefObject<HTMLDivElement | null>; sel: CellSel; setSel: (s: CellSel) => void; done: () => void }) {
  const [handle, setHandle] = useState<Handle | null>(null)
  const [cur, setCur] = useState<Cell | null>(null)
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [bar, setBar] = useState<{ x: number; y: number } | null>(null)
  const [tick, setTick] = useState(0)
  const drag = useRef<{ h: Handle; x: number; y: number; widths: number[]; height: number; room: number } | null>(null)
  const selRef = useRef(sel)
  selRef.current = sel
  // Saved, then the guides and toolbar drawn again where the table is now.
  const redraw = () => {
    done()
    setTick((n) => n + 1)
  }
  const doneRef = useRef(redraw)
  doneRef.current = redraw

  // Where the lines are, relative to the area's box.
  const local = (x: number, y: number) => {
    const w = wrap.current!.getBoundingClientRect()
    return { x: x - w.left, y: y - w.top }
  }

  const findHandle = (x: number, y: number): Handle | null => {
    const el = root.current
    if (!el) return null
    for (const table of el.querySelectorAll('table')) {
      const t = table.getBoundingClientRect()
      if (x < t.left - NEAR || x > t.right + NEAR || y < t.top - NEAR || y > t.bottom + NEAR) continue
      const g = gridOf(table)
      let row: Handle | null = null
      for (const [cell, p] of g.pos) {
        const r = cell.getBoundingClientRect()
        if (Math.abs(x - r.right) <= NEAR && y >= r.top && y <= r.bottom) {
          const o = local(t.left, t.top)
          return { kind: 'col', table, i: p.c + p.cs - 1, line: { x: local(r.right, 0).x - 1, y: o.y, w: 2, h: t.height } }
        }
        if (!row && Math.abs(y - r.bottom) <= NEAR && x >= r.left && x <= r.right) {
          const o = local(t.left, t.top)
          row = { kind: 'row', table, i: p.r + p.rs - 1, line: { x: o.x, y: local(0, r.bottom).y - 1, w: t.width, h: 2 } }
        }
      }
      if (row) return row
    }
    return null
  }

  // Pointing at a line, dragging it, and picking cells.
  useEffect(() => {
    const el = root.current
    if (!el) return
    let anchor: Cell | null = null

    const move = (e: PointerEvent) => {
      const d = drag.current
      if (d) {
        if (d.h.kind === 'col') resizeColumn(d.h.table, d.widths, d.h.i, e.clientX - d.x, d.room)
        else resizeRow(d.h.table, d.h.i, d.height + e.clientY - d.y)
        const again = findLine(d.h)
        if (again) setHandle(again)
        return
      }
      if (anchor) return
      if (e.pointerType === 'touch') return
      const h = findHandle(e.clientX, e.clientY)
      setHandle(h)
      el.style.cursor = h ? (h.kind === 'col' ? 'col-resize' : 'row-resize') : ''
    }

    // Dragging across cells picks them (followed over the whole window, so it carries on past the area's edge).
    const pick = (e: PointerEvent) => {
      if (!anchor) return
      {
        const over = cellOf(document.elementFromPoint(e.clientX, e.clientY))
        const table = anchor.closest('table')
        if (over && table && over.closest('table') === table && el.contains(over)) {
          if (over === anchor) {
            if (selRef.current) setSel(null)
            el.classList.remove('jr-cells')
          } else {
            setSel({ table, rect: rectBetween(gridOf(table), anchor, over) })
            el.classList.add('jr-cells')
          }
        }
      }
    }

    // The line again after a resize moved it.
    const findLine = (h: Handle): Handle | null => {
      const t = h.table.getBoundingClientRect()
      const o = local(t.left, t.top)
      if (h.kind === 'col') {
        const widths = columnWidths(h.table)
        const x = t.left + widths.slice(0, h.i + 1).reduce((a, b) => a + b, 0)
        return { ...h, line: { x: local(x, 0).x - 1, y: o.y, w: 2, h: t.height } }
      }
      const tr = h.table.rows[h.i]
      if (!tr) return null
      return { ...h, line: { x: o.x, y: local(0, tr.getBoundingClientRect().bottom).y - 1, w: t.width, h: 2 } }
    }

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      const h = e.pointerType === 'touch' ? null : findHandle(e.clientX, e.clientY)
      if (h) {
        e.preventDefault()
        el.setPointerCapture(e.pointerId)
        const tr = h.table.rows[h.i]
        drag.current = { h, x: e.clientX, y: e.clientY, widths: columnWidths(h.table), height: tr?.getBoundingClientRect().height ?? 0, room: el.getBoundingClientRect().width }
        document.body.style.cursor = h.kind === 'col' ? 'col-resize' : 'row-resize'
        return
      }
      const cell = cellOf(e.target as Node)
      const table = cell?.closest('table')
      // Shift-click: from the cell the caret is in to this one.
      if (e.shiftKey && cell && table) {
        const from = cellOf(window.getSelection()?.anchorNode ?? null)
        if (from && from !== cell && from.closest('table') === table) {
          e.preventDefault()
          setSel({ table, rect: rectBetween(gridOf(table), from, cell) })
          el.classList.add('jr-cells')
          return
        }
      }
      if (selRef.current) setSel(null)
      el.classList.remove('jr-cells')
      anchor = cell && el.contains(cell) && e.pointerType !== 'touch' ? cell : null
    }

    const up = (e: PointerEvent) => {
      if (drag.current) {
        drag.current = null
        document.body.style.cursor = ''
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
        doneRef.current()
        setHandle(findHandle(e.clientX, e.clientY))
        return
      }
      // Picked a block: the caret waits in the first cell picked, so typing goes there.
      if (anchor && selRef.current) caretIn(anchor)
      anchor = null
    }

    const leave = () => {
      if (drag.current) return
      setHandle(null)
      el.style.cursor = ''
    }

    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerleave', leave)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointermove', pick)
    return () => {
      window.removeEventListener('pointermove', pick)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerleave', leave)
      window.removeEventListener('pointerup', up)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A press anywhere else lets go of the picked cells; Delete empties them; Escape lets go.
  useEffect(() => {
    if (!sel) return
    const away = (e: PointerEvent) => {
      const t = e.target as Element
      if (root.current?.contains(t) || t.closest?.(`[${TABLE_UI}]`)) return
      setSel(null)
      root.current?.classList.remove('jr-cells')
    }
    const key = (e: KeyboardEvent) => {
      if (document.activeElement !== root.current) return
      if (e.key === 'Escape') {
        setSel(null)
        root.current?.classList.remove('jr-cells')
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        clearCells(cellsIn(gridOf(sel.table), sel.rect))
        doneRef.current()
      } else if (!['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) {
        setSel(null)
        root.current?.classList.remove('jr-cells')
      }
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [sel, setSel, root])

  // The cell the caret is in, for the toolbar.
  useEffect(() => {
    const update = () => {
      const node = window.getSelection()?.anchorNode ?? null
      const cell = node && root.current?.contains(node) ? cellOf(node) : null
      setCur(cell)
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [root])

  // Redrawn when the writing or the window changes.
  useEffect(() => {
    const el = root.current
    const bump = () => setTick((n) => n + 1)
    el?.addEventListener('input', bump)
    window.addEventListener('resize', bump)
    return () => {
      el?.removeEventListener('input', bump)
      window.removeEventListener('resize', bump)
    }
  }, [root])

  const table = sel?.table ?? cur?.closest('table') ?? null

  useLayoutEffect(() => {
    if (!wrap.current) return
    // The picked block's outline.
    if (sel && sel.table.isConnected) {
      const cells = cellsIn(gridOf(sel.table), sel.rect)
      if (cells.length > 1) {
        const rs = cells.map((c) => c.getBoundingClientRect())
        const l = Math.min(...rs.map((r) => r.left))
        const t = Math.min(...rs.map((r) => r.top))
        const o = local(l, t)
        setBox({ x: o.x, y: o.y, w: Math.max(...rs.map((r) => r.right)) - l, h: Math.max(...rs.map((r) => r.bottom)) - t })
      } else setBox(null)
    } else setBox(null)
    // The toolbar, over the right end of the table.
    if (table?.isConnected) {
      const r = table.getBoundingClientRect()
      const o = local(r.right, r.top)
      setBar({ x: o.x, y: o.y })
    } else setBar(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, table, tick, cur])

  const target = sel?.table.isConnected ? targetOf(cellsIn(gridOf(sel.table), sel.rect)[0], sel) : cur?.isConnected ? targetOf(cur, null) : null
  const drop = () => {
    setSel(null)
    root.current?.classList.remove('jr-cells')
  }

  return (
    <>
      {handle && (
        <span
          aria-hidden
          className="pointer-events-none absolute z-10 rounded-full bg-indigo-400/80 shadow-[0_0_0_3px_rgba(91,140,255,0.18)]"
          style={{ left: handle.line.x, top: handle.line.y, width: handle.line.w, height: handle.line.h }}
        />
      )}
      {box && (
        <span
          aria-hidden
          className="pointer-events-none absolute z-[5] rounded-[3px] bg-indigo-500/[0.16] ring-2 ring-indigo-400/70"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      )}
      {bar && target && <Toolbar at={bar} target={target} done={redraw} drop={drop} picked={!!box} />}
    </>
  )
}

/** The small bar over the table being written in: the tools used most, then the rest under ⋯. */
function Toolbar({ at, target, done, drop, picked }: { at: { x: number; y: number }; target: Target; done: () => void; drop: () => void; picked: boolean }) {
  const [open, setOpen] = useState<null | 'color' | 'more'>(null)
  const { actions, color } = tableActions(target, done, drop)
  const by = (label: string) => actions.find((a) => a.label === label)!
  const merge = by('Merge cells')
  const unmerge = by('Unmerge cells')
  const quick = [by('Insert row below'), by('Insert column right')]

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !(e.target as Element).closest?.('[data-table-bar]') && setOpen(null)
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [open])

  return (
    <div
      {...{ [TABLE_UI]: '' }}
      data-table-bar
      role="toolbar"
      aria-label="Table"
      onMouseDown={(e) => e.preventDefault()}
      style={{ left: at.x, top: at.y }}
      className="animate-fade absolute z-20 flex -translate-x-full -translate-y-[calc(100%+6px)] items-center gap-0.5 rounded-xl border border-white/10 bg-[#14161e]/95 p-1 shadow-xl shadow-black/50 backdrop-blur-xl"
    >
      {quick.map((a) => (
        <Btn key={a.label} a={a} />
      ))}
      <span aria-hidden className="mx-0.5 h-5 w-px bg-white/10" />
      {/* Merge when cells are picked; unmerge in a merged cell. */}
      {picked || !unmerge.off ? <Btn a={picked ? merge : unmerge} highlight /> : <Btn a={merge} />}
      <div className="relative">
        <Btn a={{ icon: PaintBucket, label: 'Cell colour', run: () => setOpen(open === 'color' ? null : 'color') }} on={open === 'color'} />
        {open === 'color' && (
          <div className="animate-fade absolute right-0 top-full mt-1.5 flex gap-1 rounded-xl border border-white/10 bg-[#14161e] p-1.5 shadow-xl shadow-black/50">
            {CELL_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                title={c.label}
                aria-label={c.label}
                onClick={() => {
                  color(c.value)
                  setOpen(null)
                }}
                className="grid h-6 w-6 place-items-center rounded-md border border-white/15 transition hover:scale-110"
                style={{ background: c.value || undefined }}
              >
                {!c.value && <span className="h-px w-4 rotate-45 bg-red-400/80" />}
                {c.value && <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.swatch }} />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="relative">
        <Btn a={{ icon: MoreHorizontal, label: 'More table tools', run: () => setOpen(open === 'more' ? null : 'more') }} on={open === 'more'} />
        {open === 'more' && (
          <div role="menu" className="animate-fade absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-white/10 bg-[#14161e] p-1 shadow-xl shadow-black/50">
            {actions.map((a) => (
              <MenuRow
                key={a.label}
                a={a}
                after={() => setOpen(null)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Btn({ a, on, highlight }: { a: TableAction; on?: boolean; highlight?: boolean }) {
  return (
    <button
      type="button"
      title={a.label}
      aria-label={a.label}
      disabled={a.off}
      onClick={a.run}
      className={`grid h-8 w-8 place-items-center rounded-lg transition disabled:pointer-events-none disabled:opacity-30 ${
        on ? 'bg-white/[0.1] text-white' : highlight ? 'text-indigo-200 hover:bg-indigo-500/15' : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
      }`}
    >
      <a.icon className="h-4 w-4" />
    </button>
  )
}

/** A row of a table menu (here and in the right-click menu). */
export function MenuRow({ a, after }: { a: TableAction; after?: () => void }) {
  return (
    <>
      {a.gap && <div aria-hidden className="mx-1 my-1 h-px bg-white/[0.07]" />}
      <button
        type="button"
        role="menuitem"
        disabled={a.off}
        onClick={() => {
          a.run()
          after?.()
        }}
        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition disabled:pointer-events-none disabled:opacity-35 ${
          a.danger ? 'text-red-300 hover:bg-red-500/10' : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
        }`}
      >
        <a.icon className="h-4 w-4 shrink-0 opacity-70" />
        {a.label}
      </button>
    </>
  )
}
