import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Check as CheckIcon, CheckCheck, CornerDownRight, GripVertical, Plus, X } from 'lucide-react'
import { newId, tick, type Check } from '../../lib/journal'
import { useSortable } from '../../sortable'

/**
 * A checklist where each task can have sub-tasks.
 * Enter adds the next task, Backspace in an empty task removes it, Tab makes a task a sub-task of the one above
 * (Shift+Tab takes it back out). Hold a task and drag it (or drag its grip) to put it in order; while its text is being
 * written in, holding selects text instead.
 * A task is ticked on its own, whatever its sub-tasks are (some can stay open). Ticking the last open sub-task ticks the
 * task too, as a shortcut; unticking a sub-task leaves the task as it is.
 */
export function Checklist({ items, onChange, placeholder = 'Add a task', label, addFirst, lateNote, didNote }: { items: Check[]; onChange: (next: Check[]) => void; placeholder?: string; label: string; /** The box to add a task goes above the list, and what's added there goes first */ addFirst?: boolean; /** The small note under a task that wasn't done in time: from when that was, and `old` if it's well past due */ lateNote?: (late: string) => { text: string; old: boolean }; /** The mark under a task done in the day, week or month before */ didNote?: { text: string; title: string } }) {
  const [focus, setFocus] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const update = (id: string, fn: (c: Check) => Check | null) => {
    const out: Check[] = []
    for (const c of items) {
      if (c.id === id) {
        const n = fn(c)
        if (n) out.push(n)
        continue
      }
      if (c.sub.some((s) => s.id === id)) {
        const sub: Check[] = []
        for (const s of c.sub) {
          if (s.id !== id) sub.push(s)
          else {
            const n = fn(s)
            if (n) sub.push(n)
          }
        }
        // Ticking the last open sub-task ticks the task; unticking one never unticks it.
        const allTicked = sub.length > 0 && sub.length === c.sub.length && sub.every((s) => s.done) && !c.sub.every((s) => s.done)
        out.push({ ...c, sub, done: c.done || allTicked })
        continue
      }
      out.push(c)
    }
    onChange(out)
  }

  const noteOf = (c: Check): Note | undefined => {
    if (c.done) return c.did && didNote ? { ...didNote, tone: 'did' } : undefined
    const late = c.late && lateNote?.(c.late)
    return late ? { text: late.text, title: late.old ? 'Overdue' : 'Not done yet', tone: late.old ? 'old' : 'late' } : undefined
  }

  const toggle = (c: Check) => update(c.id, (x) => tick(x, !x.done, !items.some((i) => i.id === x.id)))

  /** Where an id is: its task's index, and its index among the sub-tasks (-1 for a task). */
  const find = (id: string): [number, number] => {
    for (let i = 0; i < items.length; i++) {
      if (items[i].id === id) return [i, -1]
      const j = items[i].sub.findIndex((s) => s.id === id)
      if (j >= 0) return [i, j]
    }
    return [-1, -1]
  }

  const addAfter = (id: string) => {
    const [i, j] = find(id)
    const fresh: Check = { id: newId(), text: '', done: false, sub: [] }
    const next = structuredClone(items)
    if (j >= 0) next[i].sub.splice(j + 1, 0, fresh)
    else next.splice(i + 1, 0, fresh)
    onChange(next)
    setFocus(fresh.id)
  }

  const addSub = (id: string) => {
    const [i] = find(id)
    const fresh: Check = { id: newId(), text: '', done: false, sub: [] }
    const next = structuredClone(items)
    next[i].sub.push(fresh)
    next[i] = tick(next[i], false)
    onChange(next)
    setFocus(fresh.id)
  }

  const remove = (id: string, focusPrev: boolean) => {
    const [i, j] = find(id)
    if (focusPrev) {
      const prev = j > 0 ? items[i].sub[j - 1].id : j === 0 ? items[i].id : i > 0 ? (items[i - 1].sub.at(-1)?.id ?? items[i - 1].id) : null
      setFocus(prev)
    }
    update(id, () => null)
  }

  const indent = (id: string) => {
    const [i, j] = find(id)
    if (j >= 0 || i === 0) return
    const next = structuredClone(items)
    const [moved] = next.splice(i, 1)
    next[i - 1].sub.push({ ...moved, sub: [] }, ...moved.sub)
    onChange(next)
    setFocus(id)
  }

  const outdent = (id: string) => {
    const [i, j] = find(id)
    if (j < 0) return
    const next = structuredClone(items)
    const [moved] = next[i].sub.splice(j, 1)
    // Sub-tasks after it become its own.
    const after = next[i].sub.splice(j)
    next.splice(i + 1, 0, { ...moved, sub: after })
    onChange(next)
    setFocus(id)
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>, c: Check) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      addAfter(c.id)
    } else if (e.key === 'Backspace' && !c.text) {
      e.preventDefault()
      remove(c.id, true)
    } else if (e.key === 'Tab') {
      const [i, j] = find(c.id)
      if (e.shiftKey ? j >= 0 : j < 0 && i > 0) {
        e.preventDefault()
        if (e.shiftKey) outdent(c.id)
        else indent(c.id)
      }
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      const flat = items.flatMap((x) => [x.id, ...x.sub.map((s) => s.id)])
      const k = flat.indexOf(c.id) + (e.key === 'ArrowUp' ? -1 : 1)
      if (flat[k]) {
        e.preventDefault()
        setFocus(flat[k])
      }
    }
  }

  const addNew = () => {
    const text = draft.trim()
    if (!text) return
    const fresh: Check = { id: newId(), text, done: false, sub: [] }
    onChange(addFirst ? [fresh, ...items] : [...items, fresh])
    setDraft('')
  }

  const moveTop = (id: string, to: number) => {
    const next = items.filter((c) => c.id !== id)
    next.splice(to, 0, items.find((c) => c.id === id)!)
    onChange(next)
  }

  const addBox = (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        addNew()
      }}
      className="mt-1 flex items-center gap-2 rounded-lg px-1.5 py-1 transition max-sm:min-h-11 focus-within:bg-white/[0.03]"
    >
      <span className="w-4 shrink-0 max-sm:hidden" />
      <Plus className="h-4 w-4 shrink-0 text-zinc-500" />
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={addNew}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={2000}
        className="min-w-0 flex-1 bg-transparent py-1 text-[15px] text-zinc-100 outline-none placeholder:text-zinc-500"
      />
    </form>
  )

  return (
    <div role="group" aria-label={label}>
      {addFirst && addBox}
      {items.length > 0 && (
        <ul className="space-y-0.5">
          {items.map((c, i) => (
            <TopRow key={c.id} c={c} index={i} ids={() => items.map((x) => x.id)} dragId={dragId} setDragId={setDragId} onMove={moveTop}>
              {(drag) => (
                <>
              <Row c={c} drag={drag} note={noteOf(c)} focus={focus} setFocus={setFocus} onToggle={() => toggle(c)} onText={(text) => update(c.id, (x) => ({ ...x, text }))} onKey={(e) => onKey(e, c)} onEnter={() => addAfter(c.id)} onRemove={() => remove(c.id, false)} onSub={() => addSub(c.id)} />
              {c.sub.length > 0 && (
                <ul className="ml-4 space-y-0.5 border-l border-white/[0.07] pl-2 sm:ml-7">
                  {c.sub.map((s) => (
                    <li key={s.id}>
                      <Row c={s} sub note={s.done && !c.did ? noteOf(s) : undefined} focus={focus} setFocus={setFocus} onToggle={() => toggle(s)} onText={(text) => update(s.id, (x) => ({ ...x, text }))} onKey={(e) => onKey(e, s)} onEnter={() => addAfter(s.id)} onRemove={() => remove(s.id, false)} />
                    </li>
                  ))}
                </ul>
              )}
                </>
              )}
            </TopRow>
          ))}
        </ul>
      )}
      {!addFirst && addBox}
    </div>
  )
}

