import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { useToasts } from '../toast'

const STYLE = {
  error: { icon: AlertCircle, cls: 'border-red-500/40 bg-red-950/90 text-red-100', iconCls: 'text-red-400' },
  success: { icon: CheckCircle2, cls: 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100', iconCls: 'text-emerald-400' },
  warning: { icon: AlertTriangle, cls: 'border-amber-500/40 bg-amber-950/90 text-amber-100', iconCls: 'text-amber-400' },
  info: { icon: Info, cls: 'border-indigo-500/40 bg-indigo-950/90 text-indigo-100', iconCls: 'text-indigo-300' },
}

export function Toasts() {
  const { toasts, dismiss } = useToasts()
  const button = (id: number, action: { label: string; run: () => void }, cls: string) => (
    <button
      onClick={() => {
        action.run()
        dismiss(id)
      }}
      className={`shrink-0 rounded-lg text-xs font-semibold transition ${cls}`}
    >
      {action.label}
    </button>
  )
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:top-6 sm:w-[400px]">
      {toasts.map((t) => {
        const s = STYLE[t.kind]
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`${t.leaving ? 'animate-toast-out pointer-events-none' : 'animate-slide pointer-events-auto'} flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-xl shadow-black/40 backdrop-blur ${s.cls}`}
          >
            <s.icon className={`mt-0.5 h-5 w-5 shrink-0 ${s.iconCls}`} />
            <div className="min-w-0 flex-1">
              <p className="leading-snug">{t.message}</p>
              {t.action && t.more && (
                <div className="mt-2.5 flex gap-2">
                  {button(t.id, t.action, 'bg-white/90 px-3 py-1.5 text-indigo-950 hover:bg-white')}
                  {button(t.id, t.more, 'bg-white/10 px-3 py-1.5 hover:bg-white/20')}
                </div>
              )}
            </div>
            {t.action && !t.more && button(t.id, t.action, '-my-1 bg-white/10 px-2.5 py-1 hover:bg-white/20')}
            <button onClick={() => dismiss(t.id)} className="opacity-60 transition hover:opacity-100" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
