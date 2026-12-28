import { useState } from 'react'
import { cache } from '../api'
import { Sheet, useToast } from '../components/Sheet'
import { SortableItem, SortableList } from '../components/Sortable'
import type { Op } from '../outbox'
import type { Drop, ListData, Memo } from '../useList'
import { todayLocal } from '../util'
import { InfoBody, InfoCard, MemoCard, isInfo, isList, isTripDoc, memoDone, memoOrder, ownerOf, TRIP_MOVE } from './cards'
import { infoDocOf } from './doc'
import { DropBox } from './Drops'
import { InfoEditor, MemoEditor } from './editors'

type Write = (ops: Op[]) => Promise<'sent' | 'queued'>
type Ed = { kind: 'memo'; memo: Memo | null; owner: number | null } | { kind: 'info'; memo: Memo | null; type: 'doc' | 'flight' | 'hotel' | 'move' } | null

export function useMemoSave(write: Write) {
  const toast = useToast()
  return async (ops: Op[], msg?: string) => {
    try { const how = await write(ops); if (msg) toast(how === 'queued' ? '연결되면 자동으로 저장해요' : msg) }
    catch (e) { toast((e as { code?: string }).code === 'forbidden' ? '수정 권한이 없어요' : (e as Error).message || '저장 실패') }
  }
}

export default function MemoView({ tripId, d, me, people, out, write, onLibrary, onKeep }: { onLibrary?: () => void; onKeep: (x: Drop) => void; tripId: string; d: ListData | null; me: number | null; people: string[]; out: number[]; write: Write }) {
  const save = useMemoSave(write)
  const [secOpen, setSecOpen] = useState<Record<string, boolean>>(() => cache.get('v2_secopen') || {})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [ed, setEd] = useState<Ed>(null)
  if (!d) return <p className="muted">불러오는 중…</p>
  const memos = d.memos
  const toggleOpen = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const sortM = (a: Memo, b: Memo) => (memoDone(a) ? 1 : 0) - (memoDone(b) ? 1 : 0) || memoOrder(b) - memoOrder(a)
  const secs = [
    ...(me !== null ? [{ k: 'mine', title: '내 메모', sub: `${people[me]}만 봄`, list: memos.filter(m => ownerOf(m) === me && !isInfo(m)) }] : []),
    { k: 'shared', title: '공용 메모', sub: '같이 보고 체크', list: memos.filter(m => ownerOf(m) === null && !isInfo(m)) },
    { k: 'info', title: '여행 정보', sub: '쇼핑·준비물 같은 안내 글', list: memos.filter(m => isInfo(m) && !isTripDoc(m)) },
  ]
  const upd = (m: Memo, data: Partial<Memo>) => save([{ op: 'update', col: 'memos', id: m.id, data }])
  const onItem = (m: Memo, iid: string) => upd(m, { items: (m.items || []).map(x => x.id === iid ? { ...x, done: !x.done, doneBy: !x.done ? me : null } : x) })
  const onAll = (m: Memo) => isList(m) && (m.items || []).length ? upd(m, { items: (m.items || []).map(x => ({ ...x, done: !memoDone(m), doneBy: !memoDone(m) ? me : null })) }) : upd(m, { done: !m.done })
  const onBlock = (m: Memo, bid: string) => { const x = infoDocOf(m); upd(m, { type: 'doc', blocks: (x.blocks || []).map(b => b.id === bid && b.k === 'item' ? { ...b, done: !b.done } : b), cover: x.cover || '', links: x.links || [], items: [] }) }
  /* 보이는 순서대로 order 값을 큰 것부터 다시 나눔 (메모는 order 가 큰 게 위) */
  const reorder = (list: Memo[]) => {
    const slots = list.map(memoOrder).sort((a, b) => b - a); const uniq = new Set(slots).size === slots.length; const top = slots[0] || Date.now()
    const ops: Op[] = list.flatMap((m, i) => { const o = uniq ? slots[i] : top - i * 1000; return memoOrder(m) === o ? [] : [{ op: 'update' as const, col: 'memos', id: m.id, data: { order: o } }] })
    if (ops.length) save(ops, '순서를 바꿨어요')
  }
  return <>
    <DropBox tripId={tripId} d={d} people={people} write={write} onKeep={onKeep} />
    <p className="hint">메모를 길게 눌러 끌면 순서를 바꿀 수 있어요 · 체크는 바로 저장돼요</p>
    {secs.map(sec => {
      if (!sec.list.length) return null
      const list = sec.list.slice().sort(sortM); const isOpen = secOpen[sec.k] !== false
      return <details key={sec.k} className="msec" open={isOpen}>
        <summary onClick={e => { e.preventDefault(); const n = { ...secOpen, [sec.k]: !isOpen }; setSecOpen(n); cache.set('v2_secopen', n) }}>
          <h3>{sec.title} <span className="hint">{sec.sub}</span></h3><span className="hint">{list.length}개</span>
        </summary>
        <SortableList ids={list.map(m => m.id)} onReorder={ids => reorder(ids.map(id => list.find(m => m.id === id)!))}>
          <div className="mlist">{list.map(m => <SortableItem key={m.id} id={m.id}>
            {sec.k === 'info'
              ? <InfoCard m={m} open={open.has(m.id)} onToggleOpen={() => toggleOpen(m.id)} onBlock={bid => onBlock(m, bid)} onEdit={() => setEd({ kind: 'info', memo: m, type: 'doc' })} />
              : <MemoCard m={m} me={me} people={people} open={open.has(m.id)} onToggleOpen={() => toggleOpen(m.id)} onItem={iid => onItem(m, iid)} onAll={() => onAll(m)} onEdit={() => setEd({ kind: 'memo', memo: m, owner: ownerOf(m) })} />}
          </SortableItem>)}</div>
        </SortableList>
      </details>
    })}
    {!memos.filter(m => !isTripDoc(m)).length && <div className="card empty">아래 [내 메모] [공용 메모] [정보]로 써요.</div>}
    {onLibrary && <button type="button" className="addlink" onClick={onLibrary}>+ 모아보기에서 정보 가져오기</button>}
    <div className="addbar three">
      {me !== null && <button className="btn" onClick={() => setEd({ kind: 'memo', memo: null, owner: me })}>+ 내 메모</button>}
      <button className="btn" onClick={() => setEd({ kind: 'memo', memo: null, owner: null })}>+ 공용 메모</button>
      <button className="btn" onClick={() => setEd({ kind: 'info', memo: null, type: 'doc' })}>+ 정보</button>
    </div>
    {ed?.kind === 'memo' && <MemoEditor tripId={tripId} memo={ed.memo && memos.find(m => m.id === ed.memo!.id) || ed.memo} initial={{ type: 'list', owner: ed.owner }} me={me} people={people} out={out} onSave={save} onClose={() => setEd(null)} />}
    {ed?.kind === 'info' && <InfoEditor tripId={tripId} memo={ed.memo} type={ed.type} onSave={save} onClose={() => setEd(null)} />}
  </>
}

