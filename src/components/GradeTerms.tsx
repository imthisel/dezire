import { useState, type ReactNode } from 'react'
import { BookOpen, CalendarRange, Check, Lock, Pencil, Plus, Trash2 } from 'lucide-react'
import { useStore, type State } from '../store'
import { readView, useView } from '../views'
import { KIND_COLORS } from '../lib/meta'
import { MAX_SUBJECT, MAX_TERM, findSubject, subjectOptions, type GradeTerm } from '../lib/school'
import { MAIN_TERM, addTerm, overallAverage, inTerm, pickTerm, removeTerm, renameTerm, setTermSubject, termCounts, termSubjects, termView, termsOf } from '../lib/grades'
import { Modal } from './Modal'
import { toast } from '../toast'

/*
 * Grades terms: each term (semester, quarter…) has its own subjects, parts and scores. A new term starts fresh while
 * the old ones stay to look back on, and past ones can be deleted. The open term is the same on every device.
 */

const TERM_VIEW = 'grades-term'
const isStr = (v: unknown) => typeof v === 'string'

/** The open term. */
export function useTerm() {
  const [id, setId] = useView<string>(TERM_VIEW, MAIN_TERM, isStr)
  const school = useStore((s) => s.school)
  return [pickTerm(school, id), setId] as const
}

/** The open term's id, outside of React. */
export const termNow = () => pickTerm(useStore.getState().school, readView<string>(TERM_VIEW, MAIN_TERM, isStr)).id

/** The open term's average across its subjects (null: no scores in it yet). */
export function openTermAverage(state: State) {
  const v = state.prefs.views[TERM_VIEW]
  const id = pickTerm(state.school, typeof v === 'string' ? v : MAIN_TERM).id
  return overallAverage(termView(state.school, id), termSubjects(state.school, id))
}

/** Changes the open term only (see inTerm). */
export const changeTerm = (fn: Parameters<typeof inTerm>[2]) => useStore.getState().changeSchool((s) => inTerm(s, termNow(), fn))

const NAME_INPUT =
  'h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 sm:text-sm'
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** The term switcher under the Grades title. It only shows once there's more than one term. */
export function TermBar({ onManage }: { onManage: () => void }) {
  const terms = useStore((s) => termsOf(s.school))
  const [term, setTerm] = useTerm()
  if (terms.length < 2) return null
  return (
    <div className="relative mt-4 flex items-center gap-2">
      <div role="tablist" aria-label="Term" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {terms.map((t) => {
          const on = t.id === term.id
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => setTerm(t.id)}
              className={`inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium transition active:scale-95 ${
                on ? 'border-indigo-400/50 bg-indigo-500/15 text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
              }`}
            >
              <span className="max-w-[10rem] truncate">{t.name}</span>
            </button>
          )
        })}
      </div>
      <button onClick={onManage} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white">
        <CalendarRange className="h-3.5 w-3.5" /> Terms
      </button>
    </div>
  )
}

/** Lists the terms: open, rename or delete one (not the open one), and start a new one. */
export function TermsModal({ onClose }: { onClose: () => void }) {
  const school = useStore((s) => s.school)
  const terms = termsOf(school)
  const [term, setTerm] = useTerm()
  const [adding, setAdding] = useState(terms.length < 2)

  function remove(t: GradeTerm) {
    const { scores } = termCounts(school, t.id)
    if (!confirm(`Delete “${t.name}”? Its ${plural(scores, 'score')} and how its grades are weighted are deleted. Your other terms and your subjects stay.`)) return
    const before = useStore.getState().school
    useStore.getState().changeSchool((s) => removeTerm(s, t.id))
    toast.undo(`Deleted “${t.name}”.`, () => useStore.getState().changeSchool(() => before))
  }

  return (
    <Modal title="Terms" subtitle="Each term has its own subjects, weights and scores. Old terms stay here to look back on." onClose={onClose} width="max-w-lg">
      <div className="space-y-4">
        <ul className="space-y-1.5">
          {terms.map((t) => (
            <TermRow key={t.id} t={t} open={t.id === term.id} counts={termCounts(school, t.id)} canDelete={terms.length > 1 && t.id !== term.id} onOpen={() => (setTerm(t.id), onClose())} onDelete={() => remove(t)} />
          ))}
        </ul>
        {adding ? (
          <NewTermForm
            from={term}
            count={terms.length}
            onCancel={terms.length > 1 ? () => setAdding(false) : onClose}
            onDone={(id) => (setTerm(id), onClose())}
          />
        ) : (
          <button onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-white/30 hover:text-white">
            <Plus className="h-4 w-4" /> New term
          </button>
        )}
        {terms.length > 1 && <p className="text-center text-xs text-zinc-500">To delete the term you’re in, open another one first.</p>}
      </div>
    </Modal>
  )
}

