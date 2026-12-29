// 맛집·갈 곳 카드에서 같이 쓰는 조각 (여행 화면·모아보기)
import { useState, type ReactNode } from 'react'
import { hanIn, isGmap } from '../util'
import { MapBtn, type MapAt } from './Maps'

export function SpotLinks({ q, n, addr, at, links, link, children }: { children?: ReactNode; n?: string; addr?: string; at?: MapAt; q?: string; links?: { l: string; u: string }[]; link?: string }) {
  const ls = links?.length ? links : link ? [{ l: '링크', u: link }] : []
  const pin = q ? undefined : ls.find(l => /^(구글 ?맵|지도)$/.test(l.l.trim()) && isGmap(l.u))   // 검색어 없이 구글맵 주소만 넣어 둔 카드도 같은 지도 버튼으로
  if (!q && !ls.length && !children) return null
  return <div className="links">
    {(q || pin) && <MapBtn q={q || hanIn(n) || n || ''} n={n} addr={addr} g={pin?.u} at={at} />}
    {ls.filter(l => l !== pin).map((l, i) => <a key={i} className="btn sm" href={l.u} target="_blank" rel="noreferrer">{l.l || l.u.replace(/^https?:\/\//, '')}</a>)}
    {children}
  </div>
}

export function Note({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return <p className={'note' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>{text}</p>
}

/** 다른 여행에서 가져온 정보가 언제 것인지. 가격·영업시간은 바뀔 수 있어서 보여 줌 */
export function AsOf({ at }: { at?: string }) { return at ? <span className="tag">{`${+at.slice(0, 4)}년 ${+at.slice(5, 7)}월 정보`}</span> : null }

const PenIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" /><path d="M13.5 6.5l3 3" /></svg>
export function EditBtn({ onClick }: { onClick: () => void }) {
  return <button type="button" className="edit-btn" aria-label="수정" onClick={e => { e.stopPropagation(); onClick() }}><PenIcon /></button>
}

/** 맛집·갈 곳 카드. 접혀 있을 땐 이름·종류·한 줄 설명만, 누르면 전부 */
export function FoldCard({ name, side, meta, asOf, mini, peek, onEdit, children }: { name: ReactNode; side?: ReactNode; meta: ReactNode; asOf?: string; mini?: ReactNode; peek?: string; onEdit: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <article className={'card spot' + (open ? ' open' : '')} onClick={open ? undefined : () => setOpen(true)}>
    {open && <EditBtn onClick={onEdit} />}
    <div className="spot-h"><h3><button type="button" className="fold" aria-expanded={open} onClick={e => { e.stopPropagation(); setOpen(!open) }}>{name}</button></h3>{side}<i className="chev" aria-hidden="true" /></div>
    <div className="muted small">{meta}{open ? <AsOf at={asOf} /> : mini}</div>
    {open ? children : peek && <p className="peek">{peek.replace(/\s+/g, ' ')}</p>}
  </article>
}
