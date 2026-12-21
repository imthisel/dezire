/**
 * Tables in the journal's writing areas, like a document's: merged cells (colspan / rowspan), rows and columns added or
 * taken out around them, column widths (a <colgroup> of percentages), row heights and cell colours.
 *
 * Everything works on a grid: where each cell sits once merged cells are spread over the places they cover.
 */

export type Cell = HTMLTableCellElement
/** A block of the grid, rows r0…r1 and columns c0…c1 (inclusive). */
export type Rect = { r0: number; c0: number; r1: number; c1: number }
export type Grid = { at: (Cell | null)[][]; rows: number; cols: number; pos: Map<Cell, { r: number; c: number; rs: number; cs: number }> }

const span = (n: number) => Math.max(1, Math.min(50, n || 1))

export function gridOf(table: HTMLTableElement): Grid {
  const at: (Cell | null)[][] = []
  const pos: Grid['pos'] = new Map()
  const trs = [...table.rows]
  trs.forEach((tr, r) => {
    at[r] ??= []
    let c = 0
    for (const cell of tr.cells) {
      while (at[r][c]) c++
      const rs = span(cell.rowSpan)
      const cs = span(cell.colSpan)
      pos.set(cell, { r, c, rs, cs })
      for (let i = 0; i < rs; i++) {
        // A rowspan past the last row only covers the rows there are.
        if (r + i >= trs.length) break
        at[r + i] ??= []
        for (let j = 0; j < cs; j++) at[r + i][c + j] = cell
      }
      c += cs
    }
  })
  const cols = Math.max(0, ...at.map((row) => row.length))
  for (let r = 0; r < trs.length; r++) {
    at[r] ??= []
    for (let c = 0; c < cols; c++) at[r][c] ??= null
  }
  return { at, rows: trs.length, cols, pos }
}

/** The block a cell covers. */
export function rectOf(g: Grid, cell: Cell): Rect {
  const p = g.pos.get(cell)!
  return { r0: p.r, c0: p.c, r1: p.r + p.rs - 1, c1: p.c + p.cs - 1 }
}

/** The smallest block holding both cells that doesn't cut through a merged cell. */
export function rectBetween(g: Grid, a: Cell, b: Cell): Rect {
  const ra = rectOf(g, a)
  const rb = rectOf(g, b)
  return grow(g, { r0: Math.min(ra.r0, rb.r0), c0: Math.min(ra.c0, rb.c0), r1: Math.max(ra.r1, rb.r1), c1: Math.max(ra.c1, rb.c1) })
}

function grow(g: Grid, rect: Rect): Rect {
  const r = { ...rect }
  for (let changed = true; changed; ) {
    changed = false
    for (const cell of cellsIn(g, r)) {
      const p = rectOf(g, cell)
      if (p.r0 < r.r0 || p.c0 < r.c0 || p.r1 > r.r1 || p.c1 > r.c1) {
        r.r0 = Math.min(r.r0, p.r0)
        r.c0 = Math.min(r.c0, p.c0)
        r.r1 = Math.max(r.r1, p.r1)
        r.c1 = Math.max(r.c1, p.c1)
        changed = true
      }
    }
  }
  return r
}

/** Every cell with a place in the block, each once, in reading order. */
export function cellsIn(g: Grid, r: Rect): Cell[] {
  const out = new Set<Cell>()
  for (let i = r.r0; i <= r.r1; i++) for (let j = r.c0; j <= r.c1; j++) {
    const c = g.at[i]?.[j]
    if (c) out.add(c)
  }
  return [...out]
}

export const blankCell = (tag = 'td'): Cell => {
  const c = document.createElement(tag) as Cell
  c.appendChild(document.createElement('br'))
  return c
}

const isEmpty = (cell: Cell) => !cell.textContent?.trim() && !cell.querySelector('table,hr')

function setSpan(cell: Cell, rs: number, cs: number) {
  if (rs > 1) cell.rowSpan = rs
  else cell.removeAttribute('rowspan')
  if (cs > 1) cell.colSpan = cs
  else cell.removeAttribute('colspan')
}

/** Puts `cells` into row `r` where grid column `c` is, keeping the row's cells in column order. */
function placeInRow(g: Grid, table: HTMLTableElement, r: number, c: number, cells: Cell[]) {
  const tr = table.rows[r]
  const before = [...tr.cells].find((x) => (g.pos.get(x)?.c ?? Infinity) >= c)
  if (before) for (const x of cells) tr.insertBefore(x, before)
  else tr.append(...cells)
}

/** Joins the block into one cell (the top-left one), keeping what was written in every cell. */
export function mergeCells(table: HTMLTableElement, rect: Rect): Cell | null {
  const g = gridOf(table)
  const r = grow(g, rect)
  const cells = cellsIn(g, r)
  const first = g.at[r.r0][r.c0]
  if (!first || cells.length < 2) return first
  if (isEmpty(first)) first.replaceChildren()
  for (const cell of cells) {
    if (cell === first) continue
    if (!isEmpty(cell)) {
      if (first.childNodes.length) first.appendChild(document.createElement('br'))
      first.append(...cell.childNodes)
    }
    cell.remove()
  }
  if (!first.childNodes.length) first.appendChild(document.createElement('br'))
  setSpan(first, r.r1 - r.r0 + 1, r.c1 - r.c0 + 1)
  return first
}

