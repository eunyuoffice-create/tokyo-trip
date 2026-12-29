// 맛집·갈 곳 카드의 [+ 일정]: 날짜만 고르면 일정에 들어감. 일정의 `from`('food:<id>')으로 이미 넣은 날을 카드에 보여 줌
import { useState } from 'react'
import type { Food, Link, Place, PlanItem } from '../api'
import type { Op } from '../outbox'
import { newId } from '../useTrip'
import { md, weekday } from '../util'
import { cleanLinks, Field, Text } from './fields'
import { Sheet } from './Sheet'

export type Pick = { col: 'food'; x: Food } | { col: 'places'; x: Place }
export const fromKey = (p: Pick) => p.col + ':' + p.x.id

const mins = (t?: string) => { const m = /^(\d{1,2}):(\d{2})/.exec((t || '').trim()); return m ? +m[1] * 60 + +m[2] : null }
/** 시간을 적었으면 그날 일정의 시간 순서 자리에, 아니면 맨 뒤에 */
function orderFor(list: PlanItem[], t: string) {
  const xs = list.slice().sort((a, b) => (a.order || 0) - (b.order || 0)), at = mins(t), end = (xs[xs.length - 1]?.order || 0) + 1000
  const i = at === null ? -1 : xs.findIndex(x => { const m = mins(x.t); return m !== null && m > at })
  if (i < 0) return end
  const next = xs[i].order || 0; return i ? ((xs[i - 1].order || 0) + next) / 2 : next - 1000
}

const daysOf = (pick: Pick, plan: PlanItem[]) => { const key = fromKey(pick); return [...new Set(plan.filter(p => p.from === key).map(p => p.day))].sort() }
/** 접힌 카드의 '일정 4/10' */
export function PlanMini({ pick, plan }: { pick: Pick; plan: PlanItem[] }) { const ds = daysOf(pick, plan); return ds.length ? <span className="tag in">일정 {ds.map(md).join(', ')}</span> : null }

export function ToPlanBtn({ pick, plan, onClick }: { pick: Pick; plan: PlanItem[]; onClick: () => void }) {
  const ds = daysOf(pick, plan)
  return <button type="button" className={'btn sm toplan' + (ds.length ? ' on' : '')} onClick={onClick}>{ds.length ? `일정 ${ds.map(md).join(', ')} ✓` : '+ 일정'}</button>
}

export function ToPlanSheet({ pick, plan, days, defaultDay, onSave, onClose }: { pick: Pick; plan: PlanItem[]; days: string[]; defaultDay: string; onSave: (op: Op, day: string) => void; onClose: () => void }) {
  const [day, setDay] = useState(days.includes(defaultDay) ? defaultDay : days[0] || ''), [t, setT] = useState(''), x = pick.x
  const there = plan.filter(p => p.from === fromKey(pick) && p.day === day).length > 0
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (!day) return
    const f = pick.col === 'food' ? pick.x : null, p = pick.col === 'places' ? pick.x : null
    const links: Link[] = cleanLinks(x.links?.length ? x.links : x.link ? [{ l: '링크', u: x.link }] : [])
    const d = [[x.h, f?.closed].filter(Boolean).join(' · '), p?.res || '', f?.note || p?.loc || ''].filter(Boolean)
    onSave({ op: 'set', col: 'plan', id: newId(), data: { day, title: x.n, from: fromKey(pick), order: orderFor(plan.filter(i => i.day === day), t), ...(t.trim() ? { t: t.trim() } : {}), ...(f?.a || p?.area ? { p: f?.a || p?.area } : {}), ...(x.q ? { q: x.q } : {}), ...(links.length ? { links } : {}), ...(d.length ? { d } : {}) } }, day)
  }
  return <Sheet title="일정에 넣기" onClose={onClose} footer={days.length > 0 && <div className="actions"><button type="submit" form="toplan-form" className="btn primary grow">{md(day)} 일정에 넣기</button></div>}>
    {!days.length ? <p className="muted">여행 날짜가 아직 없어요. 설정의 [여행 수정]에서 날짜를 먼저 정해 주세요.</p> : <form id="toplan-form" className="ed" onSubmit={submit} autoComplete="off">
      <p className="toplan-n"><b>{x.n}</b></p>
      <Field label="며칠에 갈까요?"><div className="chips wrap">{days.map((v, i) => <button key={v} type="button" className="chip" aria-pressed={v === day} onClick={() => setDay(v)}>{i + 1}일차 {md(v)} {weekday(v)} <span className="sub">{plan.filter(p => p.day === v).length}개</span></button>)}</div></Field>
      <Field label="시간 (안 적어도 돼요)"><Text value={t} onChange={setT} placeholder="10:30 / 점심 / 밤" /></Field>
      <p className="hint">{there ? '이 날에는 이미 들어 있어요. 한 번 더 넣을 수도 있어요.' : '지도·메모도 같이 들어가요. 순서는 일정에서 길게 눌러 바꿀 수 있어요.'}</p>
    </form>}
  </Sheet>
}
