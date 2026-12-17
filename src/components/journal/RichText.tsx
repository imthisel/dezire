import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Baseline,
  Bold,
  ChevronDown,
  Columns3,
  Eraser,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Rows3,
  Strikethrough,
  Table,
  Trash2,
  Underline,
  type LucideIcon,
} from 'lucide-react'
import { STAMP_GAP } from '../../lib/journal'
import { live } from '../../lib/prefs'

/**
 * A writing box with formatting: bold, italic, underline, colours, highlight, text size, headings, lists and tables.
 * It keeps HTML, always cleaned (see `cleanHtml`), so nothing pasted or saved can run code or bring in odd styling.
 *
 * With `stamp`, it marks when writing happened: typing after 5 minutes or more without typing puts the time (from this
 * device's clock) above the new writing. Typing again within 5 minutes doesn't add another.
 */
export function RichText({
  value,
  onChange,
  placeholder,
  stamp,
  minHeight = 120,
  label,
}: {
  value: string
  onChange: (html: string, typedAt?: number) => void
  placeholder?: string
  /** When the box was last typed in (ms): turns on time stamps */
  stamp?: number
  minHeight?: number
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<string>(value)
  const typedAt = useRef(stamp ?? 0)
  const [empty, setEmpty] = useState(!value)
  const [focused, setFocused] = useState(false)
  const [inTable, setInTable] = useState(false)
  const [states, setStates] = useState({ bold: false, italic: false, underline: false, strike: false })
  const stamping = stamp !== undefined
  // The newest onChange, for listeners set up once.
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    if (stamp !== undefined && stamp > typedAt.current) typedAt.current = stamp
  }, [stamp])

  // What's saved, shown (also when it changes from another device), but never while typing in it here.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (value === last.current && el.innerHTML) return
    if (document.activeElement === el && el.innerHTML) return
    el.innerHTML = cleanHtml(value)
    last.current = value
    setEmpty(isBlank(el))
  }, [value])

  const emit = () => {
    const el = ref.current
    if (!el) return
    const html = isBlank(el) && !el.querySelector('table,.jr-stamp') ? '' : el.innerHTML
    setEmpty(isBlank(el))
    if (html === last.current) return
    last.current = html
    if (stamping) {
      typedAt.current = Date.now()
      change.current(html, typedAt.current)
    } else change.current(html)
  }

  // Time stamps: before new writing goes in, after 5 minutes or more without typing.
  useEffect(() => {
    const el = ref.current
    if (!el || !stamping) return
    const before = (e: InputEvent) => {
      if (!e.inputType.startsWith('insert') || e.inputType === 'insertFromPaste') return
      if (Date.now() - typedAt.current < STAMP_GAP) return
      if (addStamp(el, e)) {
        e.preventDefault()
        emit()
      }
    }
    el.addEventListener('beforeinput', before)
    return () => el.removeEventListener('beforeinput', before)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamping])

  // Which buttons are on, and whether the caret is in a table (for its tools).
  useEffect(() => {
    if (!focused) return
    const update = () => {
      const sel = window.getSelection()
      const node = sel?.anchorNode
      if (!node || !ref.current?.contains(node)) return
      setInTable(!!cellOf(node))
      setStates({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
      })
    }
    update()
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [focused])

  const run = (cmd: string, arg?: string) => {
    ref.current?.focus()
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(cmd, false, arg)
    emit()
  }

  const table = (fn: (cell: HTMLTableCellElement) => void) => {
    const cell = cellOf(window.getSelection()?.anchorNode ?? null)
    if (!cell || !ref.current?.contains(cell)) return
    fn(cell)
    emit()
  }

  return (
    <div
      className={`jr-box overflow-hidden rounded-xl border bg-black/20 transition ${focused ? 'border-indigo-400/40 ring-2 ring-indigo-400/10' : 'border-white/[0.08] hover:border-white/[0.14]'}`}
    >
      <Toolbar
        run={run}
        states={states}
        inTable={inTable}
        insertTable={(rows, cols) => {
          ref.current?.focus()
          const r = '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>'
          document.execCommand('insertHTML', false, `<table><tbody>${r.repeat(rows)}</tbody></table><div><br></div>`)
          emit()
        }}
        table={table}
      />
      <div className="relative">
        {empty && placeholder && (
          <p aria-hidden className="pointer-events-none absolute left-4 top-3 select-none text-[15px] text-zinc-600">
            {placeholder}
          </p>
        )}
        <div
          ref={ref}
          role="textbox"
          aria-multiline
          aria-label={label}
          contentEditable
          suppressContentEditableWarning
          spellCheck
          onInput={emit}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            emit()
          }}
          onPaste={(e) => {
            const html = e.clipboardData.getData('text/html')
            const text = e.clipboardData.getData('text/plain')
            e.preventDefault()
            const el = ref.current
            if (el && stamping && Date.now() - typedAt.current >= STAMP_GAP) addStamp(el, null)
            if (html) document.execCommand('insertHTML', false, cleanHtml(html, true))
            else document.execCommand('insertText', false, text)
            emit()
          }}
          onKeyDown={(e) => {
            // Tab moves between table cells (and adds a row after the last one).
            if (e.key !== 'Tab') return
            const cell = cellOf(window.getSelection()?.anchorNode ?? null)
            if (!cell) return
            e.preventDefault()
            const cells = [...(cell.closest('table')?.querySelectorAll('td,th') ?? [])] as HTMLElement[]
            const i = cells.indexOf(cell)
            let next = cells[i + (e.shiftKey ? -1 : 1)]
            if (!next && !e.shiftKey) {
              addRow(cell)
              next = cell.closest('tr')!.nextElementSibling!.firstElementChild as HTMLElement
              emit()
            }
            if (next) caretIn(next)
          }}
          style={{ minHeight }}
          className="jr-editor px-4 py-3 text-[15px] leading-relaxed text-zinc-100 outline-none"
        />
      </div>
    </div>
  )
}

