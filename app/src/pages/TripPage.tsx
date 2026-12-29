import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { themesOf, api, type ColName, type Food, type Place, type PlanItem, type Route as R, type Trip, type User } from '../api'
import { AreasEditor, FoodEditor, PlaceEditor, PlanEditor, type EditTarget } from '../components/Editors'
import { ArmButton, Sheet, useToast } from '../components/Sheet'
import { TripSheet } from '../components/TripForm'
import { JoinAsk, JoinBar } from '../components/Joins'
import { LibrarySheet } from '../components/Library'
import type { LibCol } from '../library'
import { EditBtn, FoldCard, Note, SpotLinks } from '../components/Spot'
import { SettingsSheet, TripsSheet } from '../components/TripMenu'
import { DEMO_TIPS, isDemo } from '../demo'
import { SortableItem, SortableList } from '../components/Sortable'
import { Img } from '../images'
import { pendingCount, type Op } from '../outbox'
import { GearIcon, SyncLine } from '../ui'
import { useBarHide } from '../useBarHide'
import { reorderOps, useTrip } from '../useTrip'
import { useList, type Drop } from '../useList'
import LedgerView from '../ledger/LedgerView'
import MemoView, { TripInfoSheet } from '../memo/MemoView'
import { DropDock, KeepSheet } from '../memo/Drops'
import { norm } from '../library'
import { ReviewBtn, RvMini, ReviewCtx, ReviewSheet, SpotReviews, useVisited, VisitedChip, type RvTarget } from '../components/Reviews'
import { PlanMini, ToPlanBtn, ToPlanSheet, type Pick } from '../components/ToPlan'
import { DaySheet, dayStops, MapBtn, MapCtx, planSpot } from '../components/Maps'
import { dateRange, dday, dirUrl, hasHan, isChina, mapQuery, md, routesOf, todayLocal, weekday } from '../util'

const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))]
function rangeDays(a: string, b: string) {
  if (!a) return []
  const out: string[] = []; const end = b && b >= a ? b : a
  for (let t = Date.parse(a + 'T00:00:00Z'); out.length < 60; t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); out.push(d); if (d >= end) break }
  return out
}

/* 여행을 바꾸면 화면 상태(고른 날짜·지역 등)를 새로 시작 */
export default function TripRoute(p: { user: User; onLogout: () => void }) { const { tripId = '' } = useParams(); return <TripPage key={tripId} {...p} /> }

function TripPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { tripId = '' } = useParams()
  const { c, err, load, write } = useTrip(tripId)
  const L = useList(tripId)
  const [tripInfo, setTripInfo] = useState(false)
  const [menu, setMenu] = useState<'trips' | 'settings' | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const toast = useToast()
  const loc = useLocation()
  const nav = useNavigate()
  useBarHide(loc.pathname)
  const [edit, setEdit] = useState<EditTarget>(null)
  const [te, setTe] = useState<{ trip: Trip; users: User[] } | null>(null)   // 관리자 [여행 수정]: 누를 때 서버의 최신 정보를 받아 엶 (저장된 옛 내용으로 고치면 사람이 빠질 수 있음)
  const closeTripEdit = useCallback(() => setTe(null), [])
  const editTrip = () => { api<{ trips: Trip[]; users?: User[] }>('me').then(j => { const trip = j.trips.find(x => x.id === tripId); if (trip) setTe({ trip, users: j.users || trip.members.map(m => ({ id: m.id, name: m.name, admin: false })) }) }).catch(e => toast(e.offline ? '인터넷 연결이 필요해요' : e.message)) }
  const gone = err?.code === 'forbidden' || err?.code === 'no_trip', clearList = L.clear
  useEffect(() => { if (gone) clearList() }, [gone, clearList])
  const [day, setDay] = useState('')
  const [area, setArea] = useState('전체')
  const [placeArea, setPlaceArea] = useState('전체')
  const [theme, setTheme] = useState('')   // 갈 곳 테마. 지역과 겹쳐서 거름
  const [lib, setLib] = useState<LibCol | null>(null)   // [모아보기에서 가져오기]
  const [keep, setKeep] = useState<Drop | null>(null)   // 던져둔 글 [남기기]
  const closeKeep = useCallback(() => setKeep(null), [])
  const [toPlan, setToPlan] = useState<Pick | null>(null)   // [+ 일정]
  const closeToPlan = useCallback(() => setToPlan(null), [])
  const [rv, setRv] = useState<RvTarget | null>(null), closeRv = useCallback(() => setRv(null), [])   // [다녀왔어요]
  const closeLib = useCallback(() => setLib(null), [])
  const [areaEdit, setAreaEdit] = useState<'food' | 'places' | null>(null)
  const closeAreas = useCallback(() => setAreaEdit(null), [])

  const save = useCallback(async (ops: Op[], msg: string) => {
    setEdit(null)
    try { const how = await write(ops); toast(how === 'queued' ? '연결되면 자동으로 저장해요' : msg) }
    catch (e) { toast((e as { code?: string }).code === 'forbidden' ? '수정 권한이 없어요' : '저장 실패 — 다시 시도해 주세요') }
  }, [write, toast])
  const addToPlan = useCallback(async (op: Op, d: string) => {
    setToPlan(null)
    try {
      const how = await write([op])
      toast(how === 'queued' ? '연결되면 자동으로 저장해요' : `${md(d)} 일정에 넣었어요`, () => { save([{ op: 'delete', col: 'plan', id: op.id }], '뺐어요') })
    } catch (e) { toast((e as { code?: string }).code === 'forbidden' ? '수정 권한이 없어요' : '저장 실패 — 다시 시도해 주세요') }
  }, [write, toast, save])
  const reorder = useCallback((col: ColName, items: { id: string; order?: number }[]) => {
    const ops = reorderOps(col, items); if (ops.length) save(ops, '순서를 바꿨어요')
  }, [save])

  const mapAt = useMemo(() => ({ cn: !!c && isChina(c.trip), city: c?.trip.city || '' }), [c])
  const rvCtx = useMemo(() => ({ me: c ? c.me : null, people: c?.trip.members.map(m => m.name) || [], reviews: c?.reviews || [], open: setRv }), [c])
  const today = todayLocal()
  const days = useMemo(() => c ? uniq([...rangeDays(c.trip.start, c.trip.end), ...c.plan.map(p => p.day)]).sort() : [], [c])
  const curDay = days.includes(day) ? day : (days.includes(today) ? today : days[0] || '')

  const allDays = days.length > 1 && (day === ALL || (!days.includes(day) && !days.includes(today)))   // 여행 중이 아니면 처음에 전체부터

  if (!c) return (
    <div className="page">
      <Link to="/" className="back">← 내 여행</Link>
      {err?.code === 'forbidden' ? <JoinAsk tripId={tripId} err={err} onReload={load} /> : err ? <p className="error">{err.code === 'no_trip' ? '없는 여행이에요' : err.message}</p> : <p className="muted">불러오는 중…</p>}
      {err?.code === 'forbidden' && <div className="card form">
        <p>지금 <b>{user.name}</b> 님으로 들어와 있어요. 다른 사람이면 바꿔서 들어가세요.</p>
        {pendingCount() > 0
          ? <ArmButton className="btn" label="다른 사람으로 로그인" armedLabel={`보내지 않은 수정 ${pendingCount()}개가 있어요 · 그래도 바꾸기`} onConfirm={onLogout} />
          : <button type="button" className="btn" onClick={onLogout}>다른 사람으로 로그인</button>}
      </div>}
    </div>
  )
  const t = c.trip
  const sub = loc.pathname.split('/')[3] || ''
  const foodAreas = uniq([...(c.areas || []), ...c.food.map(f => f.a || '기타')])
  const placeAreas = uniq([...(c.placeAreas || []), ...c.places.map(p => p.area || '기타')])
  const groups = uniq([...c.places.map(p => p.g || '그 외'), '그 외'])
  const tab = (to: string, label: string) => <NavLink to={to} end className={({ isActive }) => 'tab' + (isActive ? ' on' : '')}>{label}</NavLink>
  const addBar = sub === '' ? ['plan', '일정 추가'] : sub === 'food' ? ['food', '맛집 추가'] : sub === 'places' ? ['places', '장소 추가'] : null
  const editItem = <T extends { id: string },>(list: T[]) => edit?.id ? list.find(x => x.id === edit.id) || null : null

  return (
    <MapCtx.Provider value={mapAt}><ReviewCtx.Provider value={rvCtx}><div className="page has-tabs has-bar">
      <header className="top">
        <div className="tt">
          <h1><button type="button" aria-label={`${t.title} · 내 여행 목록 열기`} onClick={() => setMenu('trips')}>{t.title}<i className="chev" aria-hidden="true" /></button></h1>
          <div className="muted small">{dateRange(t.start, t.end)} {dday(t.start, t.end, today) && <span className="dday">{dday(t.start, t.end, today)}</span>}</div>
        </div>
        <div className="right">
          <button type="button" className="btn sm tripbtn" onClick={() => setTripInfo(true)}>✈ 항공·숙소</button>
          <button type="button" className="mebtn" aria-label="설정" onClick={() => setMenu('settings')}>{user.name}<GearIcon /></button>
        </div>
      </header>
      <SyncLine err={err || (sub === 'memo' || sub === 'ledger' ? L.err : null)} at={c.at} />
      {!!L.d?.joins?.length && <JoinBar tripId={tripId} joins={L.d.joins} onDone={() => { load(); L.load() }} />}
      {isDemo(tripId) && <div className="demo-bar"><div><b>예시예요 · 고쳐도 저장되지 않아요</b>{DEMO_TIPS[sub] && <p>{DEMO_TIPS[sub]}</p>}</div><Link to="/" className="btn sm">나가기</Link></div>}
      <Routes>
        <Route index element={<PlanView food={c.food} places={c.places} plan={c.plan} days={days} day={allDays ? ALL : curDay} setDay={setDay} start={t.start} onEdit={id => setEdit({ col: 'plan', id })} onReorder={items => reorder('plan', items)} />} />
        <Route path="food" element={<FoodView plan={c.plan} onPlan={x => setToPlan({ col: 'food', x })} food={c.food} areas={foodAreas} area={area} setArea={setArea} onAreas={() => setAreaEdit('food')} onEdit={id => setEdit({ col: 'food', id })} onReorder={items => reorder('food', items)} />} />
        <Route path="places" element={<PlacesView plan={c.plan} onPlan={x => setToPlan({ col: 'places', x })} places={c.places} areas={placeAreas} area={placeArea} setArea={setPlaceArea} theme={theme} setTheme={setTheme} onAreas={() => setAreaEdit('places')} onEdit={id => setEdit({ col: 'places', id })} onReorder={items => reorder('places', items)} />} />
        <Route path="memo" element={<MemoView tripId={tripId} d={L.d} me={L.d ? L.d.me : c.me} people={t.members.map(m => m.name)} out={t.members.flatMap((m, i) => m.out ? [i] : [])} write={L.write} onLibrary={isDemo(tripId) || !L.d ? undefined : () => setLib('memos')} />} />
        <Route path="ledger" element={<LedgerView trip={c.trip} d={L.d} days={days} write={L.write} reload={L.load} />} />
        <Route path="*" element={<Navigate to="." replace />} />
      </Routes>
      {addBar && <div className={'addbar' + (addBar[0] !== 'plan' && !isDemo(tripId) ? ' two' : '')}>
        {addBar[0] !== 'plan' && !isDemo(tripId) && <button type="button" className="btn" onClick={() => setLib(addBar[0] as 'food' | 'places')}>+ 모아보기에서</button>}
        <button className="btn primary" onClick={() => setEdit({ col: addBar[0] as ColName, id: null })}>+ {addBar[1]}</button></div>}
      <nav className="tabs">
        {tab('.', '일정')}{tab('food', '맛집')}{tab('places', '갈 곳')}{tab('memo', '메모')}{tab('ledger', '정산')}
      </nav>
      {L.d && <DropDock tripId={tripId} d={L.d} people={t.members.map(m => m.name)} write={L.write} onKeep={setKeep} />}

      {menu === 'trips' && <TripsSheet current={tripId} user={user} onClose={closeMenu} />}
      {menu === 'settings' && <SettingsSheet trip={t} user={user} onEdit={() => { closeMenu(); editTrip() }} onLogout={onLogout} onClose={closeMenu} />}
      {te && <TripSheet trip={te.trip} users={te.users} onClose={closeTripEdit} onDeleted={() => { nav('/', { replace: true }); toast('여행을 지웠어요. 관리에서 되살릴 수 있어요') }} onUser={u => setTe(x => x && { ...x, users: [...x.users, u] })} onSaved={() => { setTe(null); setDay(''); toast('여행을 고쳤어요'); load(); L.load() }} />}
      {tripInfo && <TripInfoSheet tripId={tripId} d={L.d} start={t.start} end={t.end} write={L.write} onClose={() => setTripInfo(false)} />}
      {keep && <KeepSheet drop={keep} tripId={tripId} c={c} foodAreas={foodAreas} placeAreas={placeAreas} groups={groups} writeTrip={write} writeList={L.write} onClose={closeKeep} />}
      {toPlan && <ToPlanSheet pick={toPlan} plan={c.plan} days={days} defaultDay={curDay} onSave={addToPlan} onClose={closeToPlan} />}
      {rv && <ReviewSheet x={rv} onSave={(ops, msg) => { setRv(null); save(ops, msg) }} onClose={closeRv} />}
      {lib && <LibrarySheet col={lib} trip={t} list={lib === 'food' ? c.food : lib === 'places' ? c.places : L.d?.memos || []} write={lib === 'memos' ? L.write : write} onClose={closeLib} />}
      {areaEdit && <AreasEditor col={areaEdit} areas={areaEdit === 'food' ? foodAreas : placeAreas} food={c.food} places={c.places} onClose={closeAreas} onSave={(ops, renamed) => {
        setAreaEdit(null); (areaEdit === 'food' ? setArea : setPlaceArea)(a => renamed[a] || a); save(ops, '지역을 고쳤어요')
      }} />}
      {edit?.col === 'plan' && <PlanEditor tripId={tripId} item={editItem(c.plan)} days={days} defaultDay={curDay || today} plan={c.plan} onSave={save} onClose={() => setEdit(null)} />}
      {edit?.col === 'food' && <FoodEditor item={editItem(c.food)} areas={foodAreas.length ? foodAreas : uniq([t.city, '기타'])} food={c.food}
        defaultArea={area !== '전체' ? area : foodAreas[0] || t.city || '기타'} onSave={save} onClose={() => setEdit(null)} />}
      {edit?.col === 'places' && <PlaceEditor item={editItem(c.places)} draft={c.places.some(p => themesOf(p).includes(theme)) ? { th: [theme] } : undefined} groups={groups} areas={placeAreas.length ? placeAreas : uniq([t.city, '기타'])} places={c.places}
        defaultArea={placeAreas.includes(placeArea) ? placeArea : placeAreas[0] || t.city || '기타'} onSave={save} onClose={() => setEdit(null)} />}
    </div></ReviewCtx.Provider></MapCtx.Provider>
  )
}


