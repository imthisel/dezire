import { useState, type DragEvent, type MouseEvent } from 'react'
import { AlertTriangle, ArrowDown, ArrowRight, ArrowRightLeft, ArrowUp, BadgeDollarSign, Car, Check, CopyPlus, Eye, EyeClosed, GripVertical, Home, Pencil, Plus, Receipt, Star, StickyNote, Trash2 } from 'lucide-react'
import type { Item } from '../lib/types'
import { TREND, kindIcon } from '../lib/meta'
import { VEHICLE_TYPES, VehicleIcon, vehicleTypeOf } from '../lib/vehicleTypes'
import { useFmt, useItemIndex, useKindOf, useStore, useAlt } from '../store'
import { labelOfKey } from '../lib/time'
import { goToMonth } from '../nav'
import { drag, dragIds, groupDragImage } from '../dnd'
import { selection, usePicking, useSelected } from '../selection'
import { ItemLinks, LinkMark } from './ItemLinks'
import { PaintDot } from './PaintPicker'
import { NotYet } from './Kept'
import { RunningCostsSummary } from './RunningCosts'
import { NOT_BOUGHT_TEXT, STRIKE, SendTick } from './NeedsBridge'
import { flipSpent, useSpentExpense } from './Spent'
import { showExpenses } from '../showExpenses'
import { fromKey } from '../lib/expenses'
import { MONTHS_SHORT } from '../lib/time'
import { toast } from '../toast'
import { useBlurred } from './Blur'

interface Props {
  item: Item
  monthKey: string
  over?: boolean
  /** Neighbours in the month's list, for Move up / Move down */
  prevId?: string
  nextId?: string
}