function TermRow({ t, open, counts, canDelete, onOpen, onDelete }: { t: GradeTerm; open: boolean; counts: { scores: number; subjects: number }; canDelete: boolean; onOpen: () => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(t.name)

  function save() {
    setEditing(false)
    if (name.trim() && name.trim() !== t.name) useStore.getState().changeSchool((s) => renameTerm(s, t.id, name))
    else setName(t.name)
  }

  return (
    <li className={`rounded-xl border px-3 py-2.5 ${open ? 'border-indigo-400/30 bg-indigo-500/[0.07]' : 'border-white/[0.07] bg-white/[0.02]'}`}>
      <div className="flex items-center gap-2">
        {editing ? (
          <input
            autoFocus
            value={name}
            maxLength={MAX_TERM}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') (e.stopPropagation(), setName(t.name), setEditing(false))
            }}
            aria-label="Term name"
            className={`${NAME_INPUT} h-9`}
          />
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-white">{t.name}</span>
            {open && <span className="shrink-0 rounded-full bg-indigo-500/20 px-1.5 py-px text-[10px] font-semibold text-indigo-200">Open</span>}
          </span>
        )}
        {!editing && (
          <>
            <IconBtn label={`Rename ${t.name}`} onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5" />
            </IconBtn>
            {canDelete && (
              <IconBtn label={`Delete ${t.name}`} danger onClick={onDelete}>
                <Trash2 className="h-3.5 w-3.5" />
              </IconBtn>
            )}
            {!open && (
              <button onClick={onOpen} className="h-8 shrink-0 rounded-lg bg-white/[0.06] px-3 text-xs font-semibold text-zinc-100 transition hover:bg-white/10">
                Open
              </button>
            )}
          </>
        )}
      </div>
      <p className="mt-1 text-xs text-zinc-500">
        {plural(counts.subjects, 'subject')} · {plural(counts.scores, 'score')}
      </p>
    </li>
  )
}

