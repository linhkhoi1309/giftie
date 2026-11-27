import { useSyncExternalStore } from 'react'
import { Amplify } from 'aws-amplify'
import { getCurrentUser, signIn, signOut } from 'aws-amplify/auth'
import demo from '../shared/demo-accounts.json'

export type DemoAccount = (typeof demo.accounts)[number]
export const demoAccounts: DemoAccount[] = demo.accounts

// Cognito user pool only (no identity pool, see PLAN.md §2.1). Values come from .env.local, printed by
// infra/setup.sh. Without them (pure mock dev) there is no login and everyone is Khôi.
const { VITE_USER_POOL_ID: userPoolId, VITE_USER_POOL_CLIENT_ID: userPoolClientId } = import.meta.env
export const authEnabled = !!(userPoolId && userPoolClientId)
// Configured here, not in main.tsx: this module's session restore below runs on import, before main.tsx's body.
if (authEnabled) Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } })

export type AuthState =
  { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; username: string; name: string }

let state: AuthState = authEnabled ? { status: 'loading' } : signedIn(demo.accounts[0].username)
const listeners = new Set<() => void>()

function signedIn(username: string): AuthState {
  const account = demo.accounts.find((a) => a.username === username)
  return { status: 'signedIn', username, name: account?.name ?? username }
}

function set(next: AuthState) {
  state = next
  listeners.forEach((l) => l())
}

// Restore the session Amplify keeps in localStorage (tokens refresh on their own).
if (authEnabled) {
  getCurrentUser()
    .then((u) => set(signedIn(u.username)))
    .catch(() => set({ status: 'signedOut' }))
}

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

export type SignInError = 'wrong_credentials' | 'network' | 'unknown'

export class SignInFailure extends Error {
  readonly code: SignInError

  constructor(code: SignInError, message: string) {
    super(message)
    this.code = code
  }
}

export async function signInUser(username: string, password: string): Promise<void> {
  username = username.trim().toLowerCase()
  if (!authEnabled) return set(signedIn(username))
  try {
    // A leftover session (e.g. switching persona) makes signIn throw UserAlreadyAuthenticatedException
    await signOut().catch(() => {})
    const result = await signIn({ username, password })
    if (!result.isSignedIn) throw new SignInFailure('unknown', `next step: ${result.nextStep.signInStep}`)
    set(signedIn(username))
  } catch (err) {
    if (err instanceof SignInFailure) throw err
    const name = (err as Error).name
    if (
      name === 'NotAuthorizedException' ||
      name === 'UserNotFoundException' ||
      name === 'EmptySignInUsername' ||
      name === 'EmptySignInPassword'
    )
      throw new SignInFailure('wrong_credentials', (err as Error).message)
    if (name === 'NetworkError' || !navigator.onLine) throw new SignInFailure('network', (err as Error).message)
    throw new SignInFailure('unknown', (err as Error).message)
  }
}

export const signInDemo = (username: string) => signInUser(username, demo.password)

export async function signOutUser(): Promise<void> {
  if (authEnabled) await signOut().catch(() => {})
  set({ status: 'signedOut' })
}
