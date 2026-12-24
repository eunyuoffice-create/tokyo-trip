// 여행 정보·여행자 입력칸 (관리 화면의 새 여행·수정, 여행 화면의 [여행 수정]). 관리자만
import { useState } from 'react'
import { api, ApiError, cache, contentKey, session, tripRights, type Trip, type User } from '../api'
import { AlertBox, ArmButton, Sheet } from './Sheet'

export type Draft = { id?: string; title: string; country: string; city: string; start: string; end: string; currency: string; members: string[] }
export type NewUser = { name: string; pin: string }
const CURRENCIES = ['KRW', 'JPY', 'CNY', 'USD', 'EUR', 'TWD', 'THB', 'VND', 'HKD']
export const draftOf = (t: Trip): Draft => ({ id: t.id, title: t.title, country: t.country, city: t.city, start: t.start, end: t.end, currency: t.currency, members: t.members.filter(m => !m.out).map(m => m.id) })
export const createUser = ({ name, pin }: NewUser) => {
  if (!name.trim() || !/^\d{4,8}$/.test(pin)) return Promise.reject(new Error('닉네임과 숫자 4~8자리 비밀번호를 넣어주세요'))
  return api<{ user: User }>('admin.createUser', { name, pin }).then(j => j.user)
}
export const saveTrip = (draft: Draft) => draft.start && draft.end && draft.end < draft.start
  ? Promise.reject(new Error('끝나는 날이 시작하는 날보다 빨라요')) : api<{ trip: Trip }>('admin.saveTrip', { trip: draft }).then(j => j.trip)

