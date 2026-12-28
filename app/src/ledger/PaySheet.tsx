// 알리페이·위챗페이 거래 내역 캡처 → 결제마다 공용/내 것/빼기를 골라 한꺼번에 등록. 중국 여행(CNY)에서만 씀
// 캡처에는 다른 결제도 다 보이므로 사진은 읽기만 하고 저장하지 않음. 저장한 지출의 payKey(시각|금액)로 다시 읽어도 두 번 안 들어가게 함
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { Sheet } from '../components/Sheet'
import { shotTiles } from '../images'
import type { Op } from '../outbox'
import type { Expense } from '../useList'
import { newId } from '../useTrip'
import { md, todayLocal } from '../util'
import { fmt } from './calc'
import { receiptError } from './receipt'

type Raw = { store: string; storeKo: string; date: string; time: string; amount: number; kind: 'pay' | 'transfer' | 'refund' | 'in' | 'closed'; cat: string }
type Tile = { image: string; today: string }
type Pick = 'shared' | 'mine' | 'skip'
type Row = Raw & { id: string; key: string; day: string; why: string; out: boolean }   // why = '빼기'로 시작하는 이유, out = 여행 날짜 밖
export const MAX_SHOTS = 5
const DAY = 864e5, PICKS: [Pick, string][] = [['shared', '공용'], ['mine', '내 것'], ['skip', '빼기']]

