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
