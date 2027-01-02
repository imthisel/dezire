import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { AlertTriangle, Cake, ChevronDown, CheckCheck, ClipboardPaste, ListChecks, Plus, Receipt, StickyNote, Target, X } from 'lucide-react'
import { fitText } from '../lib/money'
import { ageIn, turnsLabel, useBirthday } from './Birthday'
import { useFmt, usePlan, useStore, useAlt } from '../store'
import { MONTHS, currentIndex } from '../lib/time'
import { overLimitIds } from '../lib/calc'
import { MoneyInput } from './MoneyInput'
import { FitText } from './FitText'
import { ItemRow } from './ItemRow'
import { useSpentOf } from './Spent'
import { MonthWalletLine, PlanSign, useFollowed, useOtherExpenses } from './PlanWallet'
import { drag } from '../dnd'
import { selection, usePicking, useSelection } from '../selection'
import { toast } from '../toast'
import { useIsPhone } from '../lib/useMedia'
import { openOnZoom, zoomName } from '../zoom'

const EMPTY: never[] = []

/** Touch screens: starts picking items, and once that's on, picks a whole month. A mouse has Ctrl, Shift and the box instead. */
function MonthPicker({ ids, className = '-mb-1.5 mt-2' }: { ids: string[]; className?: string }) {
  const picking = usePicking()
  const picked = useSelection()
  const all = ids.every((id) => picked.has(id))
  const cls = 'inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition'
  return (
    <div className={`${className} justify-end ${picking ? 'flex' : 'hidden pointer-coarse:flex'}`}>
      {picking ? (
        <button onClick={() => selection.toggleAll(ids)} aria-pressed={all} className={`animate-fade ${cls} ${all ? 'text-indigo-200' : 'text-zinc-300'} active:bg-white/10`}>
          <CheckCheck className="h-3.5 w-3.5" /> {all ? 'Deselect month' : 'Select month'}
        </button>
      ) : (
        <button onClick={selection.startPicking} className={`${cls} text-zinc-400 active:bg-white/10`}>
          <ListChecks className="h-3.5 w-3.5" /> Select
        </button>
      )}
    </div>
  )
}