/* ---------- 헤더의 [항공·숙소] 시트: 항공 | 이동 | 숙소 ---------- */
type Tab = 'flight' | 'move' | 'hotel'
function defaultTab(start: string, end: string): Tab {
  const t = todayLocal(); const h = new Date().getHours()
  if (!start || t < start) return 'flight'
  if (t === start) return h < 12 ? 'flight' : 'move'
  if (end && t === end) return h < 8 ? 'move' : 'flight'
  if (end && t > end) return 'flight'
  return 'hotel'
}
export function TripInfoSheet({ tripId, d, start, end, write, onClose }: { tripId: string; d: ListData | null; start: string; end: string; write: Write; onClose: () => void }) {
  const save = useMemoSave(write)
  const [tab, setTab] = useState<Tab>(() => defaultTab(start, end))
  const [ed, setEd] = useState<{ memo: Memo | null; type: Tab } | null>(null)
  const docs = (d?.memos || []).filter(m => isInfo(m) && ownerOf(m) === null)
  const lists: Record<Tab, Memo[]> = { flight: docs.filter(m => m.type === 'flight'), move: docs.filter(m => m.id === TRIP_MOVE || m.kind === 'move'), hotel: docs.filter(m => m.type === 'hotel') }
  const lbl = { flight: '항공편', move: '이동', hotel: '숙소' }[tab]
  if (ed) return <InfoEditor tripId={tripId} memo={ed.memo} type={ed.type} onSave={save} onClose={() => setEd(null)} />
  return <Sheet title="항공 · 숙소" onClose={onClose}>
    <div className="seg">{(['flight', 'move', 'hotel'] as Tab[]).map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{{ flight: '✈ 항공', move: '🚌 이동', hotel: '🏨 숙소' }[t]}</button>)}</div>
    {lists[tab].length ? lists[tab].map(m => (
      <div key={m.id} className="card minfo tinfo">
        <h3>{m.title || '제목 없음'}{m.tag && <span className="pill">{m.tag}</span>}</h3>
        <InfoBody m0={m} onBlock={bid => { const x = infoDocOf(m); save([{ op: 'update', col: 'memos', id: m.id, data: { type: 'doc', blocks: (x.blocks || []).map(b => b.id === bid && b.k === 'item' ? { ...b, done: !b.done } : b), cover: x.cover || '', links: x.links || [], items: [] } }]) }} />
        <div className="mfoot"><span /><button type="button" className="btn sm" onClick={() => setEd({ memo: m, type: tab })}>수정</button></div>
      </div>
    )) : <p className="hint">아직 {lbl} 정보가 없어요.</p>}
    <button type="button" className="addlink" onClick={() => setEd({ memo: null, type: tab })}>+ {lbl} 추가</button>
  </Sheet>
}
