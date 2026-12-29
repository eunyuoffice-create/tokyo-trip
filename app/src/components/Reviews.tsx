// 다녀왔어요: 맛집·갈 곳에 사람마다 별점과 한 줄 후기. 카드와 따로 저장(`reviews`, id = '<food|places>:<카드 id>:<내 번호>')해서 카드를 고쳐도 후기가 안 지워짐
import { createContext, useContext, useState } from 'react'
import type { Review } from '../api'
import type { Op } from '../outbox'
import { Area, Field } from './fields'
import { ArmButton, Sheet } from './Sheet'

export type SpotCol = 'food' | 'places'
export type Rv = { s: number; text?: string; who?: string }   // who 가 없으면 내가 없는 여행의 후기
export type RvTarget = { col: SpotCol; id: string; n: string }
type Ctx = { me: number | null; people: string[]; reviews: Review[]; open: (x: RvTarget) => void }
export const ReviewCtx = createContext<Ctx>({ me: null, people: [], reviews: [], open: () => {} })

const prefix = (col: SpotCol, id: string) => `${col}:${id}:`
const personOf = (r: Review) => +r.id.slice(r.id.lastIndexOf(':') + 1)
const at = (reviews: Review[], col: SpotCol, id: string) => { const p = prefix(col, id); return reviews.filter(r => r.id.slice(0, r.id.lastIndexOf(':') + 1) === p).sort((a, b) => personOf(a) - personOf(b)) }
/** 후기가 하나라도 있는 카드인가 */
export function useVisited(col: SpotCol) {
  const { reviews } = useContext(ReviewCtx), ids = new Set(reviews.filter(r => r.id.startsWith(col + ':')).map(r => r.id.slice(col.length + 1, r.id.lastIndexOf(':'))))
  return (x: { id: string }) => ids.has(x.id)
}

/** 카드의 '다녀옴 · ★4.3 (3명)'. 누르면 후기가 펼쳐짐 */
export function RvList({ rv }: { rv: Rv[] }) {
  const [open, setOpen] = useState(false)
  if (!rv.length) return null
  const avg = Math.round(rv.reduce((n, r) => n + r.s, 0) / rv.length * 10) / 10
  return <div className="rv">
    <button type="button" className="rv-sum" aria-expanded={open} onClick={() => setOpen(!open)}>다녀옴 · <b>★{avg}</b> ({rv.length}명)<i className="chev" aria-hidden="true" /></button>
    {open && <ul>{rv.map((r, i) => <li key={i}><span className="rv-who">{r.who || '다른 여행자'}</span><span className="stars" aria-label={`별 ${r.s}개`}>{'★'.repeat(r.s)}</span>{r.text && <p>{r.text}</p>}</li>)}</ul>}
  </div>
}

export function SpotReviews({ col, id }: { col: SpotCol; id: string }) {
  const { reviews, people } = useContext(ReviewCtx)
  return <RvList rv={at(reviews, col, id).map(r => ({ ...r, who: people[personOf(r)] || '?' }))} />
}

/** 접힌 카드의 '★4.3' */
export function RvMini({ col, id }: { col: SpotCol; id: string }) {
  const rv = at(useContext(ReviewCtx).reviews, col, id)
  return rv.length ? <span className="tag star">다녀옴 ★{Math.round(rv.reduce((n, r) => n + r.s, 0) / rv.length * 10) / 10}</span> : null
}

export function ReviewBtn(x: RvTarget) {
  const { reviews, me, open } = useContext(ReviewCtx)
  if (me === null) return null   // 여행 멤버만
  const mine = at(reviews, x.col, x.id).find(r => personOf(r) === me)
  return <button type="button" className={'btn sm rvbtn' + (mine ? ' on' : '')} onClick={() => open(x)}>{mine ? `내 후기 ★${mine.s}` : '다녀왔어요'}</button>
}

/** 위쪽 [다녀온 곳] 거르기 */
export function VisitedChip({ n, on, onClick }: { n: number; on: boolean; onClick: () => void }) {
  return <button type="button" className="chip sm" aria-pressed={on} onClick={onClick}>★ 다녀온 곳 <span className="sub">{n}</span></button>
}

const WORD = ['', '별로였어요', '그저 그랬어요', '괜찮았어요', '좋았어요', '또 가고 싶어요']
export function ReviewSheet({ x, onSave, onClose }: { x: RvTarget; onSave: (ops: Op[], msg: string) => void; onClose: () => void }) {
  const { reviews, me } = useContext(ReviewCtx), id = prefix(x.col, x.id) + me, old = reviews.find(r => r.id === id)
  const [s, setS] = useState(old?.s || 0), [text, setText] = useState(old?.text || '')
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (s) onSave([{ op: 'set', col: 'reviews', id, data: { s, text: text.trim() } }], old ? '후기를 고쳤어요' : '후기를 남겼어요') }
  return <Sheet title={old ? '내 후기 고치기' : '다녀왔어요'} onClose={onClose} footer={<div className="actions">
    {old && <ArmButton label="지우기" armedLabel="한 번 더 누르면 지워요" onConfirm={() => onSave([{ op: 'delete', col: 'reviews', id }], '후기를 지웠어요')} />}
    <button type="submit" form="rv-form" className="btn primary grow" disabled={!s}>{s ? '저장' : '별점을 골라 주세요'}</button></div>}>
    <form id="rv-form" className="ed" onSubmit={submit} autoComplete="off">
      <p className="toplan-n"><b>{x.n}</b></p>
      <div><div className="rv-pick" role="radiogroup" aria-label="별점">{[1, 2, 3, 4, 5].map(i => <button key={i} type="button" role="radio" aria-checked={s === i} aria-label={`별 ${i}개`} className={i <= s ? 'on' : ''} onClick={() => setS(i)}>★</button>)}</div>
        <p className="hint rv-word" aria-live="polite">{WORD[s] || '별을 눌러 주세요'}</p></div>
      <Field label="한 줄 후기 (안 적어도 돼요)"><Area value={text} onChange={v => setText(v.slice(0, 200))} placeholder="예: 줄은 길지만 또 가고 싶음. 2인 세트 추천" /></Field>
      <p className="hint">같이 간 사람에게는 이름과 함께 보여요. 모아보기에서는 가입한 다른 사람도 별점과 후기를 보지만, 이름은 안 나와요.</p>
    </form>
  </Sheet>
}