/** Splits a merged cell back into one cell per place it covered (what's written stays in the first). */
export function unmergeCell(table: HTMLTableElement, cell: Cell) {
  const g = gridOf(table)
  const { r0, c0, r1, c1 } = rectOf(g, cell)
  if (r0 === r1 && c0 === c1) return
  setSpan(cell, 1, 1)
  const tag = cell.tagName.toLowerCase()
  for (let r = r0; r <= r1; r++) {
    const fresh = Array.from({ length: c1 - c0 + 1 - (r === r0 ? 1 : 0) }, () => blankCell(tag))
    if (r === r0) cell.after(...fresh)
    else placeInRow(g, table, r, c1 + 1, fresh)
  }
}

export const canUnmerge = (cell: Cell) => cell.rowSpan > 1 || cell.colSpan > 1

/** A new row before grid row `at` (at = rows: at the end), widening merged cells it goes through. */
export function insertRow(table: HTMLTableElement, at: number): HTMLTableRowElement {
  const g = gridOf(table)
  const ref = table.rows[Math.min(at, g.rows - 1)]
  const tr = document.createElement('tr')
  const grown = new Set<Cell>()
  for (let c = 0; c < g.cols; c++) {
    const above = at > 0 ? g.at[at - 1][c] : null
    const below = at < g.rows ? g.at[at][c] : null
    // A merged cell across the new row's place covers it there too.
    if (above && above === below) {
      if (!grown.has(above)) {
        above.rowSpan = span(above.rowSpan) + 1
        grown.add(above)
      }
      continue
    }
    tr.appendChild(blankCell())
  }
  if (at >= g.rows) ref.after(tr)
  else ref.before(tr)
  return tr
}

/** A new column before grid column `at` (at = cols: at the end), widening merged cells it goes through. */
export function insertColumn(table: HTMLTableElement, at: number) {
  const g = gridOf(table)
  const grown = new Set<Cell>()
  for (let r = 0; r < g.rows; r++) {
    const left = at > 0 ? g.at[r][at - 1] : null
    const right = at < g.cols ? g.at[r][at] : null
    if (left && left === right) {
      if (!grown.has(left)) {
        left.colSpan = span(left.colSpan) + 1
        grown.add(left)
      }
      continue
    }
    // Under a cell merged down from above (not across the new column): nothing to add in this row, it already covers it.
    const owner = right ?? left
    if (owner && grown.has(owner)) continue
    placeInRow(g, table, r, at, [blankCell(table.rows[r].cells[0]?.tagName.toLowerCase() === 'th' ? 'th' : 'td')])
  }
  const cols = colsOf(table)
  if (cols) {
    const col = document.createElement('col')
    cols[Math.min(at, cols.length - 1)][at >= cols.length ? 'after' : 'before'](col)
    evenNew(table, at)
  }
}

/** Takes out grid rows r0…r1. A merged cell reaching past them shrinks (and moves down if it started in them). */
export function deleteRows(table: HTMLTableElement, r0: number, r1: number) {
  const g = gridOf(table)
  if (r0 <= 0 && r1 >= g.rows - 1) return table.remove()
  for (const [cell, p] of g.pos) {
    const end = p.r + p.rs - 1
    if (end < r0 || p.r > r1) continue
    const cut = Math.min(end, r1) - Math.max(p.r, r0) + 1
    if (cut >= p.rs) continue // goes with its row
    setSpan(cell, p.rs - cut, p.cs)
    // Starts in a row being taken out: it moves to the first row kept under them.
    if (p.r >= r0) placeInRow(g, table, r1 + 1, p.c, [cell])
  }
  const trs = [...table.rows].slice(r0, r1 + 1)
  for (const tr of trs) tr.remove()
}

/** Takes out grid columns c0…c1. A merged cell reaching past them gets narrower. */
export function deleteColumns(table: HTMLTableElement, c0: number, c1: number) {
  const g = gridOf(table)
  if (c0 <= 0 && c1 >= g.cols - 1) return table.remove()
  for (const [cell, p] of g.pos) {
    const end = p.c + p.cs - 1
    if (end < c0 || p.c > c1) continue
    const cut = Math.min(end, c1) - Math.max(p.c, c0) + 1
    if (cut >= p.cs) cell.remove()
    else setSpan(cell, p.rs, p.cs - cut)
  }
  const cols = colsOf(table)
  if (cols) {
    for (const col of cols.slice(c0, c1 + 1)) col.remove()
    normalize(table)
  }
}

// ---- Widths ----

const MIN_COL = 36

/** The <col>s of a table that has widths set. */
export function colsOf(table: HTMLTableElement): HTMLTableColElement[] | null {
  const cg = table.querySelector(':scope > colgroup')
  return cg ? ([...cg.querySelectorAll(':scope > col')] as HTMLTableColElement[]) : null
}

