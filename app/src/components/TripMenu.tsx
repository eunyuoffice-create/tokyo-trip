// 여행 화면 머리글에서 여는 시트 두 개: 여행 이름 → 내 여행 목록, 내 이름 ⚙ → 설정
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, cache, type Trip, type User } from '../api'
import { DEMO, isDemo } from '../demo'
import { pendingCount } from '../outbox'
import { dateRange } from '../util'
import { ArmButton, Sheet } from './Sheet'

export function TripsSheet({ current, user, onClose }: { current: string; user: User; onClose: () => void }) {
  const [trips, setTrips] = useState<Trip[] | null>(() => cache.get<{ trips: Trip[] }>('v2_me')?.trips || null)
  useEffect(() => { let on = true; api<{ trips: Trip[] }>('me').then(j => { cache.set('v2_me', { trips: j.trips, at: Date.now() }); if (on) setTrips(j.trips) }).catch(() => { if (on) setTrips(x => x || []) }); return () => { on = false } }, [])
  return <Sheet title="내 여행" onClose={onClose}>
    <div className="list menu">
      {!trips && <p className="muted">불러오는 중…</p>}
      {trips?.map(t => <Link key={t.id} to={`/t/${t.id}`} onClick={onClose} className="card row" aria-current={t.id === current ? 'page' : undefined}>
        <span><b>{t.title}</b><small className="muted">{dateRange(t.start, t.end)}</small></span>{t.id === current && <span className="tag">보는 중</span>}</Link>)}
      <Link to="/" className="btn">여행 목록 화면으로</Link>
      {!isDemo(current) && <Link to={`/t/${DEMO}`} onClick={onClose} className="btn">예시 여행 보기</Link>}
      {user.admin && <Link to="/admin?new=1" className="btn">+ 새 여행 만들기</Link>}
    </div>
  </Sheet>
}

export function SettingsSheet({ trip, user, onEdit, onLogout, onClose }: { trip: Trip; user: User; onEdit: () => void; onLogout: () => void; onClose: () => void }) {
  const n = pendingCount()
  return <Sheet title="설정" onClose={onClose}>
    <dl className="kv"><dt>내 이름</dt><dd>{user.name}{user.admin && <span className="tag">관리자</span>}</dd><dt>여행자</dt><dd>{trip.members.filter(m => !m.out).map(m => m.name).join(', ') || '없음'}</dd></dl>
    <div className="list menu">
      {user.admin && !isDemo(trip.id) && <button type="button" className="btn" onClick={onEdit}>여행 수정 (이름·날짜·인원)</button>}
      {user.admin && <Link to="/admin" className="btn">초대 링크·계정 관리</Link>}
      <Link to="/" className="btn">내 여행 목록</Link>
      {n > 0 ? <ArmButton className="btn" label="로그아웃" armedLabel={`보내지 않은 수정 ${n}개가 있어요 · 그래도 로그아웃`} onConfirm={onLogout} />
        : <button type="button" className="btn" onClick={onLogout}>로그아웃</button>}
    </div>
  </Sheet>
}
