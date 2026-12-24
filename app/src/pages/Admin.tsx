import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { dateRange } from '../util'
import { allowed, api, ApiError, session, type Can, type Trip, type User } from '../api'
import { createUser, DeleteTrip, deleteTrip, draftOf, Invite, saveTrip, TripFields, type Draft, type NewUser } from '../components/TripForm'

const empty: Draft = { title: '', country: '', city: '', start: '', end: '', currency: 'KRW', members: [] }

const CANS: [keyof Can, string][] = [['create', '새 여행 만들기'], ['edit', '여행 수정'], ['members', '멤버 추가']]

/* 관리자: 여행·사람 관리. '새 여행 만들기'만 허락받은 사람에겐 만들기 화면만 보임 */
export default function Admin({ user }: { user: User }) {
  const admin = user.admin
  const [users, setUsers] = useState<User[]>([])
  const [trips, setTrips] = useState<Trip[]>([])
  const [gone, setGone] = useState<Trip[]>([])
  const [msg, setMsg] = useState('')
  const [nu, setNu] = useState({ name: '', pin: '' })
  const [params] = useSearchParams()
  const blank = (): Draft => ({ ...empty, members: session.user ? [session.user.id] : [] })   // 만드는 사람은 미리 골라 둠 (안 가면 눌러서 빼기)
  const [draft, setDraft] = useState<Draft | null>(() => params.get('new') || !admin ? blank() : null)
  const [made, setMade] = useState<Trip | null>(null)

  const load = useCallback(() => api<{ trips: Trip[]; users: User[]; deletedTrips?: Trip[] }>('me').then(j => { setTrips(j.trips); setGone(j.deletedTrips || []); setUsers(u => j.users || u) }).catch((e: ApiError) => setMsg(e.message)), [])
  useEffect(() => { load() }, [load])
  const run = async (p: Promise<unknown>, ok: string) => { setMsg(''); try { await p; setMsg(ok); await load(); return true } catch (e) { setMsg((e as Error).message); return false } }

  /* 여행 폼에서: 이미 있는 닉네임이면 폼이 알림창으로 보여 주게 그대로 던짐 */
  const addTraveler = async (u: NewUser) => { let taken: unknown; const ok = await addUser(u, e => { taken = e }); if (taken) { setMsg(''); throw taken } return ok }
  const addUser = (u: NewUser, onTaken?: (e: unknown) => void) => run(createUser(u).catch(e => { if (e.code === 'name_taken') onTaken?.(e); throw e }).then(x => {
    if (!admin) setUsers(a => [...a, x])   // 전체 목록을 못 받는 사람: 방금 등록한 사람만 보임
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
  const toggleCan = (u: User, k: keyof Can, label: string) => { const on = !u.can?.[k]; run(api('admin.setCan', { userId: u.id, can: { ...u.can, [k]: on } }), `${u.name} 님 '${label}' ${on ? '허락했어요' : '권한을 껐어요'}`) }
  const edit = (t: Trip) => { setMade(null); setDraft(draftOf(t)); window.scrollTo(0, 0) }

  return (
    <div className="page">
      <header className="top"><div><Link to="/" className="back">← 내 여행</Link><h1>{admin ? '관리' : '새 여행'}</h1></div></header>
      {msg && <div className="sync">{msg}</div>}

      {admin && <h2 className="sec-h">여행</h2>}
      {made && <div className="card form">
        <b>{made.title} 여행을 만들었어요</b>
        <p className="muted small">이 링크를 친구에게 보내세요. 여행자로 넣은 사람은 로그인하면 바로 들어오고, 다른 사람은 참가 신청을 보내요. 신청은 여행 화면에서 수락해요.</p>
        <Invite id={made.id} />
        <Link className="btn primary" to={`/t/${made.id}`}>일정 짜러 가기</Link>
      </div>}
      {!draft && <button className="btn primary" onClick={() => { setMade(null); setDraft(blank()) }}>+ 새 여행</button>}
      {draft && (
        <form className="card form" onSubmit={submitTrip}>
          <TripFields draft={draft} onChange={setDraft} users={users.filter(u => admin || u.id !== user.id)} trip={trips.find(t => t.id === draft.id)} people={allowed(user, 'members')} onAddUser={addTraveler} />
          {!allowed(user, 'members') && <p className="muted small">여행을 만든 뒤 초대 링크를 보내면 친구가 참가 신청을 해요.</p>}
          <div className="row2">
            {admin ? <button type="button" className="btn" onClick={() => setDraft(null)}>취소</button> : <Link to="/" className="btn">취소</Link>}
            <button className="btn primary">저장</button>
          </div>
          {draft.id && <DeleteTrip onDelete={() => { const id = draft.id!; run(deleteTrip(id).then(() => setDraft(null)), '여행을 지웠어요. 아래 [지운 여행]에서 되살릴 수 있어요') }} />}
        </form>
      )}
      {admin && <><div className="list">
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
          <label>닉네임<input value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} maxLength={12} required /></label>
          <label>비밀번호 (숫자 4~8)<input inputMode="numeric" pattern="\d{4,8}" value={nu.pin} onChange={e => setNu({ ...nu, pin: e.target.value })} required /></label>
        </div>
        <button className="btn primary">+ 계정 만들기</button>
      </form>}
      <div className="list">
        {users.map(u => (
          <div key={u.id} className="card">
            <div className="row">
              <div><b>{u.name}</b>{u.admin && <span className="tag">관리자</span>}</div>
              <button className="btn sm" onClick={() => resetPin(u)}>비밀번호 바꾸기</button>
            </div>
            {!u.admin && <div className="cans" role="group" aria-label={`${u.name} 권한`}><span className="muted small">허락</span>
              {CANS.map(([k, label]) => <button key={k} type="button" className="chip" aria-pressed={!!u.can?.[k]} onClick={() => toggleCan(u, k, label)}>{label}</button>)}</div>}
          </div>
        ))}
      </div>
      <p className="hint">허락한 일은 그 사람이 함께 가는 여행에서만 돼요. 여행 삭제, 비밀번호 바꾸기, 권한 주기는 관리자만 할 수 있어요.</p></>}
    </div>
  )
}
