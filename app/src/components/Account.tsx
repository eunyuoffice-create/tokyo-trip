// 내 여행 목록의 [내 이름 ⚙]: 내 닉네임·비밀번호 바꾸기, 로그아웃
import { useState } from 'react'
import { api, ApiError, type User } from '../api'
import { pendingCount } from '../outbox'
import { ArmButton, Sheet, useToast } from './Sheet'

export function LogoutButton({ onLogout }: { onLogout: () => void }) {
  const n = pendingCount()
  return n > 0 ? <ArmButton className="btn" label="로그아웃" armedLabel={`보내지 않은 수정 ${n}개가 있어요 · 그래도 로그아웃`} onConfirm={onLogout} />
    : <button type="button" className="btn" onClick={onLogout}>로그아웃</button>
}

export function AccountSheet({ user, onSaved, onLogout, onClose }: { user: User; onSaved: () => void; onLogout: () => void; onClose: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ name: user.name, newPin: '', again: '', pin: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const up = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const renamed = f.name.trim() !== user.name, changed = renamed || !!f.newPin
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    if (f.newPin && !/^\d{4,8}$/.test(f.newPin)) { setErr('새 비밀번호는 숫자 4~8자리로 해 주세요'); return }
    if (f.newPin !== f.again) { setErr('새 비밀번호 두 칸이 서로 달라요'); return }
    setBusy(true)
    try { await api('account', { pin: f.pin, name: f.name, newPin: f.newPin }); toast(renamed && f.newPin ? '닉네임과 비밀번호를 바꿨어요' : renamed ? '닉네임을 바꿨어요' : '비밀번호를 바꿨어요'); onSaved() }
    catch (e) {
      const { code, message, offline } = e as ApiError
      setErr(code === 'pin' ? '지금 비밀번호가 달라요' : code === 'locked' ? '여러 번 틀려서 잠겼어요. 10분 뒤에 다시 해 주세요.' : offline ? '인터넷 연결이 필요해요' : message); up({ pin: '' }); setBusy(false)
    }
  }
  return <Sheet title="내 설정" onClose={onClose}>
    <form className="form" onSubmit={submit}>
      <label>닉네임<input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={12} value={f.name} onChange={e => up({ name: e.target.value })} required /></label>
      <div className="row2">
        <label>새 비밀번호<input type="password" autoComplete="new-password" inputMode="numeric" maxLength={8} placeholder="숫자 4~8자리" value={f.newPin} onChange={e => up({ newPin: e.target.value })} /></label>
        <label>한 번 더<input type="password" autoComplete="new-password" inputMode="numeric" maxLength={8} value={f.again} onChange={e => up({ again: e.target.value })} /></label>
      </div>
      <p className="muted small">비밀번호를 안 바꾸려면 비워 두세요. 닉네임을 바꾸면 다음부터 새 닉네임으로 들어와요.</p>
      {changed && <label>지금 비밀번호 (확인)<input type="password" autoComplete="current-password" inputMode="numeric" maxLength={8} value={f.pin} onChange={e => up({ pin: e.target.value })} required /></label>}
      {err && <p className="error small">{err}</p>}
      <button className="btn primary" disabled={busy || !changed || !f.name.trim() || f.pin.length < 4}>바꾸기</button>
    </form>
    <div className="list menu acct-out"><LogoutButton onLogout={onLogout} /></div>
  </Sheet>
}
