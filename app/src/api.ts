// 서버 호출 + 로그인 토큰 + 오프라인 캐시(localStorage)
import { isDemo } from './demo'

export type Can = { create: boolean; edit: boolean; members: boolean }
export type User = { id: string; name: string; admin: boolean; can?: Can }
export type Member = { id: string; name: string; out?: boolean }   // out = 여행에서 뺀 사람 (번호 유지용으로 남아 있음)
export type Trip = {
  id: string; title: string; city: string; country: string; start: string; end: string
  currency: string; rate: number | null; cover: string; members: Member[]; joined?: boolean; by?: string; asks?: number   // asks = 내가 받아 줄 참가 신청 수
}
/** 관리자이거나 관리자가 허락한 일인가 (서버도 같은 규칙으로 다시 확인) */
export const allowed = (u: User, k: keyof Can) => u.admin || !!u.can?.[k]
export const tripRights = (u: User, t: Trip) => ({ info: allowed(u, 'edit') || t.by === u.id, people: allowed(u, 'members') })
export type Link = { l: string; u: string }
export type DItem = string | { k?: string; l?: string; u?: string }
export type Route = { f: string; t: string; how?: string; fq?: string; tq?: string; mode?: string; price?: string; url?: string }
export type PlanItem = {
  id: string; day: string; t?: string; ts?: string; p?: string; title?: string; pills?: string[]; big?: boolean
  d?: DItem[]; r?: Route | Route[]; links?: Link[]; images?: string[]; order?: number
  q?: string   // 지도 검색어 (지도 버튼·하루 동선)
  from?: string   // 맛집·갈 곳에서 [+ 일정]으로 넣은 것: 'food:<id>' | 'places:<id>'
}
// city·asOf: 다른 여행에서 가져온 것. city = 이 여행과 다른 도시일 때 원래 도시, asOf = 언제 정보인지 (YYYY-MM). nolib = 모아보기에 등록 안 함 (기본은 등록)
export type Food = { id: string; city?: string; asOf?: string; nolib?: boolean; a?: string; n: string; k?: string; t?: string; h?: string; closed?: string; pr?: string; s?: number; note?: string; tag?: string; q?: string; addr?: string; link?: string; links?: Link[]; order?: number }
export type Place = { id: string; th?: string[]; city?: string; asOf?: string; nolib?: boolean; g?: string; area?: string; n: string; k?: string; h?: string; res?: string; loc?: string; tag?: string; q?: string; addr?: string; link?: string; links?: Link[]; u?: boolean; order?: number }
/** 장소의 테마(오타쿠·해리포터 등, 여러 개). 지역과 따로 겹쳐서 거름 */
export const themesOf = (p: Partial<Place>): string[] => Array.isArray(p.th) ? p.th : []
/** 다녀온 후기. id = '<food|places>:<카드 id>:<멤버 번호>' */
export type Review = { id: string; s: number; text?: string; upd?: number }
export type ColName = 'plan' | 'food' | 'places'
export type Content = { v: string; me: number | null; trip: Trip; plan: PlanItem[]; food: Food[]; places: Place[]; reviews?: Review[]; areas?: string[]; placeAreas?: string[]; at: number }   // 지역 탭의 순서·빈 지역: 맛집 meta/areas, 갈 곳 meta/placeAreas

export class ApiError extends Error { code: string; offline: boolean
  data?: Record<string, unknown>
  constructor(code: string, msg?: string, offline = false, data?: Record<string, unknown>) { super(msg || code); this.code = code; this.offline = offline; this.data = data } }

const store = {
  get<T>(k: string): T | null { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) as T : null } catch { return null } },
  set(k: string, v: unknown): boolean { try { localStorage.setItem(k, JSON.stringify(v)); return true } catch { return false /* 저장 공간 없음·사생활 모드 */ } },
  del(k: string) { try { localStorage.removeItem(k) } catch { /* */ } },
}
export const cache = store

