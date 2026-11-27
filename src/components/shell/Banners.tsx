import { useTranslation } from 'react-i18next'
import { useOnline } from '../../lib/useOnline'
import { WifiOffIcon } from './icons'

// Thin strip so judges always know what is simulated (DESIGN.md §3).
export function DemoBanner() {
  const { t } = useTranslation()
  return (
    <div className="bg-brand-soft px-4 py-1 text-center text-[11px] font-medium text-brand">{t('app.demoBanner')}</div>
  )
}

// The PWA shell still loads offline; this explains why the agent and data are unavailable.
export function OfflineBanner() {
  const { t } = useTranslation()
  const online = useOnline()
  if (online) return null
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-ink px-4 py-1.5 text-xs text-white">
      <WifiOffIcon size={14} />
      {t('shell.offline')}
    </div>
  )
}
