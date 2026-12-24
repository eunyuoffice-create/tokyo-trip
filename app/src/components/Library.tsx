// 모아보기 화면(내 여행)과 [지난 여행에서 가져오기] 시트(여행 안)
import { useCallback, useMemo, useState } from 'react'
import { type ApiError, type Food, type Place, type Trip } from '../api'
import { addedCheck, cityOf, copyOps, libItems, norm, undoOps, useLibrary, type LibCol, type LibItem } from '../library'
import { send, type Op } from '../outbox'
import { SyncLine } from '../ui'
import { dateRange, todayLocal } from '../util'
import { Sheet, useToast } from './Sheet'
import { AsOf, Note, SpotLinks } from './Spot'

const counts = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].sort((a, b) => +(a[0] === '기타') - +(b[0] === '기타') || b[1] - a[1]) }
const none = () => false

function Browser({ items, col, setCol, home, picked, setPicked, isAdded = none }: {
  items: LibItem[]; col: LibCol; setCol?: (c: LibCol) => void; home?: string   // home = 먼저 보여 줄 도시
  picked: Set<string>; setPicked: (s: Set<string>) => void; isAdded?: (x: LibItem) => boolean
}) {
  const [cityPick, setCity] = useState(home || ''), [areaPick, setArea] = useState('전체'), [q, setQ] = useState('')
  const cols = items.filter(x => x.col === col), cities = counts(cols.map(x => x.city)).sort((a, b) => +(b[0] === home) - +(a[0] === home))
  const city = cities.some(c => c[0] === cityPick) ? cityPick : cities[0]?.[0] || ''
  const inCity = cols.filter(x => x.city === city), areas = counts(inCity.map(x => x.area)), area = areas.some(a => a[0] === areaPick) ? areaPick : '전체'
  const word = norm(q)
  const list = word ? cols.filter(x => [x.d.n, x.area, x.city, x.d.k, x.d.note, x.d.loc, x.d.tag].some(s => norm(s).includes(word))) : area === '전체' ? inCity : inCity.filter(x => x.area === area)
  const free = list.filter(x => !isAdded(x)), all = free.length > 0 && free.every(x => picked.has(x.key))
  const toggle = (xs: LibItem[], on: boolean) => { const n = new Set(picked); for (const x of xs) if (on) n.add(x.key); else n.delete(x.key); setPicked(n) }
  return <div className="lib">
    {setCol && <div className="seg">{(['food', 'places'] as const).map(c => <button key={c} type="button" aria-pressed={col === c} onClick={() => setCol(c)}>{c === 'food' ? '맛집' : '갈 곳'} {items.filter(x => x.col === c).length}</button>)}</div>}
    <input type="search" className="lib-q" aria-label="모아보기 검색" placeholder="이름·종류·메모 검색 (모든 도시)" value={q} onChange={e => setQ(e.target.value)} />
    {!word && <>
      <div className="chips scroll" role="group" aria-label="도시">{cities.map(([c, n]) => <button key={c} type="button" className="chip" aria-pressed={c === city} onClick={() => { setCity(c); setArea('전체') }}>{c} <span className="sub">{n}</span></button>)}</div>
      {areas.length > 1 && <div className="chips scroll sub-chips" role="group" aria-label="지역">{[['전체', inCity.length] as const, ...areas].map(([a, n]) => <button key={a} type="button" className="chip sm" aria-pressed={a === area} onClick={() => setArea(a)}>{a} <span className="sub">{n}</span></button>)}</div>}
    </>}
    {!list.length && <div className="card empty">{word ? '찾는 곳이 없어요.' : col === 'food' ? '모인 맛집이 없어요.' : '모인 갈 곳이 없어요.'}</div>}
    {free.length > 1 && <button type="button" className="lib-all" onClick={() => toggle(free, !all)}>{all ? '보이는 곳 모두 빼기' : `보이는 ${free.length}곳 모두 고르기`}</button>}
    <div className="grid">{list.map(x => { const added = isAdded(x), on = picked.has(x.key) && !added; return <article key={x.key} className={'card spot lib-it' + (on ? ' on' : '')}>
      <button type="button" className="lib-h" aria-pressed={on} disabled={added} onClick={() => toggle([x], !on)}>
        <span className={'cbox' + (on ? ' on' : '')} aria-hidden="true">{on ? '✓' : ''}</span><b>{x.d.n}{x.d.tag && <span className="tag">{x.d.tag}</span>}</b>{added && <span className="pill">담음</span>}
      </button>
      <div className="muted small">{[word ? x.city : '', x.area, x.d.k, x.d.pr].filter(Boolean).join(' · ')}</div>
      {(x.d.h || x.d.closed) && <div className="small">{[x.d.h, x.d.closed].filter(Boolean).join(' · ')}</div>}
      {(x.d.note || x.d.loc) && <Note text={x.d.note || x.d.loc || ''} />}
      <div className="muted small lib-from">{x.from[0]}{x.from.length > 1 && ` 외 ${x.from.length - 1}`}<AsOf at={x.asOf} /></div>
      <SpotLinks q={x.d.q} links={x.d.links} link={x.d.link} />
    </article> })}</div>
  </div>
}

const failMsg = (e: unknown) => (e as ApiError).offline ? '인터넷 연결이 필요해요' : (e as ApiError).code === 'forbidden' ? '이 여행에 넣을 권한이 없어요' : '담지 못했어요. 다시 시도해 주세요'