type Note = { text: string; title: string; tone: 'late' | 'old' | 'did' }
const NOTE_CLS: Record<Note['tone'], string> = { late: 'text-amber-200/60', old: 'text-rose-300/70', did: 'text-emerald-300/75' }
type Drag = { draggable: boolean; onDragStart: (e: DragEvent<HTMLElement>) => void; onDragEnd: () => void }

function TopRow({ c, index, ids, dragId, setDragId, onMove, children }: { c: Check; index: number; ids: () => string[]; dragId: string | null; setDragId: (id: string | null) => void; onMove: (id: string, to: number) => void; children: (drag: Drag) => ReactNode }) {
  const sort = useSortable({ id: c.id, index, ids, dragId, setDragId, onMove })
  return (
    <li {...sort.zone} className={`group/top relative ${sort.dragging ? 'opacity-40' : ''}`}>
      {sort.dropAt && <span aria-hidden className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-indigo-400 ${sort.dropAt === 'above' ? '-top-px' : '-bottom-px'}`} />}
      <span {...sort.handle('li')} title="Drag to reorder" aria-hidden className="absolute left-0 top-1.5 hidden h-6 w-4 cursor-grab place-items-center text-zinc-600 opacity-0 transition hover:text-zinc-300 group-hover/top:opacity-100 sm:grid">
        <GripVertical className="h-3.5 w-3.5" />
      </span>
      {children(sort.handle('li'))}
    </li>
  )
}

/** Phones show a task's buttons while it's being written on, so pressing one mustn't end that (they'd vanish under the finger). */
const keepFocus = (e: MouseEvent) => e.preventDefault()

function Row({
  c,
  drag,
  note,
  sub,
  focus,
  setFocus,
  onToggle,
  onText,
  onKey,
  onEnter,
  onRemove,
  onSub,
}: {
  c: Check
  /** A task (not a sub-task): the whole row can be held and dragged */
  drag?: Drag
  note?: Note
  sub?: boolean
  focus: string | null
  setFocus: (id: string | null) => void
  onToggle: () => void
  onText: (t: string) => void
  onKey: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  onEnter: () => void
  onRemove: () => void
  onSub?: () => void
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  // While its text is being written in, the row isn't draggable, so text can be selected.
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (focus !== c.id) return
    input.current?.focus()
    setFocus(null)
  }, [focus, c.id, setFocus])
  const partial = !sub && !c.done && c.sub.some((s) => s.done)
  return (
    <div
      {...(drag && !editing ? { ...drag, 'data-hold-text': '' } : {})}
      className={`group relative flex items-start gap-2 rounded-lg py-0.5 pr-1 transition hover:bg-white/[0.03] ${sub ? 'pl-0' : 'sm:pl-5'}`}
    >
      {/* Phones: a bigger box, with room around it to tap */}
      <button
        type="button"
        role="checkbox"
        aria-checked={c.done ? true : partial ? 'mixed' : false}
        aria-label={c.text ? `Done: ${c.text}` : 'Done'}
        onClick={onToggle}
        className="group/box -mx-1 grid h-10 w-10 shrink-0 place-items-center sm:mx-0 sm:h-[31px] sm:w-[18px]"
      >
        <span
          className={`grid h-[22px] w-[22px] place-items-center rounded-md border transition sm:h-[18px] sm:w-[18px] ${
            note?.tone === 'did' ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300' : c.done ? 'border-emerald-400 bg-emerald-500 text-white' : partial ? 'border-emerald-400/60 bg-emerald-500/20' : 'border-zinc-500 group-hover/box:border-zinc-300'
          }`}
        >
          {c.done && <CheckIcon className="h-3 w-3" strokeWidth={3.5} />}
          {partial && <span className="h-0.5 w-2 rounded bg-emerald-300" />}
        </span>
      </button>
      {/* Long tasks wrap onto more lines: a hidden copy of the text gives the box its height. */}
      <div className="grid min-w-0 flex-1 text-[15px] leading-[23px] max-sm:py-1 max-sm:text-base">
        <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre-wrap break-words py-1">
          {c.text}{' '}
        </span>
        <textarea
          ref={input}
          rows={1}
          value={c.text}
          onChange={(e) => {
            const v = e.target.value
            // Some phone keyboards only send the line break, not the Enter key: it still starts the next task.
            if (v.replace('\n', '') === c.text) return onEnter()
            onText(v.replace(/\s*\n\s*/g, ' '))
          }}
          onKeyDown={onKey}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          enterKeyHint="next"
          placeholder={sub ? 'Sub-task' : 'Task'}
          aria-label={sub ? 'Sub-task' : 'Task'}
          maxLength={2000}
          aria-description={note && `${note.title}, ${note.text}`}
          className={`col-start-1 row-start-1 w-full resize-none max-sm:scroll-mb-24 max-sm:scroll-mt-24 overflow-hidden break-words bg-transparent py-1 outline-none placeholder:text-zinc-600 ${c.done ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-100'}`}
        />
        {note && (
          <span title={note.title} aria-hidden className={`flex items-center gap-1.5 pb-1 text-[11px] leading-none ${NOTE_CLS[note.tone]}`}>
            {note.tone === 'did' ? <CheckCheck className="h-3 w-3 shrink-0" strokeWidth={2.5} /> : <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${note.tone === 'old' ? 'bg-rose-400/80' : 'bg-amber-300/70'}`} />}
            {note.text}
          </span>
        )}
      </div>
      {/* Wider screens: over the end of the text when pointed at, so the text has the whole width the rest of the time. */}
      <span className="flex shrink-0 sm:pointer-events-none sm:absolute sm:right-0.5 sm:top-0.5 sm:rounded-md sm:bg-[#171920] sm:opacity-0 sm:transition sm:has-[:focus-visible]:opacity-100 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100">
      {onSub && (
        <button type="button" onMouseDown={keepFocus} onClick={onSub} title="Add a sub-task" aria-label="Add a sub-task" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-400 transition max-sm:hidden max-sm:h-10 max-sm:w-9 max-sm:group-focus-within:grid sm:mt-0.5 sm:text-zinc-500 hover:bg-white/[0.07] hover:text-white">
          <CornerDownRight className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" onMouseDown={keepFocus} onClick={onRemove} title="Remove" aria-label="Remove" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-400 transition max-sm:hidden max-sm:h-10 max-sm:w-9 max-sm:group-focus-within:grid sm:mt-0.5 sm:text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300">
        <X className="h-3.5 w-3.5" />
      </button>
      </span>
    </div>
  )
}
