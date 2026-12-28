// 정산 탭: 지출 목록(개인·공용·전체) → 잔액·보냈어/받았어 → 자세한 합계 → 정산 기록
import { useCallback, useState } from 'react'
import { api, ApiError, type Trip } from '../api'
import { Field, Text } from '../components/fields'
import { ArmButton, Sheet, useToast } from '../components/Sheet'
import { dropReceipt, Img, pickFile, pickFiles, uploadReceipt } from '../images'
import type { Op } from '../outbox'
import type { Expense, ListData, Transfer } from '../useList'
import { newId } from '../useTrip'
import { md, todayLocal, weekday } from '../util'
import { balances, eps, flows, fmt, isShared, openTransfers, parseNum, rcMismatch, round, sharesOf, type Flow } from './calc'
import ExpenseSheet, { CATS, type Ctx, type Draft } from './ExpenseSheet'
import { MAX_SHOTS, PaySheet, ScanChoice } from './PaySheet'
import { readReceipt, receiptError } from './receipt'

type Scope = 'mine' | 'shared' | 'all'
type Open = { k: 'exp'; item: Expense | null; draft?: Draft } | { k: 'settle'; f: Flow } | { k: 'rec'; t: Transfer } | { k: 'rate' } | { k: 'scan' } | { k: 'pay'; files: File[] } | null