/* 내 여행 화면의 [모아보기] 탭 */
export function LibraryView({ trips }: { trips: Trip[] }) {
  const { lib, err, load } = useLibrary(), toast = useToast()
  const [col, setCol] = useState<LibCol>('food'), [picked, setPicked] = useState<Set<string>>(new Set()), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false)
  const closeAsk = useCallback(() => setAsk(false), [])
  const items = useMemo(() => lib ? libItems(lib) : [], [lib]), chosen = items.filter(x => picked.has(x.key))
  if (!lib) return err ? <p className="error">{err.offline ? '인터넷 연결이 필요해요' : err.message}</p> : <p className="muted">불러오는 중…</p>
  const today = todayLocal(), old = (t: Trip) => !!t.end && t.end < today
  const targets = [...trips].sort((a, b) => +old(a) - +old(b) || a.start.localeCompare(b.start))
  const newOnes = (l: typeof lib, t: Trip, xs: LibItem[]) => {
    const all = libItems(l), f = l.food.filter(x => x.trip === t.id), p = l.places.filter(x => x.trip === t.id), a = addedCheck(all, 'food', f), b = addedCheck(all, 'places', p)
    return { xs: xs.filter(x => !(x.col === 'food' ? a(x) : b(x))), lists: { food: f, places: p } }
  }
  async function copy(t: Trip) {
    setBusy(true)
    try {
      const { xs, lists } = newOnes(await load(), t, chosen)   // 그사이 다른 사람이 담았을 수 있어 새로 받아 확인
      if (!xs.length) { toast('이미 모두 있는 곳이에요'); return }
      const ops = copyOps(xs, t, lists), how = await send(t.id, ops)
      setPicked(new Set()); setAsk(false)
      if (how === 'queued') toast('연결되면 자동으로 담아요')
      else toast(`${t.title}에 ${xs.length}곳을 담았어요${chosen.length > xs.length ? ` (이미 있던 ${chosen.length - xs.length}곳 제외)` : ''}`, () => { send(t.id, undoOps(ops)).then(() => load()).catch(e => toast(failMsg(e))) })
      load().catch(() => {})
    } catch (e) { toast(failMsg(e)) } finally { setBusy(false) }
  }
  return <div className={picked.size ? 'lib-pad' : ''}>
    <SyncLine err={err} />
    {items.length ? <><p className="muted small lib-tip">여행마다 모아 둔 곳이에요. 골라서 다른 여행에 담아 보세요.</p><Browser items={items} col={col} setCol={setCol} picked={picked} setPicked={setPicked} /></>
      : <div className="card empty">아직 모인 곳이 없어요. 여행에 맛집이나 갈 곳을 넣으면 여기에 도시별로 모여요.</div>}
    {chosen.length > 0 && <div className="addbar low two"><button type="button" className="btn" onClick={() => setPicked(new Set())}>고르기 취소</button><button type="button" className="btn primary" onClick={() => setAsk(true)}>{chosen.length}곳 여행에 담기</button></div>}
    {ask && <Sheet title="어느 여행에 담을까요?" onClose={closeAsk}><div className="list menu">
      {!targets.length && <p className="muted">담을 여행이 없어요. 새 여행을 먼저 만들어 주세요.</p>}
      {targets.map(t => { const n = newOnes(lib, t, chosen).xs.length; return <button key={t.id} type="button" className="card row" disabled={busy || !n} onClick={() => copy(t)}>
        <span><b>{t.title}</b><small className="muted">{dateRange(t.start, t.end)}{old(t) && ' · 지난 여행'}</small></span><span className="tag">{n ? `${n}곳 담기` : '모두 있음'}</span></button> })}
    </div></Sheet>}
  </div>
}

/* 여행 안 맛집·갈 곳의 [지난 여행에서] */
export function LibrarySheet({ col, trip, list, write, onClose }: { col: LibCol; trip: Trip; list: (Food | Place)[]; write: (ops: Op[]) => Promise<'sent' | 'queued'>; onClose: () => void }) {
  const { lib, err } = useLibrary(), toast = useToast()
  const [picked, setPicked] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false)
  const items = useMemo(() => lib ? libItems(lib, trip.id).filter(x => x.col === col) : [], [lib, trip.id, col])
  const isAdded = useMemo(() => addedCheck(items, col, list), [items, col, list]), chosen = items.filter(x => picked.has(x.key) && !isAdded(x))
  async function copy() {
    setBusy(true)
    const ops = copyOps(chosen, trip, { food: list, places: list })
    try {
      const how = await write(ops); onClose()
      if (how === 'queued') toast('연결되면 자동으로 담아요'); else toast(`${chosen.length}곳을 담았어요`, () => { write(undoOps(ops)).catch(e => toast(failMsg(e))) })
    } catch (e) { toast(failMsg(e)); setBusy(false) }
  }
  return <Sheet title={col === 'food' ? '지난 여행에서 맛집 가져오기' : '지난 여행에서 갈 곳 가져오기'} onClose={onClose}
    footer={items.length > 0 && <div className="actions"><button type="button" className="btn primary grow" disabled={busy || !chosen.length} onClick={copy}>{busy ? '담는 중…' : chosen.length ? `${chosen.length}곳 담기` : '가져올 곳을 골라 주세요'}</button></div>}>
    {!lib ? (err ? <p className="error">{err.offline ? '인터넷 연결이 필요해요' : err.message}</p> : <p className="muted">불러오는 중…</p>)
      : !items.length ? <div className="card empty">다른 여행에 모인 {col === 'food' ? '맛집이' : '갈 곳이'} 아직 없어요.</div>
      : <Browser items={items} col={col} home={cityOf(trip)} picked={picked} setPicked={setPicked} isAdded={isAdded} />}
  </Sheet>
}
