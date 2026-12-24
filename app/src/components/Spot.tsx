// 맛집·갈 곳 카드에서 같이 쓰는 조각 (여행 화면·모아보기)
import { useState } from 'react'
import { mapUrl } from '../util'

export function SpotLinks({ q, links, link }: { q?: string; links?: { l: string; u: string }[]; link?: string }) {
  const ls = links?.length ? links : link ? [{ l: '링크', u: link }] : []
  if (!q && !ls.length) return null
  return <div className="links">
    {q && <a className="btn sm" href={mapUrl(q)} target="_blank" rel="noreferrer">지도</a>}
    {ls.map((l, i) => <a key={i} className="btn sm" href={l.u} target="_blank" rel="noreferrer">{l.l || l.u.replace(/^https?:\/\//, '')}</a>)}
  </div>
}

export function Note({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return <p className={'note' + (open ? ' open' : '')} onClick={() => setOpen(!open)}>{text}</p>
}

/** 다른 여행에서 가져온 정보가 언제 것인지. 가격·영업시간은 바뀔 수 있어서 보여 줌 */
export function AsOf({ at }: { at?: string }) { return at ? <span className="tag">{`${+at.slice(0, 4)}년 ${+at.slice(5, 7)}월 정보`}</span> : null }
