import type { SideBlock } from './prefs'

/**
 * The colours the side menu's block icons can take (Settings → Appearance → Side menu icons).
 * Class names are written out in full so Tailwind finds them. `accent` uses indigo, which follows the accent colour;
 * `blue` and `navy` use the site's own brand blue, whatever the accent.
 */
export type IconColor = 'accent' | 'blue' | 'navy' | 'sky' | 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose' | 'grey'

export type IconLook = {
  label: string
  /** The icon's square: a gradient */
  chip: string
  /** The block's border and wash while it's in use */
  box: string
  /** The small "in use" dot */
  dot: string
  /** An icon in this colour on its own (an open page's icon) */
  text: string
}

export const ICON_LOOKS: Record<IconColor, IconLook> = {
  blue: { label: 'Dizayr blue', chip: 'bg-gradient-to-br from-brand-400 to-brand-600', box: 'border-brand-400/25 bg-brand-500/[0.05]', dot: 'bg-brand-400', text: 'text-brand-300' },
  navy: { label: 'Deep blue', chip: 'bg-gradient-to-br from-brand-500 to-brand-700', box: 'border-brand-500/25 bg-brand-600/[0.06]', dot: 'bg-brand-500', text: 'text-brand-300' },
  sky: { label: 'Sky', chip: 'bg-gradient-to-br from-sky-400 to-blue-500', box: 'border-sky-400/20 bg-sky-500/[0.04]', dot: 'bg-sky-400', text: 'text-sky-300' },
  cyan: { label: 'Cyan', chip: 'bg-gradient-to-br from-cyan-400 to-sky-500', box: 'border-cyan-400/20 bg-cyan-500/[0.04]', dot: 'bg-cyan-400', text: 'text-cyan-300' },
  accent: { label: 'Accent', chip: 'bg-gradient-to-br from-indigo-400 to-indigo-600', box: 'border-indigo-400/20 bg-indigo-500/[0.04]', dot: 'bg-indigo-400', text: 'text-indigo-300' },
  violet: { label: 'Violet', chip: 'bg-gradient-to-br from-violet-400 to-indigo-500', box: 'border-violet-400/20 bg-violet-500/[0.04]', dot: 'bg-violet-400', text: 'text-violet-300' },
  emerald: { label: 'Green', chip: 'bg-gradient-to-br from-emerald-400 to-teal-500', box: 'border-emerald-400/20 bg-emerald-500/[0.04]', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  amber: { label: 'Amber', chip: 'bg-gradient-to-br from-amber-400 to-orange-500', box: 'border-amber-400/20 bg-amber-500/[0.04]', dot: 'bg-amber-400', text: 'text-amber-300' },
  rose: { label: 'Rose', chip: 'bg-gradient-to-br from-rose-400 to-pink-500', box: 'border-rose-400/20 bg-rose-500/[0.04]', dot: 'bg-rose-400', text: 'text-rose-300' },
  grey: { label: 'Grey', chip: 'bg-gradient-to-br from-zinc-400 to-zinc-600', box: 'border-white/[0.12] bg-white/[0.03]', dot: 'bg-zinc-300', text: 'text-zinc-200' },
}

export const ICON_COLORS = Object.keys(ICON_LOOKS) as IconColor[]

export type SideColors = Record<SideBlock, IconColor>

export const ICON_PRESETS: { id: string; label: string; colors: SideColors }[] = [
  { id: 'colourful', label: 'Colourful', colors: { wants: 'accent', needs: 'emerald', plan: 'amber', calendar: 'sky', journal: 'cyan', school: 'violet', expenses: 'rose' } },
  { id: 'blue', label: 'All blue', colors: { wants: 'blue', needs: 'blue', plan: 'blue', calendar: 'blue', journal: 'blue', school: 'blue', expenses: 'blue' } },
  { id: 'tones', label: 'Blue tones', colors: { wants: 'blue', needs: 'cyan', plan: 'navy', calendar: 'sky', journal: 'cyan', school: 'blue', expenses: 'navy' } },
  { id: 'grey', label: 'Quiet grey', colors: { wants: 'grey', needs: 'grey', plan: 'grey', calendar: 'grey', journal: 'grey', school: 'grey', expenses: 'grey' } },
]

export const DEFAULT_SIDE_COLORS: SideColors = ICON_PRESETS[0].colors

/** The preset these colours match, if any. */
export const presetOf = (c: SideColors) => ICON_PRESETS.find((p) => (Object.keys(p.colors) as SideBlock[]).every((b) => p.colors[b] === c[b]))?.id

/** Saved colours, cleaned up: anything unknown or missing gets its default. */
export function parseSideColors(raw: unknown): SideColors {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = { ...DEFAULT_SIDE_COLORS }
  for (const b of Object.keys(out) as SideBlock[]) if (ICON_COLORS.includes(r[b] as IconColor)) out[b] = r[b] as IconColor
  return out
}
