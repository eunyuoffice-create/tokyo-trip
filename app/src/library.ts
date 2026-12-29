// 모아보기: 지금까지의 여행에 쌓인 맛집·갈 곳(도시·지역별)과 여행 정보 메모(나라별)를 모으고, 골라서 다른 여행에 복사
import { useCallback, useEffect, useState } from 'react'
import { api, cache, type ApiError, type Food, type Place } from './api'
import type { Op } from './outbox'
import { infoDocOf } from './memo/doc'
import type { Memo } from './useList'
import { newId } from './useTrip'
import { isChina } from './util'
import type { Rv } from './components/Reviews'

export type LibCol = 'food' | 'places' | 'memos'
export type LibTrip = { id: string; title: string; city: string; country: string; start: string; other?: boolean }   // other = 내가 없는 여행: 보기·담기만 되고 id 는 진짜가 아님
type Row = (Food | Place) & { trip: string; upd?: number; rv?: Rv[] }
export type Library = { v: string; trips: LibTrip[]; food: (Food & { trip: string })[]; places: (Place & { trip: string })[]; memos?: (Memo & { trip: string; upd?: number })[] }
/** 여러 여행에 있는 같은 곳은 하나로. from = 이 곳이 있는 여행 이름들 */
export type LibItem = { key: string; col: LibCol; city: string; area: string; asOf: string; from: string[]; d: Food & Place; m?: Memo; text?: string; rv?: Rv[]; cn?: boolean   // cn = 중국에 있는 곳 (지도 버튼이 다름)
  src: Src[] }   // src = 이 곳이 들어 있는 원본들. 맨 앞이 지금 보여 주는 내용
export type Src = { trip: string; title: string; other?: boolean; row: { id: string } & Partial<Food & Place & Memo> }
export const MY = 'my'   // 여행에 안 묶인, 모아보기에 직접 쓴 것 (모두 보고 나만 고침)
   // 정보 메모(m)는 city 자리에 나라, d 에는 제목만. text = 검색용 본문

const KEY = 'v2_lib'
export const norm = (s?: string) => (s || '').normalize('NFC').replace(/\s+/g, '').toLowerCase()
export const cityOf = (t: { city: string; country: string }) => t.city.trim() || t.country.trim() || '도시 미정'
export const countryOf = (t: { city: string; country: string }) => t.country.trim() || cityOf(t)
export const areaOf = (col: LibCol, d: Partial<Food & Place>) => (col === 'food' ? d.a : d.area) || '기타'
const month = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

export async function fetchLibrary(): Promise<Library> {
  const prev = cache.get<Library>(KEY), j = await api<Library & { unchanged?: boolean }>('library', { v: prev?.v }, 20000)
  if (j.unchanged && prev) return prev
  const next = { v: j.v, trips: j.trips, food: j.food, places: j.places, memos: j.memos }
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
  const add = (it: LibItem & { upd: number }) => {   // 같은 곳이면 나중에 고친 쪽 내용으로 합침
    const had = out.get(it.key); if (!had) { out.set(it.key, it); return }
    const [top, low] = it.upd > had.upd ? [it, had] : [had, it]
    out.set(it.key, { ...top, src: [...top.src, ...low.src], from: [...new Set([...had.from, ...it.from])], rv: [...top.rv || [], ...low.rv || []] })
  }
  for (const col of ['food', 'places'] as const) for (const row of [...lib[col] as Row[]].sort((a, b) => (a.order || 0) - (b.order || 0))) {   // 여행 화면과 같은 순서
    const { trip, upd = 0, rv, ...d } = row, t = trips.get(trip); if (!t || trip === except || !d.n || d.nolib) continue
    const city = d.city || cityOf(t), area = areaOf(col, d), key = [col, city, norm(d.n), norm(area)].join('|')
    const now = month(Date.now()), start = t.start.slice(0, 7)
    const it = { key, col, city, area, d: d as Food & Place, rv, upd, from: [t.title], src: [{ trip, title: t.title, other: t.other, row: d }], cn: isChina(d.city ? { city: d.city } : t), asOf: d.asOf || (start && start < now ? start : upd ? month(upd) : now) }
    add(it)
  }
  for (const { trip, upd = 0, ...m0 } of [...lib.memos || []].sort((a, b) => memoAt(b) - memoAt(a))) {   // 메모는 order 가 큰 게 위
    const t = trips.get(trip); if (!t || trip === except || !m0.title || m0.nolib) continue
    const m = infoDocOf(m0), city = m.country || countryOf(t), key = ['memos', city, norm(m.title)].join('|')
    const now = month(Date.now()), start = t.start.slice(0, 7), n = (m.blocks || []).filter(b => b.k === 'item').length
    const text = [m.body, ...(m.blocks || []).flatMap(b => b.k === 'item' ? [b.title, b.desc] : [b.title, b.body])].filter(Boolean).join(' ')
    const it = { key, col: 'memos' as const, city, area: '', asOf: m.asOf || (start && start < now ? start : upd ? month(upd) : now), from: [t.title], src: [{ trip, title: t.title, other: t.other, row: m0 }], upd, text, m: clean(m),
      d: { id: m.id, n: m.title!, k: n ? `항목 ${n}개` : '', tag: dated(m.tag) ? '' : m.tag } as Food & Place }
    add(it)
  }
  return [...out.values()].map(x => ({ ...x, from: [...new Set([...x.src].sort((a, b) => +!!a.other - +!!b.other).map(s => s.title))] }))   // 내 여행 이름이 먼저
}

