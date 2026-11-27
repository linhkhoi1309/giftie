import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { SignInFailure, demoAccounts, signInDemo, signInUser, useAuth } from '../lib/auth'

// Only same-app paths, so ?next= can't send someone to another site after login
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')

// Login (DESIGN.md §4.1): one tap per demo persona for judges, plus a plain username/password form.
export default function LoginPage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  if (auth.status === 'signedIn' && !busy) return <Navigate to={next} replace />

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await action()
      queryClient.clear() // the previous persona's data must not flash on screen
      navigate(next, { replace: true })
    } catch (err) {
      setError(t(`login.error.${err instanceof SignInFailure ? err.code : 'unknown'}`))
    } finally {
      setBusy(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void run('form', () => signInUser(username, password))
  }

  return (
    <div className="flex flex-1 flex-col gap-6 bg-canvas px-5 py-10">
      <div className="text-center">
        <p className="text-5xl" aria-hidden>
          🎁
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-brand">{t('app.name')}</h1>
        <p className="mt-1 text-muted">{t('app.tagline')}</p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-sm font-semibold text-muted uppercase">{t('login.tryDemo')}</h2>
        {demoAccounts.map((a) => (
          <button
            key={a.username}
            type="button"
            disabled={!!busy}
            onClick={() => void run(a.username, () => signInDemo(a.username))}
            className="flex items-center gap-3 rounded-[var(--radius-card)] bg-surface px-4 py-3.5 text-left shadow-card transition active:scale-[0.99] disabled:opacity-60"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-xl" aria-hidden>
              {a.emoji}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t(`login.persona.${a.persona}.title`, { name: a.name })}</span>
              <span className="block text-sm text-muted">{t(`login.persona.${a.persona}.body`)}</span>
            </span>
            {busy === a.username ? (
              <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            ) : (
              <span className="text-muted" aria-hidden>
                ›
              </span>
            )}
          </button>
        ))}
      </section>

      {error && (
        <p role="alert" className="rounded-[var(--radius-card)] bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      <details className="rounded-[var(--radius-card)] bg-surface px-4 py-3 shadow-card">
        <summary className="cursor-pointer text-sm font-medium text-muted">{t('login.manual')}</summary>
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            {t('login.username')}
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              required
              className="h-11 rounded-xl border border-line bg-surface px-3 text-base"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t('login.password')}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              className="h-11 rounded-xl border border-line bg-surface px-3 text-base"
            />
          </label>
          <button
            type="submit"
            disabled={!!busy}
            className="h-12 rounded-full bg-brand font-semibold text-white shadow-raised disabled:opacity-60"
          >
            {busy === 'form' ? t('login.signingIn') : t('login.title')}
          </button>
        </form>
      </details>
    </div>
  )
}
