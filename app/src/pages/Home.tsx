import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { allowed, api, ApiError, cache, type Trip, type User } from '../api'
import { DEMO } from '../demo'
import { GearIcon, SyncLine } from '../ui'
import { AccountSheet } from '../components/Account'
import { dateRange, dday, todayLocal } from '../util'

type Me = { trips: Trip[]; at: number }

export default function Home({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [me, setMe] = useState<Me | null>(() => cache.get<Me>('v2_me') || fromContentCache())
  const [err, setErr] = useState<ApiError | null>(null)

  const [acct, setAcct] = useState(false)
  const closeAcct = useCallback(() => setAcct(false), [])

  const load = useCallback(() => {
    api<{ trips: Trip[] }>('me')
      .then(j => { const next = { trips: j.trips, at: Date.now() }; setMe(next); cache.set('v2_me', next); setErr(null) })
      .catch((e: ApiError) => { if (e.code === 'auth') onLogout(); else setErr(e) })
  }, [onLogout])
  useEffect(load, [load])

  const today = todayLocal()
  const trips = me?.trips || []
  const upcoming = trips.filter(t => !t.end || t.end >= today).sort((a, b) => a.start.localeCompare(b.start))
  const past = trips.filter(t => t.end && t.end < today)

  return (
    <div className="page">
      <header className="top">
        <h1>내 여행</h1>
        <div className="top-r">
          {user.admin && <Link className="btn ghost sm" to="/admin">관리</Link>}
          <button type="button" className="mebtn" aria-label="내 설정" onClick={() => setAcct(true)}>{user.name}<GearIcon /></button>
        </div>
      </header>
      <SyncLine err={err} at={me?.at} />
      {acct && <AccountSheet user={user} onSaved={() => { closeAcct(); load() }} onLogout={onLogout} onClose={closeAcct} />}
      {!me && !err && <p className="muted">불러오는 중…</p>}
      {allowed(user, 'create') && <Link className="btn primary new-trip" to="/admin?new=1">+ 새 여행 만들기</Link>}
      {me && trips.length === 0 && <div className="card empty">아직 여행이 없어요.{allowed(user, 'create') ? ' 위에서 첫 여행을 만들어 보세요.' : ' 관리자에게 추가를 부탁하세요.'}</div>}
      {upcoming.length > 0 && <Section title="다가오는 여행" trips={upcoming} today={today} />}
      {past.length > 0 && <Section title="지난 여행" trips={past} today={today} />}
      <section>
        <h2 className="sec-h">처음이세요?</h2>
        <Link to={`/t/${DEMO}`} className="card trip-card demo-card">
          <div className="trip-title">예시 여행 구경하기</div>
          <div className="trip-members">일정·맛집·메모·정산이 어떻게 보이는지 눌러 보세요. 고쳐도 저장되지 않아요.</div>
        </Link>
      </section>
    </div>
  )
}

/* 목록을 한 번도 못 받았는데 오프라인이면: 열어 봤던 여행(저장된 내용)으로 목록을 만든다 */
function fromContentCache(): Me | null {
  const trips: Trip[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (k.startsWith('v2_content_')) { const c = cache.get<{ trip: Trip }>(k); if (c?.trip) trips.push(c.trip) }
    }
  } catch { /* 저장소 못 씀 */ }
  return trips.length ? { trips, at: 0 } : null
}

function Section({ title, trips, today }: { title: string; trips: Trip[]; today: string }) {
  return (
    <section>
      <h2 className="sec-h">{title}</h2>
      <div className="grid">
        {trips.map(t => (
          <Link key={t.id} to={`/t/${t.id}`} className="card trip-card">
            <div className="trip-city">{[t.country, t.city].filter(Boolean).join(' · ')}</div>
            <div className="trip-title">{t.title}</div>
            <div className="trip-meta">
              <span>{dateRange(t.start, t.end)}</span>
              {dday(t.start, t.end, today) && <span className="dday">{dday(t.start, t.end, today)}</span>}
            </div>
            <div className="trip-members">{t.members.filter(m => !m.out).map(m => m.name).join(', ')}{t.joined === false && <span className="tag">멤버 아님</span>}</div>
          </Link>
        ))}
      </div>
    </section>
  )
}
