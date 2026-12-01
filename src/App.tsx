import { useEffect } from 'react'
import { CouncilProvider, useCouncil } from '@/app/CouncilContext'
import { MastermindProvider } from '@/app/MastermindContext'
import { useWhatsNew } from '@/app/whatsNew'
import { AuthProvider } from '@/auth/AuthContext'
import { track } from '@/analytics'
import { AdminBar } from '@/components/AdminBar'
import { BottomNav } from '@/components/BottomNav'
import { Colophon } from '@/components/Furniture'
import { Header } from '@/components/Header'
import { PasswordPanel } from '@/components/PasswordPanel'
import { ConversationScreen } from '@/components/screens/ConversationScreen'
import { HomeScreen } from '@/components/screens/HomeScreen'
import { IntakeScreen } from '@/components/screens/IntakeScreen'
import { JournalScreen } from '@/components/screens/JournalScreen'
import { StartScreen } from '@/components/screens/StartScreen'
import { IdeasScreen } from '@/components/screens/IdeasScreen'
import { NotFoundScreen } from '@/components/screens/NotFoundScreen'
import { PrivacyScreen } from '@/components/screens/PrivacyScreen'
import { SessionScreen } from '@/components/screens/SessionScreen'

const SCREENS = {
  start: StartScreen,
  intake: IntakeScreen,
  conversation: ConversationScreen,
  journal: JournalScreen,
  home: HomeScreen,
  session: SessionScreen,
  ideas: IdeasScreen,
  privacy: PrivacyScreen,
  notfound: NotFoundScreen,
}

// Public: readable before the beta door. Neither holds anything private.
const PUBLIC = new Set(['privacy', 'notfound'])

// The page's number at its foot. The missing leaf has none.
const FOLIO: Partial<Record<keyof typeof SCREENS, string>> = { start: 'i', journal: 'ii', home: 'iii', ideas: 'iv', privacy: 'v' }

// In-session views hide the tab bar: a place you are in, not a tab (DESIGN.md).
const NO_NAV = new Set(['session', 'intake', 'conversation'])

function Shell() {
  const { view, gate, isAdmin } = useCouncil()
  useEffect(() => {
    track('page_view', { view })
    // A new screen opens at its top, not at the old screen's scroll (the conversation opened
    // 235 px down after a scrolled intake, its question behind the floor; tour, 1 Dec).
    window.scrollTo(0, 0)
  }, [view])
  // What's new: once per version, on the start screen only (src/app/whatsNew.ts).
  useWhatsNew({ view, gate })
  const Screen = SCREENS[view]

  return (
    <div
      className="page flex min-h-full flex-col"
      style={{
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      <Header />
      {gate === 'ready' && isAdmin && <AdminBar />}
      <main
        className="flex-1"
        style={{ paddingBottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
      >
        {/* The privacy page and the missing leaf are public: readable before the beta door. */}
        {/* While the sign-in loads with no key stored: a blank ground, not a flash of the door. */}
        {PUBLIC.has(view) ? <Screen /> : gate === 'ask' || gate === 'approval' ? <PasswordPanel /> : gate === 'ready' ? <Screen /> : null}
        {/* The colophon closes every page that is not a sitting (those hide the tabs too). */}
        {(PUBLIC.has(view) || gate === 'ready') && !NO_NAV.has(view) && (
          // "Errata: probably." is for the title page and the missing leaf, not under her own decisions.
          <Colophon
            className="mt-12"
            errata={view === 'start' || view === 'notfound'}
            device={view !== 'notfound'}
            folio={FOLIO[view]}
          />
        )}
      </main>
      {gate === 'ready' && !NO_NAV.has(view) && <BottomNav />}
    </div>
  )
}

export function App() {
  return (
    <AuthProvider>
      <CouncilProvider>
        <MastermindProvider>
          <Shell />
        </MastermindProvider>
      </CouncilProvider>
    </AuthProvider>
  )
}
