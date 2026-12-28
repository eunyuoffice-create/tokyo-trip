// 여행의 메모·지출·송금 (서버 'list' — 개인 항목은 본인 것만). useTrip 과 같은 방식: 저장된 것 먼저 → 서버 → 대기열 얹기, 수정은 바로 반영.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, cache } from './api'
import { demoList, isDemo } from './demo'
import { onOutbox, pendingOps, send, type Op } from './outbox'

export type Link = { l: string; u: string }
export type MemoItem = { id: string; text: string; done?: boolean; doneBy?: number | null; who?: number | null; img?: string; ts?: number }
export type Block =
  | { k: 'sec'; id: string; title?: string; body?: string; img?: string; links?: Link[] }
  | { k: 'item'; id: string; title?: string; desc?: string; img?: string; link?: Link | null; done?: boolean }
export type Leg = { d?: string; no?: string; f?: string; ft?: string; fs?: string; t?: string; tt?: string; ts?: string }
export type Hotel = { nameJa?: string; nameEn?: string; zip?: string; addrJa?: string; addrEn?: string; tel?: string; addr?: string; cin?: string; cout?: string; q?: string; hv?: number }
export type Memo = {
  id: string; type?: 'list' | 'text' | 'doc' | 'flight' | 'hotel'; cat?: string; owner?: number | null; title?: string; tag?: string
  body?: string; items?: MemoItem[]; images?: string[]; done?: boolean; order?: number; ts?: number; by?: number | string
  blocks?: Block[]; cover?: string; links?: Link[]; legs?: Leg[]; hotel?: Hotel; kind?: 'move'
  country?: string; asOf?: string; nolib?: boolean   // 다른 여행에서 가져온 정보: 원래 나라(이 여행과 다를 때), 언제 정보인지 (YYYY-MM)
}
export type ExpItem = { name: string; nameKo: string; qty: number; price: number; sel: boolean; man?: boolean }
export type Expense = {
  id: string; owner?: number | null; title?: string; amount: number; cur: string; day?: string; cat?: string; payer: number; parts?: number[]
  custom?: Record<string, number> | null; memo?: string; links?: Link[]; ts?: number; by?: number | string
  settled?: boolean; settledBy?: number | null; settleId?: string | null
  receipt?: string | null; items?: ExpItem[] | null; rcTotal?: number | null; autoSum?: boolean | null; rcNote?: string | null
  payKey?: string   // 알리페이·위챗 캡처로 넣은 것: '날짜 시각|금액' (다시 읽을 때 중복 확인)
}
export type Transfer = { id: string; from: number; to: number; amount: number; cur: string; memo?: string; ts?: number; kind?: string; n?: number; closed?: string | null }
/** 던져두기 글. h<멤버 번호> = ♡, kept = 남긴 곳, to = 댓글이면 원래 글 id */
export type Drop = { id: string; to?: string; text?: string; img?: string; by?: number | string | null; at: number; upd?: number; kept?: string; keepImg?: boolean; [heart: `h${number}`]: boolean | undefined }
export type Rate = { value: number | null; manual: boolean; date: string }
export type Join = { id: string; name: string }
export type ListData = { joins?: Join[]; v: string; me: number | null; memos: Memo[]; expenses: Expense[]; transfers: Transfer[]; drops?: Drop[]; rate?: Rate; meta: Record<string, unknown>; at: number }

const COLS = ['memos', 'expenses', 'transfers', 'drops'] as const
const key = (tripId: string) => 'v2_list_' + tripId
const toList = <T,>(o: Record<string, object> | undefined) => Object.entries(o || {}).map(([id, d]) => ({ id, ...d }) as T)

export function applyListOps(d: ListData, ops: Op[]): ListData {
  const next = { ...d, memos: d.memos.slice(), expenses: d.expenses.slice(), transfers: d.transfers.slice(), drops: (d.drops || []).slice() }
  for (const op of ops) {
    if (!(COLS as readonly string[]).includes(op.col)) continue
    const list = next[op.col as typeof COLS[number]] as { id: string }[]
    const i = list.findIndex(x => x.id === op.id)
    if (op.op === 'delete') { if (i >= 0) list.splice(i, 1) }
    else if (op.op === 'update') { if (i >= 0) list[i] = { ...list[i], ...op.data } }
    else { const x = { id: op.id, ...op.data }; if (i >= 0) list[i] = x; else list.push(x) }
  }
  return next
}

async function fetchList(tripId: string): Promise<ListData> {
  const prev = cache.get<ListData>(key(tripId))
  type Raw = { joins?: Join[]; unchanged?: boolean; v: string; rate?: Rate; me: number | null; memos: Record<string, object>; expenses: Record<string, object>; transfers: Record<string, object>; drops?: Record<string, object>; meta: Record<string, unknown> }
  const j = await api<Raw>('list', { tripId, v: prev?.v })
  if (j.unchanged && prev) { const n = { ...prev, joins: j.joins, rate: j.rate, at: Date.now() }; cache.set(key(tripId), n); return n }
  const n: ListData = { v: j.v, me: j.me, joins: j.joins, rate: j.rate, memos: toList<Memo>(j.memos), expenses: toList<Expense>(j.expenses), transfers: toList<Transfer>(j.transfers), drops: toList<Drop>(j.drops as Record<string, object>), meta: j.meta || {}, at: Date.now() }
  cache.set(key(tripId), n)
  return n
}

export function useList(tripId: string) {
  const [d, setD] = useState<ListData | null>(() => { if (isDemo(tripId)) return demoList(); const x = cache.get<ListData>(key(tripId)); return x ? applyListOps(x, pendingOps(tripId)) : null })
  const [err, setErr] = useState<ApiError | null>(null)
  const alive = useRef(true)
  const load = useCallback(async () => {
    if (isDemo(tripId)) return
    try { const x = await fetchList(tripId); if (alive.current) { setD(applyListOps(x, pendingOps(tripId))); setErr(null) } }
    catch (e) { if (alive.current) setErr(e as ApiError) }
  }, [tripId])
  useEffect(() => {
    alive.current = true; load()
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    window.addEventListener('online', load); document.addEventListener('visibilitychange', onVis)
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 30000)   // 같이 체크하는 메모라 조금 더 자주
    const off = onOutbox(() => { if (!pendingOps(tripId).length) load() })
    return () => { alive.current = false; window.removeEventListener('online', load); document.removeEventListener('visibilitychange', onVis); clearInterval(t); off() }
  }, [tripId, load])
  const write = useCallback(async (ops: Op[]) => {
    setD(prev => { if (!prev) return prev; const n = applyListOps(prev, ops); if (!isDemo(tripId)) cache.set(key(tripId), { ...n, v: '' }); return n })
    try { return await send(tripId, ops) }
    catch (e) { await load(); throw e }
  }, [tripId, load])
  const clear = useCallback(() => setD(null), [])
  return { d, err, load, write, clear }
}
