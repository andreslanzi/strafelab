import { Routes, Route } from 'react-router-dom'
import { Layout } from './components/Layout'
import { LandingPage } from './pages/LandingPage'
import { TournamentsPage } from './pages/TournamentsPage'
import { TournamentDetailPage } from './pages/TournamentDetailPage'
import { TournamentNewPage } from './pages/TournamentNewPage'
import { DraftRoomPage } from './pages/DraftRoomPage'
import { BracketPage } from './pages/BracketPage'
import { ProfilePage } from './pages/ProfilePage'
import { LobbiesPage } from './pages/LobbiesPage'
import { PaymentResultPage } from './pages/PaymentResultPage'
import { MarketplacePage } from './pages/MarketplacePage'
import { WalletPage } from './pages/WalletPage'
import { AdminPage } from './pages/AdminPage'
import { SkinDepositPage } from './pages/SkinDepositPage'
import { DepositMoneyPage } from './pages/DepositMoneyPage'
import { DepositBankTransferPage } from './pages/DepositBankTransferPage'
import { LeaderboardPage } from './pages/LeaderboardPage'
import { LeaderboardsListPage } from './pages/LeaderboardsListPage'
import { LeaderboardDetailPage } from './pages/LeaderboardDetailPage'
import { LeaderboardNewPage } from './pages/LeaderboardNewPage'
import { MatchPublicPage } from './pages/MatchPublicPage'
import { WithdrawPage } from './pages/WithdrawPage'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/tournaments" element={<TournamentsPage />} />
        <Route path="/tournaments/leaderboard" element={<LeaderboardPage />} />
        <Route path="/tournaments/new" element={<TournamentNewPage />} />
        <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
        <Route path="/tournaments/:id/draft" element={<DraftRoomPage />} />
        <Route path="/tournaments/:id/bracket" element={<BracketPage />} />
        <Route path="/tournaments/:id/playoffs" element={<BracketPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/:steamId" element={<ProfilePage />} />
        <Route path="/lobbies" element={<LobbiesPage />} />
        <Route path="/marketplace" element={<MarketplacePage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/wallet/deposit-skins" element={<SkinDepositPage />} />
        <Route path="/wallet/deposit-money" element={<DepositMoneyPage />} />
        <Route path="/wallet/deposit-bank-transfer" element={<DepositBankTransferPage />} />
        <Route path="/payments/result" element={<PaymentResultPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/leaderboards" element={<LeaderboardsListPage />} />
        <Route path="/leaderboards/new" element={<LeaderboardNewPage />} />
        <Route path="/leaderboards/:id" element={<LeaderboardDetailPage />} />
        <Route path="/matches/:matchId" element={<MatchPublicPage />} />
        <Route path="/withdraw" element={<WithdrawPage />} />
      </Route>
    </Routes>
  )
}
