// 지도 버튼. 중국 여행은 구글맵이 안 열리는 곳이라 [지도·택시] 창(중국어 이름 크게 + 고덕지도 + 구글맵)을 열고, 다른 나라는 그대로 구글맵
import { createContext, useCallback, useContext, useState } from 'react'
import type { Food, Link, Place, PlanItem } from '../api'
import { norm } from '../library'
import { copyText } from '../memo/format'
import { amapUrl, dayUrls, dirUrl, googleQ, hasHan, isChina, mapQuery, mapUrl, routesOf } from '../util'
import { Sheet, useToast } from './Sheet'

export type MapAt = { cn: boolean; city: string }
export const MapCtx = createContext<MapAt>({ cn: false, city: '' })
type Spot = { q: string; n?: string; addr?: string; tel?: string; zh?: string; g?: string; at?: MapAt }   // zh = 기사님께 크게 보여줄 이름(없으면 q), g = 저장해 둔 구글맵 주소(있으면 검색 대신 이걸로), at = 이 곳만 다른 도시일 때 (모아보기·다른 여행에서 가져온 것)

export function MapBtn({ at, label, className = 'btn sm', ...s }: Spot & { label?: string; className?: string }) {
  const ctx = useContext(MapCtx), m = at || ctx, [open, setOpen] = useState(false), close = useCallback(() => setOpen(false), [])
  if (!m.cn) return <a className={className} href={s.g || mapUrl(s.q)} target="_blank" rel="noreferrer">{label || '지도'}</a>
  return <><button type="button" className={className} onClick={() => setOpen(true)}>지도·택시</button>{open && <TaxiSheet {...s} city={m.city} onClose={close} />}</>
}

export function TaxiSheet({ q, n, addr, tel, zh, g, city, onClose }: Spot & { city: string; onClose: () => void }) {
  const toast = useToast(), big = zh && hasHan(zh) ? zh : q, han = hasHan(big) || hasHan(addr)
  return <Sheet title="지도·택시" onClose={onClose}>
    <div className="taxi">
      {n && n !== q && <p className="muted">{n}</p>}
      {han ? <div className="taxi-card" lang="zh-CN"><p>师傅您好，请送我到这里：</p><b>{big}</b>{addr && addr !== big && <span>{addr}</span>}{tel && <span>电话 {tel}</span>}</div>
        : <><p className="taxi-no">{big}</p><p className="hint">중국어 이름이 없어서 기사님께 보여주기 어려워요. 수정에서 이름이나 [지도 검색어]를 중국어로 넣어 주세요.</p></>}
      {han && <p className="hint">“기사님, 여기로 가 주세요”라는 뜻이에요. 인터넷이 없어도 보여요.</p>}
      <div className="taxi-go">
        {(!g || han) && <a className="btn primary" href={amapUrl(q, city)} target="_blank" rel="noreferrer">고덕지도</a>}
        <a className="btn" href={g || mapUrl(googleQ(q, { cn: true, city }))} target="_blank" rel="noreferrer">구글맵</a>
        <button type="button" className="btn" onClick={() => copyText([big, addr !== big && addr].filter(Boolean).join('\n')).then(ok => toast(ok ? '복사했어요' : '복사하지 못했어요'))}>복사</button>
      </div>
      <p className="hint">고덕지도(高德地图)는 앱이 있어야 열려요. 한국에서 미리 받아 두세요. 한국에서 찾아볼 때는 구글맵이 편해요.</p>
    </div>
  </Sheet>
}

/* ---------- 일정 카드의 지도 검색어 ---------- */
type Lists = { food: Food[]; places: Place[] }
/** 일정에 적은 검색어 → 예전에 넣어 둔 구글맵 링크 → 가져온 카드 → 이름이 똑같은 맛집·갈 곳. 한글 제목으로는 찾지 않음(엉뚱한 곳이 나옴) */
export function planSpot(it: PlanItem, { food, places }: Lists): Spot | null {
  const src = it.from ? (it.from.startsWith('food:') ? food : places).find(x => it.from!.endsWith(':' + x.id)) : undefined
  const baked = bakedQ(it.links), same = [...food, ...places].filter(x => x.q && norm(x.n) === norm(it.title)), hit = src || (same.length === 1 ? same[0] : undefined)
  const q = it.q || baked || hit?.q
  return q ? { q, n: it.title, ...(hit?.addr && hit.q === q ? { addr: hit.addr } : {}), ...(hit?.city ? { at: { cn: isChina({ city: hit.city }), city: hit.city } } : {}) } : null
}
export const bakedQ = (links?: Link[]) => (links || []).map(l => mapQuery(l.u)).find(Boolean) || ''

/** 하루 동선에 쓸 곳: 지도 검색어가 없으면 이동 경로의 도착지 */
const stopOf = (it: PlanItem, l: Lists): Spot | null => { const s = planSpot(it, l); if (s) return s; const r = routesOf(it).slice(-1)[0]; return r?.tq ? { q: r.tq, n: r.t } : null }
export const dayStops = (items: PlanItem[], l: Lists) => items.map(it => ({ it, s: stopOf(it, l) }))

export function DaySheet({ title, stops, onEdit, onClose }: { title: string; stops: ReturnType<typeof dayStops>; onEdit: (id: string) => void; onClose: () => void }) {
  const ctx = useContext(MapCtx), { cn } = ctx, on = stops.filter(x => x.s), urls = dayUrls(on.map(x => googleQ(x.s!.q, x.s!.at || ctx))), off = stops.length - on.length
  return <Sheet title={title} onClose={onClose}>
    <div className="day-go">{urls.map((u, i) => <a key={i} className="btn primary" href={u} target="_blank" rel="noreferrer">{urls.length > 1 ? `구글맵에서 이어 보기 ${i + 1}` : '구글맵에서 한 번에 보기'}</a>)}</div>
    <p className="hint">{cn ? '한국에서 순서를 미리 볼 때 쓰세요. 중국에서는 곳마다 [지도·택시]를 눌러 고덕지도로 열어요.' : '전체 길은 자동차나 걷기로 보여요. 지하철은 곳 사이의 [가는 길]을 누르세요.'}{off > 0 && ` 위치를 모르는 ${off}개는 빠져요.`}</p>
    <ol className="stops">{stops.map(({ it, s }) => {
      const i = s ? on.findIndex(x => x.it === it) : -1, prev = i > 0 ? on[i - 1].s! : null
      return <li key={it.id} className={s ? '' : 'off'}>
        {prev && !cn && prev.q !== s!.q && <a className="leg" href={dirUrl(prev.q, s!.q)} target="_blank" rel="noreferrer">↓ 가는 길</a>}
        <div className="stop"><i>{s ? i + 1 : '–'}</i><div><b>{it.title || it.p}</b><span className="muted small">{[it.t, it.p].filter(Boolean).join(' · ')}</span></div>
          {s ? <MapBtn {...s} /> : <button type="button" className="btn sm toplan" onClick={() => onEdit(it.id)}>위치 넣기</button>}</div>
      </li>
    })}</ol>
  </Sheet>
}
