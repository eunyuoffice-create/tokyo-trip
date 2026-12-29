// 모아보기 화면(내 여행)과 [지난 여행에서 가져오기] 시트(여행 안)
import { useCallback, useMemo, useState } from 'react'
import { type ApiError, type Food, type Place, type Trip } from '../api'
import { addedCheck, cityOf, copyOps, countryOf, editable, editOps, libItems, MY, norm, undoOps, useLibrary, type LibCol, type LibItem } from '../library'
import { InfoBody } from '../memo/cards'
import { InfoEditor } from '../memo/editors'
import { FoodEditor, PlaceEditor, type LibEdit } from './Editors'
import { send, type Op } from '../outbox'
import { SyncLine } from '../ui'
import type { Memo } from '../useList'
import { dateRange, todayLocal } from '../util'
import { RvList } from './Reviews'
import { Sheet, useToast } from './Sheet'
import { AsOf, EditBtn, Note, SpotLinks } from './Spot'

const counts = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].sort((a, b) => +(a[0] === '기타') - +(b[0] === '기타') || b[1] - a[1]) }
const none = () => false
const NAME: Record<LibCol, string> = { food: '맛집', places: '갈 곳', memos: '정보' }

/* 정보 메모: 길어서 눌러야 펼침 (보기만) */
function MemoPeek({ m }: { m: Memo }) {
  const [open, setOpen] = useState(false)
  return <><button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '접기' : '내용 보기'}</button>{open && <div className="minfo lib-memo"><InfoBody m0={m} /></div>}</>
}

function Browser({ items, col, setCol, home, picked, setPicked, isAdded = none, onAdd, onEdit }: {
  onAdd?: (at: { city: string; area: string }) => void; onEdit?: (x: LibItem) => void
  items: LibItem[]; col: LibCol; setCol?: (c: LibCol) => void; home?: string   // home = 먼저 보여 줄 도시
  picked: Set<string>; setPicked: (s: Set<string>) => void; isAdded?: (x: LibItem) => boolean
}) {
  const [cityPick, setCity] = useState(home || ''), [areaPick, setArea] = useState('전체'), [q, setQ] = useState('')
  const cols = items.filter(x => x.col === col), cities = counts(cols.map(x => x.city)).sort((a, b) => +(b[0] === home) - +(a[0] === home))
  const city = cities.some(c => c[0] === cityPick) ? cityPick : cities[0]?.[0] || ''
  const inCity = cols.filter(x => x.city === city), areas = counts(inCity.map(x => x.area)), area = areas.some(a => a[0] === areaPick) ? areaPick : '전체'
  const word = norm(q)
  const list = word ? cols.filter(x => [x.d.n, x.area, x.city, x.d.k, x.d.note, x.d.loc, x.d.tag, x.text].some(s => norm(s).includes(word))) : area === '전체' ? inCity : inCity.filter(x => x.area === area)
  const free = list.filter(x => !isAdded(x)), all = free.length > 0 && free.every(x => picked.has(x.key))
  const toggle = (xs: LibItem[], on: boolean) => { const n = new Set(picked); for (const x of xs) if (on) n.add(x.key); else n.delete(x.key); setPicked(n) }
  return <div className="lib">
    {setCol && <div className="seg">{(['food', 'places', 'memos'] as const).map(c => <button key={c} type="button" aria-pressed={col === c} onClick={() => setCol(c)}>{NAME[c]} {items.filter(x => x.col === c).length}</button>)}</div>}
    <input type="search" className="lib-q" aria-label="모아보기 검색" placeholder={col === 'memos' ? '제목·내용 검색 (모든 나라)' : '이름·종류·메모 검색 (모든 도시)'} value={q} onChange={e => setQ(e.target.value)} />
    {!word && <>
      <div className="chips scroll" role="group" aria-label={col === 'memos' ? '나라' : '도시'}>{cities.map(([c, n]) => <button key={c} type="button" className="chip" aria-pressed={c === city} onClick={() => { setCity(c); setArea('전체') }}>{c} <span className="sub">{n}</span></button>)}</div>
      {areas.length > 1 && <div className="chips scroll sub-chips" role="group" aria-label="지역">{[['전체', inCity.length] as const, ...areas].map(([a, n]) => <button key={a} type="button" className="chip sm" aria-pressed={a === area} onClick={() => setArea(a)}>{a} <span className="sub">{n}</span></button>)}</div>}
    </>}
    {!list.length && <div className="card empty">{word ? '찾는 곳이 없어요.' : `모인 ${NAME[col]}${col === 'memos' ? '가' : '이'} 없어요.`}</div>}
    {free.length > 1 && <button type="button" className="lib-all" onClick={() => toggle(free, !all)}>{all ? '보이는 것 모두 빼기' : `보이는 ${free.length}개 모두 고르기`}</button>}
    <div className={'grid' + (col === 'memos' ? ' one' : '')}>{list.map(x => { const added = isAdded(x), on = picked.has(x.key) && !added; return <article key={x.key} className={'card spot lib-it' + (on ? ' on' : '') + (onEdit && editable(x) ? ' can-edit' : '')}>
      {onEdit && editable(x) && <EditBtn onClick={() => onEdit(x)} />}
      <button type="button" className="lib-h" aria-pressed={on} disabled={added} onClick={() => toggle([x], !on)}>
        <span className={'cbox' + (on ? ' on' : '')} aria-hidden="true">{on ? '✓' : ''}</span><b>{x.d.n}{x.d.tag && <span className="tag">{x.d.tag}</span>}</b>{added && <span className="pill">담음</span>}
      </button>
      <div className="muted small">{[word ? x.city : '', x.area, x.d.k, x.d.pr].filter(Boolean).join(' · ')}</div>
      {(x.d.h || x.d.closed) && <div className="small">{[x.d.h, x.d.closed].filter(Boolean).join(' · ')}</div>}
      {(x.d.note || x.d.loc) && <Note text={x.d.note || x.d.loc || ''} />}
      {x.rv && <RvList rv={x.rv} />}
      <div className="muted small lib-from">{x.from[0]}{x.from.length > 1 && ` 외 ${x.from.length - 1}`}<AsOf at={x.asOf} /></div>
      {x.m && <MemoPeek m={x.m} />}
      <SpotLinks q={x.d.q} n={x.d.n} addr={x.d.addr} at={{ cn: !!x.cn, city: x.city }} links={x.d.links} link={x.d.link} />
    </article> })}</div>
    {onAdd && !picked.size && <div className="addbar low"><button type="button" className="btn primary" onClick={() => onAdd({ city: city === '도시 미정' ? '' : city, area: area === '전체' ? '' : area })}>+ {NAME[col]} 쓰기</button></div>}
  </div>
}

