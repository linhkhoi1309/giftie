import { useSyncExternalStore } from 'react'
import { Amplify } from 'aws-amplify'
import {
  confirmResetPassword,
  confirmSignUp,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth'
import demo from '../shared/demo-accounts.json'

// Cognito user pool only (no identity pool, see PLAN.md §2.1). Values come from .env.local, printed by
// infra/setup.sh. Without them (pure mock dev) there is no login and everyone is Khôi.
// Accounts (REFINEMENT.md): self sign-up with an email + password, a code emailed by Cognito to verify it, and
// password recovery by email. The email is the Cognito username, so it is also the userId in DynamoDB.
const { VITE_USER_POOL_ID: userPoolId, VITE_USER_POOL_CLIENT_ID: userPoolClientId } = import.meta.env
export const authEnabled = !!(userPoolId && userPoolClientId)
// Configured here, not in main.tsx: this module's session restore below runs on import, before main.tsx's body.
if (authEnabled) Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } })

export type AuthState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; username: string }

let state: AuthState = authEnabled ? { status: 'loading' } : { status: 'signedIn', username: 'khoi' }
const listeners = new Set<() => void>()

function set(next: AuthState) {
  state = next
  listeners.forEach((l) => l())
}

// Restore the session Amplify keeps in localStorage (tokens refresh on their own).
if (authEnabled) {
  getCurrentUser()
    .then((u) => set({ status: 'signedIn', username: u.username }))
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

// The seeded demo accounts pay with the public demo PIN; everyone else chose their own
export const useIsDemoAccount = () => {
  const auth = useAuth()
  return auth.status === 'signedIn' && demo.accounts.some((d) => d.username === auth.username)
}

export type AuthError =
  | 'wrong_credentials'
  | 'not_confirmed'
  | 'email_taken'
  | 'weak_password'
  | 'invalid_email'
  | 'wrong_code'
  | 'expired_code'
  | 'too_many'
  | 'network'
  | 'unknown'
  | 'not_admin' // signed in on the admin console with an account that isn't an admin
  | 'not_partner' // signed in on the seller centre with an account that isn't in a shop

export class AuthFailure extends Error {
  readonly code: AuthError

  constructor(code: AuthError, message: string) {
    super(message)
    this.code = code
  }
}

// Cognito's exception names → what the screen says
const CODES: Record<string, AuthError> = {
  NotAuthorizedException: 'wrong_credentials',
  UserNotFoundException: 'wrong_credentials',
  EmptySignInUsername: 'wrong_credentials',
  EmptySignInPassword: 'wrong_credentials',
  UserNotConfirmedException: 'not_confirmed',
  UsernameExistsException: 'email_taken',
  InvalidPasswordException: 'weak_password',
  InvalidParameterException: 'invalid_email',
  CodeMismatchException: 'wrong_code',
  ExpiredCodeException: 'expired_code',
  LimitExceededException: 'too_many',
  TooManyRequestsException: 'too_many',
  TooManyFailedAttemptsException: 'too_many',
}

async function attempt<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (err) {
    if (err instanceof AuthFailure) throw err
    const { name, message } = err as Error
    if (CODES[name]) throw new AuthFailure(CODES[name], message)
    if (name === 'NetworkError' || !navigator.onLine) throw new AuthFailure('network', message)
    throw new AuthFailure('unknown', message)
  }
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

export async function signInUser(email: string, password: string): Promise<void> {
  const username = normalizeEmail(email)
  if (!authEnabled) return set({ status: 'signedIn', username })
  await attempt(async () => {
    // A leftover session makes signIn throw UserAlreadyAuthenticatedException
    await signOut().catch(() => {})
    const result = await signIn({ username, password })
    if (result.nextStep.signInStep === 'CONFIRM_SIGN_UP') throw new AuthFailure('not_confirmed', 'not confirmed')
    if (!result.isSignedIn) throw new AuthFailure('unknown', `next step: ${result.nextStep.signInStep}`)
  })
  set({ status: 'signedIn', username })
}

// Creates the account; Cognito emails a 6-digit code to confirm the address (confirmEmail)
export async function signUpUser(email: string, password: string, name: string): Promise<void> {
  const username = normalizeEmail(email)
  await attempt(() => signUp({ username, password, options: { userAttributes: { email: username, name: name.trim() } } }))
}

export async function confirmEmail(email: string, code: string): Promise<void> {
  await attempt(() => confirmSignUp({ username: normalizeEmail(email), confirmationCode: code.trim() }))
}

export async function resendEmailCode(email: string): Promise<void> {
  await attempt(() => resendSignUpCode({ username: normalizeEmail(email) }))
}

// Forgot password: a code to the verified email, then a new password with it
export async function startPasswordReset(email: string): Promise<void> {
  await attempt(() => resetPassword({ username: normalizeEmail(email) }))
}

export async function finishPasswordReset(email: string, code: string, newPassword: string): Promise<void> {
  await attempt(() =>
    confirmResetPassword({ username: normalizeEmail(email), confirmationCode: code.trim(), newPassword }),
  )
}

export async function signOutUser(): Promise<void> {
  if (authEnabled) await signOut().catch(() => {})
  set({ status: 'signedOut' })
}
