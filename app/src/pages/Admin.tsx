import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError, session, type Trip, type User } from '../api'

type Draft = { id?: string; title: string; country: string; city: string; start: string; end: string; currency: string; members: string[] }
const empty: Draft = { title: '', country: '', city: '', start: '', end: '', currency: 'KRW', members: [] }
const CURRENCIES = ['KRW', 'JPY', 'CNY', 'USD', 'EUR', 'TWD', 'THB', 'VND', 'HKD']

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
  const [msg, setMsg] = useState('')
  const [nu, setNu] = useState({ name: '', pin: '' })
  const [params] = useSearchParams()
  const blank = (): Draft => ({ ...empty, members: session.user ? [session.user.id] : [] })   // 만드는 사람은 미리 골라 둠 (안 가면 눌러서 빼기)
  const [draft, setDraft] = useState<Draft | null>(() => params.get('new') ? blank() : null)
  const [made, setMade] = useState<Trip | null>(null)
  const [lockedMembers, setLocked] = useState<string[]>([])

  const load = useCallback(() => api<{ trips: Trip[]; users: User[] }>('me').then(j => { setTrips(j.trips); setUsers(j.users || []) }).catch((e: ApiError) => setMsg(e.message)), [])
  useEffect(() => { load() }, [load])
  const run = async (p: Promise<unknown>, ok: string) => { setMsg(''); try { await p; setMsg(ok); await load(); return true } catch (e) { setMsg((e as Error).message); return false } }

  async function addUser(e: React.SyntheticEvent) {
    e.preventDefault()
    const { name, pin } = nu
    if (!name.trim() || !/^\d{4,8}$/.test(pin)) { setMsg('이름과 숫자 4~8자리 비밀번호를 넣어주세요'); return }
    await run(api<{ user: User }>('admin.createUser', nu).then(j => {
      setNu({ name: '', pin: '' })
      setDraft(d => d && { ...d, members: [...d.members, j.user.id] })   // 여행을 만드는 중이면 바로 여행자로
    }), `${name} 님 계정을 만들었어요. 비밀번호를 본인에게 알려 주세요.`)
  }
  async function resetPin(u: User) {
    const pin = prompt(`${u.name} 님의 새 비밀번호 (숫자 4~8자리)`)   // 관리자 화면 전용, 드물게 씀
    if (pin) await run(api('admin.setPin', { userId: u.id, pin }), '비밀번호를 바꿨어요')
  }
  async function saveTrip(e: React.FormEvent) {
    e.preventDefault(); if (!draft) return
    if (draft.start && draft.end && draft.end < draft.start) { setMsg('끝나는 날이 시작하는 날보다 빨라요'); return }
    await run(api<{ trip: Trip }>('admin.saveTrip', { trip: draft }).then(j => { if (!draft.id) setMade(j.trip); setDraft(null) }), '여행을 저장했어요')
  }
  const edit = (t: Trip) => { setMade(null); const m = t.members.map(x => x.id); setLocked(m); setDraft({ id: t.id, title: t.title, country: t.country, city: t.city, start: t.start, end: t.end, currency: t.currency, members: m }) }
  const toggle = (id: string) => draft && setDraft({ ...draft, members: draft.members.includes(id) ? draft.members.filter(x => x !== id) : [...draft.members, id] })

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
      {!draft && <button className="btn primary" onClick={() => { setLocked([]); setMade(null); setDraft(blank()) }}>+ 새 여행</button>}
      {draft && (
        <form className="card form" onSubmit={saveTrip}>
          <label>여행 이름<input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="예: 상하이 먹방" required maxLength={40} /></label>
          <div className="row2">
            <label>나라<input value={draft.country} onChange={e => setDraft({ ...draft, country: e.target.value })} placeholder="중국" /></label>
            <label>도시<input value={draft.city} onChange={e => setDraft({ ...draft, city: e.target.value })} placeholder="상하이" /></label>
          </div>
          <div className="row2">
            <label>시작<input type="date" value={draft.start} onChange={e => setDraft({ ...draft, start: e.target.value })} /></label>
            <label>끝<input type="date" min={draft.start || undefined} value={draft.end} onChange={e => setDraft({ ...draft, end: e.target.value })} /></label>
          </div>
          <label>현지 통화<select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <div>
            <div className="label">여행자 (누른 순서대로 추가)</div>
            <div className="chips wrap">
              {users.map(u => <button type="button" key={u.id} className="chip" aria-pressed={draft.members.includes(u.id)}
                disabled={lockedMembers.includes(u.id)} onClick={() => toggle(u.id)}>{u.name}</button>)}
            </div>
            <p className="muted small">저장한 뒤에는 추가만 되고 뺄 수 없어요 (지출 기록이 얽혀 있어서).</p>
            <div className="label">목록에 없는 사람 바로 등록</div>
            <div className="row2">
              <input aria-label="새 여행자 이름" placeholder="이름" value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} maxLength={12} />
              <input aria-label="새 여행자 비밀번호" placeholder="비밀번호 숫자 4~8" inputMode="numeric" value={nu.pin} onChange={e => setNu({ ...nu, pin: e.target.value })} maxLength={8} />
            </div>
            <button type="button" className="btn sm" onClick={addUser}>+ 등록하고 여행자로 추가</button>
          </div>
          <div className="row2">
            <button type="button" className="btn" onClick={() => setDraft(null)}>취소</button>
            <button className="btn primary">저장</button>
          </div>
        </form>
      )}
      <div className="list">
        {trips.map(t => (
          <div key={t.id} className="card">
           <div className="row">
            <div><b>{t.title}</b><div className="muted small">{t.start || '날짜 미정'} · {t.members.map(m => m.name).join(', ') || '멤버 없음'}</div></div>
            <button className="btn sm" onClick={() => edit(t)}>수정</button>
           </div>
           <Invite id={t.id} />
          </div>
        ))}
      </div>

      <h2 className="sec-h">사람</h2>
      {!draft && <form className="card form" onSubmit={addUser}>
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
