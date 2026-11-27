import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { fundShareUrl, shareLink } from '../../lib/share'
import { Sheet } from '../sheets/Sheet'

// Share link + QR for a group fund: teammates scan it in a meeting or open the link from Zalo.
export function ShareFundSheet({
  open,
  onClose,
  title,
  slug,
}: {
  open: boolean
  onClose: () => void
  title: string
  slug: string
}) {
  const { t } = useTranslation()
  const url = fundShareUrl(slug)
  const [copied, setCopied] = useState(false)

  async function share() {
    if ((await shareLink(url, t('groups.shareTitle', { title }))) !== 'copied') return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('groups.shareSheetTitle')}>
      <div className="flex flex-col items-center gap-4 pb-2">
        <p className="text-center font-semibold">{title}</p>
        <div className="rounded-2xl bg-white p-4 shadow-card">
          <QRCodeSVG value={url} size={200} fgColor="#1f1f24" level="M" />
        </div>
        <p className="text-center text-sm text-muted">{t('groups.scanHint')}</p>
        <p className="w-full truncate rounded-xl bg-canvas px-3 py-2 text-center font-mono text-xs">{url}</p>
        <button
          type="button"
          onClick={() => void share()}
          className="h-12 w-full rounded-full bg-brand font-semibold text-white shadow-raised"
        >
          {copied ? `✓ ${t('status.copied')}` : `🔗 ${t('groups.shareLink')}`}
        </button>
      </div>
    </Sheet>
  )
}