export const session = {
  get token() { return store.get<string>('v2_token') },
  get user() { return store.get<User>('v2_user') },
  // 서버가 알려 준 내 정보(권한)가 바뀌었으면 저장하고 화면에 알림
  update(user: User) { if (JSON.stringify(user) !== JSON.stringify(store.get('v2_user'))) { store.set('v2_user', user); window.dispatchEvent(new Event('v2-user')) } },
  save(token: string, user: User) { store.set('v2_token', token); store.set('v2_user', user) },
  // 로그아웃·토큰 만료: 다른 사람이 같은 기기로 들어와도 이전 사람의 목록·여행 내용이 안 보이게 v2_ 저장분을 모두 지움
  // (아직 못 보낸 수정 v2_outbox_<사람> 은 남김 — 그 사람이 다시 로그인하면 보냄)
  clear() {
    try { const ks: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ''; if (k.startsWith('v2_') && !k.startsWith('v2_outbox_')) ks.push(k) } ks.forEach(k => localStorage.removeItem(k)) } catch { /* */ }
  },
}

export async function api<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}, timeout = 12000): Promise<T> {
  if (isDemo(body.tripId)) throw new ApiError('demo', '예시 여행에서는 쓸 수 없는 기능이에요')   // 예시는 서버에 안 감
  let r: Response
  try {
    const c = new AbortController(); const timer = setTimeout(() => c.abort(), timeout)
    r = await fetch('/api/v2', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: c.signal,
      body: JSON.stringify({ action, token: session.token, ...body }) }).finally(() => clearTimeout(timer))
  } catch { throw new ApiError('offline', '연결 안 됨', true) }
  if (r.status === 401) throw new ApiError('gate', '사이트 입장 비밀번호가 필요해요')   // middleware.js 쿠키 없음/만료
  if (r.status >= 500) {   // 서버 오류: 저장 대기열 입장에선 '나중에 다시'(offline=true)지만, 화면엔 서버가 준 이유를 보여 줌
    const j = await r.json().catch(() => null)
    throw new ApiError('server', '서버 오류 (' + r.status + ')' + (j && j.error ? ': ' + j.error : ''), true)
  }
  const j = await r.json().catch(() => ({ ok: false, error: 'bad_json' }))
  if (!j.ok) {
    // 로그인 만료, 또는 서버에 계정이 하나도 없음(다른 DB로 바뀜 등) → 저장된 로그인 지우고 로그인 화면으로
    if (j.error === 'auth' || j.error === 'not_setup') { session.clear(); window.dispatchEvent(new Event('v2-logout')) }
    throw new ApiError(j.error || 'error', j.msg || j.error, false, j)
  }
  if ((action === 'me' || action === 'account') && j.user && session.token) session.update(j.user)
  return j as T
}

const toList = <T,>(o: Record<string, Omit<T, 'id'>> | undefined) =>
  Object.entries(o || {}).map(([id, d]) => ({ id, ...d }) as T).sort((a, b) => ((a as { order?: number }).order || 0) - ((b as { order?: number }).order || 0))

/* 여행 내용: 저장해 둔 것 먼저, 서버에 버전을 보내 바뀐 게 없으면 그대로 */
export const contentKey = (tripId: string) => 'v2_content_' + tripId
export async function fetchContent(tripId: string): Promise<Content> {
  const prev = store.get<Content>(contentKey(tripId))
  type Raw = { unchanged?: boolean; v: string; me: number | null; trip: Trip; plan: Record<string, Omit<PlanItem, 'id'>>; food: Record<string, Omit<Food, 'id'>>; places: Record<string, Omit<Place, 'id'>>; reviews?: Record<string, Omit<Review, 'id'>>; meta?: { areas?: { list?: string[] }; placeAreas?: { list?: string[] } } }
  const j = await api<Raw>('content', { tripId, v: prev?.v })
  if (j.unchanged && prev) { const next = { ...prev, at: Date.now() }; store.set(contentKey(tripId), next); return next }
  const next: Content = { v: j.v, me: j.me, trip: j.trip, plan: toList<PlanItem>(j.plan), food: toList<Food>(j.food), places: toList<Place>(j.places), reviews: toList<Review>(j.reviews), areas: j.meta?.areas?.list || [], placeAreas: j.meta?.placeAreas?.list || [], at: Date.now() }
  store.set(contentKey(tripId), next)
  return next
}