/* ---------- 일정 ---------- */
const ALL = '전체'
/* 날짜마다 시간·제목만 쭉. 누르면 그날로 */
function PlanAll({ plan, days, n, onPick }: { plan: PlanItem[]; days: string[]; n: (d: string) => number; onPick: (d: string) => void }) {
  return <div className="ov">{days.map(d => { const xs = plan.filter(p => p.day === d); return (
    <section key={d} className="card ov-day" onClick={() => onPick(d)}>
      <h3><button type="button" className="fold" onClick={e => { e.stopPropagation(); onPick(d) }}>{md(d)} ({weekday(d)}){' '}{n(d) > 0 && <span className="sub">{n(d)}일차</span>}</button><i className="chev side" aria-hidden="true" /></h3>
      {xs.length ? <ul>{xs.map(x => <li key={x.id} className={x.big ? 'big' : ''}><span className="ov-t">{x.t}</span><span>{x.title || x.p || '제목 없음'}</span></li>)}</ul> : <p className="hint">비어 있어요</p>}
    </section>) })}</div>
}
function PlanView({ food, places, plan, days, day, setDay, start, onEdit, onReorder }: {
  food: Food[]; places: Place[]; plan: PlanItem[]; days: string[]; day: string; setDay: (d: string) => void; start: string
  onEdit: (id: string) => void; onReorder: (items: PlanItem[]) => void
}) {
  const [route, setRoute] = useState(false), closeRoute = useCallback(() => setRoute(false), [])
  const items = plan.filter(p => p.day === day), stops = dayStops(items, { food, places }), known = stops.filter(x => x.s).length
  const n = (d: string) => start ? Math.round((Date.parse(d) - Date.parse(start)) / 864e5) + 1 : 0
  const chips = useRef<HTMLDivElement>(null), go = (d: string) => { setDay(d); window.scrollTo(0, 0) }
  useEffect(() => { const b = chips.current, x = b?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (b && x) b.scrollLeft = x.offsetLeft - (b.clientWidth - x.offsetWidth) / 2 }, [day])   // 긴 여행에서도 고른 날짜가 보이게
  if (!days.length) return <div className="card empty">아직 일정이 없어요. 아래 [일정 추가]로 시작해요.</div>
  return <>
    <div className="chips scroll days" ref={chips}>
      {days.length > 1 && <button type="button" className="chip" aria-pressed={day === ALL} onClick={() => go(ALL)}>전체</button>}
      {days.map((d, i) => (
        <button key={d} type="button" className="chip" aria-pressed={day === d} aria-label={`${n(d) > 0 ? n(d) + '일차 ' : ''}${md(d)} ${weekday(d)}`} onClick={() => go(d)}>
          {i && days[i - 1].slice(0, 7) !== d.slice(0, 7) ? md(d) : +d.slice(8)} <span className="sub">{weekday(d)}</span>
        </button>
      ))}
    </div>
    {day === ALL ? <PlanAll plan={plan} days={days} n={n} onPick={go} /> : <>
    <div className="day-h"><h2>{md(day)} ({weekday(day)}){' '}{n(day) > 0 && <span className="sub">{n(day)}일차</span>}</h2>
      {known > 1 && <button type="button" className="btn sm" onClick={() => setRoute(true)}>하루 동선 보기 · {known}곳</button>}</div>
    {route && <DaySheet title={`${md(day)} ${weekday(day)} 동선`} stops={stops} onEdit={id => { closeRoute(); onEdit(id) }} onClose={closeRoute} />}
    {!items.length && <div className="card empty">이날은 아직 일정이 없어요.</div>}
    <SortableList ids={items.map(x => x.id)} onReorder={ids => onReorder(ids.map(id => items.find(x => x.id === id)!))}>
      <div className="tl">{items.map(it => <SortableItem key={it.id} id={it.id}><PlanCard it={it} spot={planSpot(it, { food, places })} onEdit={() => onEdit(it.id)} /></SortableItem>)}</div>
    </SortableList></>}
  </>
}