// ---- Toolbar ----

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
  ['Small', '2'],
  ['Normal', '3'],
  ['Large', '5'],
  ['Huge', '6'],
] as const

function Toolbar({
  run,
  states,
  inTable,
  insertTable,
  table,
}: {
  run: (cmd: string, arg?: string) => void
  states: { bold: boolean; italic: boolean; underline: boolean; strike: boolean }
  inTable: boolean
  insertTable: (rows: number, cols: number) => void
  table: (fn: (cell: HTMLTableCellElement) => void) => void
}) {
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      // Keeps the selection in the writing box while a button is pressed.
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('input')) e.preventDefault()
      }}
      className="scrollbar-none flex items-center gap-0.5 overflow-x-auto border-b border-white/[0.06] bg-white/[0.02] px-1.5 py-1"
    >
      <Btn icon={Pilcrow} label="Normal text" onClick={() => run('formatBlock', '<div>')} />
      <Btn icon={Heading1} label="Heading" onClick={() => run('formatBlock', '<h2>')} />
      <Btn icon={Heading2} label="Subheading" onClick={() => run('formatBlock', '<h3>')} />
      <Sep />
      <Pop label="Text size" trigger={<span className="flex items-center gap-0.5 px-1 text-[12px] font-semibold">Aa<ChevronDown className="h-3 w-3" /></span>}>
        {(close) =>
          SIZES.map(([name, size]) => (
            <button
              key={size}
              type="button"
              onClick={() => {
                run('fontSize', size)
                close()
              }}
              className="flex w-full items-center rounded-lg px-3 py-1.5 text-left text-zinc-200 hover:bg-white/[0.07]"
              style={{ fontSize: { '2': 13, '3': 15, '5': 20, '6': 26 }[size] }}
            >
              {name}
            </button>
          ))
        }
      </Pop>
      <Btn icon={Bold} label="Bold (Ctrl+B)" on={states.bold} onClick={() => run('bold')} />
      <Btn icon={Italic} label="Italic (Ctrl+I)" on={states.italic} onClick={() => run('italic')} />
      <Btn icon={Underline} label="Underline (Ctrl+U)" on={states.underline} onClick={() => run('underline')} />
      <Btn icon={Strikethrough} label="Strikethrough" on={states.strike} onClick={() => run('strikeThrough')} />
      <Pop label="Text colour" trigger={<Baseline className="h-4 w-4" />}>
        {(close) => (
          <Swatches
            list={TEXT_COLORS}
            onPick={(c) => {
              run('foreColor', c || '#e4e4e7')
              close()
            }}
            text
          />
        )}
      </Pop>
      <Pop label="Highlight" trigger={<Highlighter className="h-4 w-4" />}>
        {(close) => (
          <Swatches
            list={HIGHLIGHTS}
            onPick={(c) => {
              run('hiliteColor', c)
              close()
            }}
          />
        )}
      </Pop>
      <Sep />
      <Btn icon={List} label="Bulleted list" onClick={() => run('insertUnorderedList')} />
      <Btn icon={ListOrdered} label="Numbered list" onClick={() => run('insertOrderedList')} />
      <Btn icon={Minus} label="Divider line" onClick={() => run('insertHorizontalRule')} />
      <Pop label="Insert a table" trigger={<Table className="h-4 w-4" />}>
        {(close) => (
          <TablePicker
            onPick={(r, c) => {
              insertTable(r, c)
              close()
            }}
          />
        )}
      </Pop>
      {inTable && (
        <>
          <Sep />
          <Btn icon={Rows3} label="Add a row below" onClick={() => table(addRow)} />
          <Btn icon={Columns3} label="Add a column to the right" onClick={() => table(addColumn)} />
          <TextBtn label="Remove this row" onClick={() => table(removeRow)}>
            −Row
          </TextBtn>
          <TextBtn label="Remove this column" onClick={() => table(removeColumn)}>
            −Col
          </TextBtn>
          <Btn icon={Trash2} label="Delete the table" onClick={() => table((c) => c.closest('table')?.remove())} danger />
        </>
      )}
      <Sep />
      <Btn icon={Eraser} label="Clear formatting" onClick={() => run('removeFormat')} />
    </div>
  )
}

