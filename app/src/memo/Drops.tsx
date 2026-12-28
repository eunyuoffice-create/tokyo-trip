// 던져두기: 링크·후보를 잠깐 올려 두는 곳 (여행 화면에 떠 있는 버튼 → 채팅창). ♡ 없는 글은 마지막 글·댓글 뒤 7일이면 사라지고(♡ 가 있으면 계속 남음), [남기기]로 숙소·맛집·갈 곳·메모에 옮김.
// ♡ 는 사람마다 h<번호> 칸을 따로 씀 (둘이 동시에 눌러도 서로 안 지움). 지우기는 서버(api/v2.js list)가 하고, 여기서는 지난 것을 숨기기만 함
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Content } from '../api'
import { cache } from '../api'
import { FoodEditor, PlaceEditor } from '../components/Editors'
import { ArmButton, Sheet, useToast } from '../components/Sheet'
import { Img, pickImages } from '../images'
import type { Op } from '../outbox'
import type { Drop, ListData, Memo } from '../useList'
import { newId } from '../useTrip'
import { InfoEditor } from './editors'
import { Inline } from './format'

type Write = (ops: Op[]) => Promise<'sent' | 'queued'>
const DAY = 864e5, KEEP_DAYS = 7
const hasHeart = (x: Drop) => Object.entries(x).some(([k, v]) => /^h\d+$/.test(k) && v)
/** 글과 거기 달린 댓글(오래된 것부터). last = 글이나 댓글이 마지막으로 올라온 때, left = 사라지기까지 남은 날(♡ 가 있으면 null) */
type Post = Drop & { notes: Drop[]; last: number; left: number | null }
/** 아직 안 사라진 글. 새 댓글이 달린 글도 새 글처럼 앞으로 옴 */
const posts = (d: ListData): Post[] => {
  const xs = (d.drops || []).slice().sort((a, b) => b.at - a.at), notes = xs.filter(x => x.to).reverse()
  return xs.filter(x => !x.to).map(x => { const ns = notes.filter(n => n.to === x.id); const touched = Math.max(...[x, ...ns].map(n => Math.max(n.at || 0, n.upd || 0)))
    return { ...x, notes: ns, last: Math.max(x.at, ...ns.map(n => n.at)), left: hasHeart(x) ? null : Math.ceil((touched + KEEP_DAYS * DAY - Date.now()) / DAY) } }).filter(x => x.left === null || x.left > 0).sort((a, b) => b.last - a.last)
}
const seenKey = (tripId: string) => 'v2_dropseen_' + tripId
/** 버튼의 빨간 숫자: 마지막으로 본 뒤 다른 사람이 올린 글·댓글 수 */
const newDrops = (tripId: string, d: ListData) => { const seen = cache.get<number>(seenKey(tripId)) || 0; return posts(d).flatMap(x => [x, ...x.notes]).filter(x => x.by !== d.me && x.at > seen).length }

