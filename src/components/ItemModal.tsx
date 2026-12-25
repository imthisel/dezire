import { useCallback, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowRightLeft, Car, Check, ChevronDown, Home, Receipt, Settings2, StickyNote } from 'lucide-react'
import { fitCheck, useFmt, useItemIndex, useKindOf, useKinds, useStore, useAlt, type Placed } from '../store'
import { TREND, kindColor, kindIcon } from '../lib/meta'
import { indexOfKey, labelOfKey } from '../lib/time'
import { netCost, valueAfter } from '../lib/calc'
import { NotYet } from './Kept'
import { MAX_LINKS, pastedUrl } from '../lib/links'
import type { Category, ItemLink, Trend, VehicleSale, VehicleType } from '../lib/types'
import { VEHICLE_TYPES, VEHICLE_TYPE_ORDER, guessVehicleType } from '../lib/vehicleTypes'
import { LinksField, addUrls, withDraft, type LinkDraft } from './ItemLinks'
import { PaintField } from './PaintPicker'
import { Modal } from './Modal'
import { KindsModal } from './KindsModal'
import { MoneyInput } from './MoneyInput'
import { toast } from '../toast'
import { useSpentExpense } from './Spent'
import { markWantsSpent } from './PayFrom'
import { RunningCostsField, draftOf, runningOf, type RunningDraft } from './RunningCosts'
import { cleanRunning, lastFuelPrice, rememberFuelPrice } from '../lib/running'

