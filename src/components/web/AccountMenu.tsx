import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { setLanguage } from '../../i18n'
import { api } from '../../lib/api'
import { signOutUser, useAuth } from '../../lib/auth'
import { useMe } from '../../lib/queries'

// The account corner of the shop portal and the admin console: who is signed in, the page language and sign-out.
// These are their own front doors (/partner/login, /admin/login), so sign-out returns there, not to the shopper app.
export function AccountMenu({ portal }: { portal: 'partner' | 'admin' }) {
  const { t, i18n } = useTranslation()
  const auth = useAuth()
  const me = useMe()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const name = me.data?.name || (auth.status === 'signedIn' ? auth.username : '')
  const account = auth.status === 'signedIn' ? auth.username : ''
  const role =
    portal === 'admin' ? t('account.roleAdmin') : me.data?.partner ? t(`partner.role.${me.data.partner.role}`) : ''
  const lang = i18n.language === 'en' ? 'en' : 'vi'

  function changeLanguage(next: 'vi' | 'en') {
    setLanguage(next)
    void api('PATCH /me', { body: { language: next } }).catch(() => {}) // remembered server-side, like the app's Settings
  }

  async function logOut() {
    await signOutUser()
    queryClient.clear()
    navigate(portal === 'admin' ? '/admin/login' : '/partner/login', { replace: true })
  }

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-line py-1 pr-3 pl-1 text-sm font-semibold hover:bg-canvas"
      >
        <span className="grid size-7 place-items-center rounded-full bg-brand text-xs text-white" aria-hidden>
          {(name || '?').charAt(0).toUpperCase()}
        </span>
        <span className="hidden max-w-40 truncate sm:inline">{name || t('account.menu')}</span>
        <span aria-hidden className="text-xs text-muted">
          ▾
        </span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('account.menu')}
          className="absolute right-0 z-20 mt-2 flex w-72 flex-col gap-3 rounded-2xl border border-line bg-surface p-4 text-sm shadow-raised"
        >
          <div className="min-w-0">
            <p className="truncate font-semibold">{name}</p>
            {account && account !== name && <p className="truncate text-xs text-muted">{account}</p>}
            {role && <p className="mt-0.5 text-xs text-muted">{role}</p>}
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-muted">{t('account.language')}</p>
            <div className="flex gap-1 rounded-full bg-canvas p-1" role="group" aria-label={t('account.language')}>
              {(['vi', 'en'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  role="menuitemradio"
                  aria-checked={lang === l}
                  onClick={() => changeLanguage(l)}
                  className={`h-8 flex-1 rounded-full text-sm font-semibold ${lang === l ? 'bg-surface text-brand shadow-card' : 'text-muted'}`}
                >
                  {l === 'vi' ? 'Tiếng Việt' : 'English'}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => void logOut()}
            className="h-10 rounded-full border border-line font-semibold text-danger hover:bg-danger-soft"
          >
            {t('account.signOut')}
          </button>
        </div>
      )}
    </div>
  )
}
