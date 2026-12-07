/*
 * Look up a day: turns what's typed ("tomorrow", "next fri", "dec 25", "12/25/2027", "in 3 days", "christmas") into a
 * day ("YYYY-MM-DD"). Anything that isn't a date is searched for as words instead (see `DayLookup`).
 */
import { addDays, daysInMonth, fromKey, isDate, toKey } from './expenses'
import { MONTHS } from './time'

const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTH_NAMES = MONTHS.map((m) => m.toLowerCase())
/** Any start of the full name, three letters or more: "fri", "thurs", "sept" (so "friend" or "marching" aren't dates). */
const startOfName = (names: string[], w: string) => (w.length >= 3 ? names.findIndex((n) => n.startsWith(w)) : -1)
const weekdayOf = (w: string) => startOfName(WEEKDAY_NAMES, w === 'weds' ? 'wed' : w)
const monthOf = (w: string) => startOfName(MONTH_NAMES, w)

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

/** Holidays and the like: month (0-based) and day. */
const NAMED: [RegExp, number, number][] = [
  [/^(christmas|xmas) eve$/, 11, 24],
  [/^(christmas|xmas)( day)?$/, 11, 25],
  [/^new years? eve$/, 11, 31],
  [/^new years?( day)?$/, 0, 1],
  [/^valentines?( day)?$/, 1, 14],
  [/^halloween$/, 9, 31],
]

/** A day that exists, or null (no Feb 30). */
function make(y: number, m: number, d: number) {
  if (m < 0 || m > 11 || d < 1 || d > daysInMonth(y, m)) return null
  return keyOf(y, m, d)
}

/** Month and day with no year: the nearest one (this year, or next year if this year's was more than two months ago). */
function nearest(m: number, d: number, today: string, upcoming = false) {
  const y = Number(today.slice(0, 4))
  const k = make(y, m, d) ?? (m === 1 && d === 29 ? make(y, 1, 28) : null)
  if (!k) return null
  const cutoff = upcoming ? today : addDays(today, -60)
  return k < cutoff ? (make(y + 1, m, d) ?? make(y + 1, m, Math.min(d, 28))) : k
}

const yearOf = (s: string | undefined) => {
  if (!s) return null
  const n = Number(s)
  return s.length <= 2 ? 2000 + n : n
}

function addMonths(k: string, n: number) {
  const d = fromKey(k)
  const y = d.getFullYear()
  const m = d.getMonth() + n
  const last = new Date(y, m + 1, 0).getDate()
  return toKey(new Date(y, m, Math.min(d.getDate(), last), 12))
}

/**
 * The day `text` means, counted from `today`, or null when it isn't a date.
 * `birthday` ("YYYY-MM-DD") lets "my birthday" work.
 */
export function parseDay(text: string, today: string, birthday?: string | null): string | null {
  let s = text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[,.]/g, ' ')
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, '$1')
    .replace(/\b(the|of|on)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return null

  // Plain words
  if (/^(today|now|tdy|tonight)$/.test(s)) return today
  if (/^(tomorrow|tomorow|tmrw?|tmr|tom)$/.test(s)) return addDays(today, 1)
  if (/^(yesterday|yday|yest)$/.test(s)) return addDays(today, -1)
  if (/^(day after tomorrow|overmorrow)$/.test(s)) return addDays(today, 2)
  if (/^day before yesterday$/.test(s)) return addDays(today, -2)

  // Named days
  for (const [re, m, d] of NAMED) if (re.test(s)) return nearest(m, d, today, true)
  if (/^(my )?(birthday|bday)$/.test(s) && birthday && isDate(birthday)) {
    const b = fromKey(birthday)
    return nearest(b.getMonth(), b.getDate(), today, true)
  }

  // "in 3 days", "2 weeks from now", "3 days ago", "a month ago"
  let m = /^(?:in )?(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten) (day|week|month|year)s?( from now| later| ago)?$/.exec(s)
  if (m && (s.startsWith('in ') || m[3])) {
    const n = (Number(m[1]) || NUMBER_WORDS[m[1]] || 0) * (m[3] === ' ago' ? -1 : 1)
    if (m[2] === 'day') return addDays(today, n)
    if (m[2] === 'week') return addDays(today, 7 * n)
    if (m[2] === 'month') return addMonths(today, n)
    return addMonths(today, 12 * n)
  }

  // "next week", "last month", "next year"
  m = /^(next|last|this) (week|month|year)$/.exec(s)
  if (m) {
    const by = m[1] === 'next' ? 1 : m[1] === 'last' ? -1 : 0
    return m[2] === 'week' ? addDays(today, 7 * by) : addMonths(today, (m[2] === 'month' ? 1 : 12) * by)
  }

  // "fri", "this friday", "next fri", "last monday"
  m = /^(next|last|this|coming|past)? ?([a-z]+)$/.exec(s)
  if (m && weekdayOf(m[2]) >= 0 && monthOf(m[2]) < 0) {
    const want = weekdayOf(m[2])
    const now = fromKey(today).getDay()
    if (m[1] === 'last' || m[1] === 'past') return addDays(today, -(((now - want + 7) % 7) || 7))
    const ahead = (want - now + 7) % 7
    return addDays(today, m[1] === 'next' ? ahead || 7 : ahead)
  }

  // A weekday in front of a date says nothing more: "fri dec 25" → "dec 25".
  s = s.replace(/^[a-z]+ /, (w) => (weekdayOf(w.trim()) >= 0 ? '' : w))

  // "2027-12-25", "2027/12/25"
  m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s)
  if (m) return make(+m[1], +m[2] - 1, +m[3])

  // "12/25", "25/12/2027", "12-25-27": month first, unless the first number can't be a month.
  m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/.exec(s)
  if (m) {
    let [a, b] = [+m[1], +m[2]]
    if (a > 12 && b <= 12) [a, b] = [b, a]
    const y = yearOf(m[3])
    return y ? make(y, a - 1, b) : nearest(a - 1, b, today)
  }

  // "dec 25", "december 25 2027", "25 dec", "25 december 2027", "dec 2027", "december"
  const words = s.split(' ')
  const mi = words.findIndex((w) => /^[a-z]+$/.test(w) && monthOf(w) >= 0)
  if (mi >= 0 && words.length <= 3) {
    const month = monthOf(words[mi])
    const nums = words.filter((_, i) => i !== mi)
    if (!nums.every((w) => /^\d+$/.test(w))) return null
    const day = nums.find((w) => w.length <= 2 && +w >= 1 && +w <= 31)
    const year = nums.find((w) => w !== day && (w.length === 4 || (w.length === 2 && day)))
    if (nums.length && !day && !year) return null
    const y = yearOf(year)
    if (!day) return y ? make(y, month, 1) : nearest(month, 1, today)
    return y ? make(y, month, +day) : nearest(month, +day, today)
  }

  // "25": that day this month
  m = /^(\d{1,2})$/.exec(s)
  if (m) return make(+today.slice(0, 4), +today.slice(5, 7) - 1, +m[1])

  return null
}

/** "in 17 days", "3 days ago", "today", "tomorrow", "in 2 months" */
export function fromToday(day: string, today: string) {
  const n = Math.round((fromKey(day).getTime() - fromKey(today).getTime()) / 86400000)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  const a = Math.abs(n)
  const span = a < 14 ? `${a} days` : a < 60 ? `${Math.round(a / 7)} weeks` : a < 730 ? `${Math.round(a / 30.44)} months` : `${Math.round(a / 365.25)} years`
  return n > 0 ? `In ${span}` : `${span[0].toUpperCase()}${span.slice(1)} ago`
}
