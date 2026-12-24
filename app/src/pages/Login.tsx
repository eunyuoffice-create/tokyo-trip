import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api, ApiError, session, type User } from '../api'
import { isDemo } from '../demo'
import { dateRange } from '../util'

const loginError = (e: unknown) => {
  const { code, message } = e as ApiError
  return code === 'pin' ? '닉네임이나 비밀번호가 달라요' : code === 'locked' ? '여러 번 틀려서 잠겼어요. 10분 뒤에 다시 하거나 관리자에게 새 비밀번호를 부탁하세요.'
    : code === 'offline' ? '인터넷 연결이 필요해요 (처음 로그인할 때만)' : message
}

/* 초대 링크(/t/<여행 id>)로 왔으면 그 여행 화면, 아니면 전체 로그인 */
export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const tripId = useLocation().pathname.match(/^\/t\/([^/]+)/)?.[1]
  return tripId && !isDemo(tripId) ? <TripLogin key={tripId} tripId={tripId} onLogin={onLogin} /> : <MainLogin onLogin={onLogin} />
}

/* 닉네임 + 비밀번호 */
function LoginForm({ onLogin }: { onLogin: (u: User) => void }) {
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function login(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { const j = await api<{ token: string; user: User }>('login', { name, pin }); session.save(j.token, j.user); onLogin(j.user) }
    catch (e) { setErr(loginError(e)); setPin(''); setBusy(false) }
  }
  return <>
    <form className="card form" onSubmit={login}>
      <label>닉네임<input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={12} value={name} onChange={e => setName(e.target.value)} required /></label>
      <label>비밀번호<input autoComplete="current-password" inputMode="numeric" type="password" maxLength={8} value={pin} onChange={e => setPin(e.target.value)} required /></label>
      <button className="btn primary" disabled={busy || !name.trim() || pin.length < 4}>{busy ? '확인 중…' : '들어가기'}</button>
      <p className="muted small">닉네임과 비밀번호는 여행을 만든 사람이 알려 드려요.</p>
    </form>
    {err && <p className="error">{err}</p>}
  </>
}

type TripIntro = { trip: { title: string; start: string; end: string } }
function TripLogin({ tripId, onLogin }: { tripId: string; onLogin: (u: User) => void }) {
  const [t, setT] = useState<TripIntro | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { api<TripIntro>('tripLogin', { tripId }).then(setT).catch((e: ApiError) => setErr(e.code === 'no_trip' ? '없는 여행이에요. 링크를 다시 확인해 주세요.' : loginError(e))) }, [tripId])
  return (
    <div className="page narrow">
      {t && <p className="muted">{dateRange(t.trip.start, t.trip.end)}</p>}
      <h1 className="login-title">{t ? t.trip.title : '여행 노트'}</h1>
      {err ? <><p className="error">{err}</p><p className="small login-alt"><Link to="/" className="muted">처음 화면으로</Link></p></> : <LoginForm onLogin={onLogin} />}
    </div>
  )
}

function MainLogin({ onLogin }: { onLogin: (u: User) => void }) {
  const [ready, setReady] = useState(true)   // 계정이 있는지. 처음 설정할 때만 false
  const [legacy, setLegacy] = useState<string[] | null>(null)
  const [imp, setImp] = useState({ admin: '', sitePw: '' })
  const [done2, setDone2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [boot, setBoot] = useState({ name: '', pin: '', sitePw: '' })

  useEffect(() => {
    start()
  }, [])
  function start() {
    return api<{ ready: boolean; legacy?: string[] }>('start').then(j => { setReady(j.ready); setLegacy(j.legacy || null) })
      .catch((e: ApiError) => setErr(e.code === 'offline' ? '인터넷 연결이 필요해요 (처음 로그인할 때만)' : e.message))
  }
  async function importLegacy(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { const j = await api<{ writes: number }>('migrateLegacy', imp); setDone2(`가져왔어요 (${j.writes}건). 이제 원래 비밀번호로 들어가세요.`); await start() }
    catch (e) { setErr((e as ApiError).code === 'site_pw' ? '사이트 비밀번호가 달라요' : (e as Error).message) }
    finally { setBusy(false) }
  }

  const done = (j: { token: string; user: User }) => { session.save(j.token, j.user); onLogin(j.user) }
  async function bootstrap(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { done(await api('bootstrap', boot)) }
    catch (e) { setErr((e as ApiError).code === 'site_pw' ? '사이트 비밀번호가 달라요' : (e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="page narrow">
      <h1 className="login-title">여행 노트</h1>
      {done2 && <div className="sync">{done2}</div>}
      {!ready && legacy ? (
        <form className="card form" onSubmit={importLegacy}>
          <p className="muted">기존 도쿄 여행 데이터가 있어요. 새 구조로 가져올게요. 멤버 비밀번호는 그대로예요.</p>
          <div className="label">관리자</div>
          <div className="chips wrap">{legacy.map(n => <button type="button" key={n} className="chip" aria-pressed={imp.admin === n} onClick={() => setImp({ ...imp, admin: n })}>{n}</button>)}</div>
          <label>사이트 입장 비밀번호<input type="password" value={imp.sitePw} onChange={e => setImp({ ...imp, sitePw: e.target.value })} required /></label>
          <button className="btn primary" disabled={busy || !imp.admin}>{busy ? '가져오는 중…' : '도쿄 데이터 가져오기'}</button>
        </form>
      ) : !ready ? (
        <form className="card form" onSubmit={bootstrap}>
          <p className="muted">처음이에요. 관리자 계정을 만들어 주세요.</p>
          <label>닉네임<input value={boot.name} onChange={e => setBoot({ ...boot, name: e.target.value })} maxLength={12} required /></label>
          <label>비밀번호 (숫자 4~8자리)<input inputMode="numeric" pattern="\d{4,8}" type="password" value={boot.pin} onChange={e => setBoot({ ...boot, pin: e.target.value })} required /></label>
          <label>사이트 입장 비밀번호<input type="password" value={boot.sitePw} onChange={e => setBoot({ ...boot, sitePw: e.target.value })} /></label>
          <button className="btn primary" disabled={busy}>관리자로 시작</button>
        </form>
      ) : (
        <LoginForm onLogin={onLogin} />
      )}
      {err && <p className="error">{err}</p>}
      {err === '사이트 입장 비밀번호가 필요해요' && <a className="btn" href="/__gate?next=/">사이트 비밀번호 입력</a>}
    </div>
  )
}
