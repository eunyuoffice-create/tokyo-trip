import { useEffect, useRef, useState } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { overCard } from '../components/Sortable'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { ReactNode } from 'react'
import { ArmButton, Sheet, useToast } from '../components/Sheet'
import { Area, Chips, Field, ImagesEditor, LinksEditor, Text, Toggle, cleanLinks } from '../components/fields'
import { Img, pickImages } from '../images'
import type { Op } from '../outbox'
import type { Block, Hotel, Leg, Link, Memo, MemoItem } from '../useList'
import { newId } from '../useTrip'
import { CheckBox, isTripDoc, ownerOf } from './cards'
import { infoDocOf } from './doc'
import { FormatHelp } from './format'

type Save = (ops: Op[], msg?: string) => Promise<void> | void

/* 손잡이(⋮⋮)로 끌어서 순서 바꾸기 — 편집 시트 안 목록용 */
function SortRows<T extends { id: string }>({ items, onChange, children }: { items: T[]; onChange: (v: T[]) => void; children: (it: T, grip: ReactNode) => ReactNode }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const end = (e: DragEndEvent) => { const { active, over } = e; if (!over || active.id === over.id) return
    const a = items.findIndex(x => x.id === active.id), b = items.findIndex(x => x.id === over.id); if (a >= 0 && b >= 0) onChange(arrayMove(items, a, b)) }
  return <DndContext sensors={sensors} collisionDetection={overCard} onDragEnd={end}>
    <SortableContext items={items.map(x => x.id)} strategy={verticalListSortingStrategy}>{items.map(it => <SortRow key={it.id} id={it.id}>{grip => children(it, grip)}</SortRow>)}</SortableContext>
  </DndContext>
}
function SortRow({ id, children }: { id: string; children: (grip: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  const grip = <span ref={setActivatorNodeRef} className="grip" aria-label="끌어서 순서 바꾸기" {...attributes} {...listeners}>⋮⋮</span>
  return <div ref={setNodeRef} className={isDragging ? 'dragging' : ''} style={{ transform: CSS.Translate.toString(transform), transition, position: 'relative' }}>{children(grip)}</div>
}

/* ---------- 내 메모 · 공용 메모: 체크 리스트 / 글 ----------
   새 메모는 [저장]으로, 이미 있는 메모는 고칠 때마다 자동 저장(0.6초 뒤)하고 [닫기] */
export function MemoEditor({ tripId, memo, initial, me, people, out, onSave, onClose }: {
  tripId: string; memo: Memo | null; initial: { type: 'list' | 'text'; owner: number | null }; me: number | null; people: string[]; out: number[]; onSave: Save; onClose: () => void
}) {
  const toast = useToast(); const isNew = !memo
  const [d, setD] = useState(() => ({
    type: (memo ? (memo.type === 'text' ? 'text' : 'list') : initial.type) as 'list' | 'text',
    owner: memo ? ownerOf(memo) : initial.owner, title: memo?.title || '', body: memo?.body || '',
    items: (memo?.items || []).map(x => ({ ...x })) as MemoItem[], images: (memo?.images || []).slice(),
  }))
  const [add, setAdd] = useState(''); const [addWho, setAddWho] = useState<number | null>(null)
  const shared = d.owner === null
  const up = (p: Partial<typeof d>) => setD(x => ({ ...x, ...p }))
  const nextWho = (cur: number | null | undefined) => { let i = (cur ?? -1) + 1; while (out.includes(i)) i++; return i < people.length ? i : null }   // 여행에서 뺀 사람은 건너뜀
  const data = (x = d) => ({ type: x.type, owner: x.owner, title: x.title.trim(), body: x.type === 'text' ? x.body : '', items: x.type === 'list' ? x.items : [], images: x.images })

  // 자동 저장 (기존 메모)
  const first = useRef(true); const timer = useRef<number | undefined>(undefined); const latest = useRef(d); latest.current = d
  useEffect(() => {
    if (isNew) return
    if (first.current) { first.current = false; return }
    clearTimeout(timer.current); timer.current = window.setTimeout(() => onSave([{ op: 'update', col: 'memos', id: memo!.id, data: data(latest.current) }]), 600)
    return () => clearTimeout(timer.current)
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (!isNew && timer.current) { clearTimeout(timer.current); onSave([{ op: 'update', col: 'memos', id: memo!.id, data: data(latest.current) }]) } onClose() }

  const addItem = () => { const t = add.replace(/\s*\n+\s*/g, ' ').trim(); if (!t) return
    up({ items: [...d.items, { id: newId(), text: t, done: false, who: shared ? addWho : null, ts: Date.now() }] }); setAdd('') }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let x = d; const t = add.trim(); if (t && d.type === 'list') { x = { ...d, items: [...d.items, { id: newId(), text: t, done: false, who: shared ? addWho : null, ts: Date.now() }] }; setAdd('') }
    if (!isNew) { close(); return }
    const dt = data(x); if (!dt.title && !dt.body.trim() && !dt.items.length) { toast('내용을 써주세요'); return }
    const now = Date.now(); onClose(); await onSave([{ op: 'set', col: 'memos', id: newId(), data: { ...dt, ts: now, order: now } }], '저장했어요')
  }
  const whoBtn = (w: number | null | undefined, onClick: () => void) => <button type="button" className={'who' + (w === null || w === undefined ? ' none' : w === me ? ' me' : '')} onClick={onClick}>{w === null || w === undefined ? '담당' : people[w]}</button>
  const head = isNew ? (shared ? '공용 메모 쓰기' : '내 메모 쓰기') : (shared ? '공용 메모' : '내 메모')

  return <Sheet title={head} onClose={close} footer={<div className="actions">
    {!isNew && <ArmButton label="삭제" armedLabel="한 번 더 누르면 삭제" onConfirm={() => { clearTimeout(timer.current); onClose(); onSave([{ op: 'delete', col: 'memos', id: memo!.id }], '삭제했어요') }} />}
    <button type="submit" form="memo-form" className="btn primary grow">{isNew ? '저장' : '닫기'}</button>
  </div>}>
    <form id="memo-form" className="ed" onSubmit={submit} autoComplete="off">
      {isNew && <div className="chips tight"><button type="button" className="chip" aria-pressed={d.type === 'list'} onClick={() => up({ type: 'list', images: d.images.slice(0, 1) })}>☑ 체크 리스트</button><button type="button" className="chip" aria-pressed={d.type === 'text'} onClick={() => up({ type: 'text' })}>✎ 글</button></div>}
      <Text value={d.title} onChange={v => up({ title: v })} placeholder="제목" autoFocus={isNew} />
      {d.type === 'text' ? <div className="fld"><Area value={d.body} onChange={v => up({ body: v })} placeholder="여기에 그냥 써요. 줄바꿈 그대로 남아요." min={160} /><FormatHelp /></div> : <div className="fld">
        <SortRows items={d.items} onChange={v => up({ items: v })}>{(it, grip) => (
          <div className={'eli' + (it.done ? ' done' : '')}>
            <CheckBox on={!!it.done} onClick={() => up({ items: d.items.map(x => x.id === it.id ? { ...x, done: !x.done, doneBy: !x.done ? me : null } : x) })} label="완료" />
            {it.img ? <button type="button" className="thumb xs" aria-label="사진 빼기" onClick={() => up({ items: d.items.map(x => x.id === it.id ? { ...x, img: '' } : x) })}><Img id={it.img} /><b>×</b></button>
              : <button type="button" className="cam" aria-label="사진 추가" onClick={async () => { const ids = await pickImages(tripId, 1); if (ids[0]) setD(s => ({ ...s, items: s.items.map(x => x.id === it.id ? { ...x, img: ids[0] } : x) })) }}>📷</button>}
            <Area value={it.text} onChange={v => up({ items: d.items.map(x => x.id === it.id ? { ...x, text: v.replace(/\n/g, ' ') } : x) })} min={36} />
            {shared && whoBtn(it.who, () => up({ items: d.items.map(x => x.id === it.id ? { ...x, who: nextWho(x.who) } : x) }))}
            <button type="button" className="x" aria-label="항목 삭제" onClick={() => up({ items: d.items.filter(x => x.id !== it.id) })}>×</button>
            {grip}
          </div>
        )}</SortRows>
        {!d.items.length && <p className="hint">아직 항목이 없어요. 아래에 쓰고 [입력]을 눌러요.</p>}
        <div className="addli">
          <textarea value={add} rows={1} placeholder="항목 추가" maxLength={200} onChange={e => setAdd(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); addItem() } }} />
          {shared && whoBtn(addWho, () => setAddWho(nextWho(addWho)))}
          <button type="button" className="btn sm" onClick={addItem}>입력</button>
        </div>
      </div>}
      <Field label={d.type === 'list' ? '대표 사진 (1장)' : '사진 (여러 장)'}><ImagesEditor tripId={tripId} value={d.images} onChange={v => up({ images: v })} max={d.type === 'list' ? 1 : 10} /></Field>
      {me !== null && <Field label="누가 보나"><div className="chips tight">
        <button type="button" className="chip" aria-pressed={!shared} onClick={() => up({ owner: me })}>개인 · 나만</button>
        <button type="button" className="chip" aria-pressed={shared} onClick={() => up({ owner: null })}>공용 · 모두</button>
      </div></Field>}
      {!isNew && <p className="hint">고친 내용은 바로 저장돼요.</p>}
    </form>
  </Sheet>
}

