import { useEffect, useState } from 'react'
import { MASK, fitText, parseMoney, plain } from '../lib/money'
import { useStore } from '../store'
import { FitText } from './FitText'

interface Props {
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  /** When true, an empty box means null (e.g. "earned" falls back to the goal). */
  nullable?: boolean
  className?: string
  ariaLabel?: string
  autoFocus?: boolean
  size?: 'sm' | 'md'
  /** A currency sign other than the app's (the About page, in its own currency) */
  symbol?: string
  /**
   * For narrow boxes on phones: until it's tapped, the whole amount shows, shrunk to fit. (The box itself has to stay at
   * 16px, or iPhones zoom in; so the amount is drawn over it.)
   */
  fit?: boolean
}

const toText = (v: number | null, nullable?: boolean) => (v === null || (v === 0 && !nullable) ? '' : plain(v))

/** Money box that accepts "100k", "1.5m", "250,000" and updates totals as you type. */
export function MoneyInput({ value, onChange, placeholder = '0', nullable, className = '', ariaLabel, autoFocus, size = 'sm', symbol: symbolOverride, fit }: Props) {
  const appSymbol = useStore((s) => s.currency.main.symbol)
  const symbol = symbolOverride ?? appSymbol
  const masked = useStore((s) => s.device.masked)
  const [text, setText] = useState(() => toText(value, nullable))
  const [focused, setFocused] = useState(false)
  const [bad, setBad] = useState(false)

  useEffect(() => {
    if (!focused) setText(toText(value, nullable))
  }, [value, focused, nullable])

  function handle(t: string) {
    setText(t)
    const p = parseMoney(t)
    if (p === null) {
      setBad(false)
      onChange(nullable ? null : 0)
    } else if (Number.isNaN(p)) setBad(true)
    else {
      setBad(false)
      onChange(p)
    }
  }

  // (Phones always use 16px in inputs so iPhones don't zoom in; see index.css.)
  const pad = size === 'md' ? 'h-11 pl-8 text-base' : `h-9 pl-6 ${fitText(text)}`
  // Longer signs (S$, د.إ) need more room than the single-character default.
  const wide = symbol.length > 1 ? { paddingLeft: `calc(${size === 'md' ? '0.75rem' : '0.625rem'} + ${symbol.length * 0.62}em + 0.375rem)` } : undefined

  const drawn = !!fit && !focused

  return (
    <div className={`relative min-w-0 ${className}`}>
      {drawn && (
        <span aria-hidden className="pointer-events-none absolute inset-0 z-[1] flex items-center px-2">
          <FitText as="span" min={9} className={`w-full text-[15px] font-medium tabular-nums tracking-tight ${text ? 'text-zinc-100' : 'text-zinc-600'}`}>
            {text ? (masked ? MASK : `${symbol}${text}`) : placeholder === '0' ? `${symbol}0` : placeholder}
          </FitText>
        </span>
      )}
      <span
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-zinc-500 ${drawn ? 'opacity-0' : ''} ${size === 'md' ? 'left-3 text-base' : 'left-2.5 text-xs'}`}
      >
        {symbol}
      </span>
      <input
        inputMode="decimal"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-invalid={bad}
        autoFocus={autoFocus}
        // Amounts hidden: what's in the box only shows while typing in it.
        value={masked && !focused && text ? MASK : text}
        placeholder={placeholder}
        onFocus={(e) => {
          setFocused(true)
          e.currentTarget.select()
        }}
        onBlur={() => {
          setFocused(false)
          setBad(false)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onChange={(e) => handle(e.target.value)}
        style={wide}
        className={`w-full min-w-0 rounded-lg border bg-black/30 pr-2 font-medium tabular-nums outline-none transition focus:bg-black/50 ${drawn ? 'text-transparent placeholder:text-transparent' : 'text-zinc-100 placeholder:text-zinc-600'} ${pad} ${fit ? 'max-sm:h-10' : ''} ${
          bad
            ? 'border-red-500/60 focus:ring-2 focus:ring-red-500/30'
            : 'border-white/10 hover:border-white/20 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20'
        }`}
      />
    </div>
  )
}
