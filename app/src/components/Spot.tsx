// 맛집·갈 곳 카드에서 같이 쓰는 조각 (여행 화면·모아보기)
import { useState, type ReactNode } from 'react'
import { MapBtn, type MapAt } from './Maps'

export function SpotLinks({ q, n, addr, at, links, link, children }: { children?: ReactNode; n?: string; addr?: string; at?: MapAt; q?: string; links?: { l: string; u: string }[]; link?: string }) {
  const ls = links?.length ? links : link ? [{ l: '링크', u: link }] : []
  if (!q && !ls.length && !children) return null
  return <div className="links">
    {q && <MapBtn q={q} n={n} addr={addr} at={at} />}
    {ls.map((l, i) => <a key={i} className="btn sm" href={l.u} target="_blank" rel="noreferrer">{l.l || l.u.replace(/^https?:\/\//, '')}</a>)}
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