export function MonthCard({ index }: { index: number }) {
  const c = usePlan()[index]
  const f = useFmt()
  const u = useAlt()
  const month = useStore((s) => s.months[c.key])
  const items = month?.items ?? EMPTY
  const spentOf = useSpentOf(items)
  const over = overLimitIds(month, c.available)
  const clipboard = useStore((s) => s.clipboard)
  const { setMonthField, setMonthNotes, openModal, pasteInto, transferItem, transferItems } = useStore.getState()
  const [dropMode, setDropMode] = useState<null | 'move' | 'copy'>(null)
  /** How many items the drag over this month carries */
  const [dropCount, setDropCount] = useState(1)
  const notes = month?.notes ?? ''
  const hasNotes = notes.trim().length > 0
  const [notesOpen, setNotesOpen] = useState(false)
  // Birth month: show the age you turn this year.
  const birthday = useBirthday()
  const age = birthday?.month === c.month ? ageIn(birthday, c.year) : null

  const today = currentIndex()
  const isCurrent = index === today
  // On phones months are collapsed to a summary; tap to open. The current month starts open,
  // or every month does with "Open all months" on. Flipping that switch resets any month tapped open/closed.
  const phone = useIsPhone()
  const openAll = useStore((s) => s.openAllMonths)
  // Also starts open when it was just zoomed into from its tile.
  const [expanded, setExpanded] = useState(openAll || isCurrent || openOnZoom === c.key)
  useEffect(() => setExpanded(openAll || isCurrent || openOnZoom === c.key), [openAll, isCurrent, c.key])
  const open = !phone || expanded
  // Phones, folded: a slim summary row. A month with nothing in it (`blank`) skips the empty budget bar.
  const collapsed = !open
  const isPast = index < today
  // The wallet this mode is compared with, in this month (nothing before it was tracked, or in months to come).
  const w = useFollowed()
  const real = w?.months.get(c.key)
  // The budget covers this month's items and the wallet's other expenses. Known before the money was tracked too, if any were logged.
  const other = useOtherExpenses(w, c.key)
  const used = c.spent + other
  const budgetSign = !!w && index <= today && c.budget > 0 && (!!real || other > 0)
  const blank = c.budget === 0 && used === 0 && items.length === 0
  const left = c.budget - used
  const overBudget = c.budget > 0 && used > c.budget
  const nwGoal = c.netWorthGoal
  // Only possible when an "earned" amount was saved for this month that doesn't match the worked-out goal.
  const nwShort = nwGoal !== null ? nwGoal - c.netWorth : 0
  const pct = c.budget > 0 ? used / c.budget : 0
  const barCls = pct > 1 ? 'bg-red-400' : pct >= 0.85 ? 'bg-amber-300' : 'bg-emerald-400'

  const isCopy = (e: DragEvent) => e.ctrlKey || e.altKey || e.metaKey

  function onDragOver(e: DragEvent) {
    if (!drag.current) return
    e.preventDefault()
    const copy = isCopy(e)
    e.dataTransfer.dropEffect = copy ? 'copy' : 'move'
    setDropMode(copy ? 'copy' : 'move')
    setDropCount(drag.current.group?.length ?? 1)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDropMode(null)
    const d = drag.current
    drag.current = null
    if (!d) return
    const mode = isCopy(e) ? 'copy' : 'move'
    const where = `${MONTHS[c.month]} ${c.year}`
    if (d.group) {
      // All of them already here: leave them where they were
      if (mode === 'move' && d.group.every((id) => items.some((i) => i.id === id))) return
      const r = transferItems(d.group, c.key, mode)
      return toast.result(r, `${mode === 'copy' ? 'Copied' : 'Moved'} ${d.group.length} items to ${where}.`)
    }
    // Dropped on an empty spot of its own month (or on itself): leave it where it was
    if (d.fromKey === c.key && mode === 'move') return
    const r = transferItem(d.fromKey, d.id, c.key, mode)
    toast.result(r, `${mode === 'copy' ? 'Copied' : 'Moved'} to ${where}.`)
  }

  function paste() {
    const r = pasteInto(c.key)
    toast.result(r, `Pasted into ${MONTHS[c.month]} ${c.year}.`)
  }

  return (
    <article
      id={`month-${c.key}`}
      {...zoomName(`m-${c.key}`)}
      onDragOver={onDragOver}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropMode(null)}
      onDrop={onDrop}
      onClick={phone && !open ? () => setExpanded(true) : undefined}
      className={`relative flex min-w-0 flex-col rounded-2xl border bg-white/[0.025] ${collapsed ? 'px-3.5 py-3' : 'p-4'} shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] transition ${
        dropMode
          ? 'border-indigo-400/60 bg-indigo-500/[0.07] ring-2 ring-indigo-400/30'
          : isCurrent
            ? 'border-emerald-400/30'
            : 'border-white/[0.07] hover:border-white/[0.12]'
      }`}
    >
      {/* Header */}
      <header
        {...(phone && {
          role: 'button',
          tabIndex: 0,
          'aria-expanded': expanded,
          onClick: () => setExpanded((e) => !e),
          onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setExpanded((x) => !x)),
        })}
        className={`flex justify-between gap-3 ${open ? 'mb-3' : ''} ${phone ? 'cursor-pointer items-center' : 'items-start'}`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className={`${collapsed ? 'text-base' : 'text-lg'} font-semibold tracking-tight ${isPast ? 'text-zinc-300' : 'text-white'}`}>{MONTHS[c.month]}</h3>
            {hasNotes && !open && (
              <StickyNote aria-label="This month has notes" className="h-3.5 w-3.5 text-amber-200/60">
                <title>This month has notes</title>
              </StickyNote>
            )}
            {age !== null && (
              <span
                title={age === 0 ? 'The month you were born' : `You turn ${age} this month`}
                className="inline-flex items-center gap-1 rounded-full bg-pink-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-pink-200 ring-1 ring-pink-400/25"
              >
                <Cake className="h-3 w-3" /> {turnsLabel(age)}
              </span>
            )}
            {isCurrent && !phone && (
              <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                This month
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            {phone && !open ? (
              <span className="text-zinc-400">{c.goal || c.budget ? `Goal ${f(c.goal, true)} · Budget ${f(c.budget, true)}` : 'No goal or budget yet'}</span>
            ) : (
              c.year
            )}
            {isCurrent && phone && <span className="whitespace-nowrap font-medium text-emerald-300"> · This month</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5 text-right sm:items-start sm:gap-2">
          {open && (
            <button
              onClick={(e) => {
                e.stopPropagation()
                setNotesOpen((o) => !o)
              }}
              onKeyDown={(e) => e.stopPropagation()}
              aria-expanded={notesOpen}
              aria-label={notesOpen ? 'Hide notes' : hasNotes ? 'Show notes' : 'Add a note for this month'}
              title={notesOpen ? 'Hide notes' : hasNotes ? 'Show notes' : 'Add a note for this month'}
              className={`relative inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 sm:mt-0.5 sm:h-8 sm:px-2 text-xs font-medium transition ${
                notesOpen
                  ? 'border-amber-200/30 bg-amber-200/10 text-amber-100'
                  : hasNotes
                    ? 'border-amber-200/20 text-amber-100/80 hover:bg-amber-200/10'
                    : 'border-white/10 text-zinc-400 hover:border-amber-200/30 hover:text-amber-100'
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Notes</span>
              {hasNotes && !notesOpen && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-300 ring-2 ring-[#0b0c11]" />}
            </button>
          )}
          <div>
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">Net worth</p>
          <p className={`text-sm font-semibold tabular-nums ${c.netWorth < 0 ? 'text-red-300' : 'text-indigo-200'}`}>{f(c.netWorth)}</p>
          {!collapsed && <p className="alt text-[11px] tabular-nums text-zinc-500">≈ {u(c.netWorth)}</p>}
          </div>
          {phone && (
            <ChevronDown className={`-mr-1 h-5 w-5 text-zinc-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          )}
        </div>
      </header>

      {/* Month notes: hidden until opened */}
      {open && notesOpen && (
        <div className="animate-fade mb-3 rounded-xl border border-amber-200/15 bg-amber-200/[0.035] p-2.5 pb-1.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-amber-100/70">
              <StickyNote className="h-3.5 w-3.5" /> Notes for {MONTHS[c.month]}
            </span>
            <button
              onClick={() => setNotesOpen(false)}
              title="Hide notes"
              aria-label="Hide notes"
              className="grid h-7 w-7 place-items-center rounded-md text-zinc-500 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setMonthNotes(c.key, e.target.value)}
            autoFocus={!hasNotes}
            rows={3}
            maxLength={4000}
            aria-label={`Notes for ${MONTHS[c.month]} ${c.year}`}
            placeholder="Reminders, plans, what happened this month… Saves as you type."
            className="block min-h-[4.5rem] w-full resize-y rounded-lg bg-transparent px-1 py-1 text-base leading-relaxed text-zinc-200 outline-none [field-sizing:content] placeholder:text-zinc-600 focus:bg-black/20 sm:text-sm"
          />
        </div>
      )}

      {/* Net worth goal (optional) — when set it decides the goal to make */}
      {open && (
      <div
        className={`mb-2 flex items-center gap-2.5 rounded-xl border p-2 pl-2.5 transition ${
          nwGoal !== null ? 'border-indigo-400/25 bg-indigo-500/[0.07]' : 'border-white/[0.06] bg-black/10'
        }`}
      >
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg max-[349px]:hidden ${nwGoal !== null ? 'bg-indigo-500/20 text-indigo-200' : 'bg-white/5 text-zinc-500'}`}>
          <Target className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] font-medium uppercase tracking-wider text-zinc-400">Net worth goal</p>
          <p className={`truncate text-[11px] ${nwGoal === null ? 'text-zinc-600' : nwShort > 0.005 ? 'text-amber-300' : 'text-emerald-300'}`}>
            {nwGoal === null
              ? (phone ? 'Optional' : 'Optional · by the end of the month')
              : nwShort > 0.005
                ? `${f(nwShort, true)} short of it`
                : c.goal === 0 && c.netWorth > nwGoal
                  ? phone ? `${f(c.netWorth - nwGoal, true)} above it` : `Already there · ${f(c.netWorth - nwGoal, true)} above`
                  : phone ? `Make ${f(c.goal, true)}` : `Needs ${f(c.goal, true)} made this month`}
          </p>
        </div>
        <MoneyInput
          value={nwGoal}
          nullable
          placeholder="Not set"
          onChange={(v) => setMonthField(c.key, 'netWorthGoal', v)}
          fit={phone}
          className="w-28 shrink-0 sm:w-36"
          ariaLabel={`${MONTHS[c.month]} net worth goal by the end of the month`}
        />
      </div>
      )}

      {/* Month label: goal / budget / spent. Always one row: on phones, big amounts shrink to fit. */}
      {open && (
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        <Field label="Goal to make" sign={w && real && <PlanSign kind="earned" pair={{ wallet: real.made, plan: c.goal }} open={isCurrent} wallet={w.name} small />}>
          {c.goalFromNetWorth ? (
            <ReadOnly
              title="Worked out from your net worth goal. Clear the net worth goal to type your own."
              ariaLabel={`${MONTHS[c.month]} goal to make, worked out from the net worth goal`}
              cls="border-indigo-400/20 bg-indigo-500/[0.06] text-indigo-100"
              text={f(c.goal)}
            />
          ) : (
            <MoneyInput fit={phone} value={c.goal} onChange={(v) => setMonthField(c.key, 'goal', v)} ariaLabel={`${MONTHS[c.month]} goal`} />
          )}
        </Field>
        <Field label="Budget">
          <MoneyInput fit={phone} value={c.budget} onChange={(v) => setMonthField(c.key, 'budget', v)} ariaLabel={`${MONTHS[c.month]} budget`} />
        </Field>
        <Field label="Spent" hint="this month" sign={budgetSign && <PlanSign kind="budget" pair={{ wallet: used, plan: c.budget }} wallet={w.name} small />}>
          <ReadOnly
            title="Total of this month's items"
            ariaLabel={`${MONTHS[c.month]} spent this month`}
            cls={`border-white/[0.06] bg-white/[0.03] ${overBudget ? 'text-red-300' : 'text-zinc-300'}`}
            text={f(c.spent)}
          />
        </Field>
      </div>
      )}

      {/* Budget usage. Phones: the bar first, then what's in it on the left and what's left of it on the right. */}
      {phone && !(collapsed && blank) && (
        <div className={collapsed ? 'mt-2.5' : 'mt-3.5'}>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
            <div className={`h-full rounded-full transition-all duration-500 ${barCls}`} style={{ width: `${Math.min(100, pct * 100)}%` }} />
          </div>
          <div className="mt-2 flex items-start justify-between gap-3 text-xs tabular-nums">
            <span className="min-w-0 text-zinc-400">
              {items.length > 0 || c.spent > 0 ? (
                <>
                  <span className="whitespace-nowrap"><span className="font-medium text-zinc-200">{f(c.spent, true)}</span> in {items.length} item{items.length === 1 ? '' : 's'}</span>
                  {collapsed && spentOf.count > 0 && <span className="whitespace-nowrap text-emerald-300/90"> · {spentOf.count === items.length ? 'all' : spentOf.count} spent</span>}
                </>
              ) : (
                'No items yet'
              )}
              {other > 0 && <span className="whitespace-nowrap"> + {f(other, true)} other</span>}
              {collapsed && over.size > 0 && (
                <span className="whitespace-nowrap text-red-300">
                  {' '}· <AlertTriangle aria-hidden className="-mt-0.5 inline h-3 w-3" /> {over.size} over the limit
                </span>
              )}
            </span>
            <span className={`shrink-0 font-medium ${c.budget <= 0 ? 'text-zinc-500' : left < 0 ? 'text-red-300' : 'text-zinc-200'}`}>
              {c.budget <= 0 ? 'No budget yet' : left < 0 ? `${f(-left, true)} over` : `${f(left, true)} left`}
            </span>
          </div>
        </div>
      )}
      {!phone && (
      <div className="mt-3">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
          <span className="text-zinc-400">
            Spent <span className="font-medium tabular-nums text-zinc-200">{f(c.spent)}</span>
            {other > 0 && <span title="The wallet’s expenses this month that aren’t one of these items"> + {f(other)} other expenses</span>}
            {c.budget > 0 && <span className="text-zinc-500"> of {f(c.budget)}</span>}
          </span>
          {c.budget > 0 ? (
            <span className={`font-medium tabular-nums ${left < 0 ? 'text-red-300' : 'text-zinc-300'}`}>
              {left < 0 ? `${f(-left)} over` : `${f(left)} left`}
              <span className="alt-i hidden font-normal text-zinc-500 sm:inline-block">&nbsp;· {u(Math.abs(left), true)}</span>
            </span>
          ) : (
            <span className="text-zinc-500">No budget yet</span>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
          <div className={`h-full rounded-full transition-all duration-500 ${barCls}`} style={{ width: `${Math.min(100, pct * 100)}%` }} />
        </div>
      </div>
      )}

      {open && (
        <>
      {/* Running totals (everything from the first month of the plan up to this month) */}
      <div className="mt-3 grid grid-cols-3 divide-x divide-white/[0.06] rounded-xl border border-white/[0.06] bg-black/20">
        <Total k="Total earned" v={f(c.cumEarned, true)} usd={u(c.cumEarned, true)} cls="text-emerald-300" sign={w && real && <PlanSign kind="earned" pair={{ wallet: real.earnedTotal, plan: c.cumEarned }} wallet={w.name} small />} />
        <Total k="Money left" v={f(c.cash, true)} usd={u(c.cash, true)} cls={c.cash < 0 ? 'text-red-300' : 'text-white'} sign={w && real && <PlanSign kind="left" pair={{ wallet: real.balance, plan: c.cash }} wallet={w.name} small />} />
        <Total k="Total spent" v={f(c.cumSpent, true)} usd={u(c.cumSpent, true)} cls="text-red-300" sign={w && real && <PlanSign kind="spent" pair={{ wallet: real.spentTotal, plan: c.cumSpent }} wallet={w.name} small />} />
      </div>
      {w && real && <MonthWalletLine w={w} m={real} month={c.key} current={isCurrent} />}

      {/* Phones: one line over the items says how many, what's spent, and picks them */}
      {phone && items.length > 0 && (
        <div className="mt-3 flex min-h-9 items-center gap-2 border-t border-white/[0.06] pt-2">
          <h4 className="shrink-0 text-sm font-semibold text-zinc-100">
            Items <span className="ml-0.5 font-medium tabular-nums text-zinc-500">{items.length}</span>
          </h4>
          {spentOf.count > 0 && (
            <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-emerald-200">
              <Receipt className="h-3 w-3 shrink-0 text-emerald-300" />
              <span className="truncate">{spentOf.count === items.length ? 'All' : spentOf.count} spent · {f(spentOf.sum, true)}</span>
            </span>
          )}
          <MonthPicker ids={items.map((i) => i.id)} className="-mr-2 ml-auto shrink-0" />
        </div>
      )}
      {!phone && items.length > 0 && <MonthPicker ids={items.map((i) => i.id)} />}

      {/* What's already been bought: still planned here, and counted in Expenses */}
      {!phone && spentOf.count > 0 && (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-xs text-emerald-100/90">
          <Receipt className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          <span className="min-w-0 flex-1 truncate">
            {spentOf.count === items.length ? 'All of it is spent' : `${spentOf.count} of ${items.length} spent`}
            <span className="text-emerald-200/60"> · in Expenses</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{f(spentOf.sum)}</span>
        </p>
      )}

      {/* Items */}
      <ul className="mt-2 flex sm:mt-3 flex-1 flex-col gap-1.5">
        {items.map((it, i) => (
          <ItemRow
            key={it.id}
            item={it}
            monthKey={c.key}
            over={over.has(it.id)}
            prevId={items[i - 1]?.id}
            nextId={items[i + 1]?.id}
          />
        ))}
        {items.length === 0 && (
          <li className="grid flex-1 place-items-center rounded-xl border border-dashed border-white/[0.08] py-4 text-center text-xs text-zinc-500">
            {phone ? 'No items yet' : 'No items yet · add one or drop one here'}
          </li>
        )}
      </ul>

      {/* Actions */}
      <div className="mt-3 flex gap-2">
        <button
          onClick={() => openModal({ type: 'item', key: c.key })}
          className="inline-flex h-11 flex-1 items-center justify-center sm:h-9 gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] text-sm font-medium text-zinc-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-white"
        >
          <Plus className="h-4 w-4" /> Add item
        </button>
        {clipboard && (
          <button
            onClick={paste}
            title={`Paste “${clipboard.item.name}”`}
            className="animate-fade inline-flex h-11 items-center gap-1.5 rounded-xl border border-indigo-400/40 sm:h-9 bg-indigo-500/15 px-3 text-sm font-medium text-indigo-100 transition hover:bg-indigo-500/25"
          >
            <ClipboardPaste className="h-4 w-4" /> Paste
          </button>
        )}
      </div>

        </>
      )}

      {dropMode && (
        <div className="pointer-events-none absolute inset-x-4 bottom-14 rounded-lg bg-indigo-500/90 px-3 py-1.5 text-center text-xs font-medium text-white shadow-lg">
          {dropMode === 'copy' ? 'Drop to copy' : 'Drop to move'}
          {dropCount > 1 ? ` ${dropCount} items` : ''} here{dropMode === 'move' && <span className="pointer-coarse:hidden"> · hold Ctrl to copy</span>}
        </div>
      )}
    </article>
  )
}

/** A box that looks like an input but is worked out for you. Long amounts get smaller text so they show in full. */
function ReadOnly({ text, cls, title, ariaLabel }: { text: string; cls: string; title?: string; ariaLabel: string }) {
  const phone = useIsPhone()
  return (
    <div
      title={title ?? text}
      aria-label={ariaLabel}
      className={`flex h-10 min-w-0 items-center whitespace-nowrap sm:h-9 rounded-lg border px-2 font-medium tabular-nums tracking-tight ${fitText(text)} ${cls}`}
    >
      {phone ? <FitText as="span" min={9} className="w-full text-[15px]">{text}</FitText> : text}
    </div>
  )
}

/** `sign`: how the wallet compares, right under the box. */
function Field({ label, hint, className = '', sign, children }: { label: string; hint?: ReactNode; className?: string; sign?: ReactNode; children: ReactNode }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1 flex items-center justify-between whitespace-nowrap text-[10px] font-medium uppercase tracking-wide text-zinc-500 sm:tracking-wider">
        {label}
        {hint && <span className="hidden normal-case tracking-normal text-zinc-600 sm:inline">{hint}</span>}
      </span>
      {children}
      {sign && <span className="mt-1 block empty:hidden">{sign}</span>}
    </label>
  )
}

function Total({ k, v, usd, cls, sign }: { k: string; v: string; usd: string; cls: string; sign?: ReactNode }) {
  return (
    <div className="min-w-0 px-1.5 py-2 min-[350px]:px-2 sm:px-2.5">
      <p className="truncate text-[9px] font-medium uppercase tracking-normal text-zinc-500 min-[350px]:text-[10px] min-[380px]:tracking-wider">{k}</p>
      <p className={`truncate text-sm font-semibold tabular-nums ${cls}`}>{v}</p>
      <p className="alt truncate text-[10px] tabular-nums text-zinc-500">≈ {usd}</p>
      {sign && <div className="-ml-0.5 mt-1 empty:hidden">{sign}</div>}
    </div>
  )
}
