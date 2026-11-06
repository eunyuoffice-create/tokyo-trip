import { useState } from 'react'
import { Img } from '../images'
import type { Block, Memo, MemoItem } from '../useList'
import { mapUrl } from '../util'
import { Body, copyText, Inline, LinkBtns } from './format'
import { useToast } from '../components/Sheet'
import { Sheet } from '../components/Sheet'

export const TRIP_MOVE = 'note-move'   // 도쿄: '공항 ↔ 이케부쿠로' 이동 메모
export const isInfo = (m: Memo) => m.cat === 'info'
export const isTripDoc = (m: Memo) => m.type === 'flight' || m.type === 'hotel' || m.id === TRIP_MOVE || m.kind === 'move'
export const ownerOf = (m: { owner?: number | null | string }) => (m.owner === null || m.owner === undefined || m.owner === '') ? null : +m.owner
export const isList = (m: Memo) => m.type !== 'text' && m.type !== 'flight' && m.type !== 'doc' && m.type !== 'hotel'
export const memoDone = (m: Memo) => { const it = m.items || []; return isList(m) && it.length ? it.every(i => i.done) : !!m.done }
export const memoOrder = (m: Memo) => m.order || m.ts || 0
export const doneLast = <T extends { done?: boolean },>(a: T[]) => [...a.filter(x => !x.done), ...a.filter(x => x.done)]

/** 여행 정보: 옛 모양(list/text)도 문서(doc) 모양으로 */
export function infoDocOf(m: Memo): Memo {
  if (m.type === 'doc' || m.type === 'flight' || m.type === 'hotel') return m
  if (m.type === 'list' || (!m.type && m.items)) return { ...m, type: 'doc', cover: (m.images || [])[0] || '', links: m.links || [],
    blocks: (m.items || []).map(it => ({ k: 'item', id: it.id, title: it.text, desc: '', img: it.img || '', link: null, done: !!it.done }) as Block) }
  return { ...m, type: 'doc', cover: (m.images || [])[0] || '', links: m.links || [], blocks: [], body: m.body || '' }
}

