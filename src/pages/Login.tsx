import { useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import {
  AuthFailure,
  confirmEmail,
  finishPasswordReset,
  resendEmailCode,
  signInUser,
  signOutUser,
  signUpUser,
  startPasswordReset,
  useAuth,
} from '../lib/auth'

// Only same-app paths, so ?next= can't send someone to another site after login
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : undefined)

type Mode = 'signIn' | 'signUp' | 'confirm' | 'forgot' | 'reset'

// Three doors, one account system: the shopper app (/login), the seller centre (/partner/login) and the admin
// console (/admin/login). Same Cognito users and form; each door has its own branding and lands on its own screen,
// and the seller and admin doors refuse accounts without that role.
export type Portal = 'user' | 'partner' | 'admin'
const HOME: Record<Portal, string> = { user: '/', partner: '/partner', admin: '/admin' }
const BRAND: Record<Portal, string> = { user: '🎁', partner: '🏪', admin: '🛠️' }

// Login (DESIGN.md §4.1, REFINEMENT.md): email + password accounts. Sign up → a 6-digit code Cognito emails →
// signed in, with the name saved to the profile. Forgot password → a code by email → a new password.
export default function LoginPage({ portal = 'user' }: { portal?: Portal }) {
  const { t } = useTranslation()
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const asked = safeNext(params.get('next'))
  const next = asked ?? HOME[portal]
  const [mode, setMode] = useState<Mode>('signIn')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')

  if (auth.status === 'signedIn' && !busy) return <Navigate to={next} replace />

  function go(to: Mode, message: string | null = null) {
    setMode(to)
    setError(null)
    setNotice(message)
    setCode('')
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
    } catch (err) {
      const code = err instanceof AuthFailure ? err.code : 'unknown'
      // Signed up earlier but never entered the code: send a fresh one and ask for it
      if (code === 'not_confirmed') {
        await resendEmailCode(email).catch(() => {})
        go('confirm', t('login.notice.codeSent', { email }))
      } else setError(t(`login.error.${code}`))
    } finally {
      setBusy(false)
    }
  }

  async function enter(savedName?: string) {
    await signInUser(email, password)
    queryClient.clear() // the previous account's data must not flash on screen
    // The profile opens on the first call; the name from sign-up goes in with it
    if (savedName) await api('PATCH /me', { body: { name: savedName } }).catch(() => {})
    const me = await api('GET /me').catch(() => undefined)
    // The seller and admin doors only let in accounts with that role (the API refuses the rest anyway)
    if (portal !== 'user' && me && (portal === 'admin' ? !me.isAdmin : !me.partner)) {
      await signOutUser()
      throw new AuthFailure(portal === 'admin' ? 'not_admin' : 'not_partner', 'wrong portal')
    }
    // From the shopper door with no page asked for: each role lands on its own screen
    const home = portal === 'user' && !asked && me ? (me.isAdmin ? '/admin' : me.partner ? '/partner' : '/') : next
    navigate(home, { replace: true })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mode === 'signIn') void run(() => enter())
    if (mode === 'signUp')
      void run(async () => {
        await signUpUser(email, password, name)
        go('confirm', t('login.notice.codeSent', { email }))
      })
    if (mode === 'confirm')
      void run(async () => {
        await confirmEmail(email, code)
        // Signed up in this visit: sign in right away. Otherwise (code from an older sign-up), ask for the password.
        if (password) await enter(name.trim() || undefined)
        else go('signIn', t('login.notice.confirmed'))
      })
    if (mode === 'forgot')
      void run(async () => {
        await startPasswordReset(email)
        go('reset', t('login.notice.resetSent', { email }))
      })
    if (mode === 'reset')
      void run(async () => {
        await finishPasswordReset(email, code, password)
        await enter()
      })
  }

  const field = (label: string, input: ReactNode) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {input}
    </label>
  )
  const inputClass = 'h-11 rounded-xl border border-line bg-surface px-3 text-base'
  const link = (label: string, to: Mode) => (
    <button type="button" onClick={() => go(to)} className="font-semibold text-brand">
      {label}
    </button>
  )

  return (
    <div className="flex flex-1 flex-col gap-6 bg-canvas px-5 py-10">
      <div className="text-center">
        <p className="text-5xl" aria-hidden>
          {BRAND[portal]}
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-brand">
          {portal === 'user' ? t('app.name') : t(`login.portal.${portal}.title`)}
        </h1>
        <p className="mt-1 text-muted">{portal === 'user' ? t('app.tagline') : t(`login.portal.${portal}.tagline`)}</p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-card">
        <h2 className="text-lg font-bold">{t(`login.heading.${mode}`)}</h2>

        {notice && <p className="rounded-xl bg-brand-soft px-3 py-2 text-sm">{notice}</p>}

        {mode === 'signUp' &&
          field(
            t('login.name'),
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              maxLength={40}
              required
              className={inputClass}
            />,
          )}

        {(mode === 'signIn' || mode === 'signUp' || mode === 'forgot' || (mode === 'confirm' && !email)) &&
          field(
            // Signing in also takes a username: the demo and judge accounts (khoi, hoamoclan, admin) aren't emails
            mode === 'signIn' ? t('login.emailOrUsername') : t('login.email'),
            <input
              type={mode === 'signIn' ? 'text' : 'email'}
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete={mode === 'signIn' ? 'username' : 'email'}
              autoCorrect="off"
              spellCheck={false}
              autoCapitalize="none"
              required
              className={inputClass}
            />,
          )}

        {(mode === 'confirm' || mode === 'reset') &&
          field(
            t('login.code'),
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              minLength={6}
              className={`${inputClass} tracking-[0.4em]`}
            />,
          )}

        {(mode === 'signIn' || mode === 'signUp' || mode === 'reset') &&
          field(
            mode === 'reset' ? t('login.newPassword') : t('login.password'),
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
              minLength={mode === 'signIn' ? undefined : 8}
              required
              className={inputClass}
            />,
          )}
        {(mode === 'signUp' || mode === 'reset') && <p className="-mt-1 text-xs text-muted">{t('login.passwordHelp')}</p>}

        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="mt-1 h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-60"
        >
          {busy ? t('login.working') : t(`login.submit.${mode}`)}
        </button>

        {mode === 'signIn' && <p className="text-center text-sm">{link(t('login.forgot'), 'forgot')}</p>}
        {mode === 'confirm' && (
          <p className="text-center text-sm">
            <button
              type="button"
              disabled={busy || !email}
              onClick={() =>
                void run(async () => {
                  await resendEmailCode(email)
                  setNotice(t('login.notice.codeSent', { email }))
                })
              }
              className="font-semibold text-brand disabled:opacity-60"
            >
              {t('login.resend')}
            </button>
          </p>
        )}
      </form>

      {portal === 'partner' && mode === 'signUp' && <p className="-mt-3 text-center text-xs text-muted">{t('login.portal.partner.signUpHelp')}</p>}

      {/* Admins are made by Giftie (infra/admin.sh), so the admin console has no sign-up */}
      {portal !== 'admin' && (
        <p className="text-center text-sm text-muted">
          {mode === 'signIn' ? (
            <>
              {t('login.noAccount')} {link(t('login.toSignUp'), 'signUp')}
            </>
          ) : (
            <>
              {t('login.haveAccount')} {link(t('login.toSignIn'), 'signIn')}
            </>
          )}
        </p>
      )}
      {portal === 'admin' && mode !== 'signIn' && <p className="text-center text-sm">{link(t('login.toSignIn'), 'signIn')}</p>}

      {/* The other doors */}
      <p className="text-center text-sm text-muted">
        {portal === 'user' ? (
          <>
            {t('login.portal.areYouShop')}{' '}
            <Link to="/partner/login" className="tap font-semibold text-brand">
              {t('login.portal.partner.title')} →
            </Link>
          </>
        ) : (
          <Link to="/login" className="tap font-semibold text-brand">
            ← {t('login.portal.toShopper')}
          </Link>
        )}
      </p>
    </div>
  )
}
