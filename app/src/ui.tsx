import type { ApiError } from './api'

/* 연결 상태 한 줄: 서버에 못 닿으면 저장해 둔 내용을 보여 주고 있다고 알림 */
export function SyncLine({ err, at }: { err: ApiError | null; at?: number }) {
  if (!err) return null
  const when = at ? new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  return <div className={'sync' + (err.offline ? '' : ' bad')}>
    {err.code === 'offline' ? `연결 안 됨 · 저장된 내용${when ? ` (${when})` : ''}` : `${err.message}${err.offline && when ? ` · 저장된 내용 (${when})` : ''}`}
  </div>
}

export const GearIcon = () => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></svg>
