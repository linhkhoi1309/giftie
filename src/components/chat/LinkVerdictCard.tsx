import { useTranslation } from 'react-i18next'
import type { UiBlock } from '../../shared/contracts'

type Verdict = Extract<UiBlock, { kind: 'link_verdict' }>['verdict']

const look: Record<Verdict, { icon: string; box: string; title: string }> = {
  safe: { icon: '🟢', box: 'border-success/30 bg-success-soft', title: 'text-success' },
  suspicious: { icon: '🟡', box: 'border-warning/30 bg-warning-soft', title: 'text-warning' },
  dangerous: { icon: '🔴', box: 'border-danger/30 bg-danger-soft', title: 'text-danger' },
}

// Scam-link verdict (DESIGN.md §4.12): 🟢 safe / 🟡 suspicious / 🔴 likely scam, the reasons, and what to do.
// Used on the /check-link page and for the agent's link_verdict block (links pasted into the chat).
export function LinkVerdictCard({ url, verdict, reasons }: { url: string; verdict: Verdict; reasons: string[] }) {
  const { t } = useTranslation()
  const l = look[verdict]
  return (
    <section role="status" className={`flex flex-col gap-3 rounded-[var(--radius-card)] border p-4 ${l.box}`}>
      <div className="flex items-center gap-2">
        <span className="text-2xl" aria-hidden>
          {l.icon}
        </span>
        <h3 className={`text-lg font-bold ${l.title}`}>{t(`linkCheck.verdict.${verdict}`)}</h3>
      </div>
      <p className="rounded-lg bg-surface/70 px-3 py-2 font-mono text-xs break-all">{url}</p>
      <ul className="flex flex-col gap-1.5 text-sm">
        {reasons.map((r) => (
          <li key={r} className="flex gap-2">
            <span aria-hidden>•</span>
            <span>{r}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-ink/10 pt-3 text-sm font-medium">{t(`linkCheck.advice.${verdict}`)}</p>
    </section>
  )
}
