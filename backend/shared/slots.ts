import { addDays, daysBetween, isRealDate } from '../../src/lib/dates'
import type { DeliverySlot } from '../../src/shared/contracts'

// Mock courier (PLAN.md §6 get_delivery_slots). Pure and deterministic: a slot id encodes its date and window,
// so request_approval / payment can re-derive the fee server-side from the id alone (findSlot).

// Windows the courier offers every day; the evening one costs extra
export const WINDOWS: { from: string; to: string; fee: number }[] = [
  { from: '09:00', to: '11:00', fee: 0 },
  { from: '14:00', to: '16:00', fee: 0 },
  { from: '18:00', to: '20:00', fee: 15_000 },
]

// Areas the courier serves; anywhere else gets e-gifts only (Tùng in Đà Nẵng)
export const COURIER_AREAS = ['HCM', 'HN']

export const slotId = (date: string, from: string) => `slot-${date}-${from.replace(':', '')}`

// Days offered for a target date (e.g. the birthday): the day before and the day itself, never earlier than
// tomorrow (no same-day delivery), at most 7 days out. Without a target: tomorrow and the day after.
export function deliveryDays(today: string, target?: string, leadDays = 1): string[] {
  const earliest = addDays(today, Math.max(1, leadDays))
  if (!target || target < earliest || daysBetween(today, target) > 30) return [earliest, addDays(earliest, 1)]
  const days = [addDays(target, -1), target].filter((d) => d >= earliest)
  return days.length === 2 ? days : [target, addDays(target, 1)]
}

type Window = { from: string; to: string; fee: number }

export function slotsFor(today: string, target?: string, windows: Window[] = WINDOWS, leadDays = 1): DeliverySlot[] {
  return deliveryDays(today, target, leadDays).flatMap((date) =>
    windows.map((w) => ({ slotId: slotId(date, w.from), date, from: w.from, to: w.to, fee: w.fee })),
  )
}

// The slot behind an id, if it's one we'd offer today: a valid window, at least `leadDays` ahead (the shop's notice,
// never same-day), within 31 days
export function findSlot(id: string, today: string, windows: Window[] = WINDOWS, leadDays = 1): DeliverySlot | undefined {
  const m = /^slot-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(id)
  if (!m) return undefined
  const [, date, hh, mm] = m
  const w = windows.find((x) => x.from === `${hh}:${mm}`)
  const gap = daysBetween(today, date) // NaN for a date like 2026-02-30: refused below
  if (!w || !(gap >= Math.max(1, leadDays) && gap <= 31) || !isRealDate(date)) return undefined
  return { slotId: id, date, from: w.from, to: w.to, fee: w.fee }
}

// "Giao Thứ 2, 30/11, 09:00–11:00" (what the SlotPicker sends) → that slot's id
export function slotFromText(text: string, today: string, windows: Window[] = WINDOWS, leadDays = 1): DeliverySlot | undefined {
  const m = /(\d{1,2})\/(\d{1,2}).*?(\d{1,2}):(\d{2})\s*[–-]/.exec(text)
  if (!m) return undefined
  const [, d, mo, hh, mm] = m
  const year = Number(today.slice(0, 4)) + (Number(mo) < Number(today.slice(5, 7)) ? 1 : 0)
  const date = `${year}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
  return findSlot(slotId(date, `${hh.padStart(2, '0')}:${mm}`), today, windows, leadDays)
}

// ---------- where a parcel goes (REFINEMENT.md) ----------

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()

// The courier area an address is in, when it names the city: "88 Nguyễn Trãi, Quận 1, TP.HCM" → HCM
export function areaFromAddress(address: string): string | undefined {
  const a = fold(address)
  if (/\b(ha noi|hanoi|hn)\b/.test(a)) return 'HN'
  if (/\b(ho chi minh|tp\.? ?hcm|hcm|sai gon|saigon|thu duc)\b/.test(a)) return 'HCM'
  if (/\b(da nang|danang)\b/.test(a)) return 'DN'
  return undefined
}

// "Giao cho tôi", "· deliver to me" (the slot picker's "to me" choice): the sender takes the gift and hands it over
export const DELIVER_TO_ME = /\b(giao|gui) (cho|ve|toi) (toi|minh|em)\b|\b(deliver|send) (it )?to me\b/
export const wantsDeliveryToMe = (message: string) => DELIVER_TO_ME.test(fold(message))
