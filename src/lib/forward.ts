/*
 * Looking forward (Time → Looking forward): the things you can't wait for, like getting a driver's license, a trip or a
 * concert. Each can have a day to count down to, or none yet ("someday"), and is marked once it has happened.
 */
import { fromKey, isDate } from './expenses'

export interface Forward {
  id: string
  title: string
  /** One emoji that stands for it */
  emoji: string
  /** "YYYY-MM-DD" it's happening, '' = no date yet */
  date: string
  /** Why it's exciting, what's needed first… ('' = none) */
  notes: string
  /** It happened */
  done: boolean
  createdAt: number
}

export type ForwardPatch = Partial<Pick<Forward, 'title' | 'emoji' | 'date' | 'notes' | 'done'>>

export const MAX_FORWARD_TITLE = 100
export const MAX_FORWARD_NOTES = 2000

/** Emojis offered in the picker. */
export const FORWARD_EMOJIS = ['✨', '🚗', '✈️', '🏖️', '🎂', '🎉', '🎓', '💍', '🏡', '💼', '🎮', '🎬', '🎵', '🎄', '❤️', '🐶', '📚', '☀️', '🏆', '🛍️']

const EMOJI_WORDS: [RegExp, string][] = [
  [/driv|licen[cs]e|car\b|permit/, '🚗'],
  [/beach|resort|island|swim/, '🏖️'],
  [/trip|travel|vacation|holiday|flight|abroad|visit/, '✈️'],
  [/birthday|bday/, '🎂'],
  [/graduat|diploma|degree/, '🎓'],
  [/wedding|engage|propos/, '💍'],
  [/move|moving|house|apartment|condo|home/, '🏡'],
  [/job|work|promotion|intern|career|salary/, '💼'],
  [/game|playstation|xbox|nintendo|switch/, '🎮'],
  [/movie|film|cinema|show|series/, '🎬'],
  [/concert|music|festival|band|album|gig/, '🎵'],
  [/christmas|xmas|new year/, '🎄'],
  [/date|anniversary|valentine|love/, '❤️'],
  [/dog|puppy|cat|kitten|pet/, '🐶'],
  [/school|class|semester|book|course/, '📚'],
  [/summer|sun/, '☀️'],
  [/win|award|competition|tournament|race|marathon/, '🏆'],
  [/buy|shopping|phone|laptop|new /, '🛍️'],
  [/party|celebrat/, '🎉'],
]

/** A fitting emoji for what was typed ("Getting my driver's license" → 🚗). */
export const guessEmoji = (title: string) => EMOJI_WORDS.find(([re]) => re.test(title.toLowerCase()))?.[1] ?? '✨'

/** Whole days from `today` to `date` (negative when it's passed). */
export const daysUntil = (date: string, today: string) => Math.round((fromKey(date).getTime() - fromKey(today).getTime()) / 86400000)

/** The countdown as a big number and its unit: { n: '23', unit: 'days' }, { n: '5', unit: 'months' }, { n: 'Today', unit: '' }. */
export function countdown(days: number): { n: string; unit: string } {
  if (days === 0) return { n: 'Today', unit: '' }
  if (days === 1) return { n: '1', unit: 'day' }
  if (days <= 60) return { n: String(days), unit: 'days' }
  if (days < 730) {
    const m = Math.round(days / 30.44)
    return { n: String(m), unit: m === 1 ? 'month' : 'months' }
  }
  const y = Math.round(days / 365.25)
  return { n: String(y), unit: y === 1 ? 'year' : 'years' }
}

/** "Today!", "Tomorrow", "In 23 days", "In 5 months", "3 days ago" */
export function whenLabel(days: number) {
  if (days === 0) return 'Today!'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < 0) return `${-days} days ago`
  const c = countdown(days)
  return `In ${c.n} ${c.unit}`
}

/** Cleans up the list from a backup file or the cloud. */
export function parseForward(list: unknown): Forward[] {
  if (!Array.isArray(list)) return []
  const out: Forward[] = []
  const seen = new Set<string>()
  for (const x of list as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || typeof x.title !== 'string' || !x.title.trim()) continue
    const id = typeof x.id === 'string' && x.id && !seen.has(x.id) ? x.id : Math.random().toString(36).slice(2, 10)
    seen.add(id)
    const title = x.title.trim().slice(0, MAX_FORWARD_TITLE)
    out.push({
      id,
      title,
      emoji: typeof x.emoji === 'string' && x.emoji ? x.emoji.slice(0, 8) : guessEmoji(title),
      date: typeof x.date === 'string' && isDate(x.date) ? x.date : '',
      notes: typeof x.notes === 'string' ? x.notes.slice(0, MAX_FORWARD_NOTES) : '',
      done: !!x.done,
      createdAt: Number(x.createdAt) || Date.now(),
    })
  }
  return out
}

/** A tidy version of what was typed. */
export function cleanForward(f: ForwardPatch): ForwardPatch {
  const out: ForwardPatch = { ...f }
  if (f.title !== undefined) out.title = f.title.trim().slice(0, MAX_FORWARD_TITLE) || 'Something nice'
  if (f.date !== undefined) out.date = isDate(f.date) ? f.date : ''
  if (f.notes !== undefined) out.notes = f.notes.slice(0, MAX_FORWARD_NOTES)
  if (f.emoji !== undefined) out.emoji = f.emoji.slice(0, 8) || '✨'
  return out
}
