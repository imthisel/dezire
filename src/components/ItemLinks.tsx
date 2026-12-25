import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ExternalLink, Link, Pencil, Plus, Wand2, X } from 'lucide-react'
import { MAX_LINKS, MAX_LINK_NAME, cleanUrl, findUrlInNote, hostOf, linkName } from '../lib/links'
import type { ItemLink } from '../lib/types'

/**
 * The mark next to an item's name that says it has links. Links are white everywhere: no trend (green, blue,
 * red), note (amber) or property (teal) uses it, so it stands out on any item. The same size as the note's mark.
 */
export function LinkMark({ count, hint = '' }: { count: number; hint?: string }) {
  const label = count === 1 ? 'Has a link' : `Has ${count} links`
  return (
    <Link aria-label={label} className="h-3 w-3 shrink-0 text-white" strokeWidth={2.75}>
      <title>{label + hint}</title>
    </Link>
  )
}

/** Links as tidy chips: the name you gave it, and the full address only when you hover over it. Opens in a new tab. */
export function ItemLinks({ links, className = '' }: { links?: ItemLink[]; className?: string }) {
  if (!links?.length) return null
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className}`} aria-label="Links">
      {links.map((l) => (
        <li key={l.id} className="min-w-0 max-w-full">
          <a
            href={l.url}
            target="_blank"
            rel="noopener noreferrer"
            title={l.url}
            // The rows and cards around these can be clicked open and dragged; a link only ever opens.
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            onDragStart={(e) => e.preventDefault()}
            className="group/link inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg border border-white/20 bg-white/[0.08] pl-2 pr-2.5 text-xs font-medium text-white transition hover:border-white/50 hover:bg-white/[0.16] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:h-7"
          >
            <Link className="h-3.5 w-3.5 shrink-0 text-white" />
            <span className="min-w-0 truncate">{linkName(l)}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-white/50 transition group-hover/link:text-white" />
          </a>
        </li>
      ))}
    </ul>
  )
}

/** What's in the "paste a link" box and not added yet. */
export type LinkDraft = { url: string; bad?: 'address' | 'twice' }

const newId = () => Math.random().toString(36).slice(2, 10)

/** The list with these addresses added (ones already in it, and any past the most an item can have, are left out). */
export function addUrls(links: ItemLink[], urls: string[]): ItemLink[] {
  const out = [...links]
  for (const url of urls) if (out.length < MAX_LINKS && !out.some((l) => l.url === url)) out.push({ id: newId(), label: '', url })
  return out
}

/**
 * The links to save: with the one still in the box, and names tidied up. `null` when what's in the box isn't a real
 * address. An empty box is simply ignored, so it never gets in the way of saving.
 */
export function withDraft(links: ItemLink[], draft: LinkDraft | null): ItemLink[] | null {
  const tidy = links.map((l) => ({ ...l, label: l.label.trim().slice(0, MAX_LINK_NAME) }))
  if (!draft?.url.trim()) return tidy
  const url = cleanUrl(draft.url)
  return url ? addUrls(tidy, [url]) : null
}

/**
 * An item's links: paste one and it's in, then name it right in its row if you like. The box's text is kept by the
 * window, so saving the item includes a link that's typed but not added yet.
 */
export function LinksField({ links, onChange, draft, setDraft, note, onNote }: {
  links: ItemLink[]
  onChange: (links: ItemLink[]) => void
  draft: LinkDraft | null
  setDraft: (d: LinkDraft | null) => void
  note: string
  onNote: (note: string) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  /** The link just added: its name is ready to type. */
  const [fresh, setFresh] = useState<string | null>(null)
  const full = links.length >= MAX_LINKS
  const found = full ? null : findUrlInNote(note)
  const bad = draft?.bad

  // Saving stopped on it, or it can't be added: back to the box, wherever the window is scrolled.
  useEffect(() => {
    if (bad) box.current?.focus()
  }, [bad])
  useEffect(() => {
    if (fresh) list.current?.querySelector<HTMLInputElement>(`[data-link="${fresh}"]`)?.focus()
  }, [fresh])

  function add(urls: string[]) {
    const next = addUrls(links, urls)
    if (next.length === links.length) return false
    onChange(next)
    setDraft(null)
    setFresh(next[next.length - 1].id)
    return true
  }
  function addTyped() {
    const text = draft?.url.trim()
    if (!text) return
    const url = cleanUrl(text)
    if (!url) setDraft({ url: text, bad: 'address' })
    else if (!add([url])) setDraft({ url: text, bad: 'twice' })
  }

  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className={`grid h-6 w-6 place-items-center rounded-full transition ${links.length ? 'bg-white/20 text-white' : 'bg-white/10 text-zinc-300'}`}>
          <Link className="h-3.5 w-3.5" />
        </span>
        <h3 className="text-sm font-semibold text-zinc-200">Links</h3>
        <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
        {links.length > 0 && <span className="ml-auto text-xs tabular-nums text-zinc-500">{links.length === 1 ? '1 link' : `${links.length} links`}</span>}
      </div>

      {links.length > 0 && (
        <ul ref={list} className="mb-2 space-y-1.5">
          {links.map((l) => (
            <LinkRow
              key={l.id}
              link={l}
              isTaken={(url) => links.some((x) => x.id !== l.id && x.url === url)}
              onChange={(next) => onChange(links.map((x) => (x.id === l.id ? next : x)))}
              onRemove={() => onChange(links.filter((x) => x.id !== l.id))}
            />
          ))}
        </ul>
      )}

      {full ? (
        <p className="text-xs text-zinc-500">That’s the most links an item can have ({MAX_LINKS}). Remove one to add another.</p>
      ) : (
        <div className={`flex items-center rounded-xl border bg-black/30 transition focus-within:ring-2 ${bad ? 'border-red-500/60 focus-within:ring-red-500/20' : 'border-white/10 hover:border-white/20 focus-within:border-white/50 focus-within:ring-white/15'}`}>
          <input
            ref={box}
            value={draft?.url ?? ''}
            inputMode="url"
            enterKeyHint="done"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Add a link"
            aria-invalid={!!bad}
            onChange={(e) => setDraft(e.target.value ? { url: e.target.value } : null)}
            onPaste={(e) => {
              // A whole address (or several) pasted into the empty box: added at once.
              if (draft?.url.trim()) return
              const parts = e.clipboardData.getData('text').trim().split(/\s+/)
              const urls = parts.map((t) => cleanUrl(t))
              if (urls.every((u): u is string => !!u) && add(urls)) e.preventDefault()
            }}
            onKeyDown={(e) => {
              // Enter adds the link, not the whole item.
              if (e.key !== 'Enter' || !draft?.url.trim()) return
              e.preventDefault()
              addTyped()
            }}
            placeholder={links.length ? 'Paste another link' : 'Paste a link: store page, listing, video…'}
            className="h-11 min-w-0 flex-1 bg-transparent pl-3 text-base text-zinc-100 outline-none placeholder:text-zinc-600 sm:text-sm"
          />
          <button
            type="button"
            onClick={addTyped}
            disabled={!draft?.url.trim()}
            className="mx-1 inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-white/20 px-3 text-[13px] font-semibold text-white transition hover:bg-white/30 disabled:bg-transparent disabled:text-zinc-600"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </div>
      )}
      {bad && (
        <p role="alert" className="mt-1.5 text-xs text-red-300">
          {bad === 'twice' ? 'That link is already here.' : 'That doesn’t look like a web address. Try something like example.com/page.'}
        </p>
      )}

      {found && (
        <button
          type="button"
          onClick={() => {
            // The address leaves the note and becomes a link.
            const at = note.indexOf(found.text)
            const before = note.slice(0, at)
            const after = note.slice(at + found.text.length)
            onNote((before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
            add([found.url])
          }}
          className="mt-2 inline-flex h-9 max-w-full items-center gap-1.5 rounded-lg bg-white/10 px-3 text-[13px] font-medium text-white transition hover:bg-white/20"
        >
          <Wand2 className="h-3.5 w-3.5 shrink-0 text-white" />
          <span className="truncate">Move {hostOf(found.url)} here from the note</span>
        </button>
      )}
    </section>
  )
}

const action = 'grid h-9 w-9 shrink-0 place-items-center rounded-lg transition sm:h-8 sm:w-8'

/** One link: its name is typed right here, its address behind the pencil. */
function LinkRow({ link, isTaken, onChange, onRemove }: { link: ItemLink; isTaken: (url: string) => boolean; onChange: (l: ItemLink) => void; onRemove: () => void }) {
  /** The address while it's being changed. */
  const [address, setAddress] = useState<string | null>(null)
  const [before, setBefore] = useState(link.url)
  const [bad, setBad] = useState(false)

  // Takes a good address as it's typed, so saving the item always has it; one that isn't good goes back to the old one.
  function typeAddress(text: string) {
    setAddress(text)
    const url = cleanUrl(text)
    const ok = !!url && !isTaken(url)
    setBad(!ok)
    onChange({ ...link, url: ok ? url : before })
  }
  const done = () => {
    setAddress(null)
    setBad(false)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    // Finishes the link, not the whole item (or window).
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.blur()
  }

  return (
    <li className="flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] py-1.5 pl-3 pr-1 transition focus-within:border-white/40">
      <Link className="mr-1.5 h-4 w-4 shrink-0 text-white" />
      <div className="min-w-0 flex-1">
        <input
          data-link={link.id}
          value={link.label}
          maxLength={MAX_LINK_NAME}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => onChange({ ...link, label: e.target.value })}
          onKeyDown={onKey}
          aria-label={`Name for ${hostOf(link.url)}`}
          placeholder="Name it (optional)"
          className="block h-6 w-full min-w-0 bg-transparent text-base font-medium text-zinc-100 outline-none placeholder:font-normal placeholder:text-zinc-500 sm:text-sm"
        />
        {address === null ? (
          <span title={link.url} className="block truncate text-xs text-zinc-500">
            {hostOf(link.url)}
          </span>
        ) : (
          <>
            <input
              autoFocus
              value={address}
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Address"
              aria-invalid={bad}
              onChange={(e) => typeAddress(e.target.value)}
              onKeyDown={onKey}
              onBlur={done}
              className={`mt-0.5 block h-8 w-full min-w-0 rounded-md border bg-black/30 px-2 text-base text-zinc-200 outline-none sm:h-7 sm:text-xs ${bad ? 'border-red-500/60' : 'border-white/10 focus:border-white/50'}`}
            />
            {bad && <span className="mt-1 block text-xs text-red-300">Not a new web address: the old one is kept.</span>}
          </>
        )}
      </div>
      <a href={link.url} target="_blank" rel="noopener noreferrer" title={`Open ${link.url}`} aria-label={`Open ${linkName(link)}`} className={`${action} text-zinc-400 hover:bg-white/10 hover:text-white`}>
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
      {address === null && (
        <button type="button" onClick={() => {
            setBefore(link.url)
            setAddress(link.url)
          }}
          title="Change the address" aria-label={`Change the address of ${linkName(link)}`} className={`${action} text-zinc-400 hover:bg-white/10 hover:text-white`}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" onClick={onRemove} title="Remove" aria-label={`Remove ${linkName(link)}`} className={`${action} text-zinc-500 hover:bg-red-500/10 hover:text-red-300`}>
        <X className="h-4 w-4" />
      </button>
    </li>
  )
}
