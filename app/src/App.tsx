import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { allowed, api, session, type User } from './api'
import Login from './pages/Login'
import Home from './pages/Home'
import TripPage from './pages/TripPage'
import Admin from './pages/Admin'

export default function App() {
  const [user, setUser] = useState<User | null>(session.user)
  useEffect(() => { const f = () => setUser(null); window.addEventListener('v2-logout', f); return () => window.removeEventListener('v2-logout', f) }, [])
  const uid = user?.id
  useEffect(() => {   // 관리자가 권한을 바꿔 줬는지: 열 때와 다시 볼 때 확인
    if (!uid) return
    const sync = () => { if (document.visibilityState === 'visible') api('me').catch(() => {}) }, f = () => setUser(session.user)
    sync(); window.addEventListener('v2-user', f); document.addEventListener('visibilitychange', sync)
    return () => { window.removeEventListener('v2-user', f); document.removeEventListener('visibilitychange', sync) }
  }, [uid])
  if (!user || !session.token) return <Login onLogin={setUser} />
  const logout = () => { session.clear(); setUser(null) }
  return (
    <Routes>
      <Route path="/" element={<Home user={user} onLogout={logout} />} />
      <Route path="/t/:tripId/*" element={<TripPage user={user} onLogout={logout} />} />
      <Route path="/admin" element={allowed(user, 'create') ? <Admin user={user} /> : <Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