export default function LedgerView({ trip, d, days: tripDays, write, reload }: {
  trip: Trip; d: ListData | null; days: string[]; write: (ops: Op[]) => Promise<'sent' | 'queued'>; reload: () => void
}) {
  const toast = useToast()
  const [pick, setScope] = useState<Scope>('mine')
  const [dayPick, setDay] = useState('')   // '' = 모든 날짜
  const [open, setOpen] = useState<Open>(null)
  const [scanning, setScanning] = useState(false)
  const close = useCallback(() => setOpen(null), [])
  if (!d) return <p className="muted">불러오는 중…</p>

  const me = d.me, people = trip.members.map(m => m.name), n = people.length
  const out = trip.members.flatMap((m, i) => m.out ? [i] : []), active = people.map((_, i) => i).filter(i => !out.includes(i))   // 뺀 사람은 새 지출에선 빠지고 지난 기록에만 남음
  const scope: Scope = me === null ? 'shared' : pick   // 멤버가 아닌 관리자는 공용만 보임
  const name = (i: number) => people[i] || `멤버${i + 1}`
  const curs = [...new Set([trip.currency, 'KRW'])], usedCurs = [...new Set([...curs, ...d.expenses.map(e => e.cur), ...d.transfers.map(t => t.cur)])]
  const days = ['pre', ...tripDays], t0 = todayLocal()
  const today = !tripDays.length || tripDays.includes(t0) ? t0 : t0 < tripDays[0] ? 'pre' : tripDays[tripDays.length - 1]
  const dayLabel = (x: string) => { if (!x || x === 'pre') return '출발 전'; const i = trip.start ? Math.round((Date.parse(x) - Date.parse(trip.start)) / 864e5) + 1 : 0; return `${i > 0 && tripDays.includes(x) ? `${i}일차 ` : ''}${md(x)} (${weekday(x)})` }
  // 날짜 탭: 여행 날짜 + 지출이 있는 날(출발 전 포함). 개인·공용을 바꿔도 탭이 안 움직이게 모든 지출 기준
  const dayTabs = [...new Set([...tripDays, ...d.expenses.map(e => e.day || 'pre')])].sort((a, b) => a === 'pre' ? -1 : b === 'pre' ? 1 : a.localeCompare(b))
  const day = dayTabs.includes(dayPick) ? dayPick : ''
  const ctx: Ctx = { tripId: trip.id, me, people, out, curs, days, today: day || today, dayLabel }
  const rate = d.rate?.value ?? trip.rate

  const run = async (ops: Op[], msg: string, undo?: () => void) => {
    setOpen(null)
    try { const how = await write(ops); toast(how === 'queued' ? '연결되면 자동으로 저장해요' : msg, undo) }
    catch (e) { toast((e as ApiError).code === 'forbidden' ? '수정 권한이 없어요' : (e as ApiError).code === 'storage' ? (e as Error).message : '저장 실패 — 다시 시도해 주세요') }
  }

  /* 영수증 찍으면 바로 등록 + 되돌리기. 애매하면 입력 창을 열어 확인 */
  async function scan() {
    const f = await pickFile(true); if (!f) return
    setScanning(true); const priv = scope === 'mine'
    try {
      const p = await uploadReceipt(trip.id, f)
      const form = (msg: string, more: Partial<Draft> = {}) => { toast(msg); setOpen({ k: 'exp', item: null, draft: { priv, receipt: p.id, fresh: p.id, ...more } }) }
      if (p.queued) return form('연결 안 됨 — 사진만 붙였어요. 금액을 넣어 저장하세요')
      let r; try { r = await readReceipt(trip.id, p.data) } catch (e) { return form(receiptError(e)) }
      if (!r.isReceipt) return form('영수증 사진이 아닌 것 같아요. 직접 넣어주세요')
      const base = { title: r.title || '영수증', amount: r.amount, cur: curs.includes(r.cur) ? r.cur : curs[0], day: days.includes(r.day) ? r.day : day || today, cat: CATS.includes(r.cat) ? r.cat : '기타', items: r.items.length ? r.items : null, rcTotal: r.amount || null, autoSum: true, rcNote: r.note || null }
      if (!(r.amount > 0)) return form('합계를 못 읽었어요. 금액을 넣어주세요', base)
      if (rcMismatch(r.items, r.amount) !== null) return form('품목 합과 합계가 많이 달라요. 확인하고 저장해 주세요', base)
      const id = newId()
      const data = { ...base, memo: '', links: [], ts: Date.now(), receipt: p.id, custom: null, ...(priv ? { owner: me, payer: me, parts: [me] } : { owner: null, payer: me ?? active[0] ?? 0, parts: active, settled: false, settledBy: null, settleId: null }) }
      await run([{ op: 'set', col: 'expenses', id, data }], `${base.title} ${fmt(r.amount, base.cur)} 등록했어요 (${priv ? '내 지출' : '공용'})`,
        () => { run([{ op: 'delete', col: 'expenses', id }], '되돌렸어요'); dropReceipt(trip.id, p.id) })
    } catch (e) { toast('사진을 못 올렸어요: ' + (e as Error).message) }
    finally { setScanning(false) }
  }

  const payApp = trip.currency === 'CNY' && me !== null   // 중국 여행: 알리페이·위챗 캡처로도 등록
  const pickShots = async () => { const files = await pickFiles(MAX_SHOTS); if (files.length) setOpen({ k: 'pay', files }) }
  const shared = d.expenses.filter(isShared)
  const list = d.expenses.filter(e => (scope === 'all' || (scope === 'shared') === isShared(e)) && (!day || (e.day || 'pre') === day)).sort((a, b) => (b.day || '').localeCompare(a.day || '') || (b.ts || 0) - (a.ts || 0))
  const groups = [...new Set(list.map(e => e.day || 'pre'))].map(g => ({ day: g, items: list.filter(e => (e.day || 'pre') === g) }))
  const total = (arr: Expense[], cur: string) => arr.filter(e => e.cur === cur).reduce((a, e) => a + e.amount, 0)
  const pair = (f: (cur: string) => number) => usedCurs.map(c => [c, f(c)] as const).filter(x => x[1]).map(([c, v]) => fmt(v, c)).join(' + ') || fmt(0, 'KRW')
  /** 원으로 합치기. 환율을 모르는 통화가 섞이면 null */
  const krw = (f: (cur: string) => number) => usedCurs.reduce<number | null>((t, c) => { const v = f(c); if (t === null || !v) return t; if (c === 'KRW') return t + v; return c === trip.currency && rate ? t + v * rate : null }, 0)
  const approx = (v: number | null) => v === null ? '환율 없음' : '≈ ' + fmt(v, 'KRW')

  const allFlows = usedCurs.flatMap(c => flows(balances(d.expenses, d.transfers, c, n), c))
  const mine = allFlows.filter(f => f.from === me || f.to === me), others = allFlows.filter(f => !mine.includes(f))
  const net = mine.length > 1 ? krw(c => mine.filter(f => f.cur === c).reduce((a, f) => a + (f.to === me ? f.amount : -f.amount), 0)) : null
  const foreign = trip.currency !== 'KRW'
  const rateText = rate ? `1 ${trip.currency} = ${+rate.toFixed(3)}원 (${d.rate?.manual ? '직접 입력' : (d.rate?.date ? d.rate.date + ' ' : '') + '자동'})` : '환율을 아직 못 받았어요'
  const involved = (i: number, c?: string) => active.includes(i) || shared.some(e => (!c || e.cur === c) && (e.payer === i || sharesOf(e, n)[i] > 0))
  const heads = people.filter((_, i) => involved(i)).length || 1
  const sharedSum = krw(c => total(shared, c)), priv = d.expenses.filter(e => !isShared(e))
  const myShare = (c: string) => me === null ? 0 : shared.filter(e => e.cur === c).reduce((a, e) => a + (sharesOf(e, n)[me] || 0), 0) + total(priv, c)

  return <>
    {me !== null && <div className="seg">{([['mine', '개인'], ['shared', '공용'], ['all', '전체']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}>{l}</button>)}</div>}
    {dayTabs.length > 1 && <div className="chips scroll">{['', ...dayTabs].map(x => <button key={x} type="button" className="chip" aria-pressed={day === x} onClick={() => setDay(x)}>{x ? dayLabel(x) : '모든 날짜'}</button>)}</div>}
    {!list.length && <div className="card empty">{day ? `${dayLabel(day)}에는 ${scope === 'mine' ? '내 ' : scope === 'shared' ? '공용 ' : ''}지출이 없어요.` : scope === 'mine' ? '내 지출이 아직 없어요. 아래 [내 지출]로 넣으면 나만 보여요.' : '공용 지출이 아직 없어요. 아래 [공용 지출]로 넣으면 같이 나눠 계산돼요.'}</div>}
    {groups.map(g => <section key={g.day}>
      <div className="xday"><h3>{dayLabel(g.day)}</h3><span>{pair(c => total(g.items, c))}</span></div>
      <div className="card xlist">{g.items.map(e => <Row key={e.id} e={e} me={me} n={n} active={active} name={name} onOpen={() => setOpen({ k: 'exp', item: e })}
        onSettle={() => run([{ op: 'update', col: 'expenses', id: e.id, data: { settled: !e.settled, settledBy: e.settled ? null : me, settleId: null } }], e.settled ? '다시 잔액에 넣었어요' : '이 건만 정산 완료했어요')} />)}</div>
    </section>)}

    <h2 className="sec-h">정산</h2>
    <div className="card xbal">
      <div className="label">지금 잔액{day && ' (모든 날짜 기준)'}</div>
      {!shared.length ? <b className="muted">아직 공용 지출이 없어요</b> : !allFlows.length ? <b className="ok">정산 끝 · 주고받을 돈 없음</b> : <>
        {mine.map((f, i) => { const recv = f.to === me; return <div key={i} className="row"><div>{name(recv ? f.from : f.to)}에게 {recv ? '받을 돈' : '줄 돈'}<b className={'xbig ' + (recv ? 'ok' : 'owe')}>{fmt(f.amount, f.cur)}</b></div><button type="button" className="btn primary" onClick={() => setOpen({ k: 'settle', f })}>{recv ? '받았어' : '보냈어'}</button></div> })}
        {others.map((f, i) => <div key={i} className="row"><div className="muted">{name(f.from)} → {name(f.to)} <b>{fmt(f.amount, f.cur)}</b></div><button type="button" className="btn sm" onClick={() => setOpen({ k: 'settle', f })}>정산됨</button></div>)}
        {net !== null && Math.abs(net) >= 1 && <p className="small">원으로 합치면 약 <b>{fmt(Math.abs(net), 'KRW')}</b> {net > 0 ? '받을 돈' : '줄 돈'}</p>}
        <p className="hint">정산 안 된 공용 지출 {shared.filter(e => !e.settled).length}건 기준이에요.</p>
      </>}
    </div>

    {d.expenses.length > 0 && <details className="card xdet"><summary><b>공용 {pair(c => total(shared, c))}</b><i className="chev" /></summary>
      <dl className="kv">
        <dt>공용 합계</dt><dd>{approx(sharedSum)}</dd><dt>1인 몫 ({heads}명)</dt><dd>{approx(sharedSum === null ? null : sharedSum / heads)}</dd>
        {me !== null && <><dt>내 개인 지출</dt><dd>{pair(c => total(priv, c))}</dd><dt>내가 쓴 전체</dt><dd>{approx(krw(myShare))}</dd></>}
      </dl>
      {usedCurs.filter(c => shared.some(e => e.cur === c)).map(c => { const b = balances(d.expenses, d.transfers, c, n), es = shared.filter(e => e.cur === c); return <div key={c}>
        <div className="sub-h">{c} · 사람별</div>
        {people.map((p, i) => involved(i, c) && <div key={i} className="row xper"><div><b>{p}</b>{out.includes(i) && <span className="tag">뺀 사람</span>}<div className="muted small">낸 돈 {fmt(es.filter(e => e.payer === i).reduce((a, e) => a + e.amount, 0), c)} · 몫 {fmt(es.reduce((a, e) => a + sharesOf(e, n)[i], 0), c)}</div></div><b className={b[i] > eps(c) ? 'ok' : b[i] < -eps(c) ? 'owe' : ''}>{b[i] > eps(c) && '+'}{fmt(b[i], c)}</b></div>)}
      </div> })}
      {foreign && <div className="row"><span className="hint">{rateText}</span><button type="button" className="btn sm" onClick={() => setOpen({ k: 'rate' })}>환율 바꾸기</button></div>}
    </details>}
    {d.transfers.length > 0 && <details className="card xdet"><summary><b>정산 기록 {d.transfers.length}건</b><i className="chev" /></summary>
      {d.transfers.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).map(t => <button type="button" key={t.id} className="xrow" onClick={() => setOpen({ k: 'rec', t })}><span className="xmid"><b>{name(t.from)} → {name(t.to)}</b><small>{when(t.ts)} · {kind(t)}{t.memo && ' · ' + t.memo}</small></span><b>{fmt(t.amount, t.cur)}</b></button>)}
    </details>}

    <div className="addbar three">
      {me !== null && <button type="button" className="btn" onClick={() => setOpen({ k: 'exp', item: null, draft: { priv: true } })}>+ 내 지출</button>}
      <button type="button" className="btn" disabled={!active.length} onClick={() => setOpen({ k: 'exp', item: null, draft: { priv: false } })}>+ 공용 지출</button>
      <button type="button" className="btn primary" disabled={scanning || !active.length} onClick={payApp ? () => setOpen({ k: 'scan' }) : scan}>{scanning ? '읽는 중…' : '영수증'}</button>
    </div>

    {open?.k === 'exp' && <ExpenseSheet key={open.item?.id || 'new'} ctx={ctx} item={open.item} draft={open.draft} onSave={run} onClose={close} />}
    {open?.k === 'scan' && <ScanChoice canPay={payApp} onReceipt={() => { close(); scan() }} onPay={() => { close(); pickShots() }} onClose={close} />}
    {open?.k === 'pay' && me !== null && <PaySheet files={open.files} tripId={trip.id} me={me} active={active} cur={trip.currency} days={days} fallback={day || today} scope={scope === 'mine' ? 'mine' : 'shared'} expenses={d.expenses} dayLabel={dayLabel} onSave={run} onClose={close} />}
    {open?.k === 'settle' && <SettleSheet f={open.f} me={me} name={name} onClose={close}
      single={allFlows.filter(x => x.cur === open.f.cur).length === 1} targets={shared.filter(e => e.cur === open.f.cur && !e.settled)} transfers={openTransfers(d.transfers, open.f.cur)} onSave={run} />}
    {open?.k === 'rec' && <RecordSheet t={open.t} name={name} d={d} onSave={run} onClose={close} />}
    {open?.k === 'rate' && <RateSheet trip={trip} rate={rate} onClose={close} onDone={() => { close(); toast('환율을 바꿨어요'); reload() }} />}
  </>
}

