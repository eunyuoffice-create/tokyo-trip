// 모아보기: 지금까지의 여행에 쌓인 맛집·갈 곳을 도시·지역별로 모으고, 골라서 다른 여행에 복사
import { useCallback, useEffect, useState } from 'react'
import { api, cache, type ApiError, type Food, type Place } from './api'
import type { Op } from './outbox'
import { newId } from './useTrip'

export type LibCol = 'food' | 'places'
export type LibTrip = { id: string; title: string; city: string; country: string; start: string }
type Row = (Food | Place) & { trip: string; upd?: number }
export type Library = { v: string; trips: LibTrip[]; food: (Food & { trip: string })[]; places: (Place & { trip: string })[] }
/** 여러 여행에 있는 같은 곳은 하나로. from = 이 곳이 있는 여행 이름들 */
export type LibItem = { key: string; col: LibCol; city: string; area: string; asOf: string; from: string[]; d: Food & Place }

const KEY = 'v2_lib'
export const norm = (s?: string) => (s || '').normalize('NFC').replace(/\s+/g, '').toLowerCase()
export const cityOf = (t: { city: string; country: string }) => t.city.trim() || t.country.trim() || '도시 미정'
export const areaOf = (col: LibCol, d: Partial<Food & Place>) => (col === 'food' ? d.a : d.area) || '기타'
const month = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

export async function fetchLibrary(): Promise<Library> {
  const prev = cache.get<Library>(KEY), j = await api<Library & { unchanged?: boolean }>('library', { v: prev?.v }, 20000)
  if (j.unchanged && prev) return prev
  const next = { v: j.v, trips: j.trips, food: j.food, places: j.places }
  cache.set(KEY, next); return next
}
export function useLibrary() {
  const [lib, setLib] = useState<Library | null>(() => cache.get<Library>(KEY)), [err, setErr] = useState<ApiError | null>(null)
  const load = useCallback(async () => { try { const l = await fetchLibrary(); setLib(l); setErr(null); return l } catch (e) { setErr(e as ApiError); throw e } }, [])
  useEffect(() => { load().catch(() => {}) }, [load])
  return { lib, err, load }
}

/** 도시별로 모음. except = 지금 보고 있는 여행 (자기 것은 빼고) */
export function libItems(lib: Library, except = ''): LibItem[] {
  const trips = new Map(lib.trips.map(t => [t.id, t])), out = new Map<string, LibItem & { upd: number }>()
  for (const col of ['food', 'places'] as const) for (const row of lib[col] as Row[]) {
    const { trip, upd = 0, ...d } = row, t = trips.get(trip); if (!t || trip === except || !d.n) continue
    const city = d.city || cityOf(t), area = areaOf(col, d), key = [col, city, norm(d.n), norm(area)].join('|')
    const now = month(Date.now()), start = t.start.slice(0, 7)
    const it = { key, col, city, area, d: d as Food & Place, upd, from: [t.title], asOf: d.asOf || (start && start < now ? start : upd ? month(upd) : now) }
    const had = out.get(key)
    if (!had) out.set(key, it)
    else out.set(key, { ...(upd > had.upd ? it : had), from: [...new Set([...had.from, t.title])] })   // 나중에 고친 쪽 내용으로
  }
  return [...out.values()]
}

/** 이미 이 여행에 있는 곳인가: 이름이 같고, 지역이나 지도 검색어가 같거나 그 이름이 하나뿐일 때 (다른 지점은 따로) */
export function addedCheck(all: LibItem[], col: LibCol, list: (Food | Place)[]) {
  const same = new Map<string, number>(); for (const x of all) if (x.col === col) { const k = x.city + '|' + norm(x.d.n); same.set(k, (same.get(k) || 0) + 1) }
  return (x: LibItem) => x.col === col && list.some(y => norm(y.n) === norm(x.d.n) && (norm(areaOf(col, y)) === norm(x.area) || (!!x.d.q && norm(y.q) === norm(x.d.q)) || same.get(x.city + '|' + norm(x.d.n)) === 1))
}

const FIELDS: Record<LibCol, (keyof (Food & Place))[]> = {
  food: ['n', 'a', 't', 'k', 'pr', 'h', 'closed', 's', 'note', 'tag', 'q', 'link', 'links'],
  places: ['n', 'g', 'area', 'k', 'h', 'res', 'loc', 'tag', 'q', 'link', 'links', 'u'],
}
/** 복사하는 저장 명령. 원래 여행은 안 건드림 */
export function copyOps(items: LibItem[], target: { city: string; country: string }, lists: Record<LibCol, { order?: number }[]>): Op[] {
  const next = { food: 0, places: 0 }
  for (const c of ['food', 'places'] as const) next[c] = lists[c].reduce((m, x) => Math.max(m, x.order || 0), 0)
  return items.map(x => {
    const data: Record<string, unknown> = {}
    for (const f of FIELDS[x.col]) if (x.d[f] !== undefined && x.d[f] !== '') data[f] = x.d[f]
    if (/완료/.test(String(data.res || ''))) delete data.res   // '예약 완료'는 그 여행 얘기
    if (x.city !== cityOf(target)) data.city = x.city
    data.asOf = x.asOf; data.order = next[x.col] += 1000
    return { op: 'set', col: x.col, id: newId(), data }
  })
}
export const undoOps = (ops: Op[]): Op[] => ops.map(o => ({ op: 'delete', col: o.col, id: o.id }))
