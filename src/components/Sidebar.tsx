import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Award, BedDouble, Cake, CalendarCheck, Car, Heart, NotebookPen, PenLine, Repeat, CalendarDays, CalendarSearch, ChevronDown, PartyPopper, Download, Eye, EyeOff, Flag, Gem, GraduationCap, GripVertical, LifeBuoy, Wallet, LayoutDashboard, Mountain, PanelBottom, PanelLeftClose, Plus, Quote, Receipt, Rocket, Settings, Settings2, ShoppingBasket, SlidersHorizontal, Sparkles, Star, X } from 'lucide-react'
import { modeKind } from '../lib/needs'
import { CopyModeModal, ModesModal, enterKind, lastMode, modeFor } from './Modes'
import type { ModeKind } from '../lib/types'
import { inNeedsMode, setupMonths, useFmt, useKinds, useStore } from '../store'
import { SOURCE_KIND, kindColor, kindIcon } from '../lib/meta'
import { useMedia } from '../lib/useMedia'
import { goHome, goTo, nextSetup, openSetup, useActiveSection } from '../nav'
import { MONTHS, MONTHS_SHORT, YEARS, currentYear, fromIndex } from '../lib/time'
import { openSettings } from '../settingsNav'
import { todayKey } from '../lib/expenses'
import { happensOn, isDoneOn, isEvent } from '../lib/tasks'
import { daysBetween } from '../lib/school'
import { openTermAverage } from './GradeTerms'
import { walletState } from '../lib/wallet'
import { useSortable } from '../sortable'
import { DEFAULT_PREFS, moveSideBlock, type NavId, type SideBlock } from '../lib/prefs'
import { toast } from '../toast'
import { installApp, useApp } from '../appUpdate'
import { PremiumCard } from './Plans'
import { editTabBar } from './TabBarEditor'
import { openHelp } from './Help'
import { openLookup } from './DayLookup'
import { useNextForward } from './LookingForward'
import { useUnreadReplies } from '../lib/feedback'
import { useSchoolView } from '../lib/schoolView'
import type { IncomeSource } from '../lib/types'
import { BrandLogo } from './BrandLogo'
import { ICON_LOOKS, type IconLook } from '../lib/sideColors'
import { JOURNAL_TODAY_EVENT } from './journal/Journal'
import { useJournal } from '../journalCloud'
import { hoursLabel } from '../lib/journal'
import { isFlags, readView, setView, useView } from '../views'

/** Wide screens keep the sidebar docked on the left; smaller ones slide it over the page. */
export const useDocked = () => useMedia('(min-width: 1024px)')

/** Opens or closes the sidebar, whichever way it is shown on this screen. */
export function toggleSidebar(docked: boolean) {
  const s = useStore.getState()
  if (docked) s.setSidebar(!s.sidebar)
  else s.setDrawer(!s.drawer)
}

