// 지출 한 건: 새로 쓰기 / 보기 → 수정. 영수증 사진·품목·나누기까지
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Link } from '../api'
import { Area, Chips, cleanLinks, Field, LinksEditor, Text, Toggle } from '../components/fields'
import { ArmButton, Sheet, useToast } from '../components/Sheet'
import { dropReceipt, Img, pickFile, uploadReceipt } from '../images'
import type { Op } from '../outbox'
import type { Expense, ExpItem } from '../useList'
import { newId } from '../useTrip'
import { attached, autoCalc, eps, fmt, isShared, parseNum, rcMismatch, round, sym } from './calc'
import { readReceipt, receiptError } from './receipt'

export const CATS = ['식비', '교통', '덕질', '쇼핑', '입장', '숙소', '기타']
export type Ctx = { tripId: string; me: number | null; people: string[]; out: number[]; curs: string[]; days: string[]; today: string; dayLabel: (d: string) => string }
export type Draft = Partial<Expense> & { priv: boolean; fresh?: string }   // fresh = 이번에 올린 영수증 사진 id

export default function ExpenseSheet({ ctx, item, draft, onSave, onClose }: {
  ctx: Ctx; item: Expense | null; draft?: Draft; onSave: (ops: Op[], msg: string) => void; onClose: () => void
}) {
  const { people, me, curs, tripId } = ctx, all = people.map((_, i) => i), active = all.filter(i => !ctx.out.includes(i))
  const toast = useToast()
  const src: Partial<Expense> = item || draft || {}
  const [view, setView] = useState(!!item)
  const [big, setBig] = useState('')
  const [busy, setBusy] = useState('')
  const [itEdit, setItEdit] = useState(false)
  const [d, setD] = useState(() => {
    const items: ExpItem[] = (src.items || []).map(x => ({ ...x, name: x.name || '', nameKo: x.nameKo || '', qty: +x.qty || 1, price: +x.price || 0, sel: x.sel !== false }))
    const rcTotal = +(src.rcTotal || 0)
    return {
      priv: me !== null && (item ? !isShared(item) : !!draft?.priv), title: src.title || '', memo: src.memo || '', amount: src.amount ? String(src.amount) : '',
      cur: src.cur || curs[0], day: src.day || ctx.today, cat: src.cat || '식비', payer: src.payer ?? me ?? active[0] ?? 0,
      parts: src.parts?.length && !(item && !isShared(item)) ? src.parts.slice() : active,
      split: !!src.custom, custom: Object.fromEntries(Object.entries(src.custom || {}).map(([k, v]) => [k, String(v)])) as Record<string, string>,
      links: (src.links || []) as Link[], settled: !!src.settled, receipt: src.receipt || '', items, rcTotal,
      // 예전 지출엔 autoSum 이 없음: 금액이 품목 합계와 같으면 자동 합산으로 봄
      auto: src.autoSum ?? (!items.length || Math.round(autoCalc(items, rcTotal)) === Math.round(src.amount || 0)),
    }
  })
  type D = typeof d
  const up = (p: Partial<D>) => setD(x => ({ ...x, ...p }))
  /** 품목·영수증이 바뀌면 금액도 자동으로 (열기만 해서는 저장된 금액을 바꾸지 않음) */
  const recalc = (x: D): D => { if (!x.auto || !x.items.length) return x; const v = Math.max(0, round(autoCalc(x.items, x.rcTotal), x.cur)); return { ...x, amount: v ? String(v) : '' } }
  const setItems = (items: ExpItem[], more: Partial<D> = {}) => setD(x => recalc({ ...x, ...more, items }))

  /* 이 창에서 올린 사진: 저장하지 않고 닫으면 지움 */
  const fresh = useRef(new Set(draft?.fresh ? [draft.fresh] : [])), closed = useRef(false), saved = useRef(false)
  const touched = useRef(new Set<string>())
  const close = useCallback(() => {
    closed.current = true; if (!saved.current) fresh.current.forEach(id => dropReceipt(tripId, id)); onClose()
  }, [onClose, tripId])
  useEffect(() => { closed.current = false; return () => { closed.current = true } }, [])

  async function attach(camera: boolean) {
    const f = await pickFile(camera); if (!f || closed.current) return
    setBusy('사진 올리는 중…')
    try {
      const p = await uploadReceipt(tripId, f)
      if (closed.current) { dropReceipt(tripId, p.id); return }
      if (d.receipt && fresh.current.delete(d.receipt)) dropReceipt(tripId, d.receipt)
      fresh.current.add(p.id); up({ receipt: p.id })
      if (p.queued) { toast('연결되면 사진이 올라가요. 영수증 읽기는 못 했어요'); return }
      setBusy('영수증 읽는 중… 그동안 입력해도 돼요')
      try {
        const r = await readReceipt(tripId, p.data); if (closed.current) return
        if (!r.isReceipt || !(r.amount > 0 || r.items.length)) { toast('사진을 붙였어요'); return }
        setD(x => {
          const keep = (k: string) => !!item || touched.current.has(k)   // 직접 고른 값·기존 지출은 그대로
          const next = { ...x, items: [...r.items, ...x.items.filter(i => i.man)], rcTotal: r.amount, title: x.title.trim() ? x.title : r.title,
            cur: !keep('cur') && curs.includes(r.cur) ? r.cur : x.cur, day: !keep('day') && ctx.days.includes(r.day) ? r.day : x.day, cat: !keep('cat') && CATS.includes(r.cat) ? r.cat : x.cat }
          if (!parseNum(x.amount) && r.amount) next.amount = String(r.amount)
          return recalc(next)
        })
        toast(r.items.length ? `영수증 품목 ${r.items.length}개를 읽었어요` : '영수증을 읽었어요')
      } catch (e) { if (!closed.current) toast('사진은 붙였어요 · ' + receiptError(e)) }
    } catch (e) { toast('사진을 못 올렸어요: ' + (e as Error).message) }
    finally { if (!closed.current) setBusy('') }
  }

  // 고를 수 있는 사람: 지금 가는 사람 + 이 지출에 이미 들어 있는 사람(나중에 뺀 사람)
  const canPay = all.filter(i => active.includes(i) || i === src.payer), canPart = all.filter(i => active.includes(i) || src.parts?.includes(i))
  const amt = parseNum(d.amount)
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (view || busy) return
    if (!(amt > 0)) { toast('금액을 넣어주세요'); return }
    if (!d.priv && !d.parts.length) { toast('나눌 사람을 골라주세요'); return }
    const items = d.items.filter(x => (x.nameKo || x.name).trim() || x.price).map(x => ({ ...x, name: (x.name || x.nameKo).trim(), nameKo: x.nameKo.trim() }))
    const { id = newId(), settledBy, settleId, ...rest } = (item || {}) as Partial<Expense>
    delete rest.settled   // 정산 표시는 공용일 때만 아래에서 다시 넣음
    const data: Record<string, unknown> = { ...rest, rcNote: src.rcNote ?? null, title: d.title.trim(), memo: d.memo.trim(), amount: amt, cur: d.cur, day: d.day, cat: d.cat || '기타', links: cleanLinks(d.links), ts: src.ts || Date.now(),
      receipt: d.receipt || null, items: items.length ? items : null, rcTotal: d.rcTotal || null, autoSum: items.length ? d.auto : null }
    if (d.priv) Object.assign(data, { owner: me, payer: me, parts: [me], custom: null })
    else Object.assign(data, { owner: null, payer: d.payer, parts: d.parts, custom: d.split ? Object.fromEntries(d.parts.map(i => [i, parseNum(d.custom[i])])) : null,
      settled: d.settled, settledBy: d.settled ? settledBy ?? me : null, settleId: d.settled ? settleId || null : null })
    saved.current = true
    fresh.current.forEach(x => { if (x !== d.receipt) dropReceipt(tripId, x) })
    if (item?.receipt && item.receipt !== d.receipt) dropReceipt(tripId, item.receipt)
    onSave([{ op: 'set', col: 'expenses', id, data }], item ? '수정했어요' : '저장했어요')
  }
  function remove() {
    if (item!.receipt) dropReceipt(tripId, item!.receipt)
    fresh.current.forEach(x => dropReceipt(tripId, x)); saved.current = true
    onSave([{ op: 'delete', col: 'expenses', id: item!.id }], '삭제했어요')
  }

  const who = (i: number) => (people[i] || `멤버${i + 1}`) + (i === me ? ' (나)' : '')
  const each = d.parts.length ? amt / d.parts.length : 0
  const rest = amt - d.parts.reduce((t, i) => t + parseNum(d.custom[i]), 0)
  const sel = d.items.filter(x => x.sel).length, mism = rcMismatch(d.items, d.rcTotal)
  const calc = autoCalc(d.items, d.rcTotal)
  const photo = d.receipt && <button type="button" className="thumb" aria-label="영수증 크게 보기" onClick={() => setBig(d.receipt)}><Img id={d.receipt + '.t'} fallback={d.receipt} /></button>

  /* ---------- 보기 ---------- */
  if (view && item) return <Sheet title="지출" onClose={close} footer={<div className="actions"><button type="button" className="btn primary grow" onClick={() => setView(false)}>수정하기</button></div>}>
    <div className="xview">
      <div className="xamt">{fmt(item.amount, item.cur)}</div>
      <h3>{item.title || '(내용 없음)'}</h3>
      {item.memo && <p className="xmemo">{item.memo}</p>}
      <dl className="kv">
        {d.priv ? <><dt>구분</dt><dd>개인 지출 · 나만 봄</dd></> : <>
          <dt>낸 사람</dt><dd>{who(d.payer)}</dd>
          <dt>나눔</dt><dd>{d.split ? d.parts.map(i => `${people[i]} ${fmt(parseNum(d.custom[i]), d.cur)}`).join(' · ') : `${d.parts.length > 1 && d.parts.length >= active.length ? `${d.parts.length}명 똑같이` : d.parts.map(i => people[i]).join('·') + ' 몫'} · 1인 ${fmt(each, d.cur)}`}</dd>
          {d.settled && <><dt>정산</dt><dd>이 건은 정산 완료</dd></>}
        </>}
        <dt>날짜</dt><dd>{ctx.dayLabel(d.day)}</dd><dt>카테고리</dt><dd>{d.cat}</dd>
      </dl>
      {d.links.length > 0 && <div className="links">{d.links.map((l, i) => <a key={i} className="btn sm" href={l.u} target="_blank" rel="noreferrer">{l.l || l.u.replace(/^https?:\/\//, '').slice(0, 30)} ↗</a>)}</div>}
      {(photo || d.items.length > 0) && <div className="xrc">{photo}{d.items.length > 0 && <div className="xits">
        {d.items.map((x, i) => <div key={i} className={'xit' + (x.sel ? '' : ' off')}><span>{x.nameKo || x.name}{x.qty > 1 && ` ×${x.qty}`}</span><b>{fmt(x.price, d.cur)}</b></div>)}
        {d.rcTotal > 0 && <div className="xit sum"><span>영수증 합계</span><b>{fmt(d.rcTotal, d.cur)}</b></div>}
      </div>}</div>}
    </div>
    {big && <Sheet title="영수증" onClose={() => setBig('')}><Img id={big} className="lightbox" /></Sheet>}
  </Sheet>

  /* ---------- 쓰기 ---------- */
  const setIt = (i: number, p: Partial<ExpItem>) => setItems(d.items.map((x, j) => j === i ? { ...x, ...p } : x))
  const toggleIt = (i: number) => {
    const s = !d.items[i].sel, link = attached(d.items, i)
    setItems(d.items.map((x, j) => j === i || link.includes(j) ? { ...x, sel: s } : x)); if (link.length && !s) toast(`붙어 있던 할인 ${link.length}줄도 같이 뺐어요`)
  }
  const setQty = (i: number, q: number) => { const x = d.items[i]; q = Math.max(1, Math.min(999, Math.round(q) || 1)); setIt(i, { qty: q, price: round(x.price / x.qty * q, d.cur) }) }
  const delIt = (i: number) => {
    const x = d.items[i], tot = d.items.filter(y => !y.man).reduce((t, y) => t + y.price, 0)
    const cut = !x.man && d.rcTotal > 0 && tot > 0 ? round(d.rcTotal * x.price / tot, d.cur) : 0
    setItems(d.items.filter((_, j) => j !== i), { rcTotal: Math.max(0, d.rcTotal - cut) }); if (cut) toast(`영수증 합계에서 그 품목 몫 ${fmt(cut, d.cur)}도 뺐어요`)
  }
  return <Sheet title={item ? '지출 수정' : d.priv ? '내 지출' : '공용 지출'} onClose={close} footer={<div className="actions">
    {item && <ArmButton label="삭제" armedLabel="한 번 더 누르면 삭제" onConfirm={remove} />}
    <button type="submit" form="ed-form" className="btn primary grow" disabled={!!busy}>{busy ? '사진 처리 중…' : item ? '수정 저장' : '저장'}</button></div>}>
    <form id="ed-form" className="ed" onSubmit={submit} autoComplete="off">
      <Field label={<>금액 <span className="req" aria-label="필수">*</span></>}>
        <div className="xmoney">
          <input type="text" inputMode="decimal" aria-label="금액" placeholder="0" autoFocus={!item && !draft?.receipt} value={d.amount}
            onChange={e => { if (d.auto && d.items.length) toast('금액을 직접 넣어서 자동 합산을 껐어요'); up({ amount: e.target.value, auto: d.items.length ? false : d.auto }) }} />
          <div className="seg">{[...new Set([...curs, d.cur])].map(c => <button type="button" key={c} aria-label={c} aria-pressed={d.cur === c} onClick={() => { touched.current.add('cur'); up({ cur: c }) }}>{sym(c)}</button>)}</div>
        </div>
      </Field>
      <Field label="내용"><Text value={d.title} onChange={v => up({ title: v })} placeholder="예: 점심, 버스표" />
        <Area value={d.memo} onChange={v => up({ memo: v })} placeholder="설명 (선택)" /></Field>

      <div className="fld xrcbox">
        <div className="row-h"><span>영수증{d.items.length > 0 && ` · ${sel === d.items.length ? `품목 ${sel}개` : `품목 ${sel}/${d.items.length}개`} · 합계 ${fmt(calc, d.cur)}`}</span>
          {d.items.length > 0 && <button type="button" className="addlink sm" onClick={() => { if (itEdit) setItems(d.items.filter(x => (x.nameKo || x.name).trim() || x.price)); setItEdit(!itEdit) }}>{itEdit ? '품목 수정 끝' : '품목 수정'}</button>}</div>
        {mism !== null && <p className="error small">품목 합 {fmt(mism, d.cur)} · 영수증 {fmt(d.rcTotal, d.cur)} — 합계를 잘못 읽었을 수 있어요</p>}
        {(photo || d.items.length > 0) && <div className="xrc">{photo}<div className="xits">
          {d.items.map((x, i) => itEdit
            ? <div key={i} className="xited">
                <input type="text" aria-label="품목 이름" placeholder="품목 이름" maxLength={60} value={x.nameKo || x.name} onChange={e => setIt(i, { nameKo: e.target.value, ...(x.man ? { name: e.target.value } : {}) })} />
                <div><button type="button" className="x" aria-label="수량 빼기" onClick={() => setQty(i, x.qty - 1)}>−</button><span>{x.qty}</span><button type="button" className="x" aria-label="수량 더하기" onClick={() => setQty(i, x.qty + 1)}>+</button>
                  <PriceInput value={x.price} onChange={v => setIt(i, { price: v })} /><button type="button" className="x" aria-label="품목 삭제" onClick={() => delIt(i)}>×</button></div>
              </div>
            : <button type="button" key={i} className={'xit' + (x.sel ? '' : ' off')} aria-pressed={x.sel} onClick={() => toggleIt(i)}><i className={'cbox' + (x.sel ? ' on' : '')}>{x.sel && '✓'}</i><span>{x.nameKo || x.name}{x.qty > 1 && ` ×${x.qty}`}</span><b>{fmt(x.price, d.cur)}</b></button>)}
        </div></div>}
        {d.items.length > 0 && <Toggle label="품목 합계로 금액 자동 입력" value={d.auto} onChange={v => setD(x => recalc({ ...x, auto: v }))} />}
        {busy && <p className="hint" role="status">{busy}</p>}
        <div className="row-tools">
          <button type="button" className="btn sm" disabled={!!busy} onClick={() => attach(true)}>{d.receipt ? '다시 찍기' : '사진 찍기'}</button>
          <button type="button" className="btn sm" disabled={!!busy} onClick={() => attach(false)}>앨범</button>
          <button type="button" className="btn sm" onClick={() => { setItems([...d.items, { name: '', nameKo: '', qty: 1, price: 0, sel: true, man: true }]); setItEdit(true) }}>+ 품목</button>
          {d.receipt && !busy && <button type="button" className="btn sm" onClick={() => up({ receipt: '' })}>사진 빼기</button>}
        </div>
      </div>

      <Field label="날짜">
        <Chips options={[...new Set([...ctx.days, d.day])]} value={d.day} onChange={v => { touched.current.add('day'); if (v) up({ day: v }) }} labels={Object.fromEntries([...ctx.days, d.day].map(x => [x, ctx.dayLabel(x)]))} />
        <input type="date" className={d.day === 'pre' || !d.day ? 'nodate' : ''} aria-label="다른 날짜" value={d.day === 'pre' ? '' : d.day} onChange={e => { touched.current.add('day'); if (e.target.value) up({ day: e.target.value }) }} />
      </Field>
      <Field label="카테고리"><Chips options={CATS} value={d.cat} onChange={v => { touched.current.add('cat'); if (v) up({ cat: v }) }} /></Field>
      {me !== null && <Field label="구분"><div className="seg"><button type="button" aria-pressed={d.priv} onClick={() => up({ priv: true })}>개인 · 나만 봄</button><button type="button" aria-pressed={!d.priv} onClick={() => up({ priv: false })}>공용 · 같이 나눔</button></div></Field>}
      {!d.priv && <>
        <Field label="누가 냈어요?"><Chips options={canPay.map(String)} value={String(d.payer)} onChange={v => v && up({ payer: +v })} labels={Object.fromEntries(all.map(i => [i, who(i)]))} /></Field>
        <Field label="누구 몫으로 나눌까">
          <div className="chips wrap tight">{canPart.map(i => <button type="button" key={i} className="chip sm" aria-pressed={d.parts.includes(i)} onClick={() => up({ parts: d.parts.includes(i) ? d.parts.filter(x => x !== i) : [...d.parts, i].sort((a, b) => a - b) })}>{people[i]}</button>)}</div>
          {!d.split && <div className="hint">{!d.parts.length ? '나눌 사람을 골라주세요' : d.parts.length > 1 ? `${d.parts.length}명이 1인 ${fmt(each, d.cur)}씩` : d.parts[0] === d.payer ? `${people[d.payer]} 혼자 몫 — 나눔 없음` : `${people[d.parts[0]]} 몫 전액 → ${people[d.payer]}에게 ${fmt(amt, d.cur)}`}</div>}
        </Field>
        <Toggle label="금액 직접 나누기" value={d.split} onChange={v => up({ split: v })} />
        {d.split && <div className="fld">{d.parts.map(i => <label key={i} className="xsplit"><span>{people[i]}</span><input type="text" inputMode="decimal" placeholder="0" value={d.custom[i] || ''} onChange={e => up({ custom: { ...d.custom, [i]: e.target.value } })} /></label>)}
          <div className={Math.abs(rest) > eps(d.cur) ? 'error small' : 'hint'}>{Math.abs(rest) > eps(d.cur) ? `남는 ${fmt(rest, d.cur)}은 ${people[d.parts[0]] || ''}에게 붙어요` : '합계가 딱 맞아요'}</div></div>}
        {item && <Toggle label="이 건은 정산 완료 (잔액에서 뺌)" value={d.settled} onChange={v => up({ settled: v })} />}
      </>}
      <Field label="링크"><LinksEditor value={d.links} onChange={v => up({ links: v })} /></Field>
    </form>
    {big && <Sheet title="영수증" onClose={() => setBig('')}><Img id={big} className="lightbox" /></Sheet>}
  </Sheet>
}

/* 입력 중인 글자('-', '1.')를 지우지 않게 글자로 들고 있음. 수량 버튼으로 값이 바뀌면 따라감 */
function PriceInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [s, setS] = useState(value ? String(value) : '')
  return <input type="text" inputMode="decimal" aria-label="가격" placeholder="0" value={parseNum(s) === value ? s : value ? String(value) : ''} onChange={e => { setS(e.target.value); onChange(parseNum(e.target.value)) }} />
}
