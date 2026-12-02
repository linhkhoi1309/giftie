import { useTranslation } from 'react-i18next'
import { ApiFailure } from '../../lib/api'

// An API error in the shop portal and the admin console, in the page's language (SPEC §9.6 U4): a known error code
// has a translated message (apiError.<code>); an unknown one falls back to the server's own text.
export function ErrorLine({ err }: { err: unknown }) {
  const { t } = useTranslation()
  if (!err) return null
  const text =
    err instanceof ApiFailure
      ? t(`apiError.${err.body.error}`, { defaultValue: err.body.message || t('apiError.unknown') })
      : t('apiError.unknown')
  return (
    <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
      {text}
    </p>
  )
}