export function Sidebar() {
  const docked = useDocked()
  const sidebar = useStore((s) => s.sidebar)
  const drawer = useStore((s) => s.drawer)
  const sources = useStore((s) => s.sources)
  // Life goals still to reach.
  const lifeLeft = useStore((s) => s.life.goals.filter((g) => !g.done).length)
  const favorites = useStore((s) => Object.values(s.months).reduce((n, m) => n + m.items.filter((i) => i.favorite).length, 0))
  const assetCat = useStore((s) => s.assetCat)
  const assetFavorite = useStore((s) => s.assetFavorite)
  // A setup is open (it's shown on the Assets page, but has its own place in the menu).
  const inSetups = useStore((s) => s.assetPeriod.mode === 'month')
  const kinds = useKinds()
  // "3,1,…" (one count per kind) keeps the selector's result a plain string, so it only re-renders on real changes.
  const assetCounts = useStore((s) => {
    const n: Record<string, number> = {}
    for (const m of Object.values(s.months)) for (const i of m.items) n[i.category] = (n[i.category] ?? 0) + 1
    return s.kinds.map((k) => n[k.id] ?? 0).join(',')
  })
    .split(',')
    .map(Number)
  const active = useActiveSection()
  const schoolView = useSchoolView((s) => s.view)
  const f = useFmt()
  // This month's spending, shown next to Expenses.
  const month = todayKey().slice(0, 7)
  const spentThisMonth = useStore((s) => s.expenses.reduce((n, e) => (e.date.startsWith(month) ? n + e.amount : n), 0))
  // Tasks still to do today, shown next to Calendar.
  const today = todayKey()
  const dueToday = useStore((s) => s.tasks.filter((t) => !isEvent(t) && happensOn(t, today) && !isDoneOn(t, today)).length)
  const nextForward = useNextForward()
  // Journal: today's habits and sleep, once the journal has them.
  const journalToday = useJournal((s) => s.months[today.slice(0, 7)]?.[today.slice(8)])
  // School: tasks that are late, else due in the next three days (a "late,soon" string, so it only redraws on a real change).
  const [schoolLate, schoolSoon] = useStore((s) => {
    const open = new Set(s.school.columns.filter((c) => c.role === 'open').map((c) => c.id))
    let late = 0
    let soon = 0
    for (const t of s.school.tasks) {
      if (!open.has(t.column)) continue
      const d = daysBetween(today, t.due)
      if (d < 0) late++
      else if (d <= 3) soon++
    }
    return `${late},${soon}`
  })
    .split(',')
    .map(Number)
  // Grades: the average across subjects (rounded, so it only redraws on a real change).
  const gradeAvg = useStore((s) => {
    const a = openTermAverage(s)
    return a === null ? null : Math.round(a)
  })
  // Money on hand, live (null until it's set up).
  const onHand = useStore((s) => walletState(s.wallet, s.expenses, today)?.total ?? null)
  const shown = docked ? sidebar : drawer
  const appInstalled = useApp((s) => s.installed)
  const hiddenNav = useStore((s) => s.prefs.hiddenNav)
  const newReplies = useUnreadReplies()
  const needsMode = useStore(inNeedsMode)
  // Income plans can be put in order by dragging them in the list below.
  const [dragSource, setDragSource] = useState<string | null>(null)
  // The blocks themselves can be put in any order (drag one by its grip), or hidden: both from "Customize menu".
  const sideOrder = useStore((s) => s.prefs.sideOrder)
  const [dragBlock, setDragBlock] = useState<string | null>(null)
  const [arranging, setArranging] = useState(false)

  // Esc closes the slide-over; growing the window to docked size drops it.
  useEffect(() => {
    if (!drawer) return
    if (docked) return useStore.getState().setDrawer(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && useStore.getState().setDrawer(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [drawer, docked])

  // Which mode each section opens: the one in use, else the last one used of that kind, else its main one.
  const modes = useStore((s) => s.modes)
  const modeId = useStore((s) => s.modeId)
  const inUse = modes.find((m) => m.id === modeId)
  if (inUse) lastMode[modeKind(inUse)] = inUse.id
  const wantsName = modeFor('wants', modes)?.name
  const needsName = modeFor('needs', modes)?.name
  const inWants = !needsMode
  const [modal, setModal] = useState<null | 'needs' | 'copy'>(null)

  /** A Wants page: from a Needs mode, step back into Wants first. */
  const wants = (id: string) => enterKind('wants') && goTo(id)

  // Each block of the menu, put in the order you chose (Settings stays last). Null: taken out of the menu.
  const blocks: Record<SideBlock, ReactNode> = {
    wants: (
          <KindSection kind="wants" on={!needsMode} mode={wantsName}>
            <Link icon={LayoutDashboard} label="Overview" on={inWants && active === 'overview'} onClick={() => wants('overview')} />
            <Link icon={CalendarDays} label="Months" on={inWants && active === 'years'} onClick={() => wants('years')} />
            {!hiddenNav.includes('life') && (
              <Link icon={Mountain} label="Life goals" on={inWants && active === 'life'} onClick={() => wants('life')} badge={lifeLeft || undefined} iconCls="text-violet-300" />
            )}
            <Link icon={Flag} label="Yearly goals" on={inWants && active === 'goals'} onClick={() => wants('goals')} />
            {!hiddenNav.includes('favorites') && <Link
              icon={Star}
              label="Favorites"
              on={inWants && active === 'favorites'}
              onClick={() => wants('favorites')}
              badge={favorites || undefined}
              iconCls="text-amber-300"
            />}

            {!hiddenNav.includes('setups') && <SetupLinks on={inWants && active === 'assets' && inSetups} />}

            {!hiddenNav.includes('assets') && <FoldLink
              id="assets"
              what="kinds of assets"
              icon={Gem}
              label="Assets"
              on={(open) => inWants && active === 'assets' && !inSetups && (!open || assetCat === 'all')}
              onClick={() => wants('assets')}
              badge={assetCounts.reduce((a, b) => a + b, 0) || undefined}
            >
            <ul className="ml-[1.4rem] space-y-0.5 border-l border-white/[0.07] pl-2">
              {kinds.map((k, i) => {
                const Icon = kindIcon(k)
                const on = inWants && active === 'assets' && !inSetups && assetCat === k.id
                return (
                  <li key={k.id}>
                    <button
                      onClick={() => wants(`assets-${k.id}`)}
                      aria-current={on ? 'page' : undefined}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition ${
                        on ? 'bg-white/[0.07] text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${on ? kindColor(k).text : ''}`} />
                      <span className="min-w-0 flex-1 truncate">{k.label}</span>
                      {k.id === assetFavorite && <Star className="h-3 w-3 shrink-0 fill-amber-300 text-amber-300" aria-label="Assets opens here" />}
                      {assetCounts[i] > 0 && <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">{assetCounts[i]}</span>}
                    </button>
                  </li>
                )
              })}
              <li>
                <button
                  onClick={() => {
                    useStore.getState().setDrawer(false)
                    useStore.getState().openModal({ type: 'kinds' })
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-zinc-600 transition hover:bg-white/5 hover:text-zinc-200"
                >
                  <Settings2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">Edit kinds</span>
                </button>
              </li>
            </ul>
            </FoldLink>}
          </KindSection>
        ),
    needs: (
          <KindSection kind="needs" on={needsMode} mode={needsName}>
            {needsName ? (
              <Link
                icon={ShoppingBasket}
                label="Everyday budget"
                on={needsMode && (active === 'overview' || active === 'years' || active === 'goals')}
                onClick={() => enterKind('needs') && goTo('overview')}
                fill
              />
            ) : (
              <button
                onClick={() => {
                  useStore.getState().setDrawer(false)
                  setModal('needs')
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200"
              >
                <Plus className="h-4 w-4 text-emerald-300" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Set up a budget</span>
                  <span className="block text-[11px] text-zinc-500">Everyday money, week by week</span>
                </span>
              </button>
            )}
          </KindSection>
        ),
    plan: !hiddenNav.includes('plan') && (
          <KindSection
            kind="plan"
            on={inWants && active === 'plan'}
            mode={sources.length ? `${sources.length} ${sources.length === 1 ? 'way' : 'ways'} to earn` : 'Making the money'}
            defaultOpen
          >
            <Link icon={Rocket} label="Income plan" on={inWants && active === 'plan'} onClick={() => wants('plan')} badge={sources.length || undefined} />
            {sources.length > 0 && (
              <ul className="ml-[1.4rem] mt-1 space-y-0.5 border-l border-white/[0.07] pl-2">
                {sources.map((s, i) => (
                  <SourceLink key={s.id} source={s} index={i} dragId={dragSource} setDragId={setDragSource} />
                ))}
              </ul>
            )}
            <button
              onClick={() => wants('plan-add')}
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
            >
              <Plus className="h-4 w-4" /> Add an income source
            </button>
          </KindSection>
        ),
    calendar: !hiddenNav.includes('calendar') && (
          <KindSection kind="time" on={active === 'calendar' || active === 'forward' || active === 'quotes'} mode={dueToday > 0 ? `${dueToday} ${dueToday === 1 ? 'task' : 'tasks'} left today` : 'Events and tasks'}>
            <Link
              icon={CalendarCheck}
              label="Calendar"
              on={active === 'calendar'}
              onClick={() => goTo('calendar')}
              note={dueToday > 0 ? `${dueToday} today` : undefined}
              noteTitle="Tasks left to do today"
            />
            <Link
              icon={PartyPopper}
              label="Looking forward"
              on={active === 'forward'}
              onClick={() => goTo('forward')}
              note={nextForward?.short}
              noteTitle={nextForward ? `Next: ${nextForward.title}` : undefined}
            />
            <Link icon={Quote} label="Motivation" on={active === 'quotes'} onClick={() => goTo('quotes')} />
            <Link icon={CalendarSearch} label="Look up a day" on={false} onClick={() => openLookup()} />
            <button
              onClick={() => {
                useStore.getState().setDrawer(false)
                useStore.getState().openModal({ type: 'task', entry: 'event', date: todayKey() })
              }}
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
            >
              <Plus className="h-4 w-4" /> Plan an event
            </button>
            <button
              onClick={() => {
                useStore.getState().setDrawer(false)
                useStore.getState().openModal({ type: 'task', entry: 'todo' })
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
            >
              <Plus className="h-4 w-4" /> Add a task
            </button>
          </KindSection>
        ),
    journal: !hiddenNav.includes('journal') && (
          <KindSection
            kind="journal"
            on={active === 'journal'}
            mode={
              journalToday && journalToday.a > 0
                ? `✓ Done today${journalToday.ht > 0 ? ` · ${journalToday.hd}/${journalToday.ht} habits` : ''}`
                : journalToday && journalToday.ht > 0
                ? `${journalToday.hd}/${journalToday.ht} habits done today`
                : journalToday && journalToday.s >= 0
                  ? `Slept ${hoursLabel(journalToday.s)}`
                  : 'Sleep, writing and habits'
            }
          >
            <Link
              icon={NotebookPen}
              label="Today’s page"
              on={active === 'journal'}
              onClick={() => {
                window.dispatchEvent(new Event(JOURNAL_TODAY_EVENT))
                goTo('journal')
              }}
            />
            <ul className="ml-[1.4rem] mt-1 space-y-0.5 border-l border-white/[0.07] pl-2">
              {(
                [
                  ['journal-calendar', CalendarDays, 'Calendar', undefined],
                  ['journal-sleep', BedDouble, 'Sleep tracker', journalToday && journalToday.s >= 0 ? hoursLabel(journalToday.s) : undefined],
                  ['journal-write', PenLine, 'Journal', undefined],
                  ['journal-goals', Heart, 'Grateful + goals', undefined],
                  ['journal-habits', Repeat, 'Daily habits', journalToday && journalToday.ht > 0 ? `${journalToday.hd}/${journalToday.ht}` : undefined],
                  ['journal-extra', Sparkles, 'Extras', undefined],
                ] as const
              ).map(([id, Icon, label, note]) => (
                <li key={id}>
                  <button
                    onClick={() => goTo(id)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-zinc-400 transition hover:bg-white/5 hover:text-white"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {note && <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">{note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </KindSection>
        ),
    school: !hiddenNav.includes('school') && (
          <KindSection
            kind="school"
            on={active === 'school' || active === 'grades'}
            mode={
              schoolLate > 0
                ? `${schoolLate} ${schoolLate === 1 ? 'task' : 'tasks'} late`
                : schoolSoon > 0
                  ? `${schoolSoon} due soon`
                  : gradeAvg !== null
                    ? `Average ${gradeAvg}%`
                    : 'Tasks and grades'
            }
          >
            <Link
              icon={GraduationCap}
              label="Tasks"
              on={active === 'school' && schoolView !== 'calendar'}
              onClick={() => {
                useSchoolView.getState().showTasks()
                goTo('school')
              }}
              note={schoolLate > 0 ? `${schoolLate} late` : schoolSoon > 0 ? `${schoolSoon} due soon` : undefined}
              noteTitle={schoolLate > 0 ? 'School tasks past their due date' : 'School tasks due in the next 3 days'}
            />
            <Link
              icon={CalendarDays}
              label="Calendar"
              on={active === 'school' && schoolView === 'calendar'}
              onClick={() => goTo('school-calendar')}
            />
            <Link
              icon={Award}
              label="Grades"
              on={active === 'grades'}
              onClick={() => goTo('grades')}
              note={gradeAvg !== null ? `${gradeAvg}%` : undefined}
              noteTitle="Your average across subjects"
            />
            <button
              onClick={() => {
                useStore.getState().setDrawer(false)
                useStore.getState().openModal({ type: 'school' })
              }}
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
            >
              <Plus className="h-4 w-4" /> Add a school task
            </button>
          </KindSection>
        ),
    expenses: !hiddenNav.includes('expenses') && (
          <KindSection
            kind="money"
            on={active === 'expenses'}
            mode={
              onHand !== null
                ? `${f(onHand, true)} on hand`
                : spentThisMonth > 0
                  ? `${f(spentThisMonth, true)} spent this month`
                  : 'Expenses and your money'
            }
          >
            <Link
              icon={Receipt}
              label="Expenses"
              on={active === 'expenses'}
              onClick={() => goTo('expenses')}
              fill
              note={spentThisMonth > 0 ? f(spentThisMonth, true) : undefined}
              noteTitle="Spent this month"
            />
            <Link
              icon={Wallet}
              label="Your money"
              on={false}
              onClick={() => goTo('wallet')}
              note={onHand !== null ? f(onHand, true) : 'Set up'}
              noteTitle={onHand !== null ? 'What you have right now, after your expenses' : 'Track the money you have on hand'}
            />
            <button
              onClick={() => {
                useStore.getState().setDrawer(false)
                useStore.getState().openModal({ type: 'expense' })
              }}
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
            >
              <Plus className="h-4 w-4" /> Add an expense
            </button>
          </KindSection>
        ),
  }

  return (
    <>
      {!docked && drawer && (
        <div className="animate-fade fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => useStore.getState().setDrawer(false)} />
      )}
      <aside
        aria-label="Sections"
        aria-hidden={!shown}
        inert={!shown}
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] max-w-[85vw] flex-col border-r border-white/[0.07] bg-[#0a0b10]/95 backdrop-blur-xl transition-transform duration-200 ease-out lg:w-64 lg:bg-[#0a0b10]/80 ${
          shown ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] lg:pt-6">
          <a
            href="/"
            onClick={goHome}
            title="Go to Overview"
            className="flex items-center gap-2.5 rounded-xl transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          >
            <BrandLogo className="h-8 w-8" />
            <span className="font-bold tracking-tight text-white">Dizayr</span>
          </a>
          <button
            onClick={() => toggleSidebar(docked)}
            title={docked ? 'Hide sidebar' : 'Close'}
            aria-label={docked ? 'Hide sidebar' : 'Close menu'}
            className="grid h-9 w-9 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/5 hover:text-white"
          >
            {docked ? <PanelLeftClose className="h-4 w-4" /> : <X className="h-5 w-5" />}
          </button>
        </div>

        <nav className="scrollbar-none flex-1 space-y-6 overflow-y-auto px-3 pb-6 pt-2">
          {arranging ? (
            <Arrange savedOrder={sideOrder} savedHidden={hiddenNav} onDone={() => setArranging(false)} />
          ) : (
            sideOrder.map(
              (id, i) =>
                blocks[id] && (
                  <Block key={id} id={id} index={i} dragId={dragBlock} setDragId={setDragBlock}>
                    {blocks[id]}
                  </Block>
                ),
            )
          )}

          <Group label="You">
            <Link icon={Settings} label="Settings" on={active === 'settings'} onClick={() => openSettings()} />
            <Link
              icon={LifeBuoy}
              label="Help & feedback"
              on={active === 'help'}
              onClick={() => openHelp(newReplies ? 'requests' : 'guides')}
              note={newReplies ? `${newReplies} new` : undefined}
              noteTitle="New replies from the Dizayr team"
            />
            {!arranging && (
              <button
                onClick={() => setArranging(true)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
              >
                <SlidersHorizontal className="h-4 w-4" /> Customize menu
              </button>
            )}
            {/* Phones only: the tab bar along the bottom (press and hold it does the same). */}
            {!arranging && !docked && (
              <button
                onClick={() => {
                  useStore.getState().setDrawer(false)
                  editTabBar()
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200 sm:hidden"
              >
                <PanelBottom className="h-4 w-4" /> Edit tab bar
              </button>
            )}
            {!arranging && !appInstalled && (
              <button
                onClick={() => {
                  useStore.getState().setDrawer(false)
                  void installApp()
                }}
                title="Works offline and stays in sync"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200"
              >
                <Download className="h-4 w-4" /> Get the app
              </button>
            )}
          </Group>
        </nav>

        <PremiumCard onOpen={() => useStore.getState().setDrawer(false)} />
        {docked && (
          <p className="border-t border-white/[0.06] px-4 py-3 text-[11px] text-zinc-600">
            Hide this anytime with <PanelLeftClose className="inline h-3 w-3" /> · bring it back from the top left
          </p>
        )}
      </aside>

      {modal === 'needs' && <ModesModal startAdding="needs" onCopy={() => setModal('copy')} onClose={() => setModal(null)} />}
      {modal === 'copy' && <CopyModeModal onClose={() => setModal(null)} />}
    </>
  )
}


/** The sidebar's fold-open blocks: Wants and Needs, the Income plan (which serves both), Time, School, and Spending. */
type FoldKind = ModeKind | 'plan' | 'time' | 'journal' | 'school' | 'money'

const KIND_LOOK: Record<FoldKind, { title: string; icon: typeof Flag; block: SideBlock }> = {
  wants: { title: 'Wants', icon: Sparkles, block: 'wants' },
  needs: { title: 'Needs', icon: ShoppingBasket, block: 'needs' },
  plan: { title: 'Income plan', icon: Rocket, block: 'plan' },
  time: { title: 'Time', icon: CalendarCheck, block: 'calendar' },
  journal: { title: 'Journal', icon: NotebookPen, block: 'journal' },
  school: { title: 'School', icon: GraduationCap, block: 'school' },
  money: { title: 'Spending', icon: Receipt, block: 'expenses' },
}

/** The colour picked for a block's icon (Settings → Appearance → Side menu icons). */
const useBlockLook = (block: SideBlock): IconLook => ICON_LOOKS[useStore((s) => s.prefs.sideColors[block])]
/** The colour an open page's icon takes inside a block: the block's own. */
const BlockText = createContext<string | null>(null)

/** Which blocks are folded open, remembered with the account (every device). Unset: only the one in use is open (or its default). */
const OPEN_KEY = 'sidebar-open'
const readOpen = (): Partial<Record<FoldKind, boolean>> => readView(OPEN_KEY, {}, isFlags) as Partial<Record<FoldKind, boolean>>
const saveOpen = (kind: FoldKind, open: boolean) => setView(OPEN_KEY, { ...readOpen(), [kind]: open })

/**
 * Wants, Needs, the Income plan, Time, School or Spending: a block that folds open and shut from its header, so the sidebar stays tidy.
 * Tinted when it's the one in use, with a short line under the title. Moving into a block opens it.
 */
function KindSection({ kind, on, mode, defaultOpen = false, children }: { kind: FoldKind; on: boolean; mode?: string; defaultOpen?: boolean; children: ReactNode }) {
  const k = KIND_LOOK[kind]
  const look = useBlockLook(k.block)
  const [open, setOpen] = useState(() => readOpen()[kind] ?? (on || defaultOpen))
  const body = useId()

  // Moving into this kind (from the header's mode menu, or a link here) opens it, so where you are is always showing.
  // Only when moving: one you folded stays folded when the menu comes back (after Customize menu, or a reload).
  const was = useRef(on)
  useEffect(() => {
    if (on && !was.current) setOpen(true)
    was.current = on
  }, [on])

  // Customize menu's Done sits right where a header then appears: a double press of it mustn't fold or unfold that one.
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = performance.now()
  }, [])

  function toggle() {
    if (performance.now() - shownAt.current < 400) return
    setOpen((o) => {
      saveOpen(kind, !o)
      return !o
    })
  }

  return (
    <section aria-label={k.title} className={`rounded-2xl border transition-colors duration-200 ${on ? look.box : 'border-white/[0.06] hover:border-white/[0.1]'}`}>
      <h3>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={body}
          title={open ? `Fold ${k.title} away` : `Show ${k.title}`}
          className="group/head flex w-full items-center gap-2.5 rounded-[15px] px-3 py-2.5 text-left outline-none transition hover:bg-white/[0.03] focus-visible:ring-2 focus-visible:ring-indigo-400/60"
        >
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white shadow-sm transition ${look.chip} ${on ? '' : 'opacity-60 group-hover/head:opacity-90'}`}>
            <k.icon className="h-3.5 w-3.5" strokeWidth={2.4} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className={`text-[13px] font-semibold ${on ? 'text-white' : 'text-zinc-300 group-hover/head:text-white'}`}>{k.title}</span>
              {on && <span aria-label="In use" title="In use" className={`h-1.5 w-1.5 rounded-full ${look.dot}`} />}
            </span>
            {mode && (
              <span title={kind === 'plan' || kind === 'time' || kind === 'journal' || kind === 'school' || kind === 'money' ? mode : on ? `In use: ${mode}` : `Opens ${mode}`} className="block truncate text-[11px] leading-tight text-zinc-500">
                {mode}
              </span>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-300 ease-out group-hover/head:text-zinc-300 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </h3>
      {/* Folds by animating its height (grid rows 0fr ↔ 1fr), and can't be tabbed into while shut. */}
      <div
        id={body}
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="min-h-0 overflow-hidden">
          <BlockText.Provider value={look.text}>
            <div className="space-y-0.5 px-1.5 pb-1.5">{children}</div>
          </BlockText.Provider>
        </div>
      </div>
    </section>
  )
}

/** Rows of the menu left unfolded (remembered with the account). Folded to start with, so the menu stays short. */
const UNFOLDED_KEY = 'sidebar-unfolded'

/** A page with more under it: one row that opens the page, and an arrow that shows the rest (`what`) right below. */
function FoldLink({ id, what, on, children, ...link }: { id: string; what: string; on: (open: boolean) => boolean; children: ReactNode } & Omit<LinkProps, 'on' | 'className'>) {
  const [unfolded, setUnfolded] = useView<Record<string, boolean>>(UNFOLDED_KEY, {}, isFlags)
  const open = !!unfolded[id]
  const panel = useId()
  const text = `${open ? 'Hide' : 'Show'} ${what}`
  return (
    <div>
      <div className="relative">
        <Link {...link} on={on(open)} className="pr-11" />
        <button
          type="button"
          onClick={() => setUnfolded({ ...unfolded, [id]: !open })}
          aria-expanded={open}
          aria-controls={panel}
          aria-label={text}
          title={text}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-xl text-zinc-500 transition hover:bg-white/5 hover:text-white"
        >
          <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <div id={panel} inert={!open} className={`grid transition-all duration-300 ease-out ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="pb-1.5 pt-1">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** Years after this one listed under Setups: none, then each press of "More years" shows 5 more, 10 more, and all of them. */
const SETUP_STEPS = [0, 5, 15, Infinity]
/** How many are shown, remembered with the account (every device). */
const SETUP_YEARS_KEY = 'setup-years'
const okStep = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) < SETUP_STEPS.length
/** The years of a step. The last one has every year, past ones included. */
const setupYears = (step: number) => (SETUP_STEPS[step] === Infinity ? YEARS : YEARS.filter((y) => y >= currentYear() && y <= currentYear() + SETUP_STEPS[step]))

/** Wants → Setups: a row per year, with a button for each of its setups (your birthday month and December). */
function SetupLinks({ on }: { on: boolean }) {
  const period = useStore((s) => s.assetPeriod)
  const birthday = useStore((s) => s.birthday)
  // The years listed follow the ones the plan covers.
  useStore((s) => s.yearRange)
  const [step, setStep] = useView<number>(SETUP_YEARS_KEY, 0, okStep)
  const months = setupMonths(birthday ? Number(birthday.slice(5, 7)) - 1 : null)
  const next = fromIndex(nextSetup())
  const listed = setupYears(step)
  // The open setup's year is always listed too.
  const years = YEARS.filter((y) => listed.includes(y) || (on && y === period.from))
  // The next step with years that aren't listed yet (a short plan can run out early).
  const nextStep = SETUP_STEPS.findIndex((_, i) => i > step && setupYears(i).length > listed.length)
  const showStep = (n: number) => {
    setStep(n)
  }
  // The month shown for a birthday that has changed since falls back to the first setup, as on the page.
  const openMonth = months.includes(period.month) ? period.month : months[0]
  const open = (key?: string) => enterKind('wants') && openSetup(key)

  return (
    <FoldLink
      id="setups"
      what="setups by year"
      icon={Car}
      label="Setups"
      on={(unfolded) => on && (!unfolded || (period.from === next.year && openMonth === next.month))}
      onClick={() => open()}
      note={`${MONTHS_SHORT[next.month]} ${next.year}`}
      noteTitle="The next setup"
      iconCls="text-teal-300"
    >
      <ul className="ml-[1.4rem] space-y-1 border-l border-white/[0.07] pl-2">
        {years.map((y) => (
          <li key={y} className="flex items-center gap-1.5 pl-2">
            <span className={`w-9 shrink-0 text-[13px] tabular-nums ${on && y === period.from ? 'font-semibold text-white' : 'text-zinc-500'}`}>{y}</span>
            {months.map((m) => {
              const picked = on && period.from === y && openMonth === m
              return (
                <button
                  key={m}
                  onClick={() => open(`${y}-${String(m + 1).padStart(2, '0')}`)}
                  aria-current={picked ? 'page' : undefined}
                  aria-label={`${MONTHS[m]} ${y} setup`}
                  className={`inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border text-[13px] font-medium transition ${
                    picked ? 'border-teal-400/40 bg-teal-500/20 text-white' : 'border-white/[0.07] text-zinc-400 hover:border-white/20 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {(m !== 11 || months.length === 1) && <Cake aria-hidden className={`h-3 w-3 shrink-0 ${picked ? 'text-pink-300' : 'text-zinc-500'}`} />}
                  {MONTHS_SHORT[m]}
                </button>
              )
            })}
          </li>
        ))}
        {(nextStep > 0 || step > 0) && (
          <li className="flex">
            {nextStep > 0 && (
              <button onClick={() => showStep(nextStep)} className="flex flex-auto items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-left text-[13px] text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200">
                <ChevronDown className="h-3.5 w-3.5" /> More years
              </button>
            )}
            {step > 0 && (
              <button onClick={() => showStep(0)} title="Show only this year" className="flex flex-auto items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-left text-[13px] text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200">
                <ChevronDown className="h-3.5 w-3.5 rotate-180" /> Show less
              </button>
            )}
          </li>
        )}
      </ul>
    </FoldLink>
  )
}

/** One income plan in the sidebar: click to jump to it; hold and drag up or down to put the plans in order. */
function SourceLink({ source: s, index, dragId, setDragId }: { source: IncomeSource; index: number; dragId: string | null; setDragId: (id: string | null) => void }) {
  const f = useFmt()
  const k = SOURCE_KIND[s.kind]
  const sort = useSortable({
    id: s.id,
    index,
    ids: () => useStore.getState().sources.map((x) => x.id),
    dragId,
    setDragId,
    onMove: useStore.getState().moveSource,
  })
  return (
    <li {...sort.zone} className="relative">
      {/* Where it lands */}
      {sort.dropAt && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)] ${sort.dropAt === 'above' ? '-top-px' : '-bottom-px'}`}
        />
      )}
      <button
        {...sort.handle('li')}
        onClick={() => enterKind('wants') && goTo(`source-${s.id}`)}
        title="Click to open · hold and drag to reorder"
        className={`group flex w-full cursor-grab items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-zinc-400 transition hover:bg-white/5 hover:text-white active:cursor-grabbing ${
          sort.dragging ? 'opacity-40' : ''
        }`}
      >
        <k.icon className={`h-3.5 w-3.5 shrink-0 ${k.text}`} />
        <span className="min-w-0 flex-1 truncate">{s.name.trim() || k.label}</span>
        {s.monthlyGoal > 0 && <span className="shrink-0 text-[11px] tabular-nums text-zinc-500 group-hover:hidden">{f(s.monthlyGoal, true)}</span>}
        <GripVertical className="hidden h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:block" />
      </button>
    </li>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">{label}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  )
}

type LinkProps = { icon: typeof Flag; label: string; on: boolean; onClick: () => void; badge?: number; iconCls?: string; fill?: boolean; note?: string; noteTitle?: string; className?: string }

function Link({ icon: Icon, label, on, onClick, badge, iconCls, fill, note, noteTitle, className = '' }: LinkProps) {
  const blockText = useContext(BlockText)
  return (
    <button
      onClick={onClick}
      aria-current={on ? 'page' : undefined}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
        on ? 'bg-white/[0.07] text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
      } ${className}`}
    >
      <Icon className={`h-4 w-4 ${on ? (iconCls ?? blockText ?? 'text-indigo-300') : ''} ${on && (iconCls || fill) && !note ? 'fill-current' : ''}`} />
      <span className="flex-1 text-left">{label}</span>
      {badge !== undefined && <span className="rounded-full bg-white/[0.08] px-1.5 text-[11px] tabular-nums text-zinc-400">{badge}</span>}
      {note && (
        <span title={noteTitle} className="text-[11px] tabular-nums text-zinc-500">
          {note}
        </span>
      )}
    </button>
  )
}

/** How each block is named and marked when arranging the menu (and in Settings → Appearance). */
export const BLOCK_LOOK: Record<SideBlock, { label: string; icon: typeof Flag }> = {
  wants: { label: 'Wants', icon: Sparkles },
  needs: { label: 'Needs', icon: ShoppingBasket },
  plan: { label: 'Income plan', icon: Rocket },
  calendar: { label: 'Time', icon: CalendarCheck },
  journal: { label: 'Journal', icon: NotebookPen },
  school: { label: 'School', icon: GraduationCap },
  expenses: { label: 'Spending', icon: Receipt },
}

const moveBlock = (id: string, to: number) => useStore.getState().setPrefs({ sideOrder: moveSideBlock(useStore.getState().prefs.sideOrder, id as SideBlock, to) })

/** One block of the menu. On wide screens a grip shows on its left when you point at it: drag it up or down. */
function Block({ id, index, dragId, setDragId, children }: { id: SideBlock; index: number; dragId: string | null; setDragId: (id: string | null) => void; children: ReactNode }) {
  const sort = useSortable({ id, index, ids: () => useStore.getState().prefs.sideOrder, dragId, setDragId, onMove: moveBlock })
  return (
    <div {...sort.zone} data-block className={`group/block relative transition-opacity ${sort.dragging ? 'opacity-40' : ''}`}>
      {sort.dropAt && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)] ${sort.dropAt === 'above' ? '-top-3' : '-bottom-3'}`}
        />
      )}
      <span
        {...sort.handle('[data-block]')}
        title={`Drag to move ${BLOCK_LOOK[id].label}`}
        aria-hidden
        className="absolute -left-3 top-2 z-10 hidden h-7 w-3 cursor-grab place-items-center rounded text-zinc-600 opacity-0 transition hover:bg-white/5 hover:text-zinc-300 active:cursor-grabbing group-hover/block:opacity-100 lg:grid"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </span>
      {children}
    </div>
  )
}

/** Blocks that can be taken out of the menu, and the setting each uses (Wants and Needs always stay). */
const HIDEABLE: Partial<Record<SideBlock, NavId>> = { plan: 'plan', calendar: 'calendar', journal: 'journal', school: 'school', expenses: 'expenses' }
/** Parts inside Wants that can be taken out too. */
const WANTS_PARTS: { id: NavId; label: string; icon: typeof Flag; tint: string }[] = [
  { id: 'life', label: 'Life goals', icon: Mountain, tint: 'bg-violet-400/15 text-violet-200' },
  { id: 'favorites', label: 'Favorites', icon: Star, tint: 'bg-amber-400/15 text-amber-200' },
  { id: 'setups', label: 'Setups', icon: Car, tint: 'bg-teal-400/15 text-teal-200' },
  { id: 'assets', label: 'Assets', icon: Gem, tint: 'bg-cyan-400/15 text-cyan-200' },
]

/**
 * "Customize menu": every block as one row, to drag or move with the arrows, and an eye to show or hide it (the same
 * switches as Settings → Side menu & tab bar: your data stays, and a hidden page also leaves the phone tab bar).
 * Works the same on phones. Nothing is saved until Done.
 */
function Arrange({ savedOrder, savedHidden, onDone }: { savedOrder: SideBlock[]; savedHidden: NavId[]; onDone: () => void }) {
  const [order, setOrder] = useState(savedOrder)
  const [hidden, setHidden] = useState(savedHidden)
  const [dragId, setDragId] = useState<string | null>(null)
  const move = (id: string, to: number) => setOrder((o) => moveSideBlock(o, id as SideBlock, to))
  const setShown = (id: NavId, show: boolean) => setHidden((h) => (show ? h.filter((x) => x !== id) : [...h.filter((x) => x !== id), id]))

  function done() {
    if (order.join() !== savedOrder.join() || [...hidden].sort().join() !== [...savedHidden].sort().join()) {
      useStore.getState().setPrefs({ sideOrder: order, hiddenNav: hidden })
      toast.success('Menu saved.')
    }
    onDone()
  }
  const isDefault = order.join() === DEFAULT_PREFS.sideOrder.join()

  return (
    <section aria-label="Customize the menu" className="animate-fade rounded-2xl border border-indigo-400/25 bg-indigo-500/[0.05] p-2">
      <div className="flex items-start justify-between gap-2 px-1.5 pb-2 pt-1">
        <div>
          <h3 className="text-[13px] font-semibold text-white">Customize the menu</h3>
          <p className="text-[11px] leading-snug text-zinc-500">Drag to reorder. Tap the eye to hide or show. Done saves it.</p>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-0.5">
          <button type="button" onClick={done} className="h-8 rounded-lg bg-indigo-500 px-3 text-xs font-semibold text-white transition hover:brightness-110">
            Done
          </button>
          <button type="button" onClick={onDone} title="Leave the menu as it was" className="h-7 rounded-lg px-2 text-[11px] text-zinc-400 transition hover:bg-white/5 hover:text-white">
            Cancel
          </button>
        </div>
      </div>
      <ol className="space-y-1">
        {order.map((id, i) => (
          <ArrangeRow key={id} id={id} index={i} order={order} move={move} setShown={setShown} hidden={hidden} dragId={dragId} setDragId={setDragId} />
        ))}
      </ol>

      {/* Inside Wants */}
      <p className="px-1.5 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Inside Wants</p>
      <ul className="space-y-1">
        {WANTS_PARTS.map((p) => {
          const off = hidden.includes(p.id)
          return (
            <li key={p.id} className="flex items-center gap-1.5 rounded-xl border border-white/[0.07] bg-[#0e1016] py-1 pl-1.5 pr-1">
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${p.tint} ${off ? 'opacity-40' : ''}`}>
                <p.icon className="h-3.5 w-3.5" strokeWidth={2.4} />
              </span>
              <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${off ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-100'}`}>{p.label}</span>
              <EyeButton label={p.label} off={off} onClick={() => setShown(p.id, off)} />
              <span aria-hidden className="w-[3.125rem] shrink-0" />
            </li>
          )
        })}
      </ul>

      {(!isDefault || hidden.length > 0) && (
        <div className="mt-1.5 flex gap-1">
          {!isDefault && (
            <button onClick={() => setOrder(DEFAULT_PREFS.sideOrder)} className="flex-1 rounded-lg px-2 py-1.5 text-[11px] text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200">
              Usual order
            </button>
          )}
          {hidden.length > 0 && (
            <button onClick={() => setHidden([])} className="flex-1 rounded-lg px-2 py-1.5 text-[11px] text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200">
              Show everything
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function EyeButton({ label, off, onClick }: { label: string; off: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      draggable={false}
      onClick={onClick}
      aria-pressed={!off}
      aria-label={off ? `Show ${label} in the menu` : `Hide ${label} from the menu`}
      title={off ? `Hidden. Tap to show ${label} again` : `Hide ${label} from the menu (your data stays)`}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md transition hover:bg-white/10 ${off ? 'text-zinc-600 hover:text-zinc-200' : 'text-zinc-400 hover:text-white'}`}
    >
      {off ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
    </button>
  )
}

function ArrangeRow({ id, index, order, move, setShown, hidden, dragId, setDragId }: {
  id: SideBlock
  index: number
  order: SideBlock[]
  move: (id: string, to: number) => void
  setShown: (id: NavId, show: boolean) => void
  hidden: NavId[]
  dragId: string | null
  setDragId: (id: string | null) => void
}) {
  const k = BLOCK_LOOK[id]
  const look = useBlockLook(id)
  const navId = HIDEABLE[id]
  const off = !!navId && hidden.includes(navId)
  const last = index === order.length - 1
  const sort = useSortable({ id, index, ids: () => order, dragId, setDragId, onMove: move })
  const arrow = 'grid h-7 w-6 shrink-0 place-items-center rounded-md text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:hover:bg-transparent'
  return (
    <li {...sort.zone} className="relative">
      {sort.dropAt && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)] ${sort.dropAt === 'above' ? '-top-[3px]' : '-bottom-[3px]'}`}
        />
      )}
      <div
        {...sort.handle('li')}
        title={`Drag to move ${k.label}`}
        className={`flex cursor-grab items-center gap-1.5 rounded-xl border border-white/[0.07] bg-[#0e1016] py-1 pl-1.5 pr-1 transition active:cursor-grabbing ${sort.dragging ? 'opacity-40' : 'hover:border-white/15'}`}
      >
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md text-white ${look.chip} ${off ? 'opacity-40' : ''}`}>
          <k.icon className="h-3.5 w-3.5" strokeWidth={2.4} />
        </span>
        <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${off ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-100'}`}>{k.label}</span>
        {navId ? (
          <EyeButton label={k.label} off={off} onClick={() => setShown(navId, off)} />
        ) : (
          <span title={`${k.label} always stays in the menu`} className="h-7 w-7 shrink-0" />
        )}
        <button type="button" draggable={false} onClick={() => move(id, index - 1)} disabled={index === 0} aria-label={`Move ${k.label} up`} className={arrow}>
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" draggable={false} onClick={() => move(id, index + 1)} disabled={last} aria-label={`Move ${k.label} down`} className={arrow}>
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  )
}
