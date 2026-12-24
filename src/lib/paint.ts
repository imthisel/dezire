/** A vehicle's colour: the squares to pick from, and what each one is called. Kept on the item as "#rrggbb". */

/** Squares across: darkest on the left, the pure colour in the middle, lightest on the right. */
export const PAINT_COLS = 17

/** Each row's hue, and its name. */
const HUES: [number, string][] = [
  [0, 'red'], [22, 'orange'], [45, 'yellow'], [70, 'lime'], [95, 'green'], [120, 'green'], [142, 'emerald'], [168, 'teal'],
  [188, 'cyan'], [211, 'blue'], [234, 'royal blue'], [256, 'indigo'], [280, 'purple'], [305, 'magenta'], [335, 'pink'],
]

function hex(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l)
  const part = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return `#${part(0)}${part(8)}${part(4)}`
}

const cols = Array.from({ length: PAINT_COLS }, (_, c) => c)

/** Every square, row by row. Black to white comes first: most cars are one of those. */
export const PAINTS: string[] = [
  ...cols.map((c) => hex(0, 0, c / (PAINT_COLS - 1))),
  ...HUES.flatMap(([h]) => cols.map((c) => hex(h, 1, 0.06 + c * 0.055))),
]

/** A saved colour, or undefined when it isn't one (it's used in a style, so nothing else gets through). */
export const cleanPaint = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined)

const channels = (paint: string) => [1, 3, 5].map((i) => parseInt(paint.slice(i, i + 2), 16) / 255)

/** What a colour is called: "Dark blue", "Silver", "Brown". */
export function paintName(paint: string): string {
  const [r, g, b] = channels(paint)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d < 0.04) return l < 0.05 ? 'Black' : l < 0.22 ? 'Charcoal' : l < 0.42 ? 'Dark grey' : l < 0.6 ? 'Grey' : l < 0.82 ? 'Silver' : l < 0.97 ? 'Off-white' : 'White'
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4)
  const away = (x: number) => Math.min(Math.abs(x - h), 360 - Math.abs(x - h))
  const name = HUES.reduce((best, x) => (away(x[0]) < away(best[0]) ? x : best))[1]
  if (name === 'orange' && l < 0.37) return l < 0.2 ? 'Dark brown' : 'Brown'
  const full = l < 0.2 ? `very dark ${name}` : l < 0.42 ? `dark ${name}` : l < 0.58 ? name : l < 0.8 ? `light ${name}` : `pale ${name}`
  return full[0].toUpperCase() + full.slice(1)
}

/** Whether dark text or icons read better on it than white ones. */
export function isLightPaint(paint: string) {
  const [r, g, b] = channels(paint)
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.55
}