export function ItemRow({ item, monthKey, over = false, prevId, nextId }: Props) {
  const f = useFmt()
  const u = useAlt()
  const [unfolded, setOpen] = useState(false)
  // Picking items on a touch screen: a tap picks, so nothing in the row can be pressed by accident.
  const picking = usePicking()
  const open = unfolded && !picking
  /** Where a dragged item would land relative to this one */
  const [dropAt, setDropAt] = useState<null | 'above' | 'below'>(null)
  const clipboard = useStore((s) => s.clipboard)
  const t = TREND[item.trend]
  const kind = useKindOf()(item.category)
  // Vehicles show their type's icon (car, motorcycle, other)
  const KindIcon = item.category === 'vehicle' ? VEHICLE_TYPES[vehicleTypeOf(item)].icon : kindIcon(kind)
  const isCut = clipboard?.mode === 'cut' && clipboard.item.id === item.id
  const selected = useSelected(item.id)
  // Blurred: its name and price can't be read (remembered with the account, on every device)
  const blurId = `item:${item.id}`
  const blurred = useBlurred(blurId)
  const blurCls = blurred ? 'select-none blur-[6px] saturate-50' : ''

  const act = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  const s = useStore.getState
  const fav = !!item.favorite
  const note = item.notes?.trim() ?? ''
  const hasLinks = !!item.links?.length
  const index = useItemIndex()
  const isProperty = item.category === 'property'
  const isVehicle = item.category === 'vehicle'
  // Property: vehicles kept here. Vehicle: the property it's kept at (if it still exists).
  const vehicles = isProperty ? (index.vehiclesAt.get(item.id) ?? []) : []
  const keptAt = isVehicle && item.propertyId ? index.byId.get(item.propertyId) : undefined
  const home = keptAt?.item.category === 'property' ? keptAt : undefined
  // Vehicle bought by selling an old one: that one. Old vehicle sold for a newer one: the newer one.
  const sale = isVehicle && item.sells ? item.sells : undefined
  const soldCar = sale ? index.byId.get(sale.id) : undefined
  const soldFor = isVehicle ? index.soldFor.get(item.id) : undefined
  const edit = () => s().openModal({ type: 'item', key: monthKey, editId: item.id })
  // Marked as already spent on: it's in Expenses, and stays here with a mark.
  const spentAs = useSpentExpense(item.expenseId)
  const spent = !!spentAs
  const spentOn = spentAs ? (() => { const d = fromKey(spentAs.date); return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}` })() : ''
  const toggleSpent = () => flipSpent([item.id], !spent, `“${item.name}”`)

  function remove() {
    const undo = s().removeItems([item.id])
    toast.undo(spent ? `Deleted “${item.name}” from this month and from Expenses.` : `Deleted “${item.name}”.`, undo)
  }

  function toggleFav() {
    const now = s().toggleFavorite(monthKey, item.id)
    toast.info(now ? `★ Added “${item.name}” to Favorites.` : `Removed “${item.name}” from Favorites.`)
  }

  const actions = [
    // Phones: in here rather than on every row, so names and prices get the room. Favorites keep their gold star and edge.
    { icon: Star, label: fav ? 'Remove from Favorites' : 'Add to Favorites', run: toggleFav, phone: true, gold: fav },
    ...(prevId
      ? [{ icon: ArrowUp, label: 'Move up', run: () => s().transferItem(monthKey, item.id, monthKey, 'move', { id: prevId, after: false }) }]
      : []),
    ...(nextId
      ? [{ icon: ArrowDown, label: 'Move down', run: () => s().transferItem(monthKey, item.id, monthKey, 'move', { id: nextId, after: true }) }]
      : []),
    {
      icon: blurred ? Eye : EyeClosed, label: blurred ? 'Unblur' : 'Blur', on: blurred,
      run: () => s().toggleBlur(blurId),
    },
    { icon: ArrowRightLeft, label: 'Move / copy to…', run: () => s().openModal({ type: 'move', key: monthKey, id: item.id }) },
    {
      icon: CopyPlus, label: 'Duplicate in this month',
      run: () => toast.result(s().transferItem(monthKey, item.id, monthKey, 'copy'), 'Duplicated.'),
    },
    { icon: Pencil, label: 'Edit', run: edit },
    {
      icon: Trash2, label: 'Delete', danger: true,
      run: remove,
    },
  ]

  const half = (e: DragEvent<HTMLLIElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY < r.top + r.height / 2 ? 'above' : 'below'
  }

  function onDragOver(e: DragEvent<HTMLLIElement>) {
    const d = drag.current
    if (!d) return
    setDropAt(dragIds(d).includes(item.id) ? null : half(e))
  }

  function onDrop(e: DragEvent<HTMLLIElement>) {
    setDropAt(null)
    const d = drag.current
    // Dropped on (one of) the items being dragged: the month card handles it
    if (!d || dragIds(d).includes(item.id)) return
    // Handled here; clearing `drag` makes the month card's own drop handler skip it
    drag.current = null
    e.preventDefault()
    const mode = e.ctrlKey || e.altKey || e.metaKey ? 'copy' : 'move'
    const at = { id: item.id, after: half(e) === 'below' }
    if (d.group) {
      const r = s().transferItems(d.group, monthKey, mode, at)
      toast.result(r, `${mode === 'copy' ? 'Copied' : 'Moved'} ${d.group.length} items.`)
      return
    }
    const r = s().transferItem(d.fromKey, d.id, monthKey, mode, at)
    if (d.fromKey !== monthKey || mode === 'copy') toast.result(r, mode === 'copy' ? 'Copied.' : 'Moved.')
  }

  function onClick(e: MouseEvent) {
    if (picking) return selection.toggle(item.id)
    if (e.shiftKey) return selection.range(item.id, e.ctrlKey || e.metaKey)
    if (e.ctrlKey || e.metaKey) return selection.toggle(item.id)
    selection.clear()
    selection.setAnchor(item.id)
    setOpen((o) => !o)
  }

  return (
    <li
      draggable
      data-sel-id={item.id}
      onDragStart={(e) => {
        // A picked item takes every picked one along; any other drags on its own (and lets go of the rest).
        // While picking on a touch screen, nothing is let go of: this one joins the ones already picked.
        const group = selected || picking ? [...new Set([...selection.get(), item.id])].filter((id) => index.byId.has(id)) : []
        if (!selected && !picking) selection.clear()
        drag.current = { fromKey: monthKey, id: item.id, ...(group.length > 1 && { group }) }
        e.dataTransfer.effectAllowed = 'copyMove'
        e.dataTransfer.setData('text/plain', item.name)
        if (group.length > 1) groupDragImage(e.nativeEvent, group.length)
      }}
      onDragEnd={() => (drag.current = null)}
      onDragOver={onDragOver}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropAt(null)}
      onDrop={onDrop}
      // Shift-clicking shouldn't highlight the text between the two items
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={onClick}
      title={over ? 'Not enough money left (or over the budget) this month — move it to another month' : undefined}
      className={`group relative flex cursor-grab flex-wrap items-center gap-2 rounded-xl sm:gap-2.5 border py-2 pl-2.5 pr-2 transition sm:pl-1.5 ${open ? '' : 'sm:flex-nowrap'} active:cursor-grabbing ${
        selected ? `border-indigo-400/70 ring-2 ring-indigo-400/60 ${t.bg}` : over ? 'border-red-500/60 bg-red-500/15 ring-1 ring-red-500/40' : `${t.border} ${t.bg}`
      } ${
        // Favorites get a gold glow and edge on top of the trend colour, so the trend still shows.
        fav ? `bg-gradient-to-r from-amber-300/[0.16] via-amber-300/[0.04] to-transparent ${over || selected ? '' : 'ring-1 ring-amber-300/45'}` : ''
      } ${
        isCut ? 'border-dashed opacity-45' : 'hover:brightness-125'
      }`}
    >
      {dropAt && (
        <span
          className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-indigo-400 ${dropAt === 'above' ? '-top-1' : '-bottom-1'}`}
        />
      )}
      {selected && <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[11px] bg-indigo-400/[0.12]" />}
      {fav && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1 rounded-l-[11px] bg-gradient-to-b from-amber-200 to-amber-400" />}
      {picking ? (
        <span
          role="checkbox"
          aria-checked={selected}
          aria-label={item.name}
          className={`relative grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-2 transition-colors duration-150 sm:ml-1 ${
            selected ? 'border-indigo-400 bg-indigo-500 text-white' : 'border-zinc-500/80 bg-black/20 text-transparent'
          }`}
        >
          <Check className={`h-3.5 w-3.5 transition-transform duration-150 ${selected ? 'scale-100' : 'scale-50'}`} strokeWidth={3.25} />
        </span>
      ) : (
        <>
          <GripVertical className="hidden h-4 w-4 shrink-0 text-zinc-600 transition group-hover:text-zinc-400 sm:block" />
          {/* The same tick as a Needs item: on = already spent on, and in Expenses */}
          <span onDragStart={(e) => e.preventDefault()} className="-ml-1 sm:-ml-1.5">
            <SendTick
              size="sm"
              on={spent}
              label={spent ? `“${item.name}” is spent (in Expenses). Untick to take it out.` : `Mark “${item.name}” as spent and add it to Expenses`}
              onChange={toggleSpent}
            />
          </span>
        </>
      )}
      <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.iconBg} ${t.text}`}>
        <KindIcon className="h-4 w-4" />
        {fav && (
          <span className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-[#14120a] ring-1 ring-amber-300/60">
            <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
          </span>
        )}
      </span>
      <div aria-hidden={blurred || undefined} className={`min-w-0 flex-1 transition-[filter] duration-300 ${blurCls}`}>
        <p className={`flex min-w-0 items-center gap-1 text-sm font-medium sm:truncate ${over ? 'text-red-200' : 'text-zinc-100'}`}>
          {over && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />}
          {/* Ticked: a line through the name in its trend's colour (green appreciating, blue stable, red depreciating).
              Phones: up to two lines, so a long name reads in full instead of being cut off after a few letters. */}
          <span className={`min-w-0 leading-snug max-sm:line-clamp-2 max-sm:break-words sm:truncate ${spent ? `${STRIKE} ${t.strike}` : NOT_BOUGHT_TEXT}`}>{item.name}</span>
          {isVehicle && <PaintDot color={item.color} className="ml-0.5 h-3 w-3" />}
          {!open && vehicles.length > 0 && (
            <span title={`${vehicles.length} vehicle${vehicles.length > 1 ? 's' : ''} kept here`} className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium tabular-nums text-teal-200/70">
              <Car className="h-3 w-3" />
              {vehicles.length}
            </span>
          )}
          {!open && home && (
            <Home aria-label={`Kept at ${home.item.name}`} className="h-3 w-3 shrink-0 text-teal-200/60">
              <title>Kept at {home.item.name}</title>
            </Home>
          )}
          {note && !open && (
            <StickyNote aria-label="Has a note" className="h-3 w-3 shrink-0 text-amber-200/60">
              <title>Has a note · click to read</title>
            </StickyNote>
          )}
          {hasLinks && !open && (
            <LinkMark count={item.links!.length} hint=" · click to see" />
          )}
        </p>
        <p className={`flex items-center gap-1 truncate text-[11px] max-sm:mt-0.5 ${t.text}`}>
          {spentAs && (
            <button
              type="button"
              // While picking, a tap anywhere on the row picks it.
              onClick={picking ? undefined : act(() => showExpenses([spentAs.id]))}
              title={`Spent ${spentOn} · show in Expenses`}
              aria-label={`Spent ${spentOn}. Show “${item.name}” in Expenses`}
              className="mr-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-400/15 px-1.5 py-px text-[10px] font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/30 transition hover:bg-emerald-400/30 hover:text-white"
            >
              <Check className="h-2.5 w-2.5" strokeWidth={3.5} /> Spent · {spentOn}
              <ArrowRight className="h-2.5 w-2.5" strokeWidth={3} />
            </button>
          )}
          {soldCar && sale && (
            <span
              title={`Bought by selling “${soldCar.item.name}” for ${f(sale.price)} · costs ${f(item.price - sale.price)} after the sale`}
              className="mr-0.5 inline-flex min-w-0 shrink items-center gap-0.5 rounded-full bg-cyan-400/15 px-1.5 py-px text-[10px] font-semibold text-cyan-100 ring-1 ring-inset ring-cyan-400/30"
            >
              <ArrowRightLeft className="h-2.5 w-2.5 shrink-0" strokeWidth={3} />
              <span className="truncate">Sold {soldCar.item.name}</span>
              <span className="shrink-0 tabular-nums text-cyan-200/80">· +{f(sale.price, true)}</span>
            </span>
          )}
          {soldFor && (
            <span
              title={`Sold for ${f(soldFor.item.sells!.price)} in ${labelOfKey(soldFor.key)} to help buy “${soldFor.item.name}”`}
              className="mr-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-rose-400/15 px-1.5 py-px text-[10px] font-semibold text-rose-100 ring-1 ring-inset ring-rose-400/30"
            >
              <BadgeDollarSign className="h-2.5 w-2.5" strokeWidth={3} /> Sold · {labelOfKey(soldFor.key)}
            </span>
          )}
          <t.icon className="h-3 w-3 shrink-0" />
          {/* Phones: beside a Spent or Sold mark there's only room for the icon and the rate */}
          <span className={spentAs || soldCar || soldFor ? 'max-sm:hidden' : ''}>{t.label}</span>
          {item.trend !== 'stable' && item.rate > 0 && <span className={`opacity-80 ${spentAs || soldCar || soldFor ? 'max-[379px]:hidden' : 'max-[339px]:hidden'}`}><span className={spentAs || soldCar || soldFor ? 'max-sm:hidden' : ''}>· </span>{item.rate}%/yr</span>}
          <span className="hidden truncate text-zinc-500 sm:inline">· {kind.label}</span>
        </p>
      </div>

      <button
        onClick={act(toggleFav)}
        onDragStart={(e) => e.preventDefault()}
        title={fav ? 'Remove from Favorites' : 'Add to Favorites'}
        aria-label={fav ? 'Remove from Favorites' : 'Add to Favorites'}
        aria-pressed={fav}
        className={`-mx-1 h-8 w-8 shrink-0 place-items-center rounded-lg transition active:scale-90 ${picking ? 'hidden' : 'hidden sm:grid'} ${
          fav ? 'text-amber-300 hover:bg-amber-300/10' : 'text-zinc-600 hover:bg-white/10 hover:text-amber-300'
        }`}
      >
        <Star className={`h-4 w-4 ${fav ? 'fill-amber-300' : ''}`} strokeWidth={fav ? 2 : 1.75} />
      </button>
      <div aria-hidden={blurred || undefined} className={`shrink-0 text-right transition-[filter] duration-300 ${blurCls} ${open ? 'max-sm:block sm:hidden' : picking ? '' : 'sm:group-hover:hidden'}`}>
        <p className={`text-sm font-semibold tabular-nums ${over ? 'text-red-300' : 'text-zinc-100'}`}>{f(item.price)}</p>
        <p className="alt text-[10px] tabular-nums text-zinc-500">≈ {u(item.price)}</p>
      </div>
      <div
        className={`shrink-0 items-center gap-0.5 max-sm:order-last max-sm:w-full max-sm:justify-between max-sm:border-t max-sm:border-white/[0.06] max-sm:pt-1.5 ${
          open ? 'animate-fade flex' : picking ? 'hidden' : 'hidden sm:group-hover:flex'
        }`}
      >
        {actions.map((a) => (
          <button
            key={a.label}
            title={a.label}
            aria-label={a.label}
            onClick={act(a.run)}
            aria-pressed={'on' in a ? a.on : undefined}
            className={`h-10 min-w-0 flex-1 place-items-center rounded-lg transition hover:bg-white/10 sm:h-7 sm:w-7 sm:flex-none sm:rounded-md ${'phone' in a ? 'grid sm:hidden' : 'grid'} ${
              'on' in a && a.on ? 'bg-violet-500/15 text-violet-200' : 'gold' in a && a.gold ? 'text-amber-300' : 'text-zinc-400'
            } ${a.danger ? 'hover:text-red-300' : 'hover:text-white'}`}
          >
            <a.icon className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${'gold' in a && a.gold ? 'fill-amber-300' : ''}`} />
          </button>
        ))}
      </div>

      {/* Spent: straight to its expense */}
      {open && spentAs && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => showExpenses([spentAs.id])}
            className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-emerald-300/20 bg-emerald-500/10 px-2.5 py-2 text-left text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <Receipt className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">Show in expenses</span>
            <span className={`font-medium tabular-nums text-emerald-200/70 ${blurCls}`}>{f(spentAs.amount)}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}
      {/* Links first: the quickest thing to want from an opened item */}
      {open && hasLinks && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          <ItemLinks links={item.links} />
        </div>
      )}
      {/* Property: the vehicles kept here. Vehicle: where it's kept. Only shown once clicked open. */}
      {open && isProperty && (
        <div className="animate-fade basis-full rounded-lg border border-teal-300/15 bg-black/30 p-2" onClick={(e) => e.stopPropagation()}>
          <p className="mb-1 flex items-center gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-teal-100/70">
            <Car className="h-3.5 w-3.5" /> Vehicles kept here
            {vehicles.length > 0 && <span className="tabular-nums text-teal-100/40">· {vehicles.length}</span>}
          </p>
          {vehicles.length === 0 ? (
            <p className="px-0.5 pb-0.5 text-xs text-zinc-500">None yet. Open a vehicle and pick this property under “Where is it kept?”.</p>
          ) : (
            <ul className="space-y-0.5">
              {vehicles.map((v) => {
                return (
                  <li key={v.item.id}>
                    <button
                      onClick={() => (v.key === monthKey ? s().openModal({ type: 'item', key: v.key, editId: v.item.id }) : goToMonth(v.key))}
                      title={v.key === monthKey ? 'Edit this vehicle' : `Open ${labelOfKey(v.key)}`}
                      className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition hover:bg-white/[0.06]"
                    >
                      <VehicleIcon item={v.item} size="xs" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200">{v.item.name}</span>
                      <NotYet vehicleKey={v.key} propertyKey={monthKey} />
                      <span className="shrink-0 text-[11px] text-zinc-500">{labelOfKey(v.key)}</span>
                      <span className="w-16 shrink-0 text-right text-xs font-semibold tabular-nums text-zinc-300">{f(v.item.price, true)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
      {/* Vehicle bought by selling an old one, or an old one sold: where the other one is. */}
      {open && (soldCar || soldFor) && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          {soldCar && sale ? (
            <button
              onClick={() => goToMonth(soldCar.key)}
              title={`Open ${labelOfKey(soldCar.key)}`}
              className="flex w-full items-center gap-2 rounded-lg border border-cyan-300/15 bg-black/30 px-2.5 py-2 text-left transition hover:bg-black/40"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-cyan-200/80" />
              <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">
                Sold <span className="font-medium text-white">{soldCar.item.name}</span> for{' '}
                <span className="font-semibold tabular-nums text-emerald-300">{f(sale.price)}</span>
                <span className="text-zinc-500"> · costs {f(item.price - sale.price)} after the sale</span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">{labelOfKey(soldCar.key)}</span>
            </button>
          ) : soldFor ? (
            <button
              onClick={() => goToMonth(soldFor.key)}
              title={`Open ${labelOfKey(soldFor.key)}`}
              className="flex w-full items-center gap-2 rounded-lg border border-rose-300/15 bg-black/30 px-2.5 py-2 text-left transition hover:bg-black/40"
            >
              <BadgeDollarSign className="h-3.5 w-3.5 shrink-0 text-rose-200/80" />
              <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">
                Sold for <span className="font-semibold tabular-nums text-emerald-300">{f(soldFor.item.sells!.price)}</span> to help buy{' '}
                <span className="font-medium text-white">{soldFor.item.name}</span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">{labelOfKey(soldFor.key)}</span>
            </button>
          ) : null}
        </div>
      )}
      {open && isVehicle && item.running && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          <RunningCostsSummary running={item.running} compact />
        </div>
      )}
      {open && isVehicle && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          {home ? (
            <button
              onClick={() => goToMonth(home.key)}
              title={`Open ${labelOfKey(home.key)}`}
              className="flex w-full items-center gap-2 rounded-lg border border-teal-300/15 bg-black/30 px-2.5 py-2 text-left transition hover:bg-black/40"
            >
              <Home className="h-3.5 w-3.5 shrink-0 text-teal-200/80" />
              <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">
                Kept at <span className="font-medium text-white">{home.item.name}</span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">{labelOfKey(home.key)}</span>
            </button>
          ) : (
            <button onClick={edit} className="inline-flex h-7 items-center gap-1.5 rounded-md px-1 text-xs text-zinc-500 transition hover:text-teal-200">
              <Home className="h-3 w-3" /> Keep it at a property
            </button>
          )}
        </div>
      )}

      {/* Note: only shown once the item is clicked open */}
      {open && (
        <div className="animate-fade basis-full" onClick={(e) => e.stopPropagation()}>
          {note ? (
            <div className="flex gap-2.5 rounded-lg border border-amber-200/15 bg-black/30 py-2 pl-2.5 pr-1.5">
              <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-200/70" />
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-300">{note}</p>
              </div>
              <button
                onClick={edit}
                title="Edit note"
                aria-label="Edit note"
                className="-my-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-500 transition hover:bg-white/10 hover:text-white"
              >
                <Pencil className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              onClick={edit}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-1 text-xs text-zinc-500 transition hover:text-amber-200"
            >
              <Plus className="h-3 w-3" /> {hasLinks ? 'Add a note' : 'Add a note or link'}
            </button>
          )}
        </div>
      )}
    </li>
  )
}