const Sep = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-white/[0.08]" />

function Btn({ icon: Icon, label, onClick, on, danger }: { icon: LucideIcon; label: string; onClick: () => void; on?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition ${
        on ? 'bg-indigo-500/20 text-indigo-200' : danger ? 'text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300' : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
      }`}
    >
      <Icon className="h-4 w-4" />
    </button>
  )
}

function TextBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="h-8 shrink-0 rounded-lg px-1.5 text-[11px] font-semibold text-zinc-400 transition hover:bg-white/[0.07] hover:text-white">
      {children}
    </button>
  )
}

/** A toolbar button that opens a small panel under it. */
function Pop({ label, trigger, children }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      // Its own button toggles it (on click); inside the panel stays open.
      if (e.type !== 'keydown' && (panel.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node))) return
      setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [open])
  return (
    <>
      <button
        ref={btn}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => {
          const r = btn.current!.getBoundingClientRect()
          setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 228)), top: r.bottom + 6 })
          setOpen((o) => !o)
        }}
        className={`grid h-8 min-w-8 shrink-0 place-items-center rounded-lg transition ${open ? 'bg-white/[0.08] text-white' : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'}`}
      >
        {trigger}
      </button>
      {open && pos && (
        <div
          ref={panel}
          style={{ left: pos.left, top: pos.top }}
          className="animate-fade fixed z-[70] w-[220px] rounded-xl border border-white/10 bg-[#12141b] p-1.5 shadow-2xl shadow-black/60"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </>
  )
}

function Swatches({ list, onPick, text }: { list: readonly (readonly [string, string])[]; onPick: (c: string) => void; text?: boolean }) {
  return (
    <div className="grid grid-cols-4 gap-1.5 p-1">
      {list.map(([name, c]) => (
        <button
          key={name}
          type="button"
          title={name}
          aria-label={name}
          onClick={() => onPick(c)}
          className="grid h-10 place-items-center rounded-lg border border-white/10 transition hover:scale-105 hover:border-white/30"
          style={text ? undefined : { background: c === 'transparent' ? undefined : c }}
        >
          {text ? (
            <span className="text-base font-bold" style={{ color: c || '#e4e4e7' }}>
              A
            </span>
          ) : c === 'transparent' ? (
            <span className="text-[10px] text-zinc-400">None</span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState<[number, number]>([3, 3])
  return (
    <div className="p-1">
      <div className="grid grid-cols-6 gap-1" onMouseLeave={() => setHover([3, 3])}>
        {Array.from({ length: 36 }, (_, i) => {
          const r = Math.floor(i / 6) + 1
          const c = (i % 6) + 1
          const on = r <= hover[0] && c <= hover[1]
          return (
            <button
              key={i}
              type="button"
              aria-label={`${r} by ${c}`}
              onMouseEnter={() => setHover([r, c])}
              onFocus={() => setHover([r, c])}
              onClick={() => onPick(r, c)}
              className={`h-7 rounded-md border transition ${on ? 'border-indigo-400/60 bg-indigo-500/25' : 'border-white/10 bg-white/[0.03]'}`}
            />
          )
        })}
      </div>
      <p className="mt-1.5 text-center text-[12px] text-zinc-400">
        {hover[0]} × {hover[1]} table
      </p>
    </div>
  )
}

// ---- Tables ----

function cellOf(node: Node | null): HTMLTableCellElement | null {
  const el = node instanceof Element ? node : node?.parentElement
  return (el?.closest('td,th') as HTMLTableCellElement | null) ?? null
}
function caretIn(el: HTMLElement) {
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(r)
}
const blankCell = (tag = 'td') => {
  const c = document.createElement(tag)
  c.appendChild(document.createElement('br'))
  return c
}
function addRow(cell: HTMLTableCellElement) {
  const row = cell.closest('tr')!
  const next = document.createElement('tr')
  for (let i = 0; i < row.cells.length; i++) next.appendChild(blankCell())
  row.after(next)
}
function addColumn(cell: HTMLTableCellElement) {
  const i = cell.cellIndex
  for (const row of cell.closest('table')!.rows) row.cells[i] ? row.cells[i].after(blankCell(row.cells[i].tagName.toLowerCase())) : row.appendChild(blankCell())
}
function removeRow(cell: HTMLTableCellElement) {
  const table = cell.closest('table')!
  cell.closest('tr')!.remove()
  if (!table.rows.length) table.remove()
}
function removeColumn(cell: HTMLTableCellElement) {
  const table = cell.closest('table')!
  const i = cell.cellIndex
  for (const row of [...table.rows]) {
    row.cells[i]?.remove()
    if (!row.cells.length) row.remove()
  }
  if (!table.rows.length) table.remove()
}

// ---- Time stamps ----

function stampEl(at: number) {
  const el = document.createElement('div')
  el.className = 'jr-stamp'
  el.contentEditable = 'false'
  el.dataset.t = new Date(at).toISOString()
  el.textContent = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: live.clock === '12' })
  return el
}
const newLine = () => {
  const d = document.createElement('div')
  d.appendChild(document.createElement('br'))
  return d
}

/**
 * Puts the time above the writing about to be typed. Returns true when it also put that writing in itself (the caret was
 * at the end of earlier writing: the new writing starts on its own line, under the time), so the browser shouldn't.
 */
function addStamp(root: HTMLElement, e: InputEvent | null): boolean {
  const sel = window.getSelection()
  if (!sel?.rangeCount || !root.contains(sel.anchorNode)) return false
  const now = Date.now()
  let block: Node | null = sel.anchorNode
  while (block && block.parentNode !== root) block = block.parentNode
  // Caret right in the box (it's empty, or between blocks).
  if ((!block || block === root) && !(e && !e.cancelable)) {
    const line = newLine()
    const at = root.childNodes[sel.anchorOffset] ?? null
    root.insertBefore(stampEl(now), at)
    root.insertBefore(line, at)
    caretIn(line)
    return finish(line, e)
  }
  if (!block || block === root) {
    root.insertBefore(stampEl(now), root.childNodes[sel.anchorOffset] ?? null)
    return false
  }
  if (block.nodeType === Node.TEXT_NODE) {
    const wrap = document.createElement('div')
    const offset = sel.anchorOffset
    root.replaceChild(wrap, block)
    wrap.appendChild(block)
    const r = document.createRange()
    r.setStart(block, offset)
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
    block = wrap
  }
  const el = block as HTMLElement
  if (el.classList?.contains('jr-stamp')) return false
  // Writing in a table or list: the time goes above it once, not inside it.
  if (el.tagName === 'TABLE' || el.tagName === 'UL' || el.tagName === 'OL') {
    if (!(el.previousElementSibling as HTMLElement | null)?.classList.contains('jr-stamp')) root.insertBefore(stampEl(now), el)
    return false
  }
  if (!(el.textContent ?? '').trim()) {
    const prev = el.previousElementSibling as HTMLElement | null
    if (prev?.classList.contains('jr-stamp')) prev.replaceWith(stampEl(now))
    else root.insertBefore(stampEl(now), el)
    return false
  }
  if (e && !e.cancelable) {
    // Typing a word on a phone keyboard can't be taken over: the time goes above, without moving the caret.
    if (!(el.previousElementSibling as HTMLElement | null)?.classList.contains('jr-stamp')) root.insertBefore(stampEl(now), el)
    return false
  }
  if (atEnd(el, sel)) {
    const line = newLine()
    el.after(stampEl(now), line)
    caretIn(line)
    return finish(line, e)
  }
  // In the middle of earlier writing: that's an edit, so no time.
  return false
}

/** After a new line was made for the writing: puts the typed text in it, when the browser allows taking it over. */
function finish(line: HTMLElement, e: InputEvent | null): boolean {
  if (!e || !e.cancelable) return false
  if (e.inputType === 'insertText' && e.data) {
    line.textContent = e.data
    caretIn(line)
    return true
  }
  // Enter: the new line is already there.
  return e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak'
}

function atEnd(el: HTMLElement, sel: Selection) {
  const r = document.createRange()
  r.selectNodeContents(el)
  r.setStart(sel.anchorNode!, sel.anchorOffset)
  return !r.toString().trim()
}

const isBlank = (el: HTMLElement) => !(el.textContent ?? '').trim() && !el.querySelector('table,hr')

// ---- Cleaning ----

const KEEP = new Set(['DIV', 'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'HR', 'SUB', 'SUP', 'MARK'])
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS'])
const STYLES = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align']
const SAFE_VALUE = /^[#\w\s(),.%-]+$/

/** HTML cut down to what the writing boxes use. `pasted`: colours and sizes from elsewhere are dropped too (they'd clash with the page). */
export function cleanHtml(html: string, pasted = false): string {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const walk = (parent: Element) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.COMMENT_NODE) {
        node.remove()
        continue
      }
      if (!(node instanceof Element)) continue
      const tag = node.tagName.toUpperCase()
      if (DROP.has(tag)) {
        node.remove()
        continue
      }
      walk(node)
      if (!KEEP.has(tag)) {
        node.replaceWith(...node.childNodes)
        continue
      }
      const stamp = tag === 'DIV' && node.classList.contains('jr-stamp') && !pasted
      const style = (node as HTMLElement).style
      const keptStyle: string[] = []
      if (!pasted)
        for (const p of STYLES) {
          const v = style?.getPropertyValue(p)
          if (v && SAFE_VALUE.test(v) && !/url|expression/i.test(v)) keptStyle.push(`${p}: ${v}`)
        }
      const size = node.getAttribute('size')
      const color = node.getAttribute('color')
      const span = [node.getAttribute('colspan'), node.getAttribute('rowspan')]
      const t = node.getAttribute('data-t')
      for (const a of [...node.attributes]) node.removeAttribute(a.name)
      if (keptStyle.length) node.setAttribute('style', keptStyle.join('; '))
      if (tag === 'FONT' && !pasted) {
        if (size && /^[1-7]$/.test(size)) node.setAttribute('size', size)
        if (color && /^#[0-9a-f]{3,8}$/i.test(color)) node.setAttribute('color', color)
      }
      if ((tag === 'TD' || tag === 'TH') && !pasted) {
        if (span[0] && /^\d{1,2}$/.test(span[0])) node.setAttribute('colspan', span[0])
        if (span[1] && /^\d{1,2}$/.test(span[1])) node.setAttribute('rowspan', span[1])
      }
      if (stamp) {
        node.setAttribute('class', 'jr-stamp')
        node.setAttribute('contenteditable', 'false')
        if (t && /^[\d\-:.TZ]+$/.test(t)) node.setAttribute('data-t', t)
      }
    }
  }
  walk(doc.body)
  return doc.body.innerHTML
}
