// Date helpers on plain ISO dates ("2026-11-28"), in local time, no library.

const DAY = 86_400_000

export function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function toIsoDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso)
  d.setDate(d.getDate() + days)
  return toIsoDate(d)
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseDate(toIso).getTime() - parseDate(fromIso).getTime()) / DAY)
}

// Next date on or after `today` for an occasion. Recurring ones (birthdays, anniversaries) repeat yearly.
// 29/2 in a non-leap year falls on 28/2.
export function nextOccurrence(iso: string, today: string, recurring: boolean): string {
  if (!recurring) return iso.slice(0, 10)
  const t = parseDate(today)
  const src = parseDate(iso)
  for (const year of [t.getFullYear(), t.getFullYear() + 1]) {
    const lastDay = new Date(year, src.getMonth() + 1, 0).getDate()
    const candidate = toIsoDate(new Date(year, src.getMonth(), Math.min(src.getDate(), lastDay)))
    if (candidate >= today) return candidate
  }
  return iso
}

// "4/12" or, with weekday, "Thứ 6, 4/12" / "Fri, 4/12"
export function formatShortDate(iso: string, lang: string, withWeekday = false): string {
  const d = parseDate(iso)
  const dm = `${d.getDate()}/${d.getMonth() + 1}`
  if (!withWeekday) return dm
  const weekday = d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN', { weekday: 'short' })
  return `${weekday}, ${dm}`
}

// The date a yearly occasion falls on in `year` (29/2 → 28/2 in non-leap years)
export function occurrenceInYear(iso: string, year: number): string {
  const src = parseDate(iso)
  const lastDay = new Date(year, src.getMonth() + 1, 0).getDate()
  return toIsoDate(new Date(year, src.getMonth(), Math.min(src.getDate(), lastDay)))
}

// Where a dated item lands in a given month (month is 0-based), or undefined if it doesn't.
// Recurring items repeat yearly; one-off items only match their own month.
export function dateInMonth(iso: string, recurring: boolean, year: number, month: number): string | undefined {
  const d = recurring ? occurrenceInYear(iso, year) : iso.slice(0, 10)
  const p = parseDate(d)
  return p.getFullYear() === year && p.getMonth() === month ? d : undefined
}

// The 6×7 (or 5×7) grid of ISO dates for a month view, weeks starting on Monday (Vietnamese calendars).
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7 // Mon = 0
  const start = toIsoDate(new Date(year, month, 1 - offset))
  const days = new Date(year, month + 1, 0).getDate()
  const cells = Math.ceil((offset + days) / 7) * 7
  return Array.from({ length: cells }, (_, i) => addDays(start, i))
}

// A real calendar date in YYYY-MM-DD: "2026-02-30" and "2026-13-01" are not (Date would roll them over)
export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// A voucher's end, "1/1/2027" (vi) or "01/01/2027" (en): it ends at 23:59 Vietnam time that day, so the day is read
// there, not in the viewer's time zone
export const formatEndDate = (iso: string, lang: string) =>
  new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
