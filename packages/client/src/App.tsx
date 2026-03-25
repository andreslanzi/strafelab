import { Routes, Route } from 'react-router-dom'
import { Layout } from './components/Layout'
import { LandingPage } from './pages/LandingPage'
import { TournamentsPage } from './pages/TournamentsPage'
import { TournamentDetailPage } from './pages/TournamentDetailPage'
import { TournamentNewPage } from './pages/TournamentNewPage'
import { DraftRoomPage } from './pages/DraftRoomPage'
import { BracketPage } from './pages/BracketPage'
import { ProfilePage } from './pages/ProfilePage'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/tournaments" element={<TournamentsPage />} />
        <Route path="/tournaments/new" element={<TournamentNewPage />} />
        <Route path="/tournaments/:id" element={<TournamentDetailPage />} />
        <Route path="/tournaments/:id/draft" element={<DraftRoomPage />} />
        <Route path="/tournaments/:id/bracket" element={<BracketPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/:steamId" element={<ProfilePage />} />
      </Route>
    </Routes>
  )
}
