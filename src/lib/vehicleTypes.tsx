import { Car, Motorbike, Truck, type LucideIcon } from 'lucide-react'
import type { Item, VehicleType } from './types'
import { paintName } from './paint'

/** How each type of vehicle looks: its own icon and colour, so cars, motorcycles and others are told apart at a glance. */
export const VEHICLE_TYPES: Record<
  VehicleType,
  { label: string; one: string; many: string; hint: string; icon: LucideIcon; text: string; iconBg: string; edge: string; chip: string; on: string }
> = {
  car: {
    label: 'Car',
    one: 'car',
    many: 'cars',
    hint: 'Sedan, SUV, pickup',
    icon: Car,
    text: 'text-cyan-200',
    iconBg: 'bg-cyan-400/20',
    edge: 'border-l-cyan-300/70',
    chip: 'border-cyan-300/30 bg-cyan-400/10 text-cyan-100',
    on: 'border-cyan-300/60 bg-cyan-400/15',
  },
  motorcycle: {
    label: 'Motorcycle',
    one: 'motorcycle',
    many: 'motorcycles',
    hint: 'Sport bike, scooter',
    icon: Motorbike,
    text: 'text-orange-200',
    iconBg: 'bg-orange-400/20',
    edge: 'border-l-orange-300/70',
    chip: 'border-orange-300/30 bg-orange-400/10 text-orange-100',
    on: 'border-orange-300/60 bg-orange-400/15',
  },
  other: {
    label: 'Other',
    one: 'other',
    many: 'other',
    hint: 'Truck, boat, ATV…',
    icon: Truck,
    text: 'text-violet-200',
    iconBg: 'bg-violet-400/20',
    edge: 'border-l-violet-300/70',
    chip: 'border-violet-300/30 bg-violet-400/10 text-violet-100',
    on: 'border-violet-300/60 bg-violet-400/15',
  },
}

export const VEHICLE_TYPE_ORDER: VehicleType[] = ['car', 'motorcycle', 'other']

export const isVehicleType = (v: unknown): v is VehicleType => typeof v === 'string' && v in VEHICLE_TYPES

// Checked in this order: "e-bike" and "bicycle" are other, a plain "bike" is a motorcycle.
const OTHER = /\b(boat|yacht|jet ?ski|speed ?boat|truck|lorry|bus|atv|utv|quad|buggy|plane|jet|helicopter|rv|camper|motorhome|trailer|tractor|bicycle|e-?bike|golf cart|forklift)\b/i
const MOTORCYCLE =
  /\b(motor ?(bike|cycle)s?|moto|bike|scooter|ducati|harley|kawasaki|ninja|ktm|triumph|aprilia|mv agusta|vespa|panigale|hayabusa|nmax|aerox|xmax|pcx|adv ?\d+|click ?\d+|cbr\d*|gsx[- ]?\w*|yzf\w*|r1m?|r15|r6|r7|mt-?\d+|z\d{3,4}|zx-?\d+\w*|s1000 ?rr|gs ?adventure|street ?glide|road ?glide|sportster|fat ?boy|royal enfield|benelli|cfmoto|husqvarna|indian (scout|chief)|vulcan|rebel \d+|africa twin|monster \d+|multistrada|scrambler|diavel|streetfighter)\b/i

/** A type that fits the name ("Ducati Panigale V4" → motorcycle), or null when the name doesn't say. */
export function guessVehicleType(name: string): VehicleType | null {
  if (OTHER.test(name)) return 'other'
  if (MOTORCYCLE.test(name)) return 'motorcycle'
  return null
}

/** A vehicle's type: the one picked, else what its name suggests, else a car. */
export const vehicleTypeOf = (item: Pick<Item, 'name' | 'vehicleType'>): VehicleType => item.vehicleType ?? guessVehicleType(item.name) ?? 'car'

/** How many of each type, e.g. [['car', 2], ['motorcycle', 1]] (types with none are left out). */
export function countTypes(items: Pick<Item, 'name' | 'vehicleType'>[]): [VehicleType, number][] {
  const n: Record<VehicleType, number> = { car: 0, motorcycle: 0, other: 0 }
  for (const i of items) n[vehicleTypeOf(i)]++
  return VEHICLE_TYPE_ORDER.filter((t) => n[t] > 0).map((t) => [t, n[t]])
}

/** "2 cars · 1 motorcycle" */
export const typesLine = (items: Pick<Item, 'name' | 'vehicleType'>[]) =>
  countTypes(items)
    .map(([t, n]) => `${n} ${n === 1 ? VEHICLE_TYPES[t].one : VEHICLE_TYPES[t].many}`)
    .join(' · ')

/** A vehicle's icon in its type's colour. The small ones carry a dot of the vehicle's own colour (the big one's card shows it by the name). */
export function VehicleIcon({ item, size = 'sm', dim }: { item: Pick<Item, 'name' | 'vehicleType' | 'color'>; size?: 'xs' | 'sm' | 'md'; dim?: boolean }) {
  const t = VEHICLE_TYPES[vehicleTypeOf(item)]
  const box = size === 'xs' ? 'h-6 w-6' : size === 'md' ? 'h-11 w-11 rounded-xl' : 'h-7 w-7'
  const ic = size === 'md' ? 'h-5 w-5' : 'h-3.5 w-3.5'
  return (
    <span title={item.color ? `${t.label} · ${paintName(item.color)}` : t.label} className={`relative grid shrink-0 place-items-center rounded-md ${box} ${dim ? 'bg-white/5 text-zinc-500' : `${t.iconBg} ${t.text}`}`}>
      <t.icon className={ic} aria-label={t.label} />
      {item.color && size !== 'md' && (
        <span aria-hidden style={{ backgroundColor: item.color }} className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-[3px] ring-1 ring-white/60" />
      )}
    </span>
  )
}
