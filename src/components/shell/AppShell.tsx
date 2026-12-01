import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useMe, useNotifications } from '../../lib/queries'
import { BottomTabs } from './BottomTabs'
import { DemoBanner, OfflineBanner } from './Banners'
import { TopBar } from './TopBar'

// Phone-width column, centred on larger screens. Layout:
//   tabs   → banners + TopBar + scrolling content + BottomTabs
//   pushed → banners + the page's own PageHeader + content (no tabs), e.g. Agent, Inbox, Settings
export function AppShell({ variant }: { variant: 'tabs' | 'pushed' }) {
  const me = useMe()
  const userName = me.data?.name
  const notifications = useNotifications()
  const unread = notifications.data?.filter((n) => !n.read).length ?? 0
  // A new page starts at the top (the scroll container is shared by every page in this shell)
  const { pathname } = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [pathname])
  return (
    <div className="mx-auto flex h-full max-w-[430px] flex-col bg-surface shadow-card">
      <div className="pt-safe">
        <DemoBanner />
        <OfflineBanner />
      </div>
      {variant === 'tabs' && <TopBar userName={userName} unread={unread} />}
      <main ref={mainRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-canvas">
        <Outlet />
      </main>
      {variant === 'tabs' && <BottomTabs />}
    </div>
  )
}

// Desktop pages (the admin dashboard): the full window width, no phone column, no tabs
export function WideShell() {
  return (
    <div className="flex h-full flex-col bg-canvas">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}

// Pages outside the app (public card, contribute page, login): same column, no chrome.
export function BareShell() {
  return (
    <div className="mx-auto flex h-full max-w-[430px] flex-col bg-surface shadow-card">
      <main className="pt-safe pb-safe flex min-h-0 flex-1 flex-col overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
