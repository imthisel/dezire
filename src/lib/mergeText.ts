/**
 * Puts two versions of the same writing together, so text written on two devices (one of them offline, say) is all kept.
 *
 * Works on whole lines (rows, headings, list items, table rows): whatever only one side changed is taken from that side.
 * Where both changed the same line, their words are combined when the changes are in different places of it; otherwise
 * both versions of the line are kept, one after the other. Nothing either side wrote is dropped.
 *
 * `base` is the version both started from. Not known: everything in either version is kept.
 */

type Merge1 = (b: string, a: string, c: string) => string[] | null
type Ops = {
  /** What makes two lines the same */
  key: (s: string) => string
  /** The words of a line, to compare ('' = an empty line) */
  text: (s: string) => string
  /** One line both sides changed. null: can't be combined (both are kept) */
  one: Merge1
  /** When the line was written (ms), when it says so */
  at: (s: string) => number
}

/** Longest common part of two lists, as pairs of positions. */
function common(a: string[], b: string[]): [number, number][] {
  const out: [number, number][] = []
  let lo = 0
  let ea = a.length
  let eb = b.length
  while (lo < ea && lo < eb && a[lo] === b[lo]) out.push([lo, lo++])
  const tail: [number, number][] = []
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) tail.unshift([--ea, --eb])
  const n = ea - lo
  const m = eb - lo
  // Huge and completely different: not worth the memory, the middle just counts as changed.
  if (n && m && n * m <= 6_000_000) {
    const w = m + 1
    const t = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[lo + i] === b[lo + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (a[lo + i] === b[lo + j]) out.push([lo + i++, lo + j++])
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
      else j++
    }
  }
  return [...out, ...tail]
}

const eq = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** Three-way merge of lists. `clash`: both sides changed this stretch, differently. */
function merge(base: string[], mine: string[], theirs: string[], key: (s: string) => string, clash: (b: string[], a: string[], c: string[]) => string[] | null): string[] | null {
  const K = [base, mine, theirs].map((l) => l.map(key))
  const inMine = new Map(common(K[0], K[1]))
  const inTheirs = new Map(common(K[0], K[2]))
  const out: string[] = []
  let [b, a, c] = [0, 0, 0]
  for (let i = 0; i <= base.length; i++) {
    const end = i === base.length
    const na = end ? mine.length : inMine.get(i)
    const nc = end ? theirs.length : inTheirs.get(i)
    if (na === undefined || nc === undefined) continue
    const [kb, ka, kc] = [K[0].slice(b, i), K[1].slice(a, na), K[2].slice(c, nc)]
    if (eq(ka, kb)) out.push(...theirs.slice(c, nc))
    else if (eq(kc, kb) || eq(ka, kc)) out.push(...mine.slice(a, na))
    else {
      const r = clash(base.slice(b, i), mine.slice(a, na), theirs.slice(c, nc))
      if (!r) return null
      out.push(...r)
    }
    if (!end) out.push(mine[na])
    ;[b, a, c] = [i + 1, na + 1, nc + 1]
  }
  return out
}

/** Both sides changed this stretch of lines. */
function both(ops: Ops, mineFirst: boolean) {
  return (b: string[], a: string[], c: string[]): string[] => {
    const { key, text } = ops
    // The same lines, each edited: one by one.
    if (b.length && b.length === a.length && b.length === c.length) {
      const rows = b.map((x, i) => {
        const [kb, ka, kc] = [key(x), key(a[i]), key(c[i])]
        return ka === kb ? [c[i]] : kc === kb || ka === kc ? [a[i]] : ops.one(x, a[i], c[i])
      })
      if (rows.every(Boolean)) return (rows as string[][]).flat()
    }
    // Otherwise all that was written on both sides. A line from before that the other side changed or removed goes.
    const was = new Set(b.map(key))
    const [inA, inC] = [new Set(a.map(key)), new Set(c.map(key))]
    const A = a.filter((x) => !was.has(key(x)) || inC.has(key(x)))
    let C = c.filter((x) => !inA.has(key(x)) && !was.has(key(x)))
    // A line the other side has too, only further along ("Went to" / "Went to the gym"): the longer one.
    const longer = (x: string, l: string[]) => {
      const t = text(x)
      return !t || l.some((y) => text(y) !== t && text(y).startsWith(t))
    }
    const A2 = text(A.join('')) && C.some(text) ? A.filter((x) => !text(x) || !longer(x, C)) : A
    C = C.filter((x) => !longer(x, A2) && !A2.some((y) => !!text(y) && text(y) === text(x)))
    const [ta, tc] = [Math.min(...A2.map((x) => ops.at(x) || Infinity)), Math.min(...C.map((x) => ops.at(x) || Infinity))]
    const first = Number.isFinite(ta) && Number.isFinite(tc) && ta !== tc ? ta < tc : mineFirst
    return first ? [...A2, ...C] : [...C, ...A2]
  }
}

function mergeLinesOf(base: string[] | undefined, mine: string[], theirs: string[], ops: Ops, mineFirst: boolean): string[] {
  // No base: what both have is taken as what they started from, so all the rest counts as added.
  const from = base ?? common(mine.map(ops.key), theirs.map(ops.key)).map(([i]) => mine[i])
  return merge(from, mine, theirs, ops.key, both(ops, mineFirst))!
}