export function TripFields({ draft, onChange, users, trip, onAddUser, info = true, people = true }: {
  info?: boolean; people?: boolean   // 허락된 항목만 보임
  draft: Draft; onChange: (d: Draft) => void; users: User[]; trip?: Trip; onAddUser: (u: NewUser) => Promise<boolean>   // 이미 있는 닉네임이면 ApiError('name_taken') 를 던짐
}) {
  const [nu, setNu] = useState<NewUser>({ name: '', pin: '' })
  const [taken, setTaken] = useState(''), admin = !!session.user?.admin
  const add = () => onAddUser(nu).then(ok => { if (ok) setNu({ name: '', pin: '' }) }).catch((e: ApiError) => setTaken(e.message))
  const toggle = (id: string) => onChange({ ...draft, members: draft.members.includes(id) ? draft.members.filter(x => x !== id) : [...draft.members, id] })
  const removed = (trip?.members || []).filter(m => !m.out && !draft.members.includes(m.id))
  return <>
    {info && <>
      <label>여행 이름<input value={draft.title} onChange={e => onChange({ ...draft, title: e.target.value })} placeholder="예: 상하이 먹방" required maxLength={40} /></label>
      <div className="row2">
        <label>나라<input value={draft.country} onChange={e => onChange({ ...draft, country: e.target.value })} placeholder="중국" /></label>
        <label>도시<input value={draft.city} onChange={e => onChange({ ...draft, city: e.target.value })} placeholder="상하이" /></label>
      </div>
      <div className="row2">
        <label>시작<input type="date" className={draft.start ? '' : 'nodate'} value={draft.start} onChange={e => onChange({ ...draft, start: e.target.value })} /></label>
        <label>끝<input type="date" className={draft.end ? '' : 'nodate'} min={draft.start || undefined} value={draft.end} onChange={e => onChange({ ...draft, end: e.target.value })} /></label>
      </div>
      <label>현지 통화<select value={draft.currency} onChange={e => onChange({ ...draft, currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
    </>}
    {people && <div>
        <div className="label">여행자 · {admin ? draft.members.length : new Set([...draft.members, session.user?.id]).size}명</div>
        <div className="chips wrap">
          {!admin && <button type="button" className="chip" aria-pressed="true" disabled>{session.user?.name} (나)</button>}
          {users.map(u => <button type="button" key={u.id} className="chip" aria-pressed={draft.members.includes(u.id)} onClick={() => toggle(u.id)}>{u.name}</button>)}
        </div>
        {removed.length > 0 && <p className="error small">{removed.map(m => m.name).join(', ')} 님은 저장하면 이 여행에 못 들어와요. 지금까지의 지출·메모는 남고, 다시 넣으면 그대로 이어져요.</p>}
        <div className="label">{admin ? '목록에 없는 사람 바로 등록' : '새 사람 추가'}</div>
        <div className="row2">
          <input aria-label="새 여행자 닉네임" placeholder="닉네임" value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} maxLength={12} />
          <input aria-label="새 여행자 비밀번호" placeholder="비밀번호 숫자 4~8" inputMode="numeric" value={nu.pin} onChange={e => setNu({ ...nu, pin: e.target.value })} maxLength={8} />
        </div>
        <button type="button" className="btn sm" onClick={add}>+ 등록하고 여행자로 추가</button>
        <p className="muted small">닉네임과 비밀번호를 본인에게 알려 주세요. 그대로 입력해서 들어와요.</p>
        {taken && <AlertBox title={`'${nu.name.trim()}' 닉네임이 이미 있어요`} onClose={() => setTaken('')}>{taken}</AlertBox>}
      </div>}
  </>
}

export async function deleteTrip(id: string) {
  await api('admin.deleteTrip', { tripId: id })
  cache.del(contentKey(id)); cache.del('v2_list_' + id)
  const me = cache.get<{ trips: Trip[] }>('v2_me'); if (me) cache.set('v2_me', { ...me, trips: me.trips.filter(t => t.id !== id) })
}
export function DeleteTrip({ onDelete }: { onDelete: () => void }) {
  return <div className="del-trip"><p className="muted small">지우면 여행자 모두의 목록에서 사라지고 링크도 안 열려요. 관리 화면에서 되살릴 수 있어요.</p>
    <ArmButton label="여행 삭제" armedLabel="한 번 더 누르면 삭제" onConfirm={onDelete} /></div>
}

/* 초대 링크 = 여행 주소 그대로. 등록된 여행자가 열면 닉네임 + 비밀번호로 들어감 */
const inviteUrl = (id: string) => `${location.origin}/t/${id}`
export function Invite({ id }: { id: string }) {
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

/* 여행 화면에서 바로 고치기 */
export function TripSheet({ trip, users, onClose, onSaved, onDeleted, onUser }: { trip: Trip; users: User[]; onClose: () => void; onSaved: () => void; onDeleted: () => void; onUser: (u: User) => void }) {
  const [draft, setDraft] = useState(() => draftOf(trip)), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const me = session.user!, r = tripRights(me, trip)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await saveTrip(draft); onSaved() } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return <Sheet title={r.info ? '여행 수정' : '멤버 추가·빼기'} onClose={onClose} footer={<div className="actions">{err && <p className="error small grow">{err}</p>}<button type="submit" form="trip-form" className="btn primary grow" disabled={busy}>저장</button></div>}>
    <form id="trip-form" className="form" onSubmit={submit}>
      <TripFields draft={draft} onChange={setDraft} users={users.filter(u => me.admin || u.id !== me.id)} trip={trip} info={r.info} people={r.people} onAddUser={async u => {
        setErr(''); try { const x = await createUser(u); onUser(x); setDraft(d => ({ ...d, members: [...d.members, x.id] })); return true } catch (e) { if ((e as ApiError).code === 'name_taken') throw e; setErr((e as Error).message); return false }
      }} />
      <div><div className="label">초대 링크</div><Invite id={trip.id} /></div>
      {me.admin && <DeleteTrip onDelete={() => { setErr(''); deleteTrip(trip.id).then(onDeleted).catch((e: Error) => setErr(e.message)) }} />}
    </form>
  </Sheet>
}