const failMsg = (e: unknown, did = '담지') => (e as ApiError).offline ? '인터넷 연결이 필요해요' : (e as ApiError).code === 'forbidden' ? '이 여행에 넣을 권한이 없어요' : `${did} 못했어요. 다시 시도해 주세요`

/* 내 여행 화면의 [모아보기] 탭 */
export function LibraryView({ trips }: { trips: Trip[] }) {
  const { lib, err, load } = useLibrary(), toast = useToast()
  const [col, setCol] = useState<LibCol>('food'), [picked, setPicked] = useState<Set<string>>(new Set()), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false)
  const [ed, setEd] = useState<{ x: LibItem | null; city: string; area: string } | null>(null)   // x 가 없으면 새로 쓰기
  const closeEd = useCallback(() => setEd(null), [])
  const closeAsk = useCallback(() => setAsk(false), [])
  const items = useMemo(() => lib ? libItems(lib) : [], [lib]), chosen = items.filter(x => picked.has(x.key))
  if (!lib) return err ? <p className="error">{err.offline ? '인터넷 연결이 필요해요' : err.message}</p> : <p className="muted">불러오는 중…</p>
  const today = todayLocal(), old = (t: Trip) => !!t.end && t.end < today
  const targets = [...trips].sort((a, b) => +old(a) - +old(b) || a.start.localeCompare(b.start))
  const newOnes = (l: typeof lib, t: Trip, xs: LibItem[]) => {
    const all = libItems(l), f = l.food.filter(x => x.trip === t.id), p = l.places.filter(x => x.trip === t.id), m = (l.memos || []).filter(x => x.trip === t.id)
    const has = { food: addedCheck(all, 'food', f), places: addedCheck(all, 'places', p), memos: addedCheck(all, 'memos', m) }
    return { xs: xs.filter(x => !has[x.col](x)), lists: { food: f, places: p, memos: m } }
  }
  async function copy(t: Trip) {
    setBusy(true)
    try {
      const { xs, lists } = newOnes(await load(), t, chosen)   // 그사이 다른 사람이 담았을 수 있어 새로 받아 확인
      if (!xs.length) { toast('이미 모두 있어요'); return }
      const ops = copyOps(xs, t, lists), how = await send(t.id, ops)
      setPicked(new Set()); setAsk(false)
      if (how === 'queued') toast('연결되면 자동으로 담아요')
      else toast(`${t.title}에 ${xs.length}개를 담았어요${chosen.length > xs.length ? ` (이미 있던 ${chosen.length - xs.length}개 제외)` : ''}`, () => { send(t.id, undoOps(ops)).then(() => load()).catch(e => toast(failMsg(e))) })
      load().catch(() => {})
    } catch (e) { toast(failMsg(e)) } finally { setBusy(false) }
  }
  /* 새로 쓴 것은 내 모아보기(MY)에, 여행에 있는 것을 고치면 그 여행에 저장 */
  async function save(ops: Op[], msg?: string) {
    const x = ed?.x; setEd(null)
    try {
      if (!x || ops[0].op === 'delete') { const how = await send(MY, x ? x.src.map(s => ({ op: 'delete' as const, col: x.col, id: s.row.id })) : ops); toast(how === 'queued' ? '연결되면 자동으로 저장해요' : msg || '저장했어요') }
      else {
        const all = editOps(x, ops[0].data || {}), off = all.filter(o => o.op.data?.nolib === true); let queued = false
        for (const o of all) if (await send(o.trip, [o.op]) === 'queued') queued = true
        if (queued) toast('연결되면 자동으로 저장해요')
        else if (off.length) toast(items.find(i => i.key === x.key)?.src.some(s => s.other) ? '내 여행 것은 뺐어요. 다른 사람이 등록한 것은 계속 보여요' : '모아보기에서 뺐어요. 여행에는 그대로 있어요', () => { Promise.all(off.map(o => send(o.trip, [{ ...o.op, data: { nolib: false } }]))).then(() => load()).catch(e => toast(failMsg(e, '되돌리지'))) })
        else toast(all.length ? '수정했어요' : '바뀐 게 없어요')
      }
    } catch (e) { toast(failMsg(e, '저장하지')) }
    load().catch(() => {})
  }
  const inCol = items.filter(x => x.col === col), names = (xs: string[]) => counts(xs.filter(c => c !== '도시 미정')).map(c => c[0])
  const mine = !ed?.x || ed.x.src.every(s => s.trip === MY), top = ed?.x?.src[0]
  const hint = mine ? '가입한 사람 모두에게 보여요. 고치거나 지우는 건 쓴 사람만 할 수 있어요.' : top!.trip === MY ? '직접 등록한 내용이 바뀌어요. 같은 곳이 있는 여행에는 이름·지역만 같이 바뀌어요.'
    : `'${top!.title}'에 있는 내용이 바로 바뀌고, 같이 간 사람에게도 바뀐 내용이 보여요.${ed!.x!.src.length > 1 ? ' 같은 것이 있는 다른 여행에는 이름·지역만 같이 바뀌어요.' : ''}`
  const areasIn = (city: string) => { const a = names(inCol.filter(x => x.city === city).map(x => x.area)); return a.length ? a : ['기타'] }
  const le: LibEdit = { mine, hint, city: ed?.x?.city || ed?.city, cities: names(inCol.map(x => x.city)), areas: c => areasIn(mine ? c : ed!.x!.city) }
  const row = top?.row as (Food & Place) | undefined
  return <div className="lib-pad">
    <SyncLine err={err} />
    <p className="muted small lib-tip">가입한 사람들이 함께 모은 곳과 정보예요. 골라서 내 여행에 담거나 여기서 바로 써도 돼요.</p><Browser items={items} col={col} setCol={setCol} picked={picked} setPicked={setPicked} onAdd={at => setEd({ x: null, ...at })} onEdit={x => setEd({ x: editable(x), city: x.city, area: x.area })} />
    {ed && col === 'food' && <FoodEditor item={row || null} areas={[]} food={lib.food.filter(f => f.trip === MY)} defaultArea={ed.area || '기타'} lib={le} onSave={save} onClose={closeEd} />}
    {ed && col === 'places' && <PlaceEditor item={row || null} areas={[]} groups={[...new Set([...inCol.filter(x => x.city === le.city).map(x => x.d.g || '그 외'), '그 외'])]} places={lib.places.filter(p => p.trip === MY)} defaultArea={ed.area || '기타'} lib={le} onSave={save} onClose={closeEd} />}
    {ed && col === 'memos' && <InfoEditor tripId={top?.trip || MY} memo={(top?.row as Memo) || null} type="doc" lib={{ mine, hint: hint?.replace(/이름·지역/g, '제목'), country: le.city, countries: le.cities }} onSave={save} onClose={closeEd} />}
    {chosen.length > 0 && <div className="addbar low two"><button type="button" className="btn" onClick={() => setPicked(new Set())}>고르기 취소</button><button type="button" className="btn primary" onClick={() => setAsk(true)}>{chosen.length}개 여행에 담기</button></div>}
    {ask && <Sheet title="어느 여행에 담을까요?" onClose={closeAsk}><div className="list menu">
      {!targets.length && <p className="muted">담을 여행이 없어요. 새 여행을 먼저 만들어 주세요.</p>}
      {targets.map(t => { const n = newOnes(lib, t, chosen).xs.length; return <button key={t.id} type="button" className="card row" disabled={busy || !n} onClick={() => copy(t)}>
        <span><b>{t.title}</b><small className="muted">{dateRange(t.start, t.end)}{old(t) && ' · 지난 여행'}</small></span><span className="tag">{n ? `${n}개 담기` : '모두 있음'}</span></button> })}
    </div></Sheet>}
  </div>
}