function IconBtn({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 transition ${danger ? 'hover:bg-red-500/10 hover:text-red-300' : 'hover:bg-white/5 hover:text-white'}`}
    >
      {children}
    </button>
  )
}

/** Name the new term and choose how it starts: fresh (the default), or with the open term's subjects and weights. */
function NewTermForm({ from, count, onCancel, onDone }: { from: GradeTerm; count: number; onCancel: () => void; onDone: (id: string) => void }) {
  const subjects = useStore((s) => termSubjects(s.school, from.id).length)
  const [name, setName] = useState('')
  const [copy, setCopy] = useState(false)

  function create() {
    const label = name.trim() || `Term ${count + 1}`
    let id = ''
    useStore.getState().changeSchool((s) => {
      const out = addTerm(s, label, copy ? from.id : undefined)
      id = out.id
      return out.school
    })
    toast.success(copy ? `Started “${label}” with ${from.name}’s subjects and weights.` : `Started “${label}”. Add its subjects to begin.`)
    onDone(id)
  }

  const options = [
    { on: false, title: 'Start fresh', line: 'No subjects or scores. Pick this term’s subjects next.' },
    {
      on: true,
      title: `Same subjects as ${from.name}`,
      line: subjects ? `Its ${plural(subjects, 'subject')} and how each grade is weighted, without the scores.` : `${from.name} has no subjects yet.`,
    },
  ]

  return (
    <form onSubmit={(e) => (e.preventDefault(), create())} className="space-y-3 rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.06] p-3">
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-zinc-400">Name</span>
        <input autoFocus value={name} maxLength={MAX_TERM} onChange={(e) => setName(e.target.value)} placeholder={`e.g. 2nd semester, Fall 2027, Term ${count + 1}`} className={NAME_INPUT} />
      </label>
      <div>
        <span className="mb-1.5 block text-xs font-medium text-zinc-400">Starts with</span>
        <div role="radiogroup" aria-label="Starts with" className="space-y-1.5">
          {options.map((o) => {
            const on = copy === o.on
            const off = o.on && !subjects
            return (
              <button
                key={String(o.on)}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={off}
                onClick={() => setCopy(o.on)}
                className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${on ? 'border-indigo-400/50 bg-indigo-500/15' : 'border-white/[0.08] hover:border-white/20'}`}
              >
                <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${on ? 'border-transparent bg-white text-zinc-900' : 'border-white/25 text-transparent'}`}>
                  <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-zinc-100">
                    {o.title}
                    {!o.on && <span className="ml-1.5 text-[11px] font-normal text-zinc-500">default</span>}
                  </span>
                  <span className="block text-xs text-zinc-500">{o.line}</span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-10 rounded-xl px-4 text-sm font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white">
          Cancel
        </button>
        <button type="submit" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-4 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110">
          <Plus className="h-4 w-4" strokeWidth={2.5} /> Start it
        </button>
      </div>
    </form>
  )
}

/** Picks the open term's subjects from your subject list, or adds a new one. Ones with scores in the term always stay. */
export function TermSubjectsModal({ onClose, onManageAll }: { onClose: () => void; onManageAll: () => void }) {
  const school = useStore((s) => s.school)
  const [term] = useTerm()
  const shown = termSubjects(school, term.id)
  const view = termView(school, term.id)
  const used = (n: string) => view.grades.some((g) => g.subject.toLowerCase() === n.toLowerCase()) || view.gradeCats.some((c) => c.subject.toLowerCase() === n.toLowerCase())
  const all = subjectOptions(school).map((x) => x.name)
  for (const n of shown) if (!all.some((x) => x.toLowerCase() === n.toLowerCase())) all.push(n)
  const [draft, setDraft] = useState('')

  const toggle = (n: string, on: boolean) => useStore.getState().changeSchool((s) => setTermSubject(s, term.id, n, on))

  function add() {
    const n = draft.trim()
    if (!n) return
    toggle(n, true)
    setDraft('')
  }

  return (
    <Modal title={`Subjects in ${term.name}`} subtitle="Pick the subjects you’re taking this term. Your other terms keep their own." onClose={onClose} width="max-w-md">
      <div className="space-y-3">
        {all.length > 0 ? (
          <ul className="space-y-1">
            {all.map((n) => {
              const on = shown.some((x) => x.toLowerCase() === n.toLowerCase())
              const locked = on && used(n)
              const look = KIND_COLORS[findSubject(school, n)?.color ?? 'slate'] ?? KIND_COLORS.slate
              return (
                <li key={n}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={locked}
                    onClick={() => toggle(n, !on)}
                    title={locked ? 'It has scores or weights in this term' : undefined}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${on ? 'border-indigo-400/30 bg-indigo-500/[0.07]' : 'border-white/[0.07] hover:border-white/15'} disabled:cursor-default`}
                  >
                    <span className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md border ${on ? 'border-transparent bg-indigo-500 text-white' : 'border-zinc-500'}`}>
                      {on && <Check className="h-3 w-3" strokeWidth={3.5} />}
                    </span>
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${look.bar}`} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">{n}</span>
                    {locked && <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-label="Has scores in this term" />}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-white/[0.07] px-3 py-4 text-center text-sm text-zinc-500">No subjects yet. Add one below.</p>
        )}
        <form onSubmit={(e) => (e.preventDefault(), add())} className="flex gap-2">
          <input value={draft} maxLength={MAX_SUBJECT} onChange={(e) => setDraft(e.target.value)} placeholder="Add a new subject" aria-label="Add a new subject" className={NAME_INPUT} />
          <button type="submit" disabled={!draft.trim()} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.08] px-4 text-sm font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-40">
            <Plus className="h-4 w-4" /> Add
          </button>
        </form>
        <div className="flex items-center justify-between gap-2 pt-1">
          <button type="button" onClick={onManageAll} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-white">
            <BookOpen className="h-3.5 w-3.5" /> Colours, names and targets
          </button>
          <button type="button" onClick={onClose} className="h-10 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110">
            Done
          </button>
        </div>
      </div>
    </Modal>
  )
}
