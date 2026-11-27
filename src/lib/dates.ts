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
