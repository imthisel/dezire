import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, ChevronRight, CloudOff, CreditCard, LifeBuoy, Loader2, LogOut, Settings } from 'lucide-react'
import { signOut, useCloud, type SaveStatus } from '../cloud'
import { toast } from '../toast'
import { openPlans, useAccess } from '../billing'
import { PLANS } from '../lib/plans'
import { openSettings } from '../settingsNav'
import { openHelp } from './Help'
import { useUnreadReplies } from '../lib/feedback'

export const STATUS: Record<SaveStatus, { label: string; cls: string; icon: typeof Check; spin?: boolean }> = {
  saved: { label: 'Saved', cls: 'text-emerald-300', icon: Check },
  saving: { label: 'Saving…', cls: 'text-zinc-400', icon: Loader2, spin: true },
  syncing: { label: 'Syncing…', cls: 'text-zinc-400', icon: Loader2, spin: true },
  offline: { label: 'Offline · will sync', cls: 'text-amber-300', icon: CloudOff },
  error: { label: 'Not saved yet · retrying', cls: 'text-red-300', icon: AlertCircle },
}

export function SaveIndicator() {
  const status = useCloud((s) => s.status)
  const st = STATUS[status]
  return (
    <span className={`inline-flex h-9 items-center gap-1.5 px-1 text-xs font-medium ${st.cls}`} title="Changes save to your Google account automatically">
      <st.icon className={`h-3.5 w-3.5 ${st.spin ? 'animate-spin' : ''}`} strokeWidth={2.5} />
      <span className="hidden sm:inline">{st.label}</span>
    </span>
  )
}

export function AccountMenu() {
  const user = useCloud((s) => s.user)
  const access = useAccess()
  const [open, setOpen] = useState(false)
  const newReplies = useUnreadReplies()
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])

  if (!user) return null
  const name = user.displayName || user.email || 'Account'

  return (
    <div ref={root} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account"
        aria-expanded={open}
        className={`grid h-9 w-9 place-items-center overflow-hidden rounded-full border transition ${
          open ? 'border-indigo-400/60 ring-2 ring-indigo-500/30' : 'border-white/10 hover:border-white/25'
        }`}
      >
        <Avatar url={user.photoURL} name={name} />
      </button>
      {open && (
        <div className="animate-fade absolute right-0 top-11 z-50 w-72 overflow-hidden rounded-2xl border border-white/10 bg-[#0e1016] shadow-2xl shadow-black/60">
          <div className="flex items-center gap-3 border-b border-white/[0.06] p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10">
              <Avatar url={user.photoURL} name={name} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.displayName || 'Signed in'}</p>
              <p className="truncate text-xs text-zinc-500">{user.email}</p>
            </div>
          </div>
          <button
            onClick={() => {
              setOpen(false)
              openSettings()
            }}
            className="flex w-full items-center gap-2.5 border-b border-white/[0.06] px-4 py-3 text-left text-sm font-medium text-zinc-100 transition hover:bg-white/5 hover:text-white"
          >
            <Settings className="h-4 w-4 text-indigo-300" />
            <span className="flex-1">Settings</span>
            <ChevronRight className="h-4 w-4 text-zinc-600" />
          </button>
          <button
            onClick={() => {
              setOpen(false)
              openHelp(newReplies ? 'requests' : 'guides')
            }}
            className="flex w-full items-center gap-2.5 border-b border-white/[0.06] px-4 py-3 text-left text-sm text-zinc-300 transition hover:bg-white/5 hover:text-white"
          >
            <LifeBuoy className="h-4 w-4" />
            <span className="flex-1">Help & feedback</span>
            {newReplies > 0 && <span className="rounded-full bg-indigo-500 px-1.5 text-[11px] font-semibold tabular-nums text-white">{newReplies}</span>}
          </button>
          <button
            onClick={() => {
              setOpen(false)
              openPlans()
            }}
            className="flex w-full items-center gap-2.5 border-b border-white/[0.06] px-4 py-3 text-left text-sm text-zinc-300 transition hover:bg-white/5 hover:text-white"
          >
            <CreditCard className="h-4 w-4" />
            <span className="flex-1">Plan & billing</span>
            <span className="text-xs text-zinc-500">
              {access.state === 'lifetime'
                ? 'Lifetime'
                : access.state === 'comp'
                  ? 'Free'
                  : access.state === 'paid'
                  ? (access.plan && PLANS[access.plan]?.name) || 'Active'
                  : access.state === 'trial' && access.trialEndsAt
                    ? `Trial · ${Math.max(0, Math.ceil((access.trialEndsAt - Date.now()) / 86_400_000))}d left`
                    : ''}
            </span>
          </button>
          <button
            onClick={async () => {
              setOpen(false)
              await signOut()
              toast.info('Signed out.')
            }}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-sm text-zinc-300 transition hover:bg-white/5 hover:text-white"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export function Avatar({ url, name }: { url: string | null; name: string }) {
  const [broken, setBroken] = useState(false)
  if (url && !broken) {
    return <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover" />
  }
  return (
    <span className="grid h-full w-full place-items-center bg-gradient-to-br from-indigo-500 to-emerald-500 text-sm font-semibold text-white">
      {name.charAt(0).toUpperCase()}
    </span>
  )
}
