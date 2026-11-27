const vnd = new Intl.NumberFormat('vi-VN')

// 420000 → "420.000₫"; negatives keep the sign: -40000 → "−40.000₫"
export function formatVnd(amount: number): string {
  const sign = amount < 0 ? '−' : ''
  return `${sign}${vnd.format(Math.abs(amount))}₫`
}

// 420000 → "420k", 1200000 → "1,2tr" (compact labels on small cards)
export function formatVndShort(amount: number): string {
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}tr`
  if (amount >= 1_000) return `${Math.round(amount / 1_000)}k`
  return `${amount}₫`
}

// 2450 → "2,5" (vi) / "2.5" (en): step timings in ProgressSteps and the trace panel
export function formatSeconds(ms: number, lang: string): string {
  return (ms / 1000).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

// "3 phút trước" / "in 18 hours": feed items, reminders and deadlines
export function formatRelative(iso: string, lang: string, nowMs = Date.now()): string {
  const diff = new Date(iso).getTime() - nowMs
  const abs = Math.abs(diff)
  const rtf = new Intl.RelativeTimeFormat(lang === 'en' ? 'en' : 'vi', { numeric: 'auto' })
  if (abs < 60_000) return rtf.format(0, 'second')
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), 'minute')
  if (abs < 86_400_000) return rtf.format(Math.round(diff / 3_600_000), 'hour')
  return rtf.format(Math.round(diff / 86_400_000), 'day')
}

// "Sinh nhật Mẹ" → "sinh nhật Mẹ", so a title reads naturally inside a sentence
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