/** '오늘·어제'로 적힌 날짜의 기준: 캡처한 날(파일 시각). 이상하면 오늘 */
const shotDay = (f: File) => { const t = f.lastModified; if (!(t > Date.now() - 14 * DAY && t <= Date.now())) return todayLocal(); const d = new Date(t), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
const keyOf = (x: Raw) => x.date && x.time ? `${x.date} ${x.time}|${x.amount}` : `${x.date}|${x.amount}|${x.store}`

/** 겹쳐 찍은 화면 합치기: 같은 결제가 여러 장에 있으면 한 번만. 한 장 안에 같은 것이 둘이면(지하철 두 번) 둘 다 */
function merge(tiles: (Raw[] | null)[]): Raw[] {
  const best = new Map<string, Raw[]>()
  for (const t of tiles) {
    const m = new Map<string, Raw[]>()
    for (const x of t || []) { const k = x.kind + keyOf(x); m.set(k, [...(m.get(k) || []), x]) }
    for (const [k, xs] of m) if (xs.length > (best.get(k)?.length || 0)) best.set(k, xs)
  }
  return [...best.values()].flat().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
}

export function PaySheet({ files, tripId, me, active, cur, days, fallback, scope, expenses, dayLabel, onSave, onClose }: {
  files: File[]; tripId: string; me: number; active: number[]; cur: string; days: string[]; fallback: string; scope: 'shared' | 'mine'; expenses: Expense[]
  dayLabel: (d: string) => string; onSave: (ops: Op[], msg: string, undo?: () => void) => void; onClose: () => void
}) {
  const [got, setGot] = useState<(Raw[] | null)[]>([]), [tiles, setTiles] = useState<Tile[]>([]), [busy, setBusy] = useState('사진을 준비하는 중…'), [err, setErr] = useState('')
  const [picks, setPicks] = useState<Record<string, Pick>>({}), started = useRef(false)

  const read = useCallback(async (ts: Tile[], old: (Raw[] | null)[]) => {   // 시각이 가려진 줄의 날짜는 AI 의 짐작이라 버림
    const out = ts.map((_, i) => old[i] || null), todo = ts.map((_, i) => i).filter(i => !out[i]); let done = 0, bad = ''
    const step = () => setBusy(`결제 내역을 읽는 중… ${done}/${todo.length}`)
    step(); setErr('')
    const queue = todo.slice(), work = async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        try { const { payments: p } = await api<{ payments: { isPay: boolean; rows: Raw[] } }>('payments', { tripId, ...ts[i] }, 40000); out[i] = p.rows.map(x => x.time ? x : { ...x, date: '' }) } catch (e) { bad = receiptError(e).replace('영수증을 못 읽었어요. 직접 넣어주세요', '잠시 뒤 다시 읽어 보세요') }
        done++; step()
      }
    }
    await Promise.all([work(), work()])
    const n = out.filter(x => !x).length
    setGot(out); setBusy(''); setErr(n ? `사진 ${ts.length}장 중 ${n}장을 못 읽었어요 · ${bad}` : '')
  }, [tripId])
  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      try { const ts = (await Promise.all(files.map(async f => { const today = shotDay(f); return (await shotTiles(f)).map(image => ({ image, today })) }))).flat(); setTiles(ts); await read(ts, []) }
      catch (e) { setBusy(''); setErr((e as Error).message) }
    })()
  }, [files, read])

  const { rows, dropped } = useMemo(() => {
    const all = merge(got), mine = expenses.filter(e => (e.payer === me || (e.payKey && e.by === me)) && e.cur === cur), used = new Set<string>()
    const first = days[1], toDay = (d: string) => !d ? fallback : first && d < first ? 'pre' : d   // 여행 뒤 결제는 실제 날짜 그대로
    const take = (f: (e: Expense) => boolean) => { const e = mine.find(x => !used.has(x.id) && f(x)); if (e) used.add(e.id); return e }
    const seen = new Map<string, number>()
    const base = all.filter(x => x.kind === 'pay' || x.kind === 'transfer').map(x => { const key = keyOf(x), n = seen.get(key) || 0; seen.set(key, n + 1); return { ...x, key, id: key + '#' + n, day: toDay(x.date), why: '', out: !!first && !!x.date && !days.includes(x.date) } })
    const back = all.filter(x => x.kind === 'refund')
    base.forEach(x => { if (take(e => e.payKey === x.key)) x.why = '이미 등록했어요' })   // 정확히 같은 것부터 짝을 지은 뒤 비슷한 것
    base.forEach(x => {
      if (x.why) return
      const i = back.findIndex(b => b.amount === x.amount && b.store.includes(x.store)), like = i < 0 ? take(e => !e.payKey && e.amount === x.amount && (e.day || 'pre') === x.day) : undefined
      if (i >= 0) { back.splice(i, 1); x.why = '환불된 결제예요' }
      else if (like) x.why = `같은 금액이 이미 있어요: ${like.title || '지출'}`
      else if (x.kind === 'transfer') x.why = '사람에게 보낸 돈이에요'
      else if (!x.date || !x.time) x.why = '날짜가 가려져 있어요. 그 줄이 다 보이게 다시 캡처해 주세요'
      else if (x.out) x.why = '여행 날짜가 아니에요'
      if (x.out && x.why !== '여행 날짜가 아니에요') x.out = false   // 다른 이유가 있으면 [모두 …]로도 안 켜짐
    })
    return { rows: base as Row[], dropped: all.length - base.length }
  }, [got, expenses, me, cur, days, fallback])
  const pickOf = (x: Row): Pick => picks[x.id] || (x.why ? 'skip' : scope)
  const on = rows.filter(x => pickOf(x) !== 'skip'), sum = (p: Pick) => rows.filter(x => pickOf(x) === p).reduce((a, x) => a + x.amount, 0)

  function save() {
    const now = Date.now()
    const ops: Op[] = on.map((x, i) => {
      const priv = pickOf(x) === 'mine', at = x.date && x.time ? Date.parse(`${x.date}T${x.time}:00`) : NaN, title = (x.storeKo || x.store || '결제').trim()
      return { op: 'set', col: 'expenses', id: newId(), data: { title, amount: x.amount, cur, day: x.day, cat: x.cat, memo: [x.store !== title && x.store, x.day === 'pre' && x.date && `${md(x.date)} 결제`].filter(Boolean).join(' · '), links: [], ts: at || now - i, items: null, autoSum: true, payKey: x.key, custom: null,
        ...(priv ? { owner: me, payer: me, parts: [me] } : { owner: null, payer: me, parts: active, settled: false, settledBy: null, settleId: null }) } }
    })
    onSave(ops, `${ops.length}건을 등록했어요`, () => onSave(ops.map(o => ({ op: 'delete', col: o.col, id: o.id })), '되돌렸어요'))
  }
  const groups = [...new Set(rows.map(x => x.day))]
  return <Sheet title="결제 내역 등록" onClose={onClose} footer={!busy && rows.length > 0 && <div className="pay-f">
    <span className="small">공용 <b>{fmt(sum('shared'), cur)}</b> · 내 것 <b>{fmt(sum('mine'), cur)}</b></span>
    <button type="button" className="btn primary" disabled={!on.length} onClick={save}>{on.length}건 저장</button></div>}>
    {busy && <p className="muted" role="status">{busy}</p>}
    {err && <div className="card pay-err"><p>{err}</p>{!busy && tiles.length > 0 && <button type="button" className="btn sm" onClick={() => read(tiles, got)}>다시 읽기</button>}</div>}
    {!busy && !err && !rows.length && <p className="muted">등록할 결제를 못 찾았어요. 알리페이나 위챗의 거래 내역(账单) 화면을 캡처해서 골라 주세요.</p>}
    {!busy && rows.length > 0 && <>
      <p className="hint">공용은 내가 내고 {active.length}명이 나누는 것으로 들어가요. 나눌 사람은 저장한 뒤 그 지출을 눌러 바꿀 수 있어요.{dropped > 0 && ` 환불·입금·취소 ${dropped}건은 뺐어요.`}</p>
      {rows.every(x => x.why) && rows.some(x => x.out) && <div className="card pay-err"><p>여행 날짜({md(days[1])} ~ {md(days[days.length - 1])})에 쓴 결제가 없어서 모두 빼 뒀어요. 그래도 넣으려면 아래에서 골라 주세요.</p></div>}
      <div className="pay-all"><span>한꺼번에</span>{PICKS.map(([p, l]) => <button key={p} type="button" className="chip" onClick={() => setPicks(Object.fromEntries(rows.filter(x => p === 'skip' || !x.why || x.out).map(x => [x.id, p])))}>모두 {l}</button>)}</div>
      {groups.map(g => <section key={g}>
        <div className="xday"><h3>{dayLabel(g)}</h3></div>
        <div className="card xlist">{rows.filter(x => x.day === g).map(x => { const p = pickOf(x); return <div key={x.id} className={'pay-r' + (p === 'skip' ? ' off' : '')}>
          <div className="pay-t"><span><b>{x.storeKo || x.store}</b><small>{[[x.date && md(x.date), x.time].filter(Boolean).join(' '), x.cat, x.store !== x.storeKo && x.store].filter(Boolean).join(' · ')}</small>{x.why && <small className="me">{x.why}</small>}</span><b className="xamt">{fmt(x.amount, cur)}</b></div>
          <div className="seg" role="group" aria-label={`${x.storeKo || x.store} 나누기`}>{PICKS.map(([k, l]) => <button key={k} type="button" aria-pressed={p === k} onClick={() => setPicks(o => ({ ...o, [x.id]: k }))}>{l}</button>)}</div>
        </div> })}</div>
      </section>)}
    </>}
  </Sheet>
}

/** [영수증]을 누르면: 종이 영수증을 찍을지, 결제 앱 캡처를 고를지 */
export function ScanChoice({ canPay, onReceipt, onPay, onClose }: { canPay: boolean; onReceipt: () => void; onPay: () => void; onClose: () => void }) {
  return <Sheet title="무엇으로 등록할까요?" onClose={onClose}><div className="list menu">
    <button type="button" className="card row" onClick={onReceipt}><span><b>영수증 찍기</b><small className="muted"> 종이 영수증 한 장</small></span></button>
    {canPay && <button type="button" className="card row" onClick={onPay}><span><b>알리페이·위챗 캡처</b><small className="muted"> 거래 내역(账单) 화면을 최대 {MAX_SHOTS}장, 한 번에 등록</small></span></button>}
  </div><p className="hint">캡처한 사진은 구글 AI로 읽기만 하고 앱에 저장하지 않아요.</p></Sheet>
}