/* ---------- 여행 정보: 글(단락·체크 항목) / 항공편 / 숙소 ---------- */
type EB = Block & { _: true }
const emptySec = (): Block => ({ k: 'sec', id: newId(), title: '', body: '', img: '', links: [] })
const emptyItem = (): Block => ({ k: 'item', id: newId(), title: '', desc: '', img: '', link: null, done: false })
function bodyToBlocks(body: string): Block[] {
  const out: Block[] = []; let cur: Extract<Block, { k: 'sec' }> | null = null
  const open = (t: string) => { cur = { k: 'sec', id: newId(), title: t, body: '', img: '', links: [] }; out.push(cur); return cur }
  String(body || '').split('\n').forEach(l => {
    const t = l.trim(); let m: RegExpMatchArray | null
    if ((m = t.match(/^##\s*(.+)/))) { open(m[1].trim()); return }
    if ((m = t.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)\s*$/))) { (cur || open('')).links!.push({ l: m[1], u: m[2] }); return }
    if (!cur) { if (!t) return; open('') }
    const c = cur as Extract<Block, { k: 'sec' }>; c.body = (c.body ? c.body + '\n' : '') + l
  })
  return out.map(b => b.k === 'sec' ? { ...b, body: (b.body || '').replace(/\n{3,}/g, '\n\n').trim() } : b).filter(b => b.k !== 'sec' || b.title || b.body || b.links?.length)
}
function OneImage({ tripId, value, onChange }: { tripId: string; value: string; onChange: (v: string) => void }) {
  return value ? <div className="thumbs"><button type="button" className="thumb" aria-label="사진 빼기" onClick={() => onChange('')}><Img id={value} /><b>×</b></button></div>
    : <button type="button" className="addlink" onClick={async () => { const ids = await pickImages(tripId, 1); if (ids[0]) onChange(ids[0]) }}>+ 사진 (1장)</button>
}

/** lib: 모아보기에서 연 것. mine 이면 나라를 직접 정하고 지울 수 있음 */
export function InfoEditor({ tripId, memo, type: newType, onSave, onClose, lib, draft }: { draft?: Memo; lib?: { mine: boolean; hint?: string; country?: string; countries: string[] }; tripId: string; memo: Memo | null; type: 'doc' | 'flight' | 'hotel' | 'move'; onSave: Save; onClose: () => void }) {
  const toast = useToast(); const isNew = !memo
  const base = memo ? infoDocOf(memo) : draft || null   // draft = 새로 쓸 때 미리 채울 내용
  const type = (base?.type as 'doc' | 'flight' | 'hotel') || (newType === 'move' ? 'doc' : newType)
  const [title, setTitle] = useState(base?.title || ''); const [tag, setTag] = useState(base?.tag || '')
  const [cover, setCover] = useState(base?.cover || ''); const [body, setBody] = useState(base?.body || ''); const [links, setLinks] = useState<Link[]>(base?.links || [])
  const [reg, setReg] = useState(!memo?.nolib), [country, setCountry] = useState(memo?.country || lib?.country || '')
  const [legs, setLegs] = useState<Leg[]>(base?.legs?.length ? base.legs.map(x => ({ ...x })) : [{}])
  const [hotel, setHotel] = useState<Hotel>({ ...(base?.hotel || {}) })
  const [blocks, setBlocks] = useState<Block[]>(() => {
    if (type !== 'doc') return []
    let bs = (base?.blocks || []).map(b => ({ ...b, id: b.id || newId() }))
    // 옛 글(본문·대표 사진·링크)은 첫 단락으로
    if (base && ((base.body || '').trim() || base.cover || (base.links || []).length)) {
      const pre = bodyToBlocks(base.body || ''); if (!pre.length) pre.push(emptySec())
      const p0 = pre[0] as Extract<Block, { k: 'sec' }>; p0.img = p0.img || base.cover || ''; p0.links = [...(p0.links || []), ...(base.links || [])]
      bs = [...pre, ...bs]
    }
    return bs.length ? bs : [emptySec()]
  })
  const canReg = type === 'doc' && newType !== 'move' && !(memo && isTripDoc(memo)) && !lib?.mine   // 항공·숙소·이동은 원래 모아보기에 안 나옴
  const setB = (id: string, p: Partial<EB>) => setBlocks(bs => bs.map(b => b.id === id ? { ...b, ...p } as Block : b))
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) { toast('타이틀은 꼭 넣어주세요'); return }
    if (lib?.mine && !country.trim()) { toast('나라를 정해 주세요'); return }
    const data: Partial<Memo> = { cat: 'info', owner: null, type, title: title.trim(), tag: tag.trim(), cover: type === 'doc' ? '' : cover, body: type === 'doc' ? '' : body, links: type === 'doc' ? [] : cleanLinks(links), items: [], images: [] }
    if (type === 'doc') data.blocks = blocks.map(b => b.k === 'sec' ? { ...b, title: (b.title || '').trim(), links: cleanLinks(b.links || []) } : { ...b, title: (b.title || '').trim(), desc: (b.desc || '').trim(), link: b.link?.u ? cleanLinks([b.link])[0] || null : null })
    if (type === 'flight') data.legs = legs.map(x => ({ ...x, no: (x.no || '').toUpperCase(), f: (x.f || '').toUpperCase(), t: (x.t || '').toUpperCase() })).filter(x => x.f || x.t || x.no)
    if (type === 'hotel') data.hotel = { ...hotel, hv: 2 }
    if (newType === 'move' || memo?.kind === 'move') data.kind = 'move'
    if (canReg) data.nolib = !reg
    if (lib?.mine) data.country = country.trim()
    onClose()
    if (isNew) { const now = Date.now(); await onSave([{ op: 'set', col: 'memos', id: newId(), data: { ...data, ts: now, order: now } }], '저장했어요') }
    else await onSave([{ op: 'update', col: 'memos', id: memo!.id, data }], '저장했어요')
  }
  const head = { doc: lib ? '정보' : newType === 'move' ? '이동' : '글쓰기', flight: '항공편', hotel: '숙소' }[type]
  const hf = (k: keyof Hotel, label: string, ph: string) => <Field label={label}><Text value={String(hotel[k] || '')} onChange={v => setHotel(h => ({ ...h, [k]: v }))} placeholder={ph} /></Field>
  return <Sheet title={head + (isNew ? ' 추가' : ' 수정')} onClose={onClose} footer={<div className="actions">
    {!isNew && !(lib && !lib.mine) && <ArmButton label="삭제" armedLabel="한 번 더 누르면 삭제" onConfirm={() => { onClose(); onSave([{ op: 'delete', col: 'memos', id: memo!.id }], '삭제했어요') }} />}
    <button type="submit" form="info-form" className="btn primary grow">저장</button>
  </div>}>
    <form id="info-form" className="ed" onSubmit={submit} autoComplete="off">
      {lib?.hint && <p className="hint lib-hint">{lib.hint}</p>}
      <Field label={<>타이틀 <span className="req">*</span></>}><Text value={title} onChange={setTitle} placeholder="타이틀" autoFocus={isNew} /></Field>
      {lib?.mine && <Field label={<>나라 <span className="req">*</span></>}><Chips options={lib.countries} value={country} onChange={setCountry} free="직접 입력 (예: 일본)" /></Field>}
      <Field label="라벨 (제목 옆 작은 표시)"><Text value={tag} onChange={setTag} placeholder="예: 대한항공, 10/26" /></Field>
      {type !== 'doc' && <Field label="타이틀 이미지 (1장)"><OneImage tripId={tripId} value={cover} onChange={setCover} /></Field>}
      {type === 'doc' && <Field label="단락 · 체크 항목 (순서대로 쌓여요)">
        <FormatHelp />
        <SortRows items={blocks} onChange={setBlocks}>{(b, grip) => (
          <div className="row-card">
            <div className="row-h"><span>{b.k === 'item' ? '☑ 체크 항목' : '▎ 단락'}</span><span className="row-tools">{grip}<button type="button" className="x" aria-label="삭제" onClick={() => setBlocks(bs => bs.filter(x => x.id !== b.id))}>×</button></span></div>
            <input type="text" placeholder={b.k === 'item' ? '타이틀' : '소제목'} value={b.title || ''} maxLength={80} onChange={e => setB(b.id, { title: e.target.value })} />
            <OneImage tripId={tripId} value={b.img || ''} onChange={v => setB(b.id, { img: v })} />
            {b.k === 'item'
              ? <><Area value={b.desc || ''} onChange={v => setB(b.id, { desc: v })} placeholder="디스크립션" />
                <LinksEditor small value={b.link ? [b.link] : []} onChange={v => setB(b.id, { link: v[v.length - 1] || null })} /></>
              : <><Area value={b.body || ''} onChange={v => setB(b.id, { body: v })} placeholder="메모" min={70} />
                <LinksEditor small value={b.links || []} onChange={v => setB(b.id, { links: v })} /></>}
          </div>
        )}</SortRows>
        <div className="chips tight"><button type="button" className="chip" onClick={() => setBlocks(bs => [...bs, emptySec()])}>+ 단락</button><button type="button" className="chip" onClick={() => setBlocks(bs => [...bs, emptyItem()])}>+ 체크 항목</button></div>
      </Field>}
      {type === 'flight' && <Field label="구간"><div className="rows">
        {legs.map((x, i) => {
          const s = (k: keyof Leg) => (v: string) => setLegs(ls => ls.map((y, j) => j === i ? { ...y, [k]: v } : y))
          return <div key={i} className="row-card">
            <div className="row-h"><span>구간</span><button type="button" className="x" aria-label="구간 삭제" onClick={() => setLegs(ls => ls.filter((_, j) => j !== i))}>×</button></div>
            <div className="row2"><Text value={x.d || ''} onChange={s('d')} placeholder="날짜 (예: 10.24 토)" /><Text value={x.no || ''} onChange={s('no')} placeholder="편명 (KE2101)" /></div>
            <div className="row3"><Text value={x.f || ''} onChange={s('f')} placeholder="출발 GMP" /><Text value={x.ft || ''} onChange={s('ft')} placeholder="09:00" /><Text value={x.fs || ''} onChange={s('fs')} placeholder="김포 1터미널" /></div>
            <div className="row3"><Text value={x.t || ''} onChange={s('t')} placeholder="도착 HND" /><Text value={x.tt || ''} onChange={s('tt')} placeholder="11:20" /><Text value={x.ts || ''} onChange={s('ts')} placeholder="하네다 3터미널" /></div>
          </div>
        })}
        <button type="button" className="addlink" onClick={() => setLegs(ls => [...ls, {}])}>+ 구간 추가</button>
      </div></Field>}
      {type === 'hotel' && <>
        <div className="row2">{hf('nameJa', '호텔 이름 · 현지', 'ホテルリソル池袋')}{hf('nameEn', '호텔 이름 · 영어', 'Hotel Resol Ikebukuro')}</div>
        {hf('addrJa', '주소 · 현지', '東京都豊島区…')}{hf('addrEn', '주소 · 영어', '2-30-14 Minami-Ikebukuro…')}
        <div className="row2">{hf('zip', '우편번호', '171-0022')}{hf('tel', '전화', '03-0000-0000')}</div>
        {hf('addr', '위치 설명', '○○역 도보 5분')}
        <div className="row2">{hf('cin', '체크인', '15:00')}{hf('cout', '체크아웃', '11:00')}</div>
        {hf('q', '지도 검색어', 'ホテルリソル池袋')}
      </>}
      {type !== 'doc' && <><Field label="메모"><Area value={body} onChange={setBody} min={88} placeholder={type === 'flight' ? '예약번호 안내, 전자신고 링크 등' : ''} /><FormatHelp /></Field>
        <Field label="링크"><LinksEditor value={links} onChange={setLinks} /></Field></>}
      {canReg && <><Toggle label="모아보기에 등록" value={reg} onChange={setReg} /><p className="hint">켜 두면 모아보기에 올라가서 가입한 사람 모두 볼 수 있어요. 끄면 이 여행에서만 보여요.</p></>}
    </form>
  </Sheet>
}
