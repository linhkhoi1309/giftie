import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { API_URL, getHealth } from '../../lib/api'

// "Backend: connected ✓" (GET /health → Lambda → DynamoDB). Shown in Settings, for us and curious judges.
export function BackendStatus() {
  const { t } = useTranslation()
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth, enabled: !!API_URL, retry: 1 })
  const label = !API_URL
    ? t('setup.backendMocks')
    : health.isPending
      ? t('setup.backendChecking')
      : health.data?.ok
        ? t('setup.backendOk')
        : t('setup.backendDown')
  return <p className="text-center text-xs text-muted">{label}</p>
}
