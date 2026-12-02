import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { features } from '../../features'
import { useAuth } from '../../lib/auth'
import { useMe } from '../../lib/queries'

// Wraps every in-app route. Signed-out visitors go to /login and come back to the page they asked for.
// A signed-in user who hasn't seen the intro yet (me.onboarded = false) goes through /welcome first.
export function RequireAuth() {
  const auth = useAuth()
  const location = useLocation()
  const signedIn = auth.status === 'signedIn'
  const me = useMe(signedIn)
  const next = location.pathname + location.search

  if (auth.status === 'loading') return <div className="h-full bg-canvas" aria-busy="true" />
  if (auth.status === 'signedOut') {
    // The seller centre and admin console have their own sign-in door
    const door = location.pathname.startsWith('/partner') ? '/partner/login' : location.pathname.startsWith('/admin') ? '/admin/login' : '/login'
    const home = door === '/login' ? '/' : door.replace('/login', '')
    return <Navigate to={next === home ? door : `${door}?next=${encodeURIComponent(next)}`} replace />
  }

  // Shop accounts work in the partner portal (docs/PARTNERS.md); the desktop portals skip the phone onboarding
  const portal = location.pathname.startsWith('/partner') || location.pathname.startsWith('/admin')
  if (me.data?.partner && location.pathname === '/' && !me.data.onboarded) return <Navigate to="/partner" replace />

  if (features.onboarding && !portal && location.pathname !== '/welcome') {
    if (me.isPending) return <div className="h-full bg-canvas" aria-busy="true" />
    if (me.data && !me.data.onboarded)
      return <Navigate to={next === '/' ? '/welcome' : `/welcome?next=${encodeURIComponent(next)}`} replace />
  }
  return <Outlet />
}
