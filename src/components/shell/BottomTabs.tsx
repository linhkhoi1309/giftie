import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router-dom'
import { features } from '../../features'
import { CalendarIcon, HomeIcon, SparklesIcon, UsersIcon, WalletIcon } from './icons'

interface Tab {
  to: string
  labelKey: string
  Icon: ComponentType<{ size?: number }>
  enabled: boolean
}

const side: Tab[][] = [
  [
    { to: '/', labelKey: 'tabs.home', Icon: HomeIcon, enabled: true },
    { to: '/calendar', labelKey: 'tabs.calendar', Icon: CalendarIcon, enabled: features.calendar },
  ],
  [
    { to: '/groups', labelKey: 'tabs.groups', Icon: UsersIcon, enabled: features.groupGifting },
    { to: '/wallet', labelKey: 'tabs.wallet', Icon: WalletIcon, enabled: true },
  ],
]

function TabLink({ tab }: { tab: Tab }) {
  const { t } = useTranslation()
  return (
    <NavLink
      to={tab.to}
      end={tab.to === '/'}
      className={({ isActive }) =>
        `flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-brand' : 'text-muted'}`
      }
    >
      <tab.Icon size={24} />
      {t(tab.labelKey)}
    </NavLink>
  )
}

// Five tabs with a larger, raised Agent button in the centre (DESIGN.md §3).
export function BottomTabs() {
  const { t } = useTranslation()
  return (
    // relative z-10: the raised centre button overlaps the page above it, so the bar must paint over page content that
    // has its own stacking (cards, sticky headers, page transitions), or the button gets cut off
    <nav aria-label={t('shell.tabs')} className="pb-safe relative z-10 border-t border-line bg-surface">
      <div className="flex h-tabbar items-stretch">
        {side[0].filter((tab) => tab.enabled).map((tab) => (
          <TabLink key={tab.to} tab={tab} />
        ))}
        <div className="flex flex-1 justify-center">
          <NavLink
            to="/agent"
            aria-label={t('tabs.agent')}
            className="-mt-5 flex size-16 flex-col items-center justify-center gap-0.5 rounded-full bg-brand text-[10px] font-semibold text-white shadow-raised ring-4 ring-surface active:scale-95"
          >
            <SparklesIcon size={26} />
            {t('tabs.agent')}
          </NavLink>
        </div>
        {side[1].filter((tab) => tab.enabled).map((tab) => (
          <TabLink key={tab.to} tab={tab} />
        ))}
      </div>
    </nav>
  )
}
