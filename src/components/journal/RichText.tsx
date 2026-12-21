import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Clock, Columns3, Heading1, Heading2, List, ListOrdered, Lock, LockOpen, Minus, PenLine, Pilcrow, Rows3, Table, Trash2, type LucideIcon } from 'lucide-react'
import { STAMP_GAP } from '../../lib/journal'
import { live } from '../../lib/prefs'
import { mergeHtml } from '../../lib/mergeText'

/**
 * A writing area of the journal: no box, it reads like part of the page. Select text and a formatting bar pops up
 * (FormatBubble); type "/" on an empty line for headings, lists, tables and dividers. It keeps HTML, always cleaned
 * (see `cleanHtml`), so nothing pasted or saved can run code.
 *
 * With `stamp`, rows get the time they were written, like "11:03am, the things I want to say.": typing on a new row puts
 * the time at its start when it's been 5 minutes or more since the last time in the area (within 5 minutes, the row
 * belongs to the time above it). A time is locked once it's there; click it to unlock it (it then follows the latest
 * typing on its row), set it to now, change it or remove it.
 */
export function RichText({
  value,
  onChange,
  placeholder,
  stamp,
  minHeight = 120,
  label,
  day,
  numbered,
  slots = 0,
}: {
  value: string
  onChange: (html: string, typedAt?: number) => void
  placeholder?: string
  /** When the area was last typed in (ms): turns on time stamps */
  stamp?: number
  minHeight?: number | string
  label: string
  /** The journal day this area belongs to ("YYYY-MM-DD"): a time from any other day shows its date too, "Dec 18, 11:03am," */
  day?: string
  /** Each line is numbered by itself: 1, 2, 3… (blank lines are skipped) */
  numbered?: boolean
  /**
   * With `numbered`: this many numbered rows are always there, ready to fill in (1, 2, 3 for slots = 3). Enter on a row
   * goes to the next empty one; Enter on the last row adds another, as usual, so the list can go past them.
   */
  slots?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  /** What's in the area, as last shown or passed on. */
  const last = useRef<string>(value)
  /** What's saved now: more than what's shown, if another device's writing came in while typing here. */
  const saved = useRef<string>(value)
  saved.current = value
  const typedAt = useRef(stamp ?? 0)
  const [empty, setEmpty] = useState(!value)
  const [slash, setSlash] = useState<{ x: number; y: number; q: string; i: number } | null>(null)
  const [tableAt, setTableAt] = useState<{ x: number; y: number } | null>(null)
  const stamping = stamp !== undefined
  // The newest onChange, for listeners set up once.
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    if (stamp !== undefined && stamp > typedAt.current) typedAt.current = stamp
  }, [stamp])

  // What's saved, shown (also when it changes from another device), but never while typing in it here.
  const show = () => {
    const el = ref.current
    if (!el) return
    const value = saved.current
    if (value === last.current && el.innerHTML) return
    if (document.activeElement === el && el.innerHTML) return
    el.innerHTML = cleanHtml(value)
    last.current = value
    setEmpty(isBlank(el))
    pad()
  }
  /** Tops the rows up to `slots`. */
  const pad = () => {
    const el = ref.current
    if (!el || !numbered || !slots) return
    if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) wrapLoose(el)
    let rows = [...el.children].filter((c) => (c.tagName === 'DIV' || c.tagName === 'P') && !c.classList.contains('jr-stamp')).length
    for (; rows < slots; rows++) el.insertAdjacentHTML('beforeend', '<div><br></div>')
  }
  useLayoutEffect(show, [value])

  const emit = () => {
    const el = ref.current
    if (!el) return
    const html = isBlank(el) ? '' : el.innerHTML
    setEmpty(isBlank(el))
    if (html === last.current) return
    // Another device's writing came in since, and isn't shown while typing here: it's kept in what's passed on.
    const out = saved.current === last.current ? html : mergeHtml(last.current, html, saved.current)
    last.current = html
    saved.current = out
    if (stamping) {
      typedAt.current = Date.now()
      change.current(out, typedAt.current)
    } else change.current(out)
  }
  const emitRef = useRef(emit)
  emitRef.current = emit

  /** The empty row typing is about to start on: once the typing is in, it may get the time. */
  const fresh = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !stamping) return
    const before = (e: InputEvent) => {
      if (e.inputType.startsWith('insert')) fresh.current = emptyRowAtCaret(el)
    }
    el.addEventListener('beforeinput', before)
    return () => el.removeEventListener('beforeinput', before)
  }, [stamping])

  /** After typing: a new row gets the time (5 minutes or more since the last one), and an unlocked time follows the typing. */
  const afterTyping = () => {
    const el = ref.current
    if (!el || !stamping) return
    const row = fresh.current
    fresh.current = null
    if (row) stampRow(el, row)
    refreshUnlocked(el)
  }

  // The menu of a time that was clicked.
  const [stampMenu, setStampMenu] = useState<{ el: HTMLElement; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!stampMenu) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      if (e.type === 'pointerdown' && (e.target as HTMLElement).closest('[data-stamp-menu]')) return
      setStampMenu(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [stampMenu])
  const changeStamp = (fn: (st: HTMLElement) => void) => {
    if (!stampMenu) return
    fn(stampMenu.el)
    emitRef.current()
  }

  // Table tools, above the table the caret is in.
  useEffect(() => {
    const update = () => {
      const node = window.getSelection()?.anchorNode ?? null
      const table = node && ref.current?.contains(node) ? cellOf(node)?.closest('table') : null
      if (!table) return setTableAt(null)
      const r = table.getBoundingClientRect()
      setTableAt({ x: r.right, y: r.top })
    }
    document.addEventListener('selectionchange', update)
    window.addEventListener('scroll', update, true)
    return () => {
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [])

  /** The "/" menu: open while the line holds just "/" and what's typed after it. */
  const checkSlash = () => {
    const sel = window.getSelection()
    const line = sel?.anchorNode && ref.current?.contains(sel.anchorNode) ? lineOf(ref.current, sel.anchorNode) : null
    const m = line ? /^\/(\w{0,12})$/.exec(textOf(line)) : null
    if (!m || !sel?.rangeCount) return setSlash(null)
    const r = sel.getRangeAt(0).getBoundingClientRect()
    const q = m[1].toLowerCase()
    setSlash((s) => ({ x: r.left, y: r.bottom + 6, q, i: s && s.q === q ? s.i : 0 }))
  }
  const options = slash ? SLASH.filter((o) => o.label.toLowerCase().includes(slash.q) || o.keys.includes(slash.q)) : []

  const choose = (o: SlashOption) => {
    const el = ref.current
    const sel = window.getSelection()
    if (!el || !sel?.anchorNode) return
    const line = lineOf(el, sel.anchorNode)
    if (line !== el) {
      line.replaceChildren(document.createElement('br'))
      caretIn(line, true)
    } else {
      // The "/" typed straight in the area.
      for (const n of [...el.childNodes]) if (n.nodeType === Node.TEXT_NODE && /^\/\w*$/.test((n.textContent ?? '').trim())) n.remove()
      caretIn(el)
    }
    setSlash(null)
    document.execCommand('styleWithCSS', false, 'true')
    o.run()
    emit()
  }

  const table = (fn: (cell: HTMLTableCellElement) => void) => {
    const cell = cellOf(window.getSelection()?.anchorNode ?? null)
    if (!cell || !ref.current?.contains(cell)) return
    fn(cell)
    emit()
  }

  return (
    <div className="relative">
      {empty && placeholder && (
        <p aria-hidden className={`pointer-events-none absolute top-0 select-none text-[15px] leading-relaxed text-zinc-600 ${numbered ? 'left-[1.9em]' : 'left-0'}`}>
          {numbered && !slots && <span className="absolute -left-[1.9em] w-[1.4em] text-right font-semibold text-rose-300/50">1.</span>}
          {placeholder}
        </p>
      )}
      <div
        ref={ref}
        role="textbox"
        aria-multiline
        aria-label={label}
        data-rich="block"
        data-day={day}
        contentEditable
        suppressContentEditableWarning
        spellCheck
        onFocus={() => {
          // A numbered list starts with its first row, so the first line gets its number too.
          const el = ref.current
          if (slots && el && !textOf(el)) {
            pad()
            const row = el.querySelector(':scope > div')
            if (row instanceof HTMLElement) caretIn(row, true)
            return
          }
          if (!numbered || !el || el.firstElementChild || textOf(el)) return
          el.innerHTML = '<div><br></div>'
          const row = el.querySelector(":scope > div")
          if (row instanceof HTMLElement) caretIn(row, true)
        }}
        onInput={() => {
          // Writing typed straight in the area goes in a row, so it gets its number.
          if (numbered && ref.current && [...ref.current.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) wrapLoose(ref.current)
          pad()
          afterTyping()
          emit()
          checkSlash()
        }}
        onClick={(e) => {
          const st = (e.target as HTMLElement).closest<HTMLElement>('.jr-stamp')
          if (!st || !stamping) return
          const r = st.getBoundingClientRect()
          setStampMenu({ el: st, x: r.left, y: r.bottom + 6 })
        }}
        onBlur={() => {
          emit()
          // Done typing: anything that came in from another device meanwhile shows now.
          setTimeout(show, 0)
          setTimeout(() => setSlash(null), 150)
        }}
        onPaste={(e) => {
          const html = e.clipboardData.getData('text/html')
          const text = e.clipboardData.getData('text/plain')
          e.preventDefault()
          const el = ref.current
          if (el && stamping) fresh.current = emptyRowAtCaret(el)
          if (html) document.execCommand('insertHTML', false, cleanHtml(html, true))
          else document.execCommand('insertText', false, text)
          afterTyping()
          emit()
        }}
        onKeyDown={(e) => {
          if (slash && options.length) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const d = e.key === 'ArrowDown' ? 1 : -1
              setSlash({ ...slash, i: (slash.i + d + options.length) % options.length })
              return
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              choose(options[Math.min(slash.i, options.length - 1)])
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              setSlash(null)
              return
            }
          }
          // Numbered slots: Enter at the end of a row goes to the next row if it's still empty, instead of adding one.
          if (slots && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && ref.current) {
            const sel = window.getSelection()
            const row = sel?.anchorNode && sel.isCollapsed ? lineOf(ref.current, sel.anchorNode) : null
            const next = row && row !== ref.current && row.parentElement === ref.current ? row.nextElementSibling : null
            if (next instanceof HTMLElement && !textOf(next) && !next.querySelector('table,hr') && sel?.rangeCount) {
              const rest = document.createRange()
              rest.setStart(sel.anchorNode!, sel.anchorOffset)
              rest.setEnd(row!, row!.childNodes.length)
              if (!rest.toString()) {
                e.preventDefault()
                caretIn(next, true)
                return
              }
            }
          }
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
        className={`jr-editor text-[15px] leading-relaxed text-zinc-100 outline-none ${numbered ? 'jr-numbered' : ''} ${numbered && slots ? 'jr-slots' : ''}`}
      />

      {slash && options.length > 0 && (
        <div
          role="listbox"
          aria-label="Insert"
          onMouseDown={(e) => e.preventDefault()}
          style={{ left: Math.max(8, Math.min(slash.x, window.innerWidth - 232)), top: slash.y }}
          className="animate-fade fixed z-[80] w-56 rounded-xl border border-white/10 bg-[#14161e]/95 p-1 shadow-2xl shadow-black/60 backdrop-blur-xl"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Insert</p>
          {options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              role="option"
              aria-selected={i === slash.i}
              onMouseEnter={() => setSlash({ ...slash, i })}
              onClick={() => choose(o)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition ${i === slash.i ? 'bg-white/[0.08] text-white' : 'text-zinc-300'}`}
            >
              <o.icon className="h-4 w-4 text-zinc-400" />
              {o.label}
            </button>
          ))}
        </div>
      )}

      {stampMenu && <StampMenu at={stampMenu} change={changeStamp} close={() => setStampMenu(null)} />}

      {tableAt && (
        <div
          role="toolbar"
          aria-label="Table"
          onMouseDown={(e) => e.preventDefault()}
          style={{ left: Math.max(8, Math.min(tableAt.x - 220, window.innerWidth - 228)), top: Math.max(8, tableAt.y - 42) }}
          className="animate-fade fixed z-[70] flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#14161e]/95 p-1 shadow-xl shadow-black/50 backdrop-blur-xl"
        >
          <TBtn icon={Rows3} label="Add a row below" onClick={() => table(addRow)} />
          <TBtn icon={Columns3} label="Add a column to the right" onClick={() => table(addColumn)} />
          <button type="button" title="Remove this row" onClick={() => table(removeRow)} className="h-8 rounded-lg px-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08] hover:text-white">
            −Row
          </button>
          <button type="button" title="Remove this column" onClick={() => table(removeColumn)} className="h-8 rounded-lg px-1.5 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08] hover:text-white">
            −Col
          </button>
          <TBtn icon={Trash2} label="Delete the table" onClick={() => table((c) => c.closest('table')?.remove())} />
        </div>
      )}
    </div>
  )
}

function TBtn({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="grid h-8 w-8 place-items-center rounded-lg text-zinc-300 transition hover:bg-white/[0.08] hover:text-white">
      <Icon className="h-4 w-4" />
    </button>
  )
}

/** Focuses a writing area with the caret at its end (a click on empty space in a section). */
export function focusEnd(el: HTMLElement) {
  el.focus()
  // Into the last line (not after it), so the typing joins it.
  const last = el.lastElementChild as HTMLElement | null
  caretIn(last && /^(DIV|P|H\d)$/.test(last.tagName) && !last.classList.contains('jr-stamp') ? last : el)
}

// ---- The "/" menu ----

type SlashOption = { label: string; icon: LucideIcon; keys: string; run: () => void }
const exec = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg)
const SLASH: SlashOption[] = [
  { label: 'Heading', icon: Heading1, keys: 'h1 title', run: () => exec('formatBlock', '<h2>') },
  { label: 'Subheading', icon: Heading2, keys: 'h2 h3 sub', run: () => exec('formatBlock', '<h3>') },
  { label: 'Normal text', icon: Pilcrow, keys: 'text p', run: () => exec('formatBlock', '<div>') },
  { label: 'Bulleted list', icon: List, keys: 'ul bullet', run: () => exec('insertUnorderedList') },
  { label: 'Numbered list', icon: ListOrdered, keys: 'ol number', run: () => exec('insertOrderedList') },
  {
    label: 'Table',
    icon: Table,
    keys: 'grid',
    run: () => {
      const r = '<tr>' + '<td><br></td>'.repeat(3) + '</tr>'
      exec('insertHTML', `<table><tbody>${r.repeat(3)}</tbody></table><div><br></div>`)
    },
  },
  { label: 'Divider', icon: Minus, keys: 'hr line', run: () => exec('insertHorizontalRule') },
]

// ---- Lines, tables and the caret ----

const LINE_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'LI', 'TD', 'TH', 'BLOCKQUOTE'])

/** The line the caret is on: the nearest block inside the area (or the area itself). */
function lineOf(root: HTMLElement, node: Node): HTMLElement {
  let el: HTMLElement | null = node instanceof HTMLElement ? node : node.parentElement
  while (el && el !== root && !LINE_TAGS.has(el.tagName)) el = el.parentElement
  return el ?? root
}
/** Text, without time stamps. */
function textOf(el: HTMLElement) {
  let t = ''
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c instanceof HTMLElement && c.classList.contains('jr-stamp')) continue
      if (c.nodeType === Node.TEXT_NODE) t += c.textContent
      else walk(c)
    }
  }
  walk(el)
  return t.replace(/ /g, ' ').trim()
}

function cellOf(node: Node | null): HTMLTableCellElement | null {
  const el = node instanceof Element ? node : node?.parentElement
  return (el?.closest('td,th') as HTMLTableCellElement | null) ?? null
}
function caretIn(el: HTMLElement, start = false) {
  const r = document.createRange()
  r.selectNodeContents(el)
  r.collapse(start)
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

/** "11:03am" (or "23:03" on a 24-hour clock). */
function timeLabel(at: number) {
  const d = new Date(at)
  const m = String(d.getMinutes()).padStart(2, '0')
  if (live.clock === '24') return `${String(d.getHours()).padStart(2, '0')}:${m}`
  return `${d.getHours() % 12 || 12}:${m}${d.getHours() < 12 ? 'am' : 'pm'}`
}

/** A time at the start of a row: "11:03am,". Locked unless `locked` is false. It can't be typed into. */
function stampEl(at: number, day: string | undefined, locked = true) {
  const el = document.createElement('span')
  el.className = 'jr-stamp'
  el.contentEditable = 'false'
  el.dataset.lock = locked ? '1' : '0'
  setStampTime(el, at, day)
  return el
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/**
 * "11:03am," on its own day's page. Written on another day's page (catching up on yesterday, say), the date goes first:
 * "Dec 18, 11:03am," (and the year, when that's different too).
 */
function stampLabel(at: number, day: string | undefined) {
  const d = new Date(at)
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (!day || key === day) return `${timeLabel(at)},`
  const date = `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}${key.slice(0, 4) !== day.slice(0, 4) ? ` ${d.getFullYear()}` : ''}`
  return `${date}, ${timeLabel(at)},`
}
/** Sets a time (its page's day is taken from the writing area it's in, unless given). */
function setStampTime(el: HTMLElement, at: number, day?: string) {
  el.dataset.t = new Date(at).toISOString()
  el.textContent = stampLabel(at, day ?? el.closest<HTMLElement>('[data-day]')?.dataset.day)
}
const stampTime = (el: HTMLElement) => Date.parse(el.dataset.t ?? '') || 0
const isLocked = (el: HTMLElement) => el.dataset.lock !== '0'

/** The newest time in the area (0: none yet). */
function latestStamp(root: HTMLElement) {
  let t = 0
  for (const el of root.querySelectorAll<HTMLElement>('.jr-stamp')) t = Math.max(t, stampTime(el))
  return t
}

/** The row the caret is on, when it's empty and has no time yet (a heading or table cell never gets one). */
function emptyRowAtCaret(root: HTMLElement): HTMLElement | null {
  const sel = window.getSelection()
  if (!sel?.anchorNode || !root.contains(sel.anchorNode)) return null
  const line = lineOf(root, sel.anchorNode)
  if (/^H\d$/.test(line.tagName) || line.tagName === 'TD' || line.tagName === 'TH') return null
  if (line === root ? textOf(root) : textOf(line) || line.querySelector('.jr-stamp')) return null
  return line
}

/** Writing typed straight in the area (not in a row yet) is put in a row of its own, keeping the caret where it was. */
function wrapLoose(root: HTMLElement): HTMLElement | null {
  const loose = [...root.childNodes].filter((n) => !(n instanceof HTMLElement && /^(DIV|P|H\d|UL|OL|TABLE|BLOCKQUOTE|HR)$/.test(n.tagName)))
  if (!loose.length) return null
  const sel = window.getSelection()
  const node = sel?.anchorNode ?? null
  const offset = sel?.anchorOffset ?? 0
  const row = document.createElement('div')
  root.insertBefore(row, loose[0])
  for (const n of loose) row.appendChild(n)
  if (node?.isConnected && sel) {
    const r = document.createRange()
    r.setStart(node, Math.min(offset, node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length))
    r.collapse(true)
    sel.removeAllRanges()
    sel.addRange(r)
  }
  return row
}

/** A row that typing just started on gets the time, if it's been 5 minutes or more since the last time in the area. */
function stampRow(root: HTMLElement, row: HTMLElement) {
  if (!row.isConnected) return
  const line = row === root ? wrapLoose(root) : row
  if (!line) return
  const text = textOf(line)
  // Still empty (Enter), or the "/" menu.
  if (!text || text.startsWith('/') || line.querySelector('.jr-stamp')) return
  const now = Date.now()
  if (now - latestStamp(root) < STAMP_GAP) return
  line.prepend(stampEl(now, root.dataset.day))
}

/** An unlocked time on the row being typed on moves to now. */
function refreshUnlocked(root: HTMLElement) {
  const node = window.getSelection()?.anchorNode
  if (!node || !root.contains(node)) return
  const st = lineOf(root, node).querySelector<HTMLElement>('.jr-stamp[data-lock="0"]')
  if (st) setStampTime(st, Date.now())
}

/** What can be done with a time: lock or unlock it, set it to now, change it, remove it. */
function StampMenu({ at, change, close }: { at: { el: HTMLElement; x: number; y: number }; change: (fn: (st: HTMLElement) => void) => void; close: () => void }) {
  const [, redraw] = useState(0)
  const st = at.el
  const locked = isLocked(st)
  const t = new Date(stampTime(st) || Date.now())
  const value = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  const act = (fn: (st: HTMLElement) => void, done = true) => {
    change(fn)
    if (done) close()
    else redraw((n) => n + 1)
  }
  const item = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-zinc-200 transition hover:bg-white/[0.07]'
  return (
    <div
      data-stamp-menu
      role="menu"
      onMouseDown={(e) => !(e.target as HTMLElement).closest('input') && e.preventDefault()}
      style={{ left: Math.max(8, Math.min(at.x, window.innerWidth - 248)), top: at.y }}
      className="animate-fade fixed z-[80] w-60 rounded-xl border border-white/10 bg-[#14161e]/95 p-1 shadow-2xl shadow-black/60 backdrop-blur-xl"
    >
      <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[11px] text-zinc-500">
        {locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3 text-amber-300" />}
        {locked ? `Locked at ${stampLabel(t.getTime(), st.closest<HTMLElement>('[data-day]')?.dataset.day).slice(0, -1)}` : 'Unlocked: follows your typing on this row'}
      </p>
      {locked ? (
        <button type="button" role="menuitem" className={item} onClick={() => act((x) => (x.dataset.lock = '0'))}>
          <LockOpen className="h-4 w-4 text-zinc-400" /> Unlock time
        </button>
      ) : (
        <button type="button" role="menuitem" className={item} onClick={() => act((x) => (x.dataset.lock = '1'))}>
          <Lock className="h-4 w-4 text-zinc-400" /> Lock at {timeLabel(t.getTime())}
        </button>
      )}
      <button type="button" role="menuitem" className={item} onClick={() => act((x) => setStampTime(x, Date.now()))}>
        <Clock className="h-4 w-4 text-zinc-400" /> Set to now
      </button>
      <label className={`${item} cursor-default`}>
        <PenLine className="h-4 w-4 text-zinc-400" />
        <span className="flex-1">Change to</span>
        <input
          type="time"
          step={300}
          value={value}
          onChange={(e) => {
            const [h, m] = e.target.value.split(':').map(Number)
            if (Number.isNaN(h) || Number.isNaN(m)) return
            act((x) => {
              const d = new Date(stampTime(x) || Date.now())
              d.setHours(h, m, 0, 0)
              setStampTime(x, d.getTime())
            }, false)
          }}
          className="h-8 w-[6.5rem] rounded-md border border-white/10 bg-black/30 px-1.5 text-[13px] tabular-nums text-white outline-none [color-scheme:dark] focus:border-indigo-400/50"
        />
      </label>
      <button type="button" role="menuitem" className={`${item} hover:bg-rose-500/15 hover:text-rose-200`} onClick={() => act((x) => x.remove())}>
        <Trash2 className="h-4 w-4 text-zinc-400" /> Remove time
      </button>
    </div>
  )
}

const isBlank = (el: HTMLElement) => !textOf(el) && !el.querySelector('table,hr')

// ---- Cleaning ----

const KEEP = new Set(['DIV', 'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'HR', 'SUB', 'SUP', 'MARK'])
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS'])
const STYLES = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align']
const SAFE_VALUE = /^[#\w\s(),.%-]+$/

/** HTML cut down to what the journal uses. `pasted`: colours and sizes from elsewhere are dropped too (they'd clash with the page). */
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
      const stamp = (tag === 'DIV' || tag === 'SPAN') && node.classList.contains('jr-stamp') && !pasted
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
      const lock = node.getAttribute('data-lock')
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
        if (lock === '0' || lock === '1') node.setAttribute('data-lock', lock)
      }
    }
  }
  walk(doc.body)
  return doc.body.innerHTML
}

/** A heading's text as HTML: headings saved before they could be formatted are plain text. */
export const titleHtml = (v: string) => (/<[a-z][^>]*>/i.test(v) ? cleanHtml(v) : v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
