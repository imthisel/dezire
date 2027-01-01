import { Check } from 'lucide-react'
import { ACCENTS, NAV_IDS, type NavId, type StartPage, type TextSize } from '../../lib/prefs'
import { TabBarEditor } from '../TabBarEditor'
import { useStore, type PhoneCols } from '../../store'
import { Group, Row, Segmented, Select, ToggleRow } from './ui'
import { BLOCK_LOOK } from '../Sidebar'
import { ICON_COLORS, ICON_LOOKS, ICON_PRESETS, presetOf, type SideColors } from '../../lib/sideColors'
import { toast } from '../../toast'

const NAV_LABELS: Record<NavId, { label: string; hint: string }> = {
  life: { label: 'Life goals', hint: 'The very final goals, for your whole life' },
  favorites: { label: 'Favorites', hint: 'The items you starred' },
  calendar: { label: 'Calendar', hint: 'Events and tasks' },
  journal: { label: 'Journal', hint: 'Sleep, a daily journal, goals and habits' },
  school: { label: 'School', hint: 'Subjects, deadlines, grades and a board of what’s done' },
  expenses: { label: 'Expenses', hint: 'Money spent, day by day' },
  setups: { label: 'Setups', hint: 'Where your vehicles are kept, twice a year' },
  assets: { label: 'Assets', hint: 'What you own' },
  plan: { label: 'Income plan', hint: 'The ways you earn, and their goals' },
}

const START_PAGES: { id: StartPage; label: string }[] = [
  { id: 'last', label: 'Where I left off' },
  { id: 'planner', label: 'Overview' },
  { id: 'life', label: 'Life goals' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'quotes', label: 'Motivation' },
  { id: 'journal', label: 'Journal' },
  { id: 'school', label: 'School' },
  { id: 'grades', label: 'Grades' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'assets', label: 'Assets' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'plan', label: 'Income plan' },
]

const CHARTS = [
  { id: 'networth', label: 'Net worth chart', hint: 'On the Overview' },
  { id: 'assets', label: 'Assets card', hint: 'On the Overview' },
  { id: 'spend', label: 'Spending chart', hint: 'On Expenses' },
  { id: 'expense-modes', label: 'Expense modes', hint: 'The row of modes on Expenses, when you have more than one' },
  { id: 'places', label: 'Places on expenses', hint: 'Where you spent, on Expenses and when you look up a day' },
]