const pct = (col: HTMLTableColElement) => parseFloat(col.style.width) || 0

/** The columns' widths as drawn now, in pixels. */
export function columnWidths(table: HTMLTableElement): number[] {
  const g = gridOf(table)
  const out: number[] = Array(g.cols).fill(0)
  const known: boolean[] = Array(g.cols).fill(false)
  for (const [cell, p] of g.pos)
    if (p.cs === 1 && !known[p.c]) {
      out[p.c] = cell.getBoundingClientRect().width
      known[p.c] = true
    }
  // Columns only ever inside merged cells: an equal share of what's left.
  const total = table.getBoundingClientRect().width
  const missing = known.filter((k) => !k).length
  if (missing) {
    const rest = Math.max(0, total - out.reduce((a, b) => a + b, 0)) / missing
    known.forEach((k, i) => !k && (out[i] = rest))
  }
  return out
}

/** Sets column widths (pixels, as a share of the table) with a <colgroup>, made the first time it's needed. */
export function setWidths(table: HTMLTableElement, px: number[]) {
  let cg = table.querySelector(':scope > colgroup')
  if (!cg) {
    cg = document.createElement('colgroup')
    table.prepend(cg)
  }
  const cols = [...cg.querySelectorAll(':scope > col')]
  while (cols.length < px.length) cols.push(cg.appendChild(document.createElement('col')))
  while (cols.length > px.length) cols.pop()!.remove()
  const total = px.reduce((a, b) => a + b, 0) || 1
  cols.forEach((col, i) => ((col as HTMLElement).style.width = `${((px[i] / total) * 100).toFixed(2)}%`))
}

/** Drags the line after column `i` by `dx` pixels from widths `start`. The last line makes the whole table wider or narrower. */
export function resizeColumn(table: HTMLTableElement, start: number[], i: number, dx: number, room: number) {
  const px = [...start]
  if (i < px.length - 1) {
    const move = Math.max(MIN_COL - px[i], Math.min(px[i + 1] - MIN_COL, dx))
    px[i] += move
    px[i + 1] -= move
  } else {
    const total = start.reduce((a, b) => a + b, 0)
    const target = Math.max(MIN_COL * px.length, Math.min(room, total + dx))
    px[i] = Math.max(MIN_COL, px[i] + (target - total))
    const width = px.reduce((a, b) => a + b, 0)
    table.style.width = width >= room - 1 ? '' : `${((width / room) * 100).toFixed(2)}%`
  }
  setWidths(table, px)
}

/** Every column the same width. */
export function distributeColumns(table: HTMLTableElement) {
  setWidths(table, Array(gridOf(table).cols).fill(1))
}

/** A new column (at `at`) gets an average share; the others give up room for it. */
function evenNew(table: HTMLTableElement, at: number) {
  const cols = colsOf(table)!
  const others = cols.filter((_, i) => i !== at)
  const avg = others.length ? others.reduce((a, c) => a + pct(c), 0) / others.length : 100
  cols[at].style.width = `${avg}%`
  normalize(table)
}

function normalize(table: HTMLTableElement) {
  const cols = colsOf(table)
  if (!cols?.length) return
  const total = cols.reduce((a, c) => a + pct(c), 0) || 1
  for (const c of cols) c.style.width = `${((pct(c) / total) * 100).toFixed(2)}%`
}

/** Drags the bottom line of row `r` to make it `h` pixels high (never less than its writing needs). */
export function resizeRow(table: HTMLTableElement, r: number, h: number) {
  const tr = table.rows[r]
  if (tr) tr.style.height = `${Math.max(24, Math.round(h))}px`
}

// ---- Colours ----

export const CELL_COLORS: { label: string; value: string; swatch: string }[] = [
  { label: 'No colour', value: '', swatch: 'transparent' },
  { label: 'Grey', value: 'rgba(161, 161, 170, 0.16)', swatch: '#a1a1aa' },
  { label: 'Blue', value: 'rgba(91, 140, 255, 0.18)', swatch: '#5b8cff' },
  { label: 'Green', value: 'rgba(16, 185, 129, 0.18)', swatch: '#10b981' },
  { label: 'Yellow', value: 'rgba(245, 158, 11, 0.18)', swatch: '#f59e0b' },
  { label: 'Red', value: 'rgba(244, 63, 94, 0.18)', swatch: '#f43f5e' },
  { label: 'Purple', value: 'rgba(168, 85, 247, 0.18)', swatch: '#a855f7' },
]

export function colorCells(cells: Cell[], value: string) {
  for (const c of cells) c.style.backgroundColor = value
}

/** Empties the cells (a block of them selected, then Delete). */
export function clearCells(cells: Cell[]) {
  for (const c of cells) c.replaceChildren(document.createElement('br'))
}

export function makeTable(rows: number, cols: number) {
  const t = document.createElement('table')
  const body = t.appendChild(document.createElement('tbody'))
  for (let i = 0; i < rows; i++) {
    const tr = body.appendChild(document.createElement('tr'))
    for (let j = 0; j < cols; j++) tr.appendChild(blankCell())
  }
  return t
}
