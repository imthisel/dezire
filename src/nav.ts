import { useEffect, useState, type MouseEvent } from 'react'
import { setupMonths, useStore, type AssetCat, type View } from './store'
import { YEARS, currentIndex, fromIndex, indexOf, indexOfKey } from './lib/time'
import { useSchoolView } from './lib/schoolView'

/** Places the sidebar and the phone tab bar can jump to. Also `wallet` (Your money, on the Expenses page), `month-<key>`, `expense-<id>` (see showExpenses), `assets-<category>`, and on the Income plan page `plan-add` and `source-<id>`. */
export type Section = 'overview' | 'years' | 'goals' | 'life' | 'favorites' | 'assets' | 'plan' | 'expenses' | 'calendar' | 'forward' | 'quotes' | 'school' | 'school-calendar' | 'grades' | 'journal' | 'help' | 'settings'

export const PLANNER_SECTIONS = ['overview', 'years', 'goals'] as const

/** Room for the sticky year tabs, so a section isn't hidden underneath them. */
const OFFSET = 72

const viewOf = (id: string): View =>
  id === 'expenses' || id === 'wallet' || id.startsWith('expense-')
    ? 'expenses'
    : id === 'calendar'
    ? 'calendar'
    : id === 'forward'
    ? 'forward'
    : id === 'quotes'
    ? 'quotes'
    : id === 'school' || id === 'school-calendar'
    ? 'school'
    : id === 'grades'
    ? 'grades'
    : id === 'journal' || id.startsWith('journal-')
    ? 'journal'
    : id === 'help'
    ? 'help'
    : id === 'favorites'
    ? 'favorites'
    : id === 'life' || id.startsWith('life-')
    ? 'life'
    : id === 'setups' || id.startsWith('assets')
      ? 'assets'
      : id.startsWith('plan') || id.startsWith('source-')
        ? 'plan'
        : 'planner'

function scrollTo(id: string, instant: boolean) {
  const behavior = instant ? 'instant' : 'smooth'
  if (atTop(id)) return window.scrollTo({ top: 0, behavior })
  const el = document.getElementById(id)
  if (!el) return
  // One expense in a list: in the middle, with what's around it.
  if (id.startsWith('expense-')) return el.scrollIntoView({ block: 'center', behavior })
  // The journal's section buttons stay at the top on phones: a section goes right under them.
  const bar = id.startsWith('journal-') && id !== 'journal-calendar' ? document.querySelector<HTMLElement>('[data-journal-tabs]') : null
  const offset = bar ? parseFloat(getComputedStyle(bar).top) + bar.offsetHeight + 12 : id === 'years' ? 0 : viewOf(id) === 'plan' ? 16 : OFFSET
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior })
}

/** Where plain "Assets" opens: the kind marked as favorite (if it still exists), otherwise All. */
function favoriteAssets(): AssetCat {
  const { assetFavorite, kinds } = useStore.getState()
  return assetFavorite && kinds.some((k) => k.id === assetFavorite) ? assetFavorite : 'all'
}

/** Switches page if needed, then scrolls to the section. */
export function goTo(id: string) {
  const s = useStore.getState()
  const view = viewOf(id)
  const switched = s.view !== view
  if (switched) s.setView(view)
  // School's calendar is the School page shown as a calendar.
  if (id === 'school-calendar') useSchoolView.getState().setView('calendar')
  if (id.startsWith('assets')) {
    s.setAssetCat((id.slice('assets-'.length) || favoriteAssets()) as AssetCat)
    // Setups have their own place in the menu, so Assets always opens on the assets themselves.
    if (s.assetPeriod.mode === 'month') s.setAssetPeriod({ mode: 'all' })
  }
  s.setDrawer(false)
  whenShown(view, id, () => {
    // A folded income plan (or the closed "add" picker, a reached life goal, or a journal section on phones) opens before it's scrolled to.
    if (id.startsWith('source-') || id === 'plan-add' || id.startsWith('life-') || id.startsWith('journal-')) window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }))
    scrollTo(id, switched)
  })
}

/** Sent on `window` with the section id, so a folded part of the page can open itself before it's scrolled to. */
export const OPEN_EVENT = 'dz-open-section'

const atTop = (id: string) => id === 'overview' || id === 'life' || id === 'plan' || id === 'favorites' || id === 'expenses' || id === 'calendar' || id === 'forward' || id === 'quotes' || id === 'school' || id === 'school-calendar' || id === 'grades' || id === 'journal' || id === 'help' || id === 'setups' || id.startsWith('assets')

/**
 * Runs `then` once page `view` is on screen (pages are built in the background, see `Pages` in App) and the section
 * `id` exists, so it's measured where it really is. Gives up waiting after about two seconds.
 */
function whenShown(view: View, id: string, then: () => void) {
  let frames = 0
  const check = () => {
    const ready = document.querySelector(`main[data-view="${view}"][aria-busy="false"]`) && (atTop(id) || document.getElementById(id))
    if (ready || ++frames > 120) then()
    else requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
}

/** The logo and name: a link to the top of the Overview. Ctrl / Cmd / Shift-click still opens a new tab or window, as links do. */
export function goHome(e: MouseEvent<HTMLAnchorElement>) {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  goTo('overview')
}

/** Sent on `window` with a day ("YYYY-MM-DD") for the Calendar page to show. */
export const CALENDAR_DAY_EVENT = 'dz-calendar-day'
let pendingDay: string | null = null
/** The day the Calendar page was asked to open on, once (for when it wasn't built yet). */
export function takeCalendarDay() {
  const d = pendingDay
  pendingDay = null
  return d
}

/** Opens the Calendar page on one day, in Day view. */
export function goToDay(day: string) {
  pendingDay = day
  window.dispatchEvent(new CustomEvent(CALENDAR_DAY_EVENT, { detail: day }))
  goTo('calendar')
}

/** Every setup across the years covered, in order, as month indexes. */
export function allSetups() {
  const { birthday } = useStore.getState()
  const months = setupMonths(birthday ? Number(birthday.slice(5, 7)) - 1 : null)
  return YEARS.flatMap((y) => months.map((m) => indexOf(y, m)))
}

/** The next setup coming up (or the last one), as a month index. */
export function nextSetup() {
  const all = allSetups()
  return all.find((i) => i >= currentIndex()) ?? all[all.length - 1]
}

/** Opens one setup ("2027-06"), or the next one coming up. */
export function openSetup(key?: string) {
  const { year, month } = fromIndex(key ? indexOfKey(key) : nextSetup())
  const s = useStore.getState()
  s.setAssetCat('all')
  s.setAssetPeriod({ mode: 'month', from: year, to: year, month })
  goTo('setups')
}

/** Opens the Planner on the month `key` ("2027-03"). */
export function goToMonth(key: string) {
  useStore.getState().setYear(Number(key.slice(0, 4)))
  goTo(`month-${key}`)
}

/** The section currently on screen: 'plan' on the Income plan page, otherwise whichever planner section is being read. */
export function useActiveSection(): Section {
  const view = useStore((s) => s.view)
  const [current, setCurrent] = useState<Section>('overview')

  useEffect(() => {
    if (view !== 'planner') return
    const onScroll = () => {
      let c: Section = PLANNER_SECTIONS[0]
      for (const id of PLANNER_SECTIONS) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= OFFSET + 40) c = id
      }
      // At the very bottom, the last section is the one being read even if its top is lower.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) c = PLANNER_SECTIONS[PLANNER_SECTIONS.length - 1]
      setCurrent(c)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [view])

  return view === 'planner' ? current : view
}