export function ItemModal({ monthKey, editId }: { monthKey: string; editId?: string }) {
  const f = useFmt()
  const u = useAlt()
  const altCode = useStore((s) => s.currency.alt.code)
  const months = useStore((s) => s.months)
  const close = useStore((s) => s.closeModal)
  const editing = editId ? months[monthKey]?.items.find((i) => i.id === editId) : undefined

  const kinds = useKinds()
  const kindOf = useKindOf()
  const [picked, setCategory] = useState<Category | null>(editing?.category ?? null)
  // With only one kind there's nothing to pick. A kind deleted while this is open is no longer picked.
  const category = kinds.length === 1 ? kinds[0].id : kinds.some((k) => k.id === picked) ? picked : null
  const [managing, setManaging] = useState(false)
  const stopManaging = useCallback(() => setManaging(false), [])
  const [trend, setTrend] = useState<Trend | null>(editing?.trend ?? null)
  const [name, setName] = useState(editing?.name ?? '')
  const [price, setPrice] = useState<number | null>(editing?.price ?? null)
  const [rate, setRate] = useState<string>(editing ? String(editing.rate) : '')
  const [rateTouched, setRateTouched] = useState(!!editing)
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [links, setLinks] = useState<ItemLink[]>(editing?.links ?? [])
  const [linkDraft, setLinkDraft] = useState<LinkDraft | null>(null)
  const [notesOpen, setNotesOpen] = useState(!!editing?.notes)
  // Vehicles: car, motorcycle or other. Until one is picked, it follows what the name suggests.
  const [pickedType, setPickedType] = useState<VehicleType | null>(editing?.vehicleType ?? null)
  const guessedType = guessVehicleType(name)
  const vehicleType: VehicleType = pickedType ?? guessedType ?? 'car'
  const [color, setColor] = useState(editing?.color)
  // Vehicles: what it costs to run each year (optional)
  const [running, setRunning] = useState<RunningDraft>(() => draftOf(editing?.running, lastFuelPrice()))
  // Already spent on: goes to Expenses too, and stays in this month with a mark (like a Needs item's tick).
  const wasSpent = !!useSpentExpense(editing?.expenseId)
  const [isSpent, setSpent] = useState(wasSpent)
  const index = useItemIndex()
  // Only keep a link to a property that still exists.
  // Property: which vehicles are kept here (ticked in this window, saved with it).
  const vehicles = [...index.byId.values()].filter((p) => p.item.category === 'vehicle' && p.item.id !== editId)
  const [kept, setKept] = useState<Set<string>>(() => new Set((editId ? (index.vehiclesAt.get(editId) ?? []) : []).map((v) => v.item.id)))
  const toggleKept = (id: string) =>
    setKept((k) => {
      const n = new Set(k)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  /** Where a vehicle is kept: folded away until asked for (its name still shows) */
  const [placesOpen, setPlacesOpen] = useState(false)
  const [propertyId, setPropertyId] = useState<string | null>(
    editing?.propertyId && index.byId.get(editing.propertyId)?.item.category === 'property' ? editing.propertyId : null,
  )
  // Properties already bought by this month (same month counts) come first, the ones still to buy after.
  const owned = index.properties.filter((p) => p.key <= monthKey)
  const later = index.properties.filter((p) => p.key > monthKey)

  // Vehicles: an old vehicle sold to help pay for this one. Any vehicle bought by this month (same month counts)
  // that isn't already sold for another one.
  const sellable = vehicles.filter((v) => {
    const by = index.soldFor.get(v.item.id)
    return v.key <= monthKey && (!by || by.item.id === editId) && v.item.sells?.id !== editId
  })
  const [saleOn, setSaleOn] = useState(!!editing?.sells)
  const [saleId, setSaleId] = useState<string | null>(editing?.sells?.id ?? null)
  const [salePrice, setSalePrice] = useState<number | null>(editing?.sells?.price ?? null)
  const saleOf = sellable.find((v) => v.item.id === saleId)
  const sale: VehicleSale | undefined = category === 'vehicle' && saleOn && saleOf ? { id: saleOf.item.id, price: Math.max(0, salePrice ?? 0) } : undefined
  const cost = (price ?? 0) - (sale?.price ?? 0)

  const m = months[monthKey]
  const budget = m?.budget ?? 0
  const spent = (m?.items ?? []).filter((i) => i.id !== editId).reduce((s, i) => s + netCost(i), 0)
  const { left, warning: budgetWarning } = fitCheck(months, monthKey, cost, editId)
  const rateNum = trend === 'stable' ? 0 : Math.min(100, Math.max(0, parseFloat(rate) || 0))

  const ready = !!category && !!trend && name.trim().length > 0 && !!price && price > 0

  function pickTrend(t: Trend) {
    setTrend(t)
    if (!rateTouched) setRate(t === 'stable' ? '0' : String(TREND[t].defaultRate))
  }

  function save() {
    if (!ready) return
    // A link still being typed is saved with the item, not lost. One that isn't a real address has to be fixed first.
    const allLinks = withDraft(links, linkDraft)
    if (!allLinks) {
      setLinkDraft({ url: linkDraft!.url, bad: 'address' })
      return toast.error('That link doesn’t look right. Fix it or remove it to save.')
    }
    const runningCosts = category === 'vehicle' ? cleanRunning(runningOf(running)) : null
    if (runningCosts) rememberFuelPrice(runningCosts.fuelPrice)
    const data = {
      name: name.trim(),
      category: category!,
      trend: trend!,
      price: price!,
      rate: rateNum,
      notes: notes.trim(),
      links: allLinks.length ? allLinks : undefined,
      propertyId: category === 'vehicle' && propertyId ? propertyId : undefined,
      vehicleType: category === 'vehicle' ? vehicleType : undefined,
      color: category === 'vehicle' ? color : undefined,
      running: runningCosts ?? undefined,
      sells: sale,
    }
    const s = useStore.getState()
    const r = editId ? s.updateItem(monthKey, editId, data) : s.addItem(monthKey, data)
    // A property keeps the vehicles ticked below; anything that's no longer a property keeps none.
    const pid = editId ?? (r.ok ? r.id : undefined)
    if (pid && (category === 'property' || editing?.category === 'property')) s.setVehiclesAt(pid, category === 'property' ? [...kept] : [])
    const flip = pid && r.ok && isSpent !== (editId ? wasSpent : false)
    // Marking it spent asks which account paid (when that matters) and says what's left, after this closes.
    if (flip && !isSpent) s.setItemsSpent([pid], false)
    const how = flip && !isSpent ? ', no longer marked spent' : ''
    const sold = sale && saleOf && sale.id !== editing?.sells?.id ? `, selling “${saleOf.item.name}” for ${f(sale.price)}` : ''
    toast.result(r, `${editId ? 'Updated' : 'Added'} “${data.name}” in ${labelOfKey(monthKey)}${sold}${how}.`)
    if (r.ok) close()
    if (flip && isSpent) markWantsSpent([pid], true, `“${data.name}”`)
  }

  const remaining = left - cost

  return (
    <Modal
      title={editId ? 'Edit item' : 'Add an item'}
      subtitle={labelOfKey(monthKey)}
      onClose={close}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-zinc-500">
            Left after this:{' '}
            <span className={`font-semibold tabular-nums ${remaining < 0 ? 'text-red-300' : 'text-zinc-200'}`}>{f(remaining)}</span>
          </p>
          <div className="flex gap-2">
            <button onClick={close} className="h-11 flex-1 rounded-xl border border-white/10 px-4 text-sm font-medium text-zinc-300 transition hover:bg-white/5 sm:h-10 sm:flex-none sm:border-transparent">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!ready}
              className="h-11 flex-[2] rounded-xl sm:h-10 sm:flex-none bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              {editId ? 'Save changes' : 'Add item'}
            </button>
          </div>
        </div>
      }
    >
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {/* Budget info */}
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/[0.06] bg-black/20 p-2.5 text-center sm:p-3">
          <Info k="Budget" v={budget > 0 ? f(budget) : '—'} usd={budget > 0 ? u(budget) : ''} />
          <Info k="Already spent" v={f(spent)} usd={u(spent)} />
          <Info k="Left to spend" v={f(left)} usd={u(left)} cls={left <= 0 ? 'text-red-300' : 'text-emerald-300'} />
        </div>

        <Step
          n={1}
          title="What kind of item is it?"
          done={!!category}
          aside={
            <button
              type="button"
              onClick={() => setManaging(true)}
              className="-my-1 ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-white"
            >
              <Settings2 className="h-3.5 w-3.5" /> Edit kinds
            </button>
          }
        >
          <div className={`grid grid-cols-2 gap-2 ${KIND_COLS[Math.min(kinds.length, 6)]}`}>
            {kinds.map((k) => {
              const Icon = kindIcon(k)
              const on = category === k.id
              return (
                <Choice key={k.id} on={on} onClick={() => setCategory(k.id)} ringCls="ring-indigo-400/70" onCls="border-indigo-400/60 bg-indigo-500/15">
                  <Icon className={`h-5 w-5 sm:h-6 sm:w-6 ${on ? kindColor(k).text : 'text-zinc-400'}`} />
                  <span className="break-words text-sm font-semibold text-white">{k.label}</span>
                  {k.hint.trim() && <span className="text-[11px] leading-tight text-zinc-500">{k.hint}</span>}
                </Choice>
              )
            })}
          </div>
        </Step>

        <Step n={2} title="How does its value change?" done={!!trend}>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(TREND) as Trend[]).map((k) => {
              const t = TREND[k]
              const on = trend === k
              return (
                <Choice key={k} on={on} onClick={() => pickTrend(k)} ringCls={t.ring} onCls={`${t.border} ${t.bg}`}>
                  <span className={`grid h-7 w-7 place-items-center rounded-full sm:h-8 sm:w-8 ${t.iconBg} ${t.text}`}>
                    <t.icon className="h-4 w-4" />
                  </span>
                  <span className={`text-sm font-semibold ${t.text}`}>{t.label}</span>
                  <span className="text-[11px] leading-tight text-zinc-500">{t.hint}</span>
                </Choice>
              )
            })}
          </div>
        </Step>

        <Step n={3} title="Details" done={name.trim().length > 0 && !!price}>
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-400">Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={category && kindOf(category).hint.trim() ? `e.g. ${kindOf(category).hint.split(',')[0].trim()}` : 'e.g. Toyota Fortuner'}
                className="h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/20 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-zinc-400">Price</span>
                <MoneyInput value={price} nullable onChange={setPrice} placeholder="e.g. 250k" size="md" />
                <span className="alt mt-1 text-xs tabular-nums text-zinc-400">{price ? `≈ ${u(price)} ${altCode}` : " "}</span>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-zinc-400">
                  {trend === 'appreciating' ? 'Grows per year (%)' : trend === 'depreciating' ? 'Drops per year (%)' : 'Change per year (%)'}
                </span>
                <input
                  inputMode="decimal"
                  value={trend === 'stable' ? '0' : rate}
                  disabled={!trend || trend === 'stable'}
                  onChange={(e) => {
                    setRate(e.target.value.replace(/[^\d.]/g, ''))
                    setRateTouched(true)
                  }}
                  placeholder="%"
                  className="h-11 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-base tabular-nums text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/20 focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-40"
                />
              </label>
            </div>
            <p className="text-[11px] text-zinc-500">Tip: you can type 250k, 1.5m, or 250,000 (all amounts are in pesos).</p>
          </div>
        </Step>

        {/* Vehicles: car, motorcycle or other (its own icon and colour in Setups and lists) */}
        {category === 'vehicle' && (
          <section className="animate-fade">
            <div className="mb-2.5 flex items-center gap-2.5">
              <span className={`grid h-6 w-6 place-items-center rounded-full ${VEHICLE_TYPES[vehicleType].iconBg} ${VEHICLE_TYPES[vehicleType].text}`}>
                {(() => {
                  const I = VEHICLE_TYPES[vehicleType].icon
                  return <I className="h-3.5 w-3.5" />
                })()}
              </span>
              <h3 className="text-sm font-semibold text-zinc-200">What type of vehicle?</h3>
              {!pickedType && guessedType && <span className="text-[11px] text-zinc-500">Guessed from the name</span>}
            </div>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="What type of vehicle?">
              {VEHICLE_TYPE_ORDER.map((k) => {
                const t = VEHICLE_TYPES[k]
                const on = vehicleType === k
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setPickedType(k)}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition active:scale-[0.98] ${
                      on ? t.on : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className={`grid h-8 w-8 place-items-center rounded-full ${on ? `${t.iconBg} ${t.text}` : 'bg-white/5 text-zinc-400'}`}>
                      <t.icon className="h-4 w-4" />
                    </span>
                    <span className={`text-sm font-semibold ${on ? 'text-white' : 'text-zinc-300'}`}>{t.label}</span>
                    <span className="text-[11px] leading-tight text-zinc-500">{t.hint}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* Vehicles: yearly running costs (advanced, optional) */}
        {category === 'vehicle' && <RunningCostsField value={running} onChange={setRunning} startOpen={!!editing?.running} />}

        {category === 'vehicle' && <PaintField value={color} onChange={setColor} icon={VEHICLE_TYPES[vehicleType].icon} name={name} />}

        <LinksField links={links} onChange={setLinks} draft={linkDraft} setDraft={setLinkDraft} note={notes} onNote={setNotes} />

        {/* Vehicles: which property it's kept at (optional) */}
        {category === 'vehicle' && (
          <section className="animate-fade">
            <button type="button" onClick={() => setPlacesOpen((o) => !o)} aria-expanded={placesOpen} className="group flex w-full items-center gap-2.5 text-left">
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition ${propertyId ? 'bg-teal-400/20 text-teal-200' : 'bg-white/10 text-zinc-300'}`}>
                <Home className="h-3.5 w-3.5" />
              </span>
              <span className="shrink-0 text-sm font-semibold text-zinc-200">Where is it kept?</span>
              {propertyId ? (
                <span className="min-w-0 truncate text-xs text-teal-200/80">{index.byId.get(propertyId)?.item.name}</span>
              ) : (
                <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
              )}
              <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-zinc-500 transition-transform group-hover:text-zinc-300 ${placesOpen ? 'rotate-180' : ''}`} />
            </button>
            {placesOpen && (
              <div className="animate-fade mt-2.5">
                {index.properties.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-xs text-zinc-500">
                    {kinds.some((k) => k.id === 'property') ? (
                      <>Add a <span className="text-zinc-300">{kindOf('property').label}</span> item to any month and you can keep this vehicle there.</>
                    ) : (
                      'Add the starter kind “Land / Property” back (Edit kinds) to keep vehicles at a property.'
                    )}
                  </p>
                ) : (
                  <>
                    {/* Which properties are already yours by this vehicle's month */}
                    <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" /> {owned.length} yours by {labelOfKey(monthKey)}
                      </span>
                      {later.length > 0 && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-rose-300/70" /> {later.length} not bought yet
                        </span>
                      )}
                    </p>
                    <div className="scrollbar-none -mx-1 max-h-64 space-y-1.5 overflow-y-auto px-1 py-0.5" role="radiogroup" aria-label="Where is it kept?">
                      <PlaceOption on={!propertyId} onClick={() => setPropertyId(null)} title="Not at a property" sub="Leave it unassigned" />
                      {[...owned, ...later].map((p) => {
                        const here = (index.vehiclesAt.get(p.item.id) ?? []).filter((v) => v.item.id !== editId).length
                        const isOwned = p.key <= monthKey
                        return (
                          <PlaceOption
                            key={p.item.id}
                            on={propertyId === p.item.id}
                            onClick={() => setPropertyId(p.item.id)}
                            title={p.item.name}
                            sub={
                              isOwned
                                ? `${p.key === monthKey ? 'Bought this month' : `Yours since ${labelOfKey(p.key)}`} · ${f(p.item.price, true)}`
                                : `Not bought yet · planned for ${labelOfKey(p.key)} · ${f(p.item.price, true)}`
                            }
                            count={here}
                            home
                            status={isOwned ? 'owned' : 'later'}
                          />
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {/* Vehicles: sell an old one to help pay for it (optional) */}
        {category === 'vehicle' && (
          <VehicleSaleField
            on={saleOn}
            setOn={setSaleOn}
            vehicles={sellable}
            pickedId={saleOf ? saleOf.item.id : null}
            pick={(v) => {
              setSaleId(v.item.id)
              // Starts at what it was bought for; any price can be typed.
              setSalePrice(v.item.price)
            }}
            salePrice={salePrice}
            setSalePrice={setSalePrice}
            monthKey={monthKey}
            price={price ?? 0}
          />
        )}

        {/* Properties: tick the vehicles kept here (optional) */}
        {category === 'property' && (
          <section className="animate-fade">
            <div className="mb-2.5 flex items-center gap-2.5">
              <span className={`grid h-6 w-6 place-items-center rounded-full transition ${kept.size ? 'bg-teal-400/20 text-teal-200' : 'bg-white/10 text-zinc-300'}`}>
                <Car className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-sm font-semibold text-zinc-200">Vehicles kept here</h3>
              <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
              {kept.size > 0 && <span className="ml-auto text-xs tabular-nums text-teal-200/80">{kept.size} selected</span>}
            </div>
            {vehicles.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-xs text-zinc-500">
                Add a <span className="text-zinc-300">{kindOf('vehicle').label}</span> item to any month and you can keep it here.
              </p>
            ) : (
              <div className="scrollbar-none -mx-1 max-h-56 space-y-1.5 overflow-y-auto px-1 py-0.5">
                {vehicles.map((v) => {
                  const on = kept.has(v.item.id)
                  const other = v.item.propertyId && v.item.propertyId !== editId ? index.byId.get(v.item.propertyId) : undefined
                  const elsewhere = other?.item.category === 'property' ? other.item.name : null
                  const t = TREND[v.item.trend]
                  return (
                    <button
                      key={v.item.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggleKept(v.item.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                        on ? 'border-teal-400/60 bg-teal-500/10 ring-2 ring-teal-400/40' : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                      }`}
                    >
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.iconBg} ${t.text}`}>
                        <Car className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`truncate text-sm font-medium ${on ? 'text-white' : 'text-zinc-200'}`}>{v.item.name}</span>
                          <NotYet vehicleKey={v.key} propertyKey={monthKey} />
                        </span>
                        <span className="block truncate text-[11px] text-zinc-500">
                          {labelOfKey(v.key)} · {f(v.item.price, true)}
                          {elsewhere && (on ? <span className="text-amber-200/80"> · moves here from {elsewhere}</span> : ` · at ${elsewhere}`)}
                        </span>
                      </span>
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 transition ${on ? 'border-teal-400 bg-teal-400' : 'border-zinc-600'}`}>
                        {on && <Check className="h-3 w-3 text-black" strokeWidth={3.5} />}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* Notes (optional, folded away until asked for) */}
        <section>
          <button
            type="button"
            onClick={() => setNotesOpen((o) => !o)}
            aria-expanded={notesOpen}
            className="group flex w-full items-center gap-2.5 text-left"
          >
            <span className={`grid h-6 w-6 place-items-center rounded-full transition ${notes.trim() ? 'bg-amber-300/20 text-amber-200' : 'bg-white/10 text-zinc-300'}`}>
              <StickyNote className="h-3.5 w-3.5" />
            </span>
            <span className="text-sm font-semibold text-zinc-200">Notes</span>
            <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
            {!notesOpen && notes.trim() && <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{notes.trim()}</span>}
            <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-zinc-500 transition-transform group-hover:text-zinc-300 ${notesOpen ? 'rotate-180' : ''}`} />
          </button>
          {notesOpen && (
            <div className="animate-fade">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onPaste={(e) => {
                  // Pasting a web address on its own: it goes to Links instead of being a long address in the note.
                  const url = pastedUrl(e.clipboardData.getData('text'))
                  if (!url || links.length >= MAX_LINKS) return
                  e.preventDefault()
                  setLinks((l) => addUrls(l, [url]))
                  toast.success('Added to Links.')
                }}
                autoFocus={!editing?.notes}
                rows={3}
                maxLength={2000}
                placeholder="Anything to remember: where to buy it, the exact model, why you want it…"
                className="mt-2.5 block min-h-[5.5rem] w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-base leading-relaxed text-zinc-100 outline-none transition [field-sizing:content] placeholder:text-zinc-600 hover:border-white/20 focus:border-amber-300/50 focus:ring-2 focus:ring-amber-300/15 sm:text-sm"
              />
            </div>
          )}
        </section>

        <button
          type="button"
          role="switch"
          aria-checked={isSpent}
          onClick={() => setSpent((v) => !v)}
          className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${isSpent ? 'border-emerald-400/60 bg-emerald-500/15 ring-1 ring-emerald-400/30' : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'}`}
        >
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition ${isSpent ? 'bg-emerald-400/25 text-emerald-200' : 'bg-white/[0.06] text-zinc-400'}`}>
            <Receipt className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-white">Already spent</span>
            <span className="block text-xs leading-relaxed text-zinc-400">
              {isSpent ? 'Goes to Expenses too. It stays in this month, marked spent.' : 'Off: still a plan. It won’t touch Expenses.'}
            </span>
          </span>
          <span className={`relative h-6 w-10 shrink-0 rounded-full transition ${isSpent ? 'bg-emerald-400' : 'bg-white/15'}`}>
            <span className={`absolute top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white shadow transition-all ${isSpent ? 'left-[18px] text-emerald-600' : 'left-0.5 text-transparent'}`}>
              <Check className="h-3 w-3" strokeWidth={3.5} />
            </span>
          </span>
        </button>

        {!!price && budgetWarning && (
          <div role="alert" className="animate-fade flex gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <p>{budgetWarning} You can still add it.</p>
          </div>
        )}
        <button type="submit" hidden />
      </form>
      {/* Outside the form, so pressing Enter in it doesn't submit this item */}
      {managing && <KindsModal onClose={stopManaging} />}
    </Modal>
  )
}

/**
 * Vehicles: sell an older vehicle to help pay for this one. The sale price starts at what the old one was bought for.
 * Its money comes in in this vehicle's month, and the old one stops counting as yours from then.
 */
function VehicleSaleField(props: {
  on: boolean
  setOn: (on: boolean) => void
  vehicles: Placed[]
  pickedId: string | null
  pick: (v: Placed) => void
  salePrice: number | null
  setSalePrice: (n: number | null) => void
  monthKey: string
  price: number
}) {
  const { on, setOn, vehicles, pickedId, pick, salePrice, setSalePrice, monthKey, price } = props
  const f = useFmt()
  const kindOf = useKindOf()
  const picked = vehicles.find((v) => v.item.id === pickedId)
  const held = (v: Placed) => indexOfKey(monthKey) - indexOfKey(v.key)
  const worth = picked ? Math.round(valueAfter(picked.item, held(picked))) : 0
  const gets = picked ? Math.max(0, salePrice ?? 0) : 0
  return (
    <section className="animate-fade">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => setOn(!on)}
        className="group flex w-full items-center gap-2.5 text-left"
      >
        <span className={`grid h-6 w-6 place-items-center rounded-full transition ${on && picked ? 'bg-cyan-400/20 text-cyan-200' : 'bg-white/10 text-zinc-300'}`}>
          <ArrowRightLeft className="h-3.5 w-3.5" />
        </span>
        <span className="text-sm font-semibold text-zinc-200">Sell an old vehicle for it</span>
        <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium uppercase tracking-wider text-zinc-500">optional</span>
        <span className={`relative ml-auto h-6 w-10 shrink-0 rounded-full transition ${on ? 'bg-cyan-400' : 'bg-white/15'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
        </span>
      </button>

      {on && (
        <div className="animate-fade mt-2.5 space-y-3">
          {vehicles.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 px-3 py-3 text-xs text-zinc-500">
              Nothing to sell yet. Add a <span className="text-zinc-300">{kindOf('vehicle').label}</span> item to {labelOfKey(monthKey)} or an earlier month and you can sell it here.
            </p>
          ) : (
            <div className="scrollbar-none -mx-1 max-h-56 space-y-1.5 overflow-y-auto px-1 py-0.5" role="radiogroup" aria-label="Which vehicle to sell">
              {vehicles.map((v) => {
                const sel = v.item.id === pickedId
                const t = TREND[v.item.trend]
                return (
                  <button
                    key={v.item.id}
                    type="button"
                    role="radio"
                    aria-checked={sel}
                    onClick={() => pick(v)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                      sel ? 'border-cyan-400/60 bg-cyan-500/10 ring-2 ring-cyan-400/40' : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.iconBg} ${t.text}`}>
                      <Car className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-medium ${sel ? 'text-white' : 'text-zinc-200'}`}>{v.item.name}</span>
                      <span className="block truncate text-[11px] text-zinc-500">
                        {v.key === monthKey ? 'Bought this month' : `Bought ${labelOfKey(v.key)}`} · {f(v.item.price, true)}
                      </span>
                    </span>
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition ${sel ? 'border-cyan-400 bg-cyan-400' : 'border-zinc-600'}`}>
                      {sel && <Check className="h-3 w-3 text-black" strokeWidth={3.5} />}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {picked && (
            <div className="animate-fade rounded-2xl border border-cyan-400/20 bg-cyan-500/[0.05] p-3">
              <label className="block">
                <span className="mb-1 block text-xs text-zinc-400">Sells for</span>
                <MoneyInput value={salePrice} nullable onChange={setSalePrice} placeholder={String(picked.item.price)} size="md" ariaLabel={`What ${picked.item.name} sells for`} />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <SaleChip on={salePrice === picked.item.price} onClick={() => setSalePrice(picked.item.price)}>
                  What I paid · {f(picked.item.price, true)}
                </SaleChip>
                {picked.item.trend !== 'stable' && worth !== picked.item.price && (
                  <SaleChip on={salePrice === worth} onClick={() => setSalePrice(worth)}>
                    Worth by then · {f(worth, true)}
                  </SaleChip>
                )}
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                <span className="font-semibold text-emerald-300">+{f(gets)}</span> comes in in {labelOfKey(monthKey)}, and “{picked.item.name}” stops counting as yours from then.
                {price > 0 && (
                  <>
                    {' '}This vehicle costs you{' '}
                    <span className={`font-semibold ${price - gets < 0 ? 'text-emerald-300' : 'text-zinc-100'}`}>
                      {price - gets < 0 ? `nothing (+${f(gets - price)} left over)` : f(price - gets)}
                    </span>
                    .
                  </>
                )}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function SaleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium tabular-nums transition ${
        on ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-100' : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  )
}

/** Columns for the kind picker on wider screens, by how many kinds there are (written out so Tailwind keeps them). */
const KIND_COLS = ['', 'sm:grid-cols-1', 'sm:grid-cols-2', 'sm:grid-cols-3', 'sm:grid-cols-4', 'sm:grid-cols-5', 'sm:grid-cols-3']

function Step({ n, title, done, aside, children }: { n: number; title: string; done: boolean; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2.5">
        <span
          className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold transition ${
            done ? 'bg-emerald-400 text-emerald-950' : 'bg-white/10 text-zinc-300'
          }`}
        >
          {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
        </span>
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** `status`: a property already bought by the vehicle's month ('owned', green) or not yet ('later', light red). */
function PlaceOption({ on, onClick, title, sub, count = 0, home, status }: { on: boolean; onClick: () => void; title: string; sub: string; count?: number; home?: boolean; status?: 'owned' | 'later' }) {
  const box = on
    ? 'border-teal-400/60 bg-teal-500/10 ring-2 ring-teal-400/40'
    : status === 'owned'
      ? 'border-emerald-400/30 bg-emerald-500/[0.07] hover:border-emerald-400/50 hover:bg-emerald-500/[0.11]'
      : status === 'later'
        ? 'border-rose-400/20 bg-rose-500/[0.05] hover:border-rose-400/35 hover:bg-rose-500/[0.08]'
        : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
  const icon = !home
    ? 'bg-white/5 text-zinc-500'
    : status === 'owned'
      ? 'bg-emerald-400/15 text-emerald-300'
      : status === 'later'
        ? 'bg-rose-400/10 text-rose-300/70'
        : on
          ? 'bg-teal-400/20 text-teal-200'
          : 'bg-white/5 text-zinc-400'
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${box}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${icon}`}>
        {home ? <Home className="h-4 w-4" /> : <span className="text-base leading-none">—</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm font-medium ${on ? 'text-white' : status === 'later' ? 'text-zinc-300' : 'text-zinc-100'}`}>{title}</span>
        <span className={`block truncate text-[11px] ${status === 'owned' ? 'text-emerald-300/80' : status === 'later' ? 'text-rose-200/70' : 'text-zinc-500'}`}>{sub}</span>
      </span>
      {count > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] tabular-nums text-zinc-400" title={`${count} other vehicle${count > 1 ? 's' : ''} kept here`}>
          <Car className="h-3 w-3" /> {count}
        </span>
      )}
      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition ${on ? 'border-teal-400 bg-teal-400' : 'border-zinc-600'}`}>
        {on && <Check className="h-3 w-3 text-black" strokeWidth={3.5} />}
      </span>
    </button>
  )
}

function Choice(props: { on: boolean; onClick: () => void; onCls: string; ringCls: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-pressed={props.on}
      className={`flex flex-col items-center gap-1 rounded-2xl border px-2 py-2.5 text-center transition sm:gap-1.5 sm:py-3.5 ${
        props.on ? `${props.onCls} ring-2 ${props.ringCls}` : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
      }`}
    >
      {props.children}
    </button>
  )
}

function Info({ k, v, usd, cls = 'text-zinc-100' }: { k: string; v: string; usd: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">{k}</p>
      <p className={`truncate text-sm font-semibold tabular-nums ${cls}`}>{v}</p>
      {usd && <p className="alt truncate text-[11px] tabular-nums text-zinc-500">≈ {usd}</p>}
    </div>
  )
}
