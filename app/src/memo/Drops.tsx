// 던져두기: 링크·후보를 잠깐 올려 두는 곳 (메모 탭 맨 위). 마지막 새 글·♡ 뒤 7일이면 모두 사라지고, [남기기]로 숙소·맛집·갈 곳·메모에 옮김.
// ♡ 는 사람마다 h<번호> 칸을 따로 씀 (둘이 동시에 눌러도 서로 안 지움). 지우기는 서버(api/v2.js list)가 하고, 여기서는 지난 것을 숨기기만 함
import { useCallback, useEffect, useState } from 'react'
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
const DAY = 864e5, KEEP_DAYS = 7, SHOW = 5
const lastOf = (xs: Drop[]) => xs.reduce((m, x) => Math.max(m, x.at || 0, x.upd || 0), 0)
/** 아직 안 사라진 글, 새 것부터 */
export const liveDrops = (d: ListData | null) => { const xs = d?.drops || []; return Date.now() - lastOf(xs) < KEEP_DAYS * DAY ? xs.slice().sort((a, b) => b.at - a.at) : [] }
const seenKey = (tripId: string) => 'v2_dropseen_' + tripId
/** 메모 탭의 빨간 점: 마지막으로 본 뒤 다른 사람이 올린 글이 있나 */
export const hasNewDrop = (tripId: string, d: ListData | null) => { const seen = cache.get<number>(seenKey(tripId)) || 0; return liveDrops(d).some(x => x.by !== d!.me && x.at > seen) }

const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 6e4); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전` }
const failMsg = (e: unknown) => (e as { code?: string }).code === 'forbidden' ? '권한이 없어요' : '저장하지 못했어요. 다시 시도해 주세요'

export function DropBox({ tripId, d, people, write, onKeep }: { tripId: string; d: ListData; people: string[]; write: Write; onKeep: (x: Drop) => void }) {
  const toast = useToast(), me = d.me, list = liveDrops(d)
  const [text, setText] = useState(''), [img, setImg] = useState(''), [busy, setBusy] = useState(false), [all, setAll] = useState(false), [big, setBig] = useState('')
  const closeBig = useCallback(() => setBig(''), [])
  const newest = list[0]?.at || 0
  useEffect(() => { if (newest) cache.set(seenKey(tripId), newest) }, [tripId, newest])
  const run = async (ops: Op[], msg = '') => { try { const how = await write(ops); if (how === 'queued') toast('연결되면 자동으로 저장해요'); else if (msg) toast(msg); return true } catch (e) { toast(failMsg(e)); return false } }
  async function post(e: React.FormEvent) {
    e.preventDefault()
    const t = text.trim(); if (busy || (!t && !img)) return
    setBusy(true); setText(''); setImg('')
    if (!await run([{ op: 'set', col: 'drops', id: newId(), data: { text: t, img, by: me, at: Date.now() } }])) { setText(t); setImg(img) }
    setBusy(false)
  }
  const hearts = (x: Drop) => people.flatMap((n, i) => x[`h${i}`] ? [n] : [])
  const left = Math.max(1, Math.ceil((lastOf(list) + KEEP_DAYS * DAY - Date.now()) / DAY))
  return <section className="drops" aria-label="던져두기">
    <div className="drops-h"><h3>던져두기 <span className="hint">링크·후보를 잠깐 올려 둬요</span></h3>{list.length > 0 && <span className="hint">{list.length}개</span>}</div>
    <form className="card drop-new" onSubmit={post}>
      <textarea aria-label="던져두기 글" rows={text.includes('\n') || text.length > 40 ? 3 : 1} maxLength={1000} placeholder="호텔 링크, 가 볼 만한 곳, 아무거나" value={text} onChange={e => setText(e.target.value)} />
      {img && <div className="thumbs"><button type="button" className="thumb" aria-label="사진 빼기" onClick={() => setImg('')}><Img id={img} /><b>×</b></button></div>}
      <div className="drop-f">
        <button type="button" className="btn ghost sm" onClick={async () => { const ids = await pickImages(tripId, 1); if (ids[0]) setImg(ids[0]) }}>+ 사진</button>
        <button type="submit" className="btn primary sm" disabled={busy || (!text.trim() && !img)}>올리기</button>
      </div>
    </form>
    {(all ? list : list.slice(0, SHOW)).map(x => { const hs = hearts(x), on = me !== null && !!x[`h${me}`]; return <article key={x.id} className="card drop">
      <div className="drop-w"><b>{typeof x.by === 'number' ? people[x.by] || '?' : '관리자'}</b> <span className="hint">{ago(x.at)}</span></div>
      {x.text && <p className="drop-t"><Inline text={x.text} /></p>}
      {x.img && <Img id={x.img} className="photo" onClick={setBig} />}
      <div className="drop-f">
        <button type="button" className={'heart' + (on ? ' on' : '')} aria-pressed={on} aria-label={`마음에 들어요 ${hs.length}`} disabled={me === null} onClick={() => run([{ op: 'update', col: 'drops', id: x.id, data: { [`h${me}`]: !on } }])}>{on ? '♥' : '♡'} {hs.length || ''}<small>{hs.join(', ')}</small></button>
        <span className="drop-b">
          {x.by === me && me !== null && <ArmButton className="btn ghost sm" label="삭제" armedLabel="한 번 더" onConfirm={() => run([{ op: 'delete', col: 'drops', id: x.id }], '지웠어요')} />}
          {x.kept ? <span className="tag">{x.kept}에 남김</span> : <button type="button" className="btn sm" onClick={() => onKeep(x)}>남기기</button>}
        </span>
      </div>
    </article> })}
    {list.length > SHOW && <button type="button" className="addlink" onClick={() => setAll(!all)}>{all ? '접기' : `이전 글 ${list.length - SHOW}개 더 보기`}</button>}
    {list.length > 0 && <p className="hint">새 글이나 ♡가 없으면 {left}일 뒤 모두 사라져요. 정한 것은 [남기기]를 눌러 주세요.</p>}
    {big && <Sheet title="사진" onClose={closeBig}><img className="lightbox" src={big} alt="" /></Sheet>}
  </section>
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
