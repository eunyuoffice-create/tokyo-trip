import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { dateRange } from '../util'
import { api, ApiError, session, type Trip, type User } from '../api'
import { createUser, DeleteTrip, deleteTrip, draftOf, saveTrip, TripFields, type Draft, type NewUser } from '../components/TripForm'

const empty: Draft = { title: '', country: '', city: '', start: '', end: '', currency: 'KRW', members: [] }

/* 초대 링크 = 여행 주소 그대로. 등록된 여행자가 열면 이름 + 개인 비밀번호로 들어감 */
const inviteUrl = (id: string) => `${location.origin}/t/${id}`
function Invite({ id }: { id: string }) {
  const [msg, setMsg] = useState('')
  async function copy(e: React.MouseEvent<HTMLButtonElement>) {
    const inp = e.currentTarget.parentElement?.querySelector('input')
    try { await navigator.clipboard.writeText(inviteUrl(id)); setMsg('복사했어요') }
    catch { inp?.focus(); inp?.select(); setMsg('길게 눌러 복사하세요') }   // http(로컬 IP)에서는 자동 복사가 막힘
    setTimeout(() => setMsg(''), 2500)
  }
  return <div className="invite">
    <input readOnly aria-label="초대 링크" value={inviteUrl(id)} onFocus={e => e.target.select()} />
    <button type="button" className="btn sm" onClick={copy}>{msg || '링크 복사'}</button>
  </div>
}

export default function Admin() {
  const [users, setUsers] = useState<User[]>([])
  const [trips, setTrips] = useState<Trip[]>([])
  const [gone, setGone] = useState<Trip[]>([])
  const [msg, setMsg] = useState('')
  const [nu, setNu] = useState({ name: '', pin: '' })
  const [params] = useSearchParams()
  const blank = (): Draft => ({ ...empty, members: session.user ? [session.user.id] : [] })   // 만드는 사람은 미리 골라 둠 (안 가면 눌러서 빼기)
  const [draft, setDraft] = useState<Draft | null>(() => params.get('new') ? blank() : null)
  const [made, setMade] = useState<Trip | null>(null)

  const load = useCallback(() => api<{ trips: Trip[]; users: User[]; deletedTrips?: Trip[] }>('me').then(j => { setTrips(j.trips); setGone(j.deletedTrips || []); setUsers(j.users || []) }).catch((e: ApiError) => setMsg(e.message)), [])
  useEffect(() => { load() }, [load])
  const run = async (p: Promise<unknown>, ok: string) => { setMsg(''); try { await p; setMsg(ok); await load(); return true } catch (e) { setMsg((e as Error).message); return false } }

  const addUser = (u: NewUser) => run(createUser(u).then(x => {
    setDraft(d => d && { ...d, members: [...d.members, x.id] })   // 여행을 만들거나 고치는 중이면 바로 여행자로
  }), `${u.name} 님 계정을 만들었어요. 비밀번호를 본인에게 알려 주세요.`)
  async function resetPin(u: User) {
    const pin = prompt(`${u.name} 님의 새 비밀번호 (숫자 4~8자리)`)   // 관리자 화면 전용, 드물게 씀
    if (pin) await run(api('admin.setPin', { userId: u.id, pin }), '비밀번호를 바꿨어요')
  }
  async function submitTrip(e: React.FormEvent) {
    e.preventDefault(); if (!draft) return
    await run(saveTrip(draft).then(t => { if (!draft.id) setMade(t); setDraft(null) }), '여행을 저장했어요')
  }
  const edit = (t: Trip) => { setMade(null); setDraft(draftOf(t)); window.scrollTo(0, 0) }

  return (
    <div className="page">
      <header className="top"><div><Link to="/" className="back">← 내 여행</Link><h1>관리</h1></div></header>
      {msg && <div className="sync">{msg}</div>}

      <h2 className="sec-h">여행</h2>
      {made && <div className="card form">
        <b>{made.title} 여행을 만들었어요</b>
        <p className="muted small">이 링크를 여행자에게 보내세요. 자기 이름을 고르고 비밀번호를 넣으면 들어와요.</p>
        <Invite id={made.id} />
        <Link className="btn primary" to={`/t/${made.id}`}>일정 짜러 가기</Link>
      </div>}
      {!draft && <button className="btn primary" onClick={() => { setMade(null); setDraft(blank()) }}>+ 새 여행</button>}
      {draft && (
        <form className="card form" onSubmit={submitTrip}>
          <TripFields draft={draft} onChange={setDraft} users={users} trip={trips.find(t => t.id === draft.id)} onAddUser={addUser} />
          <div className="row2">
            <button type="button" className="btn" onClick={() => setDraft(null)}>취소</button>
            <button className="btn primary">저장</button>
          </div>
          {draft.id && <DeleteTrip onDelete={() => { const id = draft.id!; run(deleteTrip(id).then(() => setDraft(null)), '여행을 지웠어요. 아래 [지운 여행]에서 되살릴 수 있어요') }} />}
        </form>
      )}
      <div className="list">
        {trips.map(t => (
          <div key={t.id} className="card">
           <div className="row">
            <div><b>{t.title}</b><div className="muted small">{dateRange(t.start, t.end)} · {t.members.filter(m => !m.out).map(m => m.name).join(', ') || '멤버 없음'}</div></div>
            <button className="btn sm" onClick={() => edit(t)}>수정</button>
           </div>
           <Invite id={t.id} />
          </div>
        ))}
      </div>

      {gone.length > 0 && <details className="card xdet gone"><summary><b>지운 여행 {gone.length}개</b><i className="chev" /></summary>
        {gone.map(t => <div key={t.id} className="row"><div><b>{t.title}</b><div className="muted small">{dateRange(t.start, t.end)}</div></div>
          <button type="button" className="btn sm" onClick={() => run(api('admin.restoreTrip', { tripId: t.id }), '여행을 되살렸어요')}>되살리기</button></div>)}
      </details>}

      <h2 className="sec-h">사람</h2>
      {!draft && <form className="card form" onSubmit={e => { e.preventDefault(); addUser(nu).then(ok => { if (ok) setNu({ name: '', pin: '' }) }) }}>
        <div className="row2">
          <label>이름<input value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} maxLength={12} required /></label>
          <label>비밀번호 (숫자 4~8)<input inputMode="numeric" pattern="\d{4,8}" value={nu.pin} onChange={e => setNu({ ...nu, pin: e.target.value })} required /></label>
        </div>
        <button className="btn primary">+ 계정 만들기</button>
      </form>}
      <div className="list">
        {users.map(u => (
          <div key={u.id} className="card row">
            <div><b>{u.name}</b>{u.admin && <span className="tag">관리자</span>}</div>
            <button className="btn sm" onClick={() => resetPin(u)}>비밀번호 바꾸기</button>
          </div>
        ))}
      </div>
    </div>
  )
}
