import { useTranslation } from 'react-i18next'

// Stand-in for screens not built yet, so every route in the shell is navigable. Shows the PLAN.md task that builds it.
export function Placeholder({ title, task }: { title: string; task: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <p className="text-lg font-semibold">{title}</p>
      <p className="text-sm text-muted">{t('shell.comingSoon', { task })}</p>
    </div>
  )
}