const when = (ts?: number) => ts ? new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
const kind = (t: Transfer) => t.kind === 'settle' ? `공용 ${t.n || 0}건 정리` : t.kind === 'partial' ? '일부 정산' : '송금 기록'

function Row({ e, me, n, active, name, onOpen, onSettle }: { e: Expense; me: number | null; n: number; active: number[]; name: (i: number) => string; onOpen: () => void; onSettle: () => void }) {
  const sh = isShared(e), shares = sharesOf(e, n), parts = shares.flatMap((v, i) => v > 0 ? [i] : []), mine = me === null ? 0 : shares[me] || 0
  const note = !sh ? '' : e.settled ? '정산 완료' : e.payer === me && parts.length > 1 ? `받을 ${fmt(e.amount - mine, e.cur)}` : e.payer !== me && mine > 0 ? `내 몫 ${fmt(mine, e.cur)}` : ''
  const its = e.items?.filter(x => x.sel !== false).length
  return <div className={'xrow' + (sh && e.settled ? ' done' : '')}>
    {sh && <button type="button" className={'cbox' + (e.settled ? ' on' : '')} aria-label="이 건 정산 완료" aria-pressed={!!e.settled} onClick={onSettle}>{e.settled && '✓'}</button>}
    <button type="button" className="xbody" onClick={onOpen}>
      {e.receipt && <Img id={e.receipt + '.t'} fallback={e.receipt} className="mphoto sm" />}
      <span className="xmid"><b>{!sh && '🔒 '}{e.title || '(내용 없음)'}</b>
        <small>{sh && `${name(e.payer)} 냄 · `}{e.cat || '기타'}{sh && parts.join() !== active.join() && ` · ${parts.map(name).join('·')} 몫`}{!!its && ` · 품목 ${its}`}</small>
        {e.memo && <small className="xmemo1">{e.memo}</small>}</span>
      <span className="xr"><b>{fmt(e.amount, e.cur)}</b>{note && <small>{note}</small>}</span>
    </button>
  </div>
}

