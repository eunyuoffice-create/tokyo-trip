// 초대 링크로 온 사람의 참가 신청: 신청하는 쪽 화면 + 받아 주는 쪽 줄
import { useState } from 'react'
import { api, type ApiError } from '../api'
import type { Join } from '../useList'
import { dateRange } from '../util'
import { useToast } from './Sheet'

export function JoinAsk({ tripId, err, onReload }: { tripId: string; err: ApiError; onReload: () => Promise<void> }) {
  const toast = useToast(), [busy, setBusy] = useState(false)
  const d = err.data as { trip?: { title: string; start: string; end: string }; asked?: boolean } | undefined
  const go = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); await onReload() } catch (e) { toast((e as ApiError).offline ? '인터넷 연결이 필요해요' : (e as Error).message) } finally { setBusy(false) } }
  return <>
    {d?.trip && <><p className="muted">{dateRange(d.trip.start, d.trip.end)}</p><h1 className="login-title">{d.trip.title}</h1></>}
    <div className="card form">
      {d?.asked ? <>
        <b>참가 신청을 보냈어요</b><p className="muted small">여행을 만든 사람이 수락하면 이 화면이 여행으로 바뀌어요. 급하면 직접 알려 주세요.</p>
        <button type="button" className="btn" disabled={busy} onClick={() => go(async () => {})}>{busy ? '확인 중…' : '수락됐는지 확인'}</button>
      </> : <>
        <b>아직 이 여행의 멤버가 아니에요</b><p className="muted small">참가 신청을 보내면 여행을 만든 사람이 수락한 뒤에 볼 수 있어요.</p>
        <button type="button" className="btn primary" disabled={busy} onClick={() => go(() => api('join', { tripId }))}>참가 신청하기</button>
      </>}
    </div>
  </>
}

export function JoinBar({ tripId, joins, onDone }: { tripId: string; joins: Join[]; onDone: () => void }) {
  const toast = useToast(), [busy, setBusy] = useState('')
  async function reply(j: Join, ok: boolean) {
    setBusy(j.id)
    try { await api('joinReply', { tripId, userId: j.id, ok }); toast(ok ? `${j.name} 님이 여행에 들어왔어요` : `${j.name} 님의 신청을 거절했어요`) }
    catch (e) { toast((e as ApiError).offline ? '인터넷 연결이 필요해요' : (e as Error).message) }
    setBusy(''); onDone()
  }
  return <div className="join-bar" role="region" aria-label="참가 신청">{joins.map(j => <div key={j.id} className="row">
    <span><b>{j.name}</b> 님이 참가하고 싶어 해요</span>
    <span className="acts"><button type="button" className="btn sm" disabled={!!busy} onClick={() => reply(j, false)}>거절</button><button type="button" className="btn sm primary" disabled={!!busy} onClick={() => reply(j, true)}>수락</button></span>
  </div>)}</div>
}