/** Two versions of one line, word by word. null when both changed the same words. */
const mergeWords = (b: string, a: string, c: string): string | null => {
  const split = (s: string) => s.match(/<[^>]*>|&\w+;|[^\s<&]+|\s+|[<&]/g) ?? []
  return merge(split(b), split(a), split(c), (x) => (x === '&nbsp;' ? ' ' : x), () => null)?.join('') ?? null
}

// ---- Plain text (notes) ----

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
const PLAIN: Ops = {
  key: (s) => s.trimEnd(),
  text: squash,
  at: () => 0,
  one: (b, a, c) => {
    const w = mergeWords(b, a, c)
    return w === null ? null : [w]
  },
}

/** `mineFirst`: where both added something in the same place, whose goes first. */
export function mergePlain(base: string | undefined, mine: string, theirs: string, mineFirst = false): string {
  if (mine === theirs || base === mine) return theirs
  if (base === theirs) return mine
  const lines = (s: string) => (s ? s.split('\n') : [])
  return mergeLinesOf(base === undefined ? undefined : lines(base), lines(mine), lines(theirs), PLAIN, mineFirst).join('\n')
}

// ---- Rich text (the journal's HTML) ----

const BLOCK = /^(DIV|P|H\d|UL|OL|LI|TABLE|THEAD|TBODY|TR|TD|TH|BLOCKQUOTE|HR)$/
const HOLDS = /^(UL|OL|TABLE|THEAD|TBODY|TR|BLOCKQUOTE)$/

const parse = (html: string): HTMLElement => {
  const t = document.createElement('template')
  // In a template nothing runs or loads, and table parts on their own stay as they are.
  t.innerHTML = html
  const box = document.createElement('div')
  box.append(t.content)
  return box
}
const oneEl = (html: string): HTMLElement | null => {
  const box = parse(html)
  return box.childNodes.length === 1 && box.firstChild instanceof HTMLElement ? box.firstChild : null
}

/** The lines of some HTML. Writing that isn't in a row of its own is put in one. */
function rows(box: HTMLElement): string[] {
  const out: string[] = []
  let loose: HTMLElement | null = null
  for (const n of [...box.childNodes]) {
    if (n instanceof HTMLElement && BLOCK.test(n.tagName)) {
      loose = null
      out.push(n.outerHTML)
      continue
    }
    if (!loose) {
      if (!(n instanceof HTMLElement) && !n.textContent?.trim()) continue
      loose = document.createElement('div')
      out.push('')
    }
    const br = n instanceof HTMLElement && n.tagName === 'BR'
    if (br && loose.childNodes.length) {
      loose = null
      continue
    }
    loose.append(n)
    out[out.length - 1] = loose.outerHTML
    if (br) loose = null
  }
  return out
}

const richText = (html: string) => {
  const box = parse(html)
  for (const s of box.querySelectorAll('.jr-stamp')) s.remove()
  return squash((box.textContent ?? '').replace(/\u00a0/g, ' ')) || (box.querySelector('table,hr') ? html : '')
}
const tags = (html: string) => (html.match(/<[^>]*>/g) ?? []).join('')
const shell = (el: HTMLElement) => (el.cloneNode(false) as HTMLElement).outerHTML

function richOps(mineFirst: boolean): Ops {
  const ops: Ops = {
    key: (s) => s.replace(/&nbsp;/g, ' '),
    text: richText,
    at: (s) => Date.parse(/data-t="([^"]+)"/.exec(s)?.[1] ?? '') || 0,
    one: (b, a, c) => {
      const [B, A, C] = [b, a, c].map(oneEl)
      if (!A || !C) return null
      if (B && A.tagName === C.tagName && A.tagName === B.tagName && HOLDS.test(A.tagName)) {
        // Inside a list or table: its items, rows and cells.
        const el = A.cloneNode(false) as HTMLElement
        const [rb, ra, rc] = [B, A, C].map(rows)
        // Columns were added or removed on one side: the row with the most cells.
        if (A.tagName === 'TR' && (rb.length !== ra.length || rb.length !== rc.length)) return [ra.length >= rc.length ? a : c]
        el.innerHTML = ''
        el.append(...parse(mergeLinesOf(rb, ra, rc, ops, mineFirst).join('')).childNodes)
        return [el.outerHTML]
      }
      // The same formatting on all three: only words changed, so they can be combined safely.
      if (tags(a) === tags(b) && tags(c) === tags(b)) {
        const w = mergeWords(b, a, c)
        if (w !== null && tags(w) === tags(b)) return [w]
      }
      if (/^T[DH]$/.test(A.tagName)) {
        // A cell can't become two: both are kept inside it.
        const [x, y] = mineFirst ? [A, C] : [C, A]
        if (richText(y.outerHTML).startsWith(richText(x.outerHTML))) return [y.outerHTML]
        if (richText(x.outerHTML).startsWith(richText(y.outerHTML))) return [x.outerHTML]
        return [shell(x).replace('></', () => `>${x.innerHTML}<br>${y.innerHTML}</`)]
      }
      return null
    },
  }
  return ops
}

/** `mineFirst`: where both added something in the same place and neither has a time, whose goes first. */
export function mergeHtml(base: string | undefined, mine: string, theirs: string, mineFirst = false): string {
  if (mine === theirs || base === mine) return theirs
  if (base === theirs) return mine
  if (!richText(mine)) return base !== undefined && richText(base) && richText(theirs) === richText(base) ? mine : theirs
  if (!richText(theirs)) return mine
  return mergeLinesOf(base === undefined ? undefined : rows(parse(base)), rows(parse(mine)), rows(parse(theirs)), richOps(mineFirst), mineFirst).join('')
}
