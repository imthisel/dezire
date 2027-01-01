import { PanelBottom } from 'lucide-react'
import type { TabId } from '../lib/prefs'
import { useStore } from '../store'
import { toast } from '../toast'
import { TAB_LOOK } from './TabBarEditor'

/** On computers: puts this page in the bar at the bottom (and turns the bar on), while it isn't there. */
export function AddToDock({ id }: { id: TabId }) {
  const there = useStore((s) => s.prefs.dock && s.prefs.tabBar.includes(id))
  if (there) return null
  const { name, label } = TAB_LOOK[id]
  return (
    <button
      onClick={() => {
        const { prefs, setPrefs } = useStore.getState()
        setPrefs({ dock: true, tabBar: prefs.tabBar.includes(id) ? prefs.tabBar : [...prefs.tabBar, id] })
        toast.success(`${name ?? label} added to the bar at the bottom.`)
      }}
      className="hidden h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium text-zinc-500 transition hover:bg-white/5 hover:text-zinc-200 sm:inline-flex"
    >
      <PanelBottom className="h-4 w-4" /> Add to bottom bar
    </button>
  )
}