const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 6e4); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전` }
const failMsg = (e: unknown) => (e as { code?: string }).code === 'forbidden' ? '권한이 없어요' : '저장하지 못했어요. 다시 시도해 주세요'

type Props = { tripId: string; d: ListData; people: string[]; write: Write; onKeep: (x: Drop) => void }
/** 여행 화면 어디서나 떠 있는 버튼. 누르면 채팅창처럼 올라옴 */
export function DropDock(p: Props) {
  const [open, setOpen] = useState(false), close = useCallback(() => setOpen(false), [])
  const n = newDrops(p.tripId, p.d)
  if (open) return <DropPanel {...p} onClose={close} />
  return <button type="button" className="fab" aria-label={'던져두기 열기' + (n ? ` · 새 글 ${n}개` : '')} onClick={() => setOpen(true)}>
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H11l-5 4v-4H4z" /></svg>
    {n > 0 && <b>{n > 9 ? '9+' : n}</b>}
  </button>
}

function DropPanel({ tripId, d, people, write, onKeep, onClose }: Props & { onClose: () => void }) {
  const toast = useToast(), me = d.me, list = posts(d)
  const [text, setText] = useState(''), [img, setImg] = useState(''), [busy, setBusy] = useState(false), [big, setBig] = useState(''), [toId, setToId] = useState('')
  const to = list.find(x => x.id === toId), box = useRef<HTMLTextAreaElement>(null)   // to = 댓글 다는 중인 글
  const [vv, setVv] = useState<{ bottom: number; maxHeight: number } | undefined>()   // 폰 자판이 올라오면 그 위로
  const closeBig = useCallback(() => setBig(''), [])
  const log = useRef<HTMLDivElement>(null)
  const newest = list[0]?.last || 0
  useEffect(() => { if (newest) cache.set(seenKey(tripId), newest) }, [tripId, newest])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.sheet-ov')) onClose() }   // 위에 시트가 떠 있으면 시트만 닫힘
    const v = window.visualViewport, fit = () => { const kb = v ? window.innerHeight - v.height - v.offsetTop : 0; setVv(v && kb > 80 ? { bottom: kb, maxHeight: v.height - 12 } : undefined) }
    document.addEventListener('keydown', key); v?.addEventListener('resize', fit); v?.addEventListener('scroll', fit)
    return () => { document.removeEventListener('keydown', key); v?.removeEventListener('resize', fit); v?.removeEventListener('scroll', fit) }
  }, [onClose])
  const run = async (ops: Op[], msg = '') => { try { const how = await write(ops); if (how === 'queued') toast('연결되면 자동으로 저장해요'); else if (msg) toast(msg); return true } catch (e) { toast(failMsg(e)); return false } }
  async function post() {
    const t = text.trim(), im = to ? '' : img; if (busy || (!t && !im)) return   // 댓글은 글만
    setBusy(true); setText(''); if (!to) setImg('')
    setToId('')
    log.current?.scrollTo({ top: 0 })   // 거꾸로 쌓는 목록이라 0 이 맨 아래(새 글)
    if (!await run([{ op: 'set', col: 'drops', id: newId(), data: { text: t, ...(to ? { to: to.id } : { img }), by: me, at: Date.now() } }])) { setText(t); if (to) setToId(to.id); else setImg(img) }
    setBusy(false)
  }
  const who = (x: Drop) => typeof x.by === 'number' ? people[x.by] || '?' : '관리자'
  const hearts = (x: Drop) => people.flatMap((n, i) => x[`h${i}`] ? [n] : [])
  return <>
    <div className="chat-ov" onClick={onClose} />
    <section className="chat" role="dialog" aria-label="던져두기" style={vv}>
      <div className="chat-h"><div><h2>던져두기</h2><p className="hint">♡가 있으면 계속 남고, 없으면 7일 뒤 사라져요</p></div><button type="button" className="btn ghost sm" onClick={onClose}>닫기</button></div>
      <div className="chat-b" ref={log}>
        {!list.length && <p className="chat-empty">호텔 링크, 가 볼 만한 곳, 아무거나 던져 두세요.<br />정해지면 [남기기]로 숙소·맛집·갈 곳·메모에 옮겨요.</p>}
        {list.map(x => { const hs = hearts(x), on = me !== null && !!x[`h${me}`], mine = me !== null && x.by === me; return <article key={x.id} className={'drop' + (mine ? ' mine' : '')}>
          <div className="drop-w">{!mine && <b>{who(x)}</b>} {ago(x.at)}{x.left !== null && x.left <= 2 && <span className="me"> · {x.left}일 뒤 사라져요</span>}</div>
          <div className="bubble">
            {x.text && <p className="drop-t"><Inline text={x.text} /></p>}
            {x.img && <Img id={x.img} className="photo" onClick={setBig} />}
          </div>
          <div className="drop-f">
            <button type="button" className={'heart' + (on ? ' on' : '')} aria-pressed={on} aria-label={`마음에 들어요 ${hs.length}`} disabled={me === null} onClick={() => run([{ op: 'update', col: 'drops', id: x.id, data: { [`h${me}`]: !on } }])}>{on ? '♥' : '♡'} {hs.length || ''}<small>{hs.join(', ')}</small></button>
            <button type="button" className="drop-a" aria-pressed={toId === x.id} onClick={() => { setToId(x.id); box.current?.focus() }}>댓글{x.notes.length ? ` ${x.notes.length}` : ''}</button>
            {x.kept ? <span className="tag">{x.kept}에 남김</span> : <button type="button" className="drop-a" onClick={() => onKeep(x)}>남기기</button>}
            {mine && <ArmButton className="drop-a" label="삭제" armedLabel="한 번 더" onConfirm={() => run([{ op: 'delete', col: 'drops', id: x.id }], '지웠어요')} />}
          </div>
          {x.notes.length > 0 && <ul className="notes">{x.notes.map(n => { const my = me !== null && n.by === me; return <li key={n.id}>
            <p className="drop-t"><b>{who(n)}</b> <Inline text={n.text || ''} /></p>
            <span className="drop-w">{ago(n.at)}{my && <ArmButton className="drop-a" label="삭제" armedLabel="한 번 더" onConfirm={() => run([{ op: 'delete', col: 'drops', id: n.id }], '댓글을 지웠어요')} />}</span>
          </li> })}</ul>}
        </article> })}
      </div>
      <form className="chat-f" onSubmit={e => { e.preventDefault(); post() }}>
        {to && <div className="chat-to"><span><b>{who(to)}</b> 글에 댓글 · {to.text || '사진'}</span><button type="button" className="x" aria-label="댓글 그만두기" onClick={() => setToId('')}>×</button></div>}
        {!to && img && <div className="thumbs"><button type="button" className="thumb" aria-label="사진 빼기" onClick={() => setImg('')}><Img id={img} /><b>×</b></button></div>}
        {!to && <button type="button" className="btn ghost chat-p" aria-label="사진 넣기" onClick={async () => { const ids = await pickImages(tripId, 1); if (ids[0]) setImg(ids[0]) }}>+</button>}
        <textarea ref={box} aria-label={to ? '댓글' : '던져두기 글'} rows={text.includes('\n') || text.length > 24 ? 3 : 1} maxLength={1000} placeholder={to ? '댓글 쓰기' : '링크나 후보를 던져 두기'} value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover) and (pointer: fine)').matches) { e.preventDefault(); post() } }} />
        <button type="submit" className="btn primary" disabled={busy || (!text.trim() && (!!to || !img))}>올리기</button>
      </form>
    </section>
    {big && <Sheet title="사진" onClose={closeBig}><img className="lightbox" src={big} alt="" /></Sheet>}
  </>
}

/** 글에서 링크를 떼고, 첫 줄을 이름으로 */
function parse(x: Drop) {
  const links = [...(x.text || '').matchAll(/https?:\/\/[^\s<>"']+/g)].map(m => ({ l: '링크', u: m[0].replace(/[.,)!?]+$/, '') }))
  const lines = (x.text || '').replace(/https?:\/\/[^\s<>"']+/g, ' ').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const name = (lines[0] || '').slice(0, 60)
  return { links, name, rest: [lines[0]?.slice(60), ...lines.slice(1)].filter(Boolean).join('\n') }
}

type Kind = '숙소' | '맛집' | '갈 곳' | '메모'
/** [남기기]: 어디에 남길지 고르고, 내용을 채운 추가 화면에서 확인 후 저장 */
export function KeepSheet({ drop, tripId, c, foodAreas, placeAreas, groups, writeTrip, writeList, onClose }: {
  drop: Drop; tripId: string; c: Content; foodAreas: string[]; placeAreas: string[]; groups: string[]; writeTrip: Write; writeList: Write; onClose: () => void
}) {
  const toast = useToast(), [kind, setKind] = useState<Kind | null>(null), [p] = useState(() => parse(drop)), city = c.trip.city || '기타'
  async function done(k: Kind, ops: Op[]) {
    onClose()
    const mark: Op = { op: 'update', col: 'drops', id: drop.id, data: { kept: k, ...(drop.img && (k === '숙소' || k === '메모') ? { keepImg: true } : {}) } }   // keepImg: 옮긴 글이 같은 사진을 쓰므로 사라질 때 사진은 남김
    try {
      let how = k === '숙소' || k === '메모' ? await writeList([...ops, mark]) : await writeTrip(ops)
      if (k === '맛집' || k === '갈 곳') how = await writeList([mark])
      toast(how === 'queued' ? '연결되면 자동으로 저장해요' : `${k}에 남겼어요`)
    } catch (e) { toast(failMsg(e)) }
  }
  const memo = () => { const now = Date.now(), one = p.name || '던져둔 것'; done('메모', [{ op: 'set', col: 'memos', id: newId(), data: { type: 'text', owner: null, title: one, body: [p.rest, ...p.links.map(l => l.u)].filter(Boolean).join('\n'), items: [], images: drop.img ? [drop.img] : [], done: false, ts: now, order: now } }]) }
  if (kind === '맛집') return <FoodEditor item={null} draft={{ n: p.name, note: p.rest, links: p.links }} areas={foodAreas.length ? foodAreas : [city]} food={c.food} defaultArea={foodAreas[0] || city} onSave={ops => done('맛집', ops)} onClose={onClose} />
  if (kind === '갈 곳') return <PlaceEditor item={null} draft={{ n: p.name, loc: p.rest, links: p.links }} groups={groups} areas={placeAreas.length ? placeAreas : [city]} places={c.places} defaultArea={placeAreas[0] || city} onSave={ops => done('갈 곳', ops)} onClose={onClose} />
  if (kind === '숙소') return <InfoEditor tripId={tripId} memo={null} type="hotel" draft={{ id: '', type: 'hotel', title: p.name, body: p.rest, links: p.links, cover: drop.img || '' } as Memo} onSave={ops => done('숙소', ops)} onClose={onClose} />
  return <Sheet title="어디에 남길까요?" onClose={onClose}><div className="list menu">
    {([['숙소', '위쪽 [항공·숙소]에 들어가요'], ['맛집', ''], ['갈 곳', ''], ['메모', '공용 메모로 바로 저장해요']] as [Kind, string][]).map(([k, s]) => <button key={k} type="button" className="card row" onClick={() => k === '메모' ? memo() : setKind(k)}><span><b>{k}</b>{s && <small className="muted"> {s}</small>}</span></button>)}
  </div></Sheet>
}
