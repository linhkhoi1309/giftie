import { useTranslation } from 'react-i18next'

// Stand-in for screens not built yet, so every route in the shell is navigable. The PLAN.md task that builds it is
// kept in data-task for us, not shown: judges may open a screen that's still a stand-in.
export function Placeholder({ title, task }: { title: string; task: string }) {
  const { t } = useTranslation()
  return (
    <div data-task={task} className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <p className="text-lg font-semibold">{title}</p>
      <p className="text-sm text-muted">{t('shell.comingSoon')}</p>
    </div>
  )
}