/* 잔액만큼 주고받았으면 그 통화의 공용 지출을 모두 정산 완료로. 일부만이면 그 금액만 기록 */
function SettleSheet({ f, me, name, single, targets, transfers, onSave, onClose }: { f: Flow; me: number | null; name: (i: number) => string; single: boolean; targets: Expense[]; transfers: Transfer[]; onSave: (ops: Op[], msg: string) => void; onClose: () => void }) {
  const toast = useToast()
  const full = round(f.amount, f.cur)
  const [amt, setAmt] = useState(String(full)), [memo, setMemo] = useState('')
  const a = parseNum(amt), isFull = single && a >= full - eps(f.cur)
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (!(a > 0)) { toast('금액을 넣어주세요'); return }
    const id = newId()
    onSave([
      ...(isFull ? [...targets.map(x => ({ op: 'update' as const, col: 'expenses', id: x.id, data: { settled: true, settledBy: me, settleId: id } })), ...transfers.map(t => ({ op: 'update' as const, col: 'transfers', id: t.id, data: { closed: id } }))] : []),
      { op: 'set', col: 'transfers', id, data: { from: f.from, to: f.to, amount: a, cur: f.cur, memo: memo.trim(), ts: Date.now(), kind: isFull ? 'settle' : 'partial', n: isFull ? targets.length : 0 } },
    ], isFull ? '정산 완료! 잔액 0' : '일부 정산을 기록했어요')
  }
  return <Sheet title={f.to === me ? '받았어' : f.from === me ? '보냈어' : '정산 기록'} onClose={onClose} footer={<div className="actions"><button type="submit" form="ed-form" className="btn primary grow">{isFull ? '정산 완료' : '일부만 기록'}</button></div>}>
    <form id="ed-form" className="ed" onSubmit={submit}>
      <div className="xamt">{name(f.from)} → {name(f.to)} {fmt(full, f.cur)}</div>
      <Field label="실제 주고받은 금액"><input type="text" inputMode="decimal" aria-label="실제 주고받은 금액" value={amt} onChange={e => setAmt(e.target.value)} />
        <div className="hint">{isFull ? `공용 지출 ${targets.length}건(${f.cur})이 모두 정산 완료로 바뀌고 잔액이 0이 돼요.` : a > 0 ? `${fmt(a, f.cur)}만 기록해요.${a < full ? ` 남은 ${fmt(full - a, f.cur)}은 잔액에 그대로 남아요.` : ''}` : ''}</div></Field>
      <Field label="메모"><Text value={memo} onChange={setMemo} placeholder="현금, 토스, 카카오페이 등" /></Field>
    </form>
  </Sheet>
}