const memoAt = (m: Memo) => m.order || m.ts || 0
const dated = (s?: string) => /\d{1,2}\/\d{1,2}/.test(s || '')   // '10/26' 같은 라벨은 그 여행 날짜
/** 그 여행의 체크 표시는 빼고 */
const clean = (m: Memo): Memo => ({ ...m, blocks: (m.blocks || []).map(b => b.k === 'item' ? { ...b, done: false } : b) })

/** 이미 이 여행에 있는 곳인가: 이름이 같고, 지역이나 지도 검색어가 같거나 그 이름이 하나뿐일 때 (다른 지점은 따로) */
export function addedCheck(all: LibItem[], col: LibCol, items: (Food | Place | Memo)[]) {
  if (col === 'memos') { const have = new Set((items as Memo[]).map(m => norm(m.title))); return (x: LibItem) => x.col === col && have.has(norm(x.d.n)) }
  const list = items as (Food | Place)[]
  const same = new Map<string, number>(); for (const x of all) if (x.col === col) { const k = x.city + '|' + norm(x.d.n); same.set(k, (same.get(k) || 0) + 1) }
  return (x: LibItem) => x.col === col && list.some(y => norm(y.n) === norm(x.d.n) && (norm(areaOf(col, y)) === norm(x.area) || (!!x.d.q && norm(y.q) === norm(x.d.q)) || same.get(x.city + '|' + norm(x.d.n)) === 1))
}

const FIELDS: Record<'food' | 'places', (keyof (Food & Place))[]> = {
  food: ['n', 'a', 't', 'k', 'pr', 'h', 'closed', 's', 'note', 'tag', 'q', 'addr', 'link', 'links'],
  places: ['n', 'g', 'area', 'th', 'k', 'h', 'res', 'loc', 'tag', 'q', 'addr', 'link', 'links', 'u'],
}
/** 복사하는 저장 명령. 원래 여행은 안 건드림 */
export function copyOps(items: LibItem[], target: { city: string; country: string }, lists: Partial<Record<LibCol, { order?: number }[]>>): Op[] {
  const next = { food: 0, places: 0, memos: Date.now() }
  for (const c of ['food', 'places', 'memos'] as const) next[c] = (lists[c] || []).reduce((m, x) => Math.max(m, x.order || 0), next[c])
  let left = items.filter(x => x.col === 'memos').length   // 먼저 보이던 메모가 위로 가게 큰 값부터
  return items.map(x => {
    if (x.col === 'memos') {
      const { title, body, cover, links, blocks } = x.m!
      return { op: 'set', col: 'memos', id: newId(), data: { cat: 'info', owner: null, type: 'doc', title, tag: x.d.tag || '', body: body || '', cover: cover || '', links: links || [], blocks: blocks || [], items: [], images: [],
        ts: Date.now(), order: next.memos + 1000 * left--, asOf: x.asOf, ...(x.city !== countryOf(target) ? { country: x.city } : {}) } }   // 사진은 같은 사진을 가리킴 (메모를 지워도 사진은 안 지워짐)
    }
    const data: Record<string, unknown> = {}
    for (const f of FIELDS[x.col]) if (x.d[f] !== undefined && x.d[f] !== null && (x.d[f] as unknown) !== '') data[f] = x.d[f]
    if (/완료/.test(String(data.res || ''))) delete data.res   // '예약 완료'는 그 여행 얘기
    if (x.city !== cityOf(target)) data.city = x.city
    data.asOf = x.asOf; data.order = next[x.col] += 1000
    return { op: 'set', col: x.col, id: newId(), data }
  })
}
export const undoOps = (ops: Op[]): Op[] => ops.map(o => ({ op: 'delete', col: o.col, id: o.id }))

/** 내가 고칠 수 있는 원본만 남긴 것. 없으면 null */
export const editable = (x: LibItem): LibItem | null => { const src = x.src.filter(s => !s.other); return src.length ? { ...x, src } : null }

/** 모아보기에서 고친 것을 원본에 저장할 명령. 바뀐 항목만 보내고, 같은 곳이 있는 다른 여행에는 이름·지역·등록 여부만 맞춤 (그래야 하나로 계속 합쳐짐) */
export function editOps(x: LibItem, data: Record<string, unknown>): { trip: string; op: Op }[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '')
  const [top, ...rest] = x.src, old = top.row as Record<string, unknown>, memo = x.col === 'memos', patch: Record<string, unknown> = {}
  for (const k of memo ? Object.keys(data) : [...FIELDS[x.col as 'food' | 'places'], 'city', 'asOf', 'nolib']) if (!same(old[k] || undefined, data[k] || undefined)) patch[k] = data[k] ?? ''
  if (!memo && ['h', 'closed', 'pr'].some(k => k in patch)) patch.asOf = month(Date.now())   // 가격·영업시간을 지금 확인해 고친 것
  if (!Object.keys(patch).length) return []
  const area = x.col === 'food' ? 'a' : 'area', out = [{ trip: top.trip, op: { op: 'update', col: x.col, id: top.row.id, data: patch } as Op }]
  for (const s of rest) {
    const p: Record<string, unknown> = {}
    for (const k of memo ? ['title', 'nolib'] : ['n', area, 'nolib']) if (k in patch) p[k] = patch[k]
    if ('area' in p && s.row.g && s.row.g === s.row.area) p.g = p.area
    if (Object.keys(p).length) out.push({ trip: s.trip, op: { op: 'update', col: x.col, id: s.row.id, data: p } })
  }
  return out
}
