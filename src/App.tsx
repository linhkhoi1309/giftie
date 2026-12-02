import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AppShell, BareShell, WideShell } from './components/shell/AppShell'
import { RequireAuth } from './components/shell/RequireAuth'
import CalendarPage from './pages/Calendar'
import { features } from './features'
import AgentPage from './pages/Agent'
import GroupContributePage from './pages/GroupContribute'
import GroupFundDetailPage from './pages/GroupFundDetail'
import GroupsPage from './pages/Groups'
import Home from './pages/Home'
import InboxPage from './pages/Inbox'
import LoginPage from './pages/Login'
import PeoplePage from './pages/People'
import OrderDetailPage from './pages/OrderDetail'
import PersonDetailPage from './pages/PersonDetail'
import PrivacyPage from './pages/Privacy'
import PublicCardPage from './pages/PublicCard'
import PrintCardPage from './pages/PrintCard'
import SettingsPage from './pages/Settings'
import TeamPage from './pages/Team'
import WalletPage from './pages/Wallet'
import WelcomePage from './pages/Welcome'
import NotFoundPage from './pages/NotFound'

const DevCardsPage = import.meta.env.DEV ? lazy(() => import('./pages/DevCards')) : null
// Admins only, rarely opened: kept out of the main bundle
const AdminPage = lazy(() => import('./pages/Admin'))
const PartnerPage = lazy(() => import('./pages/Partner'))
const ShopPage = lazy(() => import('./pages/Shop'))
const ShopDetailPage = lazy(() => import('./pages/ShopDetail'))

// Route map (DESIGN.md §2). Tab screens share the TopBar + BottomTabs; pushed pages bring their own header.
export default function App() {
  return (
    <Routes>
      <Route element={<RequireAuth />}>
        {features.onboarding && (
          <Route element={<BareShell />}>
            <Route path="welcome" element={<WelcomePage />} />
          </Route>
        )}
        <Route element={<AppShell variant="tabs" />}>
          <Route index element={<Home />} />
          {features.calendar && <Route path="calendar" element={<CalendarPage />} />}
          {features.groupGifting && <Route path="groups" element={<GroupsPage />} />}
          <Route path="wallet" element={<WalletPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route element={<AppShell variant="pushed" />}>
          <Route path="agent" element={<AgentPage />} />
          <Route path="inbox" element={<InboxPage />} />
          <Route path="settings" element={<SettingsPage />} />
          {features.privacyScreen && <Route path="settings/privacy" element={<PrivacyPage />} />}
          <Route path="people" element={<PeoplePage />} />
          <Route path="people/:id" element={<PersonDetailPage />} />
          <Route path="orders/:id" element={<OrderDetailPage />} />
          <Route
            path="shop"
            element={
              <Suspense fallback={null}>
                <ShopPage />
              </Suspense>
            }
          />
          <Route
            path="shop/:id"
            element={
              <Suspense fallback={null}>
                <ShopDetailPage />
              </Suspense>
            }
          />
          {features.groupGifting && <Route path="groups/:id" element={<GroupFundDetailPage />} />}
          {features.teamDashboard && <Route path="team" element={<TeamPage />} />}
        </Route>
        {/* The admin dashboard and the shop portal are desktop web pages, not part of the phone app */}
        <Route element={<WideShell />}>
          <Route
            path="admin"
            element={
              <Suspense fallback={null}>
                <AdminPage />
              </Suspense>
            }
          />
          <Route
            path="partner"
            element={
              <Suspense fallback={null}>
                <PartnerPage />
              </Suspense>
            }
          />
        </Route>
      </Route>
      <Route element={<BareShell />}>
        <Route path="login" element={<LoginPage />} />
        {/* Same accounts, separate doors: the seller centre and the admin console */}
        <Route path="partner/login" element={<LoginPage portal="partner" />} />
        <Route path="admin/login" element={<LoginPage portal="admin" />} />
        {DevCardsPage && <Route path="dev/cards" element={<DevCardsPage />} />}
        <Route path="c/:slug" element={<PublicCardPage />} />
        {/* The printable card for the shop: 12 × 15 cm, print or save as PDF */}
        <Route path="c/:slug/print" element={<PrintCardPage />} />
        {features.groupGifting && <Route path="g/:slug" element={<GroupContributePage />} />}
      </Route>
    </Routes>
  )
}