function RecordSheet({ t, name, d, onSave, onClose }: { t: Transfer; name: (i: number) => string; d: ListData; onSave: (ops: Op[], msg: string) => void; onClose: () => void }) {
  const settle = t.kind === 'settle'
  const undo = () => onSave([
    ...(settle ? [...d.expenses.filter(e => e.settleId === t.id).map(e => ({ op: 'update' as const, col: 'expenses', id: e.id, data: { settled: false, settledBy: null, settleId: null } })),
      ...d.transfers.filter(x => x.closed === t.id).map(x => ({ op: 'update' as const, col: 'transfers', id: x.id, data: { closed: null } }))] : []),
    { op: 'delete', col: 'transfers', id: t.id }], settle ? '되돌렸어요' : '지웠어요')
  return <Sheet title="정산 기록" onClose={onClose} footer={<div className="actions"><ArmButton className="btn danger grow" label={settle ? '이 정산 되돌리기' : '기록 지우기'} armedLabel="한 번 더 누르면 실행" onConfirm={undo} /></div>}>
    <div className="xamt">{name(t.from)} → {name(t.to)} {fmt(t.amount, t.cur)}</div>
    <dl className="kv"><dt>언제</dt><dd>{when(t.ts)}</dd><dt>종류</dt><dd>{kind(t)}</dd>{t.memo && <><dt>메모</dt><dd>{t.memo}</dd></>}</dl>
    <p className="hint">{settle ? '되돌리면 그때 정리된 지출이 다시 잔액에 들어가요.' : '지우면 잔액에 다시 반영돼요.'}</p>
  </Sheet>
}

function RateSheet({ trip, rate, onClose, onDone }: { trip: Trip; rate: number | null; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(rate ? String(+rate.toFixed(3)) : ''), [err, setErr] = useState('')
  const save = (r: number) => api('rate', { tripId: trip.id, rate: r }).then(onDone).catch((e: ApiError) => setErr(e.offline ? '인터넷 연결이 필요해요' : e.message))
  return <Sheet title="환율" onClose={onClose} footer={<div className="actions"><button type="button" className="btn" onClick={() => save(0)}>자동으로</button><button type="button" className="btn primary grow" onClick={() => parseNum(v) > 0 ? save(parseNum(v)) : setErr('숫자를 넣어주세요')}>저장</button></div>}>
    <div className="ed"><Field label={`1 ${trip.currency} = 몇 원`} hint="여행자 모두에게 적용돼요. 원으로 합쳐 보여 줄 때만 쓰여요."><input type="text" inputMode="decimal" aria-label="환율" value={v} onChange={e => setV(e.target.value)} /></Field>{err && <p className="error">{err}</p>}</div>
  </Sheet>
}