const Check = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" style={{ opacity: on ? 1 : 0 }}><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
export function CheckBox({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return <button type="button" className={'cbox' + (on ? ' on' : '')} aria-pressed={on} aria-label={label} onClick={e => { e.preventDefault(); e.stopPropagation(); onClick() }}><Check on={on} /></button>
}
function Photo({ id, className }: { id: string; className?: string }) {
  const [big, setBig] = useState('')
  return <>
    <span className="ph" onClick={e => e.stopPropagation()}><Img id={id} className={className || 'mphoto'} onClick={setBig} /></span>
    {big && <Sheet title="사진" onClose={() => setBig('')}><img className="lightbox" src={big} alt="" /></Sheet>}
  </>
}

/* ---------- 내 메모 · 공용 메모 (체크 리스트 / 글) ---------- */
export function MemoCard({ m, me, people, open, onToggleOpen, onItem, onAll, onEdit }: {
  m: Memo; me: number | null; people: string[]; open: boolean; onToggleOpen: () => void
  onItem: (itemId: string) => void; onAll: () => void; onEdit: () => void
}) {
  const list = isList(m); const items = m.items || []; const done = items.filter(i => i.done).length; const priv = ownerOf(m) !== null
  const title = m.title || (list ? '제목 없는 리스트' : (String(m.body || '').replace(/\s+/g, ' ').trim().slice(0, 30) || '제목 없는 글'))
  const mdone = memoDone(m)
  const row = (it: MemoItem) => (
    <div key={it.id} className={'mli' + (it.done ? ' done' : '')}>
      <CheckBox on={!!it.done} onClick={() => onItem(it.id)} label="완료" />
      {it.img && <Photo id={it.img} className="mphoto sm" />}
      <span className="mtx"><Inline text={it.text} /></span>
    </div>
  )
  let inner
  if (list) {
    if (!items.length) inner = <p className="hint">아직 항목이 없어요.</p>
    else if (priv) inner = doneLast(items).map(row)
    else {
      // 공용: 담당자별로 (나 → 다른 멤버 → 담당 없음)
      const whoOf = (it: MemoItem) => (it.who === null || it.who === undefined || !people[+it.who]) ? null : +it.who
      const order: (number | null)[] = [...(me !== null ? [me] : []), ...people.map((_, i) => i).filter(i => i !== me), null]
      const groups = order.map(w => ({ w, sub: items.filter(it => whoOf(it) === w) })).filter(g => g.sub.length)
      inner = groups.length === 1 && groups[0].w === null ? doneLast(groups[0].sub).map(row)
        : groups.map(g => <div key={String(g.w)} className="wgrp">
          <div className="wgrp-h"><span className={'who' + (g.w === null ? ' none' : g.w === me ? ' me' : '')}>{g.w === null ? '담당 없음' : people[g.w]}</span><span className="hint">{g.sub.filter(i => i.done).length}/{g.sub.length}</span></div>
          {doneLast(g.sub).map(row)}
        </div>)
    }
  } else inner = String(m.body || '').trim() ? <Body text={m.body!} /> : <p className="hint">내용이 없어요.</p>
  const imgs = m.images || []
  return (
    <details className={'card macc' + (mdone ? ' mdone' : '')} open={open}>
      <summary onClick={e => { e.preventDefault(); onToggleOpen() }}>
        <CheckBox on={mdone} onClick={onAll} label={list ? '전체 체크' : '확인 완료'} />
        <span className="micon" aria-hidden="true">{list ? '☑' : '✎'}</span>
        <span className="mtitle">{priv && <span className="lock" aria-label="나만 봄">🔒</span>}{title}</span>
        {list && items.length > 0 && <span className={'mprog' + (done === items.length ? ' ok' : '')}>{done}/{items.length}</span>}
        <span className="chev" aria-hidden="true" />
      </summary>
      <div className="macc-b">
        {list && imgs[0] && <div className="mcover"><Photo id={imgs[0]} className="mphoto cover" /></div>}
        {inner}
        {!list && imgs.length > 0 && <div className="thumbs view">{imgs.map(id => <Photo key={id} id={id} />)}</div>}
        <div className="mfoot"><span className="hint">{list ? `${done}/${items.length} 완료` : ''}</span><button type="button" className="btn sm" onClick={onEdit}>수정</button></div>
      </div>
    </details>
  )
}

/* ---------- 여행 정보 (글·체크 항목 문서 / 항공편 / 숙소) ---------- */
function InfoSub({ text }: { text?: string }) {
  if (!String(text || '').trim()) return null
  return <>{String(text).split('\n').map((l, i) => {
    const s = l.trim(); let x: RegExpMatchArray | null
    if (!s) return null
    if ((x = s.match(/^##\s*(.+)/))) return <div key={i} className="sub-h"><Inline text={x[1]} /></div>
    if ((x = s.match(/^[-•]\s+(.+)/))) return <p key={i} className="bul">· <Inline text={x[1]} /></p>
    return <p key={i}><Inline text={s} /></p>
  })}</>
}
function CopyBtn({ text, label = '복사', className = 'cpbtn' }: { text: string; label?: string; className?: string }) {
  const toast = useToast(); const [ok, setOk] = useState(false)
  return <button type="button" className={className + (ok ? ' ok' : '')} onClick={async e => { e.preventDefault(); e.stopPropagation(); const r = await copyText(text); toast(r ? '복사했어요' : '복사가 안 돼요. 길게 눌러 직접 복사해 주세요'); if (r) { setOk(true); setTimeout(() => setOk(false), 1200) } }}>{label}</button>
}
const flightText = (m: Memo) => (m.legs || []).map(x => [x.d, [m.tag, x.no].filter(Boolean).join(' '), `${x.f || ''} ${x.ft || ''} → ${x.t || ''} ${x.tt || ''}`.trim(), [x.fs, x.ts].filter(Boolean).join(' → ')].filter(Boolean).join(' · ')).join('\n')

export function InfoBody({ m0, onBlock }: { m0: Memo; onBlock?: (blockId: string) => void }) {
  const m = infoDocOf(m0)
  const [cpOpen, setCpOpen] = useState(false)
  if (m.type === 'flight') {
    const legs = m.legs || []
    return <>
      {m.cover && <Photo id={m.cover} className="mphoto cover" />}
      {legs.map((x, i) => (
        <div key={i} className="flight">
          <div><div className="ap">{x.f}</div><div className="tm">{x.ft}</div><div className="sm">{[x.d, x.fs].filter(Boolean).join(' · ')}</div></div>
          <div className="arrow">{x.no && <CopyBtn text={x.no} label={x.no} className="cpno" />}<br />→</div>
          <div className="r"><div className="ap">{x.t}</div><div className="tm">{x.tt}</div><div className="sm">{x.ts}</div></div>
        </div>
      ))}
      {legs.length > 0 && <div className="cpbar"><CopyBtn text={flightText(m)} label="항공편 정보 전체 복사" /></div>}
      <InfoSub text={m.body} /><LinkBtns links={m.links} />
    </>
  }
  if (m.type === 'hotel') {
    const h = m.hotel || {}; const mapq = h.q || h.addrJa || h.addr || m.title || ''
    const rows: [string, string | undefined, boolean?][] = [['호텔 이름 · 현지', h.nameJa], ['호텔 이름 · 영어', h.nameEn], ['우편번호', h.zip], ['주소 · 현지', h.addrJa], ['주소 · 영어', h.addrEn], ['전화', h.tel, true]]
    const cps = rows.filter(r => r[1])
    return <>
      {m.cover && <Photo id={m.cover} className="mphoto cover" />}
      <dl className="kv">
        {h.addr && <><dt>위치</dt><dd>{h.addr}</dd></>}
        {(h.cin || h.cout) && <><dt>체크인·아웃</dt><dd>{[h.cin && '체크인 ' + h.cin, h.cout && '체크아웃 ' + h.cout].filter(Boolean).join(' · ')}</dd></>}
      </dl>
      <InfoSub text={m.body} />
      <div className="links">{mapq && <a className="btn sm" href={mapUrl(mapq)} target="_blank" rel="noreferrer">지도 열기 ↗</a>}{(m.links || []).filter(x => x.u).map((x, i) => <a key={i} className="btn sm" href={x.u} target="_blank" rel="noreferrer">{x.l || x.u} ↗</a>)}</div>
      {cps.length > 0 && <div className={'cpwrap' + (cpOpen ? ' open' : '')}>
        <button type="button" className="cptoggle" onClick={() => setCpOpen(!cpOpen)}>{cpOpen ? '복사용 정보 접기' : '복사용 정보 자세히 보기'}</button>
        <div className="cpl">{cps.map(([l, v, tel]) => <div key={l} className="cprow"><div><span className="hint">{l}</span><b>{v}</b></div><div className="cpa">{tel && <a className="cpbtn" href={'tel:' + v}>전화</a>}<CopyBtn text={v!} /></div></div>)}</div>
      </div>}
    </>
  }
  // 글 문서: 단락 + 체크 항목 (연속된 체크 항목은 한 묶음)
  const blocks = m.blocks || []; const out: React.ReactNode[] = []; let run: Extract<Block, { k: 'item' }>[] = []
  const flush = (k: string) => {
    if (!run.length) return
    out.push(<div key={'cl' + k} className="cl">{run.map(it => (
      <label key={it.id} className={it.done ? 'done' : ''}>
        <input type="checkbox" checked={!!it.done} onChange={() => onBlock?.(it.id)} disabled={!onBlock} />
        {it.img && <Photo id={it.img} className="mphoto xs" />}
        <span><b>{it.title}</b>{it.desc && <Desc text={it.desc} />}{it.link?.u && <a className="ilink" href={it.link.u} target="_blank" rel="noreferrer">{it.link.l || '링크'} ↗</a>}</span>
      </label>
    ))}</div>); run = []
  }
  blocks.forEach((b, i) => {
    if (b.k === 'item') { run.push(b); return }
    flush(String(i))
    out.push(<div key={b.id || i} className="isec">{b.title && <div className="sub-h">{b.title}</div>}{b.img && <Photo id={b.img} className="mphoto cover" />}<InfoSub text={b.body} /><LinkBtns links={b.links} /></div>)
  })
  flush('end')
  const its = blocks.filter(b => b.k === 'item') as Extract<Block, { k: 'item' }>[]
  return <>
    {m.cover && <Photo id={m.cover} className="mphoto cover" />}
    <InfoSub text={m.body} /><LinkBtns links={m.links} />
    {out}
    {its.length > 0 && <div className="hint right">{its.filter(i => i.done).length}/{its.length} 완료</div>}
  </>
}
/* 체크 항목 설명: 3줄 넘으면 접기 */
function Desc({ text }: { text: string }) {
  const [open, setOpen] = useState(false); const long = text.split('\n').length > 3 || text.length > 140
  return <span className={'cldesc' + (long && !open ? ' clamp' : '')}>
    {text.split('\n').map((l, i) => <span key={i} className="dl"><Inline text={l} /></span>)}
    {long && <button type="button" className="more" onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(!open) }}>{open ? '접기' : '자세히 보기'}</button>}
  </span>
}

export function InfoCard({ m, open, onToggleOpen, onBlock, onEdit }: { m: Memo; open: boolean; onToggleOpen: () => void; onBlock: (blockId: string) => void; onEdit: () => void }) {
  return (
    <details className="card minfo" open={open}>
      <summary onClick={e => { e.preventDefault(); onToggleOpen() }}><h3>{m.title || '제목 없음'}{m.tag && <span className="pill">{m.tag}</span>}</h3><span className="chev" aria-hidden="true" /></summary>
      <div className="minfo-b">
        <InfoBody m0={m} onBlock={onBlock} />
        <div className="mfoot"><span /><button type="button" className="btn sm" onClick={onEdit}>수정</button></div>
      </div>
    </details>
  )
}