/* 여행 안 맛집·갈 곳·메모의 [모아보기에서] */
export function LibrarySheet({ col, trip, list, write, onClose }: { col: LibCol; trip: Trip; list: (Food | Place | Memo)[]; write: (ops: Op[]) => Promise<'sent' | 'queued'>; onClose: () => void }) {
  const { lib, err } = useLibrary(), toast = useToast()
  const [picked, setPicked] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false)
  const items = useMemo(() => lib ? libItems(lib, trip.id).filter(x => x.col === col) : [], [lib, trip.id, col])
  const isAdded = useMemo(() => addedCheck(items, col, list), [items, col, list]), chosen = items.filter(x => picked.has(x.key) && !isAdded(x))
  async function copy() {
    setBusy(true)
    const ops = copyOps(chosen, trip, { [col]: list })
    try {
      const how = await write(ops); onClose()
      if (how === 'queued') toast('연결되면 자동으로 담아요'); else toast(`${chosen.length}개를 담았어요`, () => { write(undoOps(ops)).catch(e => toast(failMsg(e))) })
    } catch (e) { toast(failMsg(e)); setBusy(false) }
  }
  return <Sheet title={`모아보기에서 ${NAME[col]} 가져오기`} onClose={onClose}
    footer={items.length > 0 && <div className="actions"><button type="button" className="btn primary grow" disabled={busy || !chosen.length} onClick={copy}>{busy ? '담는 중…' : chosen.length ? `${chosen.length}개 담기` : '가져올 것을 골라 주세요'}</button></div>}>
    {!lib ? (err ? <p className="error">{err.offline ? '인터넷 연결이 필요해요' : err.message}</p> : <p className="muted">불러오는 중…</p>)
      : !items.length ? <div className="card empty">모아보기에 {NAME[col]}{col === 'memos' ? '가' : '이'} 아직 없어요.</div>
      : <Browser items={items} col={col} home={col === 'memos' ? countryOf(trip) : cityOf(trip)} picked={picked} setPicked={setPicked} isAdded={isAdded} />}
  </Sheet>
}