export function AppearanceSection() {
  const accent = useStore((s) => s.prefs.accent)
  const prefs = useStore((s) => s.prefs)
  const { setPrefs } = useStore.getState()

  return (
    <>
      <Group title="Colour" hint="Follows your account to all your devices.">
        <Row id="accent" title="Accent colour" hint="Used for buttons, highlights and the logo." stacked>
          <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap gap-2">
            {ACCENTS.map((a) => {
              const on = a.id === accent
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPrefs({ accent: a.id })}
                  className={`flex h-10 items-center gap-2 rounded-xl border pl-2 pr-3 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                    on ? 'border-white/30 bg-white/[0.08] text-white' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span className="grid h-6 w-6 place-items-center rounded-full" style={{ background: a.swatch }}>
                    {on && <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />}
                  </span>
                  {a.label}
                </button>
              )
            })}
          </div>
        </Row>
      </Group>

      <SideIconsGroup />

      <Group title="Text and effects" hint="Follow your account to all your devices.">
        <Row id="text-size" title="Text size" hint="Scales the whole app.">
          <Segmented<TextSize>
            label="Text size"
            value={prefs.textSize}
            onChange={(textSize) => setPrefs({ textSize })}
            options={[
              { id: 'small', label: 'Small' },
              { id: 'default', label: 'Normal' },
              { id: 'large', label: 'Large' },
            ]}
          />
        </Row>
        <ToggleRow id="glow" title="Background glow" hint="The soft coloured light behind the pages." on={prefs.glow} onChange={(glow) => setPrefs({ glow })} />
        <ToggleRow id="calm" title="Reduce motion" hint="Turns off animations and sliding." on={prefs.calm} onChange={(calm) => setPrefs({ calm })} />
        <ToggleRow id="solid" title="Turn off blur" hint="Solid menus instead of frosted glass. Can feel smoother on older devices." on={prefs.solid} onChange={(solid) => setPrefs({ solid })} />
      </Group>
    </>
  )
}

export function LayoutSection() {
  const prefs = useStore((s) => s.prefs)
  const sidebar = useStore((s) => s.sidebar)
  const dashMode = useStore((s) => s.dashMode)
  const kinds = useStore((s) => s.kinds)
  const assetFavorite = useStore((s) => s.assetFavorite)
  const hiddenCharts = useStore((s) => s.hiddenCharts)
  const phoneCols = useStore((s) => s.phoneCols)
  const openAllMonths = useStore((s) => s.openAllMonths)
  const s = useStore.getState()

  const toggleNav = (id: NavId, show: boolean) => s.setPrefs({ hiddenNav: show ? prefs.hiddenNav.filter((x) => x !== id) : [...prefs.hiddenNav, id] })

  return (
    <>
      <Group title="Header buttons" hint="Keep the top of the app as simple as you like. Everything hidden here is still available in Settings.">
        <ToggleRow id="export-import" title="Export & Import buttons" hint="Download or restore a backup. Also in Data & backup." on={!prefs.hideBackup} onChange={(on) => s.setPrefs({ hideBackup: !on })} />
        <ToggleRow id="hide-reset" title="Clear everything button" hint="Hide it to avoid pressing it by accident. Also in Data & backup." on={!prefs.hideReset} onChange={(on) => s.setPrefs({ hideReset: !on })} />
        <ToggleRow id="hide-currency" title="Currency button" hint="The rate and the show / hide switch. Also in Money." on={!prefs.hideCurrency} onChange={(on) => s.setPrefs({ hideCurrency: !on })} />
        <ToggleRow id="hide-modes" title="Wants and Needs buttons" hint="Switch between your Wants and Needs modes. Also in Your lists." on={!prefs.hideModes} onChange={(on) => s.setPrefs({ hideModes: !on })} />
        <ToggleRow id="privacy-button" title="Hide amounts button" hint="One tap to hide your money when someone’s looking." on={prefs.privacyButton} onChange={(privacyButton) => s.setPrefs({ privacyButton })} />
      </Group>

      <Group title="Side menu & tab bar" hint="Don’t use a page? Take it out of the menu. Your data stays, and you can bring it back any time.">
        <div id="set-nav" className="divide-y divide-white/[0.06]">
          {NAV_IDS.map((id) => (
            <ToggleRow key={id} title={NAV_LABELS[id].label} hint={NAV_LABELS[id].hint} on={!prefs.hiddenNav.includes(id)} onChange={(on) => toggleNav(id, on)} />
          ))}
        </div>
        <ToggleRow id="sidebar" title="Show the side menu" hint="On wide screens. On smaller ones it slides in from the menu button." on={sidebar} onChange={s.setSidebar} />
      </Group>

      <TabBarGroup />

      <Group title="Opening pages">
        <Row id="start-page" title="Open the app on">
          <Select<StartPage> label="Open the app on" value={prefs.startPage} onChange={(startPage) => s.setPrefs({ startPage })} options={START_PAGES} />
        </Row>
        <Row id="dash-mode" title="Overview shows">
          <Segmented<'plan' | 'year'>
            label="Overview shows"
            value={dashMode}
            onChange={s.setDashMode}
            options={[
              { id: 'plan', label: 'Whole plan' },
              { id: 'year', label: 'One year' },
            ]}
          />
        </Row>
        <Row id="asset-favorite" title="Assets opens on">
          <Select<string>
            label="Assets opens on"
            value={assetFavorite ?? 'all'}
            onChange={(v) => s.setAssetFavorite(v === 'all' ? null : v)}
            options={[{ id: 'all', label: 'All kinds' }, ...kinds.map((k) => ({ id: k.id, label: k.label }))]}
          />
        </Row>
      </Group>

      <Group title="Charts & cards">
        <div id="set-charts" className="divide-y divide-white/[0.06]">
          {CHARTS.map((c) => (
            <ToggleRow key={c.id} title={c.label} hint={c.hint} on={!hiddenCharts.includes(c.id)} onChange={() => s.toggleChart(c.id)} />
          ))}
        </div>
      </Group>

      <Group title="On phones" hint="You can also pinch the months and items to change columns.">
        <Row id="phone-cols" title="Columns on phones">
          <Segmented<PhoneCols>
            label="Columns on phones"
            value={phoneCols}
            onChange={s.setPhoneCols}
            options={[
              { id: 1, label: '1' },
              { id: 2, label: '2' },
              { id: 3, label: '3' },
            ]}
          />
        </Row>
        <ToggleRow id="open-months" title="Unfold all months on phones" hint="Show every month card open, not just the current one." on={openAllMonths} onChange={s.setOpenAllMonths} />
      </Group>
    </>
  )
}

/** The phone's tab bar: which tabs, in which order. More always comes last. The same tabs can show as a dock on computers. */
function TabBarGroup() {
  const dock = useStore((s) => s.prefs.dock)
  return (
    <Group title="Tab bar" hint="The buttons along the bottom of the screen. Add as many as you like: phones show the first four, the dock on computers shows them all. On a phone, you can also press and hold the tab bar to change it.">
      <ToggleRow
        id="dock"
        title="Dock on computers"
        hint="Your tabs as a small bar at the bottom of the screen on computers and tablets. Alt + 1, 2, 3… opens them too."
        on={dock}
        onChange={(on) => useStore.getState().setPrefs({ dock: on })}
      />
      <div id="set-tab-bar" className="p-3 sm:p-4">
        <TabBarEditor />
      </div>
    </Group>
  )
}

/** Side menu icons: a preset in one tap, or a colour for each block. */
function SideIconsGroup() {
  const colors = useStore((s) => s.prefs.sideColors)
  const order = useStore((s) => s.prefs.sideOrder)
  const preset = presetOf(colors)
  const set = (sideColors: SideColors) => useStore.getState().setPrefs({ sideColors })

  function pick(id: string, next: SideColors, label: string) {
    if (id === preset) return
    const before = colors
    set(next)
    toast.undo(`Side menu icons: ${label}.`, () => set(before))
  }

  return (
    <Group title="Side menu icons" hint="The coloured icons of each block in the side menu. Follows your account to all your devices.">
      <Row id="side-icons" title="Presets" hint="Pick a look in one tap, then fine-tune below if you like." stacked>
        <div role="radiogroup" aria-label="Side menu icon presets" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ICON_PRESETS.map((p) => {
            const on = p.id === preset
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => pick(p.id, p.colors, p.label)}
                className={`group relative flex flex-col gap-2.5 rounded-xl border p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  on ? 'border-white/30 bg-white/[0.08]' : 'border-white/10 hover:border-white/20 hover:bg-white/[0.03]'
                }`}
              >
                <span aria-hidden className="grid grid-cols-6 gap-1">
                  {order.map((b) => {
                    const Icon = BLOCK_LOOK[b].icon
                    return (
                      <span key={b} className={`grid aspect-square place-items-center rounded-md text-white shadow-sm ${ICON_LOOKS[p.colors[b]].chip}`}>
                        <Icon className="h-2.5 w-2.5" strokeWidth={2.6} />
                      </span>
                    )
                  })}
                </span>
                <span className={`flex items-center justify-between gap-1 text-[13px] font-medium ${on ? 'text-white' : 'text-zinc-400 group-hover:text-white'}`}>
                  {p.label}
                  {on && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={3} />}
                </span>
              </button>
            )
          })}
        </div>
      </Row>

      {order.map((b) => {
        const k = BLOCK_LOOK[b]
        const look = ICON_LOOKS[colors[b]]
        return (
          <div key={b} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white shadow-sm transition-colors ${look.chip}`}>
                <k.icon className="h-3.5 w-3.5" strokeWidth={2.4} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-100">{k.label}</span>
                <span className="block text-[12px] text-zinc-500">{look.label}</span>
              </span>
            </div>
            <div role="radiogroup" aria-label={`${k.label} icon colour`} className="flex flex-wrap gap-1.5">
              {ICON_COLORS.map((c) => {
                const on = c === colors[b]
                return (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={ICON_LOOKS[c].label}
                    title={ICON_LOOKS[c].label}
                    onClick={() => set({ ...colors, [b]: c })}
                    className={`grid h-6 w-6 place-items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${ICON_LOOKS[c].chip} ${
                      on ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-[#0e1016]' : 'opacity-70 hover:scale-110 hover:opacity-100'
                    }`}
                  >
                    {on && <Check className="h-3 w-3 text-white" strokeWidth={3.5} />}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </Group>
  )
}