function PlanCard({ it, spot, onEdit }: { it: PlanItem; spot: ReturnType<typeof planSpot>; onEdit: () => void }) {
  const [open, setOpen] = useState(false)
  const [big, setBig] = useState('')
  const routes = routesOf(it), links = (it.links || []).filter(l => !spot || mapQuery(l.u) !== spot.q)   // 예전에 넣어 둔 구글맵 링크는 지도 버튼과 겹쳐서 뺌
  const d = it.d || [], short = d.length > 0 && d.every(x => typeof x === 'string') && (d as string[]).join('\n').split('\n').length <= 2 && d.join('').length <= 80   // 한두 줄이면 바로 보여 줌
  return (
    <article className={'ev card' + (it.big ? ' big' : '')}>
      <EditBtn onClick={onEdit} />
      <div className="ev-t">{it.t}{it.ts && <small>{it.ts}</small>}</div>
      <div className="ev-b">
        {it.p && <div className="ev-p">{it.p}</div>}
        {it.title && <h3 className="ev-title">{it.title}</h3>}
        {it.pills && it.pills.length > 0 && <div className="pills">{it.pills.map(p => <span key={p} className="pill">{p}</span>)}</div>}
        {it.images && it.images.length > 0 && <div className="thumbs view">{it.images.map(id => <Img key={id} id={id} className="photo" onClick={setBig} />)}</div>}
        {routes.map((r, i) => <RouteRow key={i} r={r} />)}
        {(spot || links.length > 0) && <div className="links">{spot && <MapBtn {...spot} />}{links.map((l, i) => <a key={i} className="btn sm" href={l.u} target="_blank" rel="noreferrer">{l.l || l.u.replace(/^https?:\/\//, '')}</a>)}</div>}
        {d.length > 0 && <>
          <div className={'ev-d' + (open || short ? ' open' : '')}>
            {d.map((x, i) => typeof x === 'string' ? <p key={i}>{x}</p>
              : x.k ? <h4 key={i}>{x.k}</h4>
              : x.u ? <a key={i} className="lnk" href={x.u} target="_blank" rel="noreferrer">{x.l || x.u}</a> : null)}
          </div>
          {!short && <button className="more" onClick={() => setOpen(!open)}>{open ? '접기' : '자세히'}</button>}
        </>}
      </div>
      {big && <Sheet title={it.title || '사진'} onClose={() => setBig('')}><img className="lightbox" src={big} alt="" /></Sheet>}
    </article>
  )
}

function RouteRow({ r }: { r: R }) {
  const { cn } = useContext(MapCtx)
  const icon = r.mode === 'walking' ? '🚶' : r.mode === 'driving' ? '🚕' : '🚃'
  const to = r.tq || (hasHan(r.t) ? r.t : '')
  if (cn && !r.url && to) return <div className="route"><span className="route-ft">{icon} {r.f} → {r.t}{r.price && <span className="rprice">{r.price}</span>}</span>{r.how && <span className="route-how">{r.how}</span>}<div className="links"><MapBtn q={to} n={r.t} /></div></div>
  return (
    <a className="route" href={r.url || dirUrl(r.fq || r.f, r.tq || r.t, r.mode)} target="_blank" rel="noreferrer">
      <span className="route-ft">{icon} {r.f} → {r.t}{r.price && <span className="rprice">{r.price}</span>}</span>
      {r.how && <span className="route-how">{r.how}</span>}
      <span className="route-go">{r.url ? '구글맵으로 이동 ↗' : '구글맵 경로 보기 ↗'}</span>
    </a>
  )
}

/** 다른 도시 여행에서 가져온 곳이면 그 도시의 지도로 */
const spotAt = (city?: string) => city ? { cn: isChina({ city }), city } : undefined

/* 지역 탭 줄 (맛집·갈 곳 공용) */
function AreaChips({ areas, cur, setArea, onAreas }: { areas: string[]; cur: string; setArea: (a: string) => void; onAreas: () => void }) {
  return <div className="chips scroll">
    {['전체', ...areas].map(a => <button key={a} className="chip" aria-pressed={cur === a} onClick={() => setArea(a)}>{a}</button>)}
    <button type="button" className="chip add" onClick={onAreas}>+ 지역 편집</button>
  </div>
}

/* ---------- 맛집 ---------- */
/* 이름·종류·메모로 찾기. 몇 개 안 될 땐 안 보임. 찾는 동안은 지역·테마와 상관없이 전부에서 */
const SEARCH_FROM = 10
const hit = (word: string, xs: (string | undefined)[]) => xs.some(s => norm(s).includes(word))
function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <input type="search" className="lib-q" aria-label={label + ' 검색'} placeholder={label + ' 이름·종류·메모 검색'} value={value} onChange={e => onChange(e.target.value)} />
}

function FoodView({ plan, onPlan, food, areas, area, setArea, onAreas, onEdit, onReorder }: {
  plan: PlanItem[]; onPlan: (x: Food) => void; food: Food[]; areas: string[]; area: string; setArea: (a: string) => void; onAreas: () => void; onEdit: (id: string) => void; onReorder: (items: Food[]) => void
}) {
  const cur = area === '전체' || areas.includes(area) ? area : '전체'
  const [q, setQ] = useState(''), word = norm(q), been = useVisited('food'), [beenPick, setBeen] = useState(false), anyBeen = food.some(been), onlyBeen = beenPick && anyBeen
  const inArea = cur === '전체' ? food : food.filter(f => (f.a || '기타') === cur)
  const list = word ? food.filter(f => hit(word, [f.n, f.a, f.t, f.k, f.note, f.tag])) : onlyBeen ? inArea.filter(been) : inArea
  return <>
    {food.length >= SEARCH_FROM && <SearchBox label="맛집" value={q} onChange={setQ} />}
    {word ? <p className="hint found" role="status">{list.length ? `${list.length}곳 찾았어요` : '찾는 맛집이 없어요'}</p> : <AreaChips areas={areas} cur={cur} setArea={setArea} onAreas={onAreas} />}
    {!word && anyBeen && <div className="chips scroll sub-chips"><VisitedChip n={inArea.filter(been).length} on={onlyBeen} onClick={() => setBeen(!onlyBeen)} /></div>}
    {!word && !list.length && <div className="card empty">{onlyBeen ? `${cur}에는 아직 다녀온 맛집이 없어요.` : <>{food.length ? `${cur}에는 아직 맛집이 없어요.` : '아직 맛집이 없어요.'} 아래 [맛집 추가]로 넣어요.</>}</div>}
    <SortableList ids={list.map(x => x.id)} onReorder={ids => onReorder(ids.map(id => list.find(x => x.id === id)!))}>
      <div className="grid">{list.map(f => (
        <SortableItem key={f.id} id={f.id}>
          <FoldCard onEdit={() => onEdit(f.id)} name={<>{f.n}{f.tag && <span className="tag">{f.tag}</span>}</>} side={f.s ? <span className="stars">추천 {'★'.repeat(f.s)}</span> : null}
            meta={[f.a, f.k, f.pr].filter(Boolean).join(' · ')} asOf={f.asOf} mini={<><PlanMini pick={{ col: 'food', x: f }} plan={plan} /><RvMini col="food" id={f.id} /></>} peek={f.note}>
            {(f.h || f.closed) && <div className="small">{[f.h, f.closed].filter(Boolean).join(' · ')}</div>}
            {f.note && <Note text={f.note} />}
            <SpotReviews col="food" id={f.id} />
            <SpotLinks q={f.q} n={f.n} addr={f.addr} at={spotAt(f.city)} links={f.links} link={f.link}><ToPlanBtn pick={{ col: 'food', x: f }} plan={plan} onClick={() => onPlan(f)} /><ReviewBtn col="food" id={f.id} n={f.n} /></SpotLinks>
          </FoldCard>
        </SortableItem>
      ))}</div>
    </SortableList>
  </>
}

/* ---------- 갈 곳 ---------- */
function PlacesView({ plan, onPlan, places, areas, area, setArea, theme, setTheme, onAreas, onEdit, onReorder }: {
  plan: PlanItem[]; onPlan: (x: Place) => void; places: Place[]; areas: string[]; area: string; setArea: (a: string) => void; theme: string; setTheme: (t: string) => void; onAreas: () => void; onEdit: (id: string) => void; onReorder: (items: Place[]) => void
}) {
  const cur = area === '전체' || areas.includes(area) ? area : '전체'
  const [q, setQ] = useState(''), word = norm(q)
  const inArea = cur === '전체' ? places : places.filter(p => (p.area || '기타') === cur)
  const themes = uniq(places.flatMap(themesOf)), th = themes.includes(theme) ? theme : ''
  const been = useVisited('places'), [beenPick, setBeen] = useState(false), anyBeen = places.some(been), onlyBeen = beenPick && anyBeen
  const shown = word || !onlyBeen ? places : places.filter(been)
  const groups = useMemo(() => {
    const m = new Map<string, Place[]>()
    for (const p of shown) { if (word ? !hit(word, [p.n, p.area, p.g, p.k, p.loc, p.tag, ...themesOf(p)]) : (cur !== '전체' && (p.area || '기타') !== cur) || (th && !themesOf(p).includes(th))) continue; const k = p.g || '그 외'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(p) }
    return [...m.entries()].sort((a, b) => +(b[0] === cur) - +(a[0] === cur))   // 제목을 생략하는 묶음은 맨 위로 (다른 묶음 밑에 붙어 보이지 않게)
  }, [shown, cur, th, word])
  const found = groups.reduce((n, g) => n + g[1].length, 0)
  const plain = (g: string) => (!word && g === cur) || (groups.length === 1 && g === '그 외')   // 탭 이름과 같거나 묶음을 안 쓰면 작은 제목 생략
  return <>
    {places.length >= SEARCH_FROM && <SearchBox label="갈 곳" value={q} onChange={setQ} />}
    {word ? <p className="hint found" role="status">{found ? `${found}곳 찾았어요` : '찾는 곳이 없어요'}</p> : <AreaChips areas={areas} cur={cur} setArea={setArea} onAreas={onAreas} />}
    {!word && (themes.length > 0 || anyBeen) && <div className="chips scroll sub-chips" role="group" aria-label="테마·다녀온 곳">
      {anyBeen && <VisitedChip n={inArea.filter(p => been(p) && (!th || themesOf(p).includes(th))).length} on={onlyBeen} onClick={() => setBeen(!onlyBeen)} />}
      {themes.map(x => <button key={x} type="button" className="chip sm" aria-pressed={x === th} onClick={() => setTheme(x === th ? '' : x)}># {x} <span className="sub">{inArea.filter(p => themesOf(p).includes(x)).length}</span></button>)}
    </div>}
    {!word && !groups.length && <div className="card empty">{places.length ? `${[cur === '전체' ? '' : cur, th].filter(Boolean).join(' · ')}에는 아직 ${onlyBeen ? '다녀온 곳이' : '갈 곳이'} 없어요.` : '아직 갈 곳이 없어요.'}{!onlyBeen && ' 아래 [장소 추가]로 넣어요.'}</div>}
    {groups.map(([g, ps]) => (
    <section key={g}>
      {!plain(g) && <h2 className="sec-h">{g}</h2>}
      <SortableList ids={ps.map(x => x.id)} onReorder={ids => onReorder(ids.map(id => ps.find(x => x.id === id)!))}>
        <div className="grid">{ps.map(p => (
          <SortableItem key={p.id} id={p.id}>
            <FoldCard onEdit={() => onEdit(p.id)} name={<>{p.n}{p.tag && <span className="tag">{p.tag}</span>}</>} side={p.res && <span className="pill">{p.res}</span>}
              meta={<>{[p.area !== g || plain(g) ? p.area : '', p.k].filter(Boolean).join(' · ')}{p.u && <span className="tag warn">영업 확인 필요</span>}</>} asOf={p.asOf} mini={<><PlanMini pick={{ col: 'places', x: p }} plan={plan} /><RvMini col="places" id={p.id} /></>} peek={p.loc}>
              {themesOf(p).length > 0 && <div className="pills">{themesOf(p).map(x => <span key={x} className="pill"># {x}</span>)}</div>}
              {p.h && <div className="small">{p.h}</div>}
              {p.loc && <Note text={p.loc} />}
              <SpotReviews col="places" id={p.id} />
              <SpotLinks q={p.q} n={p.n} addr={p.addr} at={spotAt(p.city)} links={p.links} link={p.link}><ToPlanBtn pick={{ col: 'places', x: p }} plan={plan} onClick={() => onPlan(p)} /><ReviewBtn col="places" id={p.id} n={p.n} /></SpotLinks>
            </FoldCard>
          </SortableItem>
        ))}</div>
      </SortableList>
    </section>
  ))}</>
}
