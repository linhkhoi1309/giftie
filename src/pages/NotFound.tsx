import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { EmptyState } from '../components/shell/States'

export default function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon="🧭"
      title={t('shell.notFound')}
      action={
        <Link to="/" className="rounded-full bg-brand px-5 py-2.5 font-semibold text-white">
          {t('shell.goHome')}
        </Link>
      }
    />
  )
}
