import { useContext, useState } from 'react'
import { themesOf, type ColName, type Food, type Link, type Place, type PlanItem, type Route } from '../api'
import type { Op } from '../outbox'
import { hasHan, isChina, mapQuery, md, weekday } from '../util'
import { bakedQ, MapCtx } from './Maps'
import { newId } from '../useTrip'
import { ArmButton, Sheet, useToast } from './Sheet'
import { Area, BlocksEditor, Chips, cleanLinks, cleanRoutes, Field, fromBlocks, ImagesEditor, LinksEditor, RoutesEditor, Text, toBlocks, Toggle, type Block } from './fields'

type Save = (ops: Op[], msg: string) => void
/* 빈 값은 저장하지 않음 (기존 사이트와 같은 문서 모양) */
function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) if (!(v === '' || v === null || v === undefined || v === false || (Array.isArray(v) && !v.length))) out[k] = v
  return out as Partial<T>
}
const nextOrder = (list: { order?: number }[]) => (list.length ? Math.max(...list.map(x => x.order || 0)) : 0) + 1000
const req = <span className="req" aria-label="필수">*</span>

/** 모아보기에서 연 편집 시트. mine = 여행에 안 속한 내 것(도시를 직접 정하고 지울 수 있음), hint = 여행에 있는 것을 고칠 때 안내 */
export type LibEdit = { mine: boolean; hint?: string; city?: string; cities: string[]; areas: (city: string) => string[] }
const LIB_HINT = '켜 두면 모아보기에 올라가서 가입한 사람 모두 볼 수 있어요. 끄면 이 여행에서만 보여요.'

function Footer({ isNew, onDelete }: { isNew: boolean; onDelete?: () => void }) {
  return <div className="actions">
    {!isNew && onDelete && <ArmButton label="삭제" armedLabel="한 번 더 누르면 삭제" onConfirm={onDelete} />}
    <button type="submit" form="ed-form" className="btn primary grow">{isNew ? '저장' : '수정 저장'}</button>
  </div>
}

/* 지도 검색어. 중국이면 기사님께 보여줄 주소도 */
function MapFields({ f, up, ex, cnEx }: { f: { q: string; addr: string; city: string }; up: (p: { q?: string; addr?: string }) => void; ex: string; cnEx: string }) {
  const ctx = useContext(MapCtx), cn = f.city ? isChina({ city: f.city }) : ctx.cn || hasHan(f.addr)
  return <><Field label="지도 검색어" hint={cn ? '중국어로 넣으면 택시 기사님께 보여줄 수 있어요' : '현지어로 넣으면 정확해요'}><Text value={f.q} onChange={v => up({ q: v })} placeholder={'예: ' + (cn ? cnEx : ex)} /></Field>
    {(cn || f.addr) && <Field label="중국어 주소 (있으면)"><Text value={f.addr} onChange={v => up({ addr: v })} placeholder="예: 东城区景山前街4号" /></Field>}</>
}

/* ---------- 일정 ---------- */
export function PlanEditor({ tripId, item, days, defaultDay, plan, onSave, onClose }: {
  tripId: string; item: PlanItem | null; days: string[]; defaultDay: string; plan: PlanItem[]; onSave: Save; onClose: () => void
}) {
  const toast = useToast(), useCn = useContext(MapCtx).cn
  const [f, setF] = useState(() => ({
    day: item?.day || defaultDay, t: item?.t || '', ts: item?.ts || '', title: item?.title || '', p: item?.p || '',
    pills: (item?.pills || []).join(', '), big: !!item?.big, images: item?.images || [], q: item?.q || bakedQ(item?.links), links: (item?.links || []).filter(l => !mapQuery(l.u) || mapQuery(l.u) !== (item?.q || bakedQ(item?.links))) as Link[],
    blocks: toBlocks(item?.d) as Block[], routes: (item?.r ? (Array.isArray(item.r) ? item.r : [item.r]) : []) as Route[],
  }))
  const up = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const allDays = [...new Set([...days, f.day].filter(Boolean))].sort()
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) { toast('제목을 넣어주세요'); return }
    const order = item && item.day === f.day ? item.order : nextOrder(plan.filter(x => x.day === f.day))
    const data = compact({ day: f.day, t: f.t.trim(), ts: f.ts.trim(), p: f.p.trim(), title: f.title.trim(),
      pills: f.pills.split(',').map(s => s.trim()).filter(Boolean), big: f.big, images: f.images, q: f.q.trim(), links: cleanLinks(f.links),
      d: fromBlocks(f.blocks), r: cleanRoutes(f.routes), order, from: item?.from })
    onSave([{ op: 'set', col: 'plan', id: item?.id || newId(), data }], item ? '수정했어요' : '추가했어요')
  }
  return <Sheet title={item ? '일정 수정' : '일정 추가'} onClose={onClose} footer={<Footer isNew={!item} onDelete={() => onSave([{ op: 'delete', col: 'plan', id: item!.id }], '삭제했어요')} />}>
    <form id="ed-form" className="ed" onSubmit={submit} autoComplete="off">
      <Field label="날짜">
        <Chips options={allDays} value={f.day} onChange={v => v && up({ day: v })} labels={Object.fromEntries(allDays.map(d => [d, `${md(d)} ${weekday(d)}`]))} />
        <input type="date" className={f.day ? '' : 'nodate'} value={f.day} onChange={e => e.target.value && up({ day: e.target.value })} />
      </Field>
      <div className="row2">
        <Field label="시간"><Text value={f.t} onChange={v => up({ t: v })} placeholder="10:30 / 점심 / 밤" /></Field>
        <Field label="보조 시간"><Text value={f.ts} onChange={v => up({ ts: v })} placeholder="~11:50" /></Field>
      </div>
      <Field label={<>제목 {req}</>}><Text value={f.title} onChange={v => up({ title: v })} placeholder="예: 해리포터 카페" autoFocus={!item} /></Field>
      <Field label="장소"><Text value={f.p} onChange={v => up({ p: v })} placeholder="예: 아카사카" /></Field>
      <Field label="지도 검색어" hint="현지어로 넣으면 정확해요. 지도 버튼과 하루 동선에 써요"><Text value={f.q} onChange={v => up({ q: v })} placeholder={useCn ? '예: 故宫博物院' : '예: 東京スカイツリー'} /></Field>
      <Field label="태그 (쉼표로 구분)"><Text value={f.pills} onChange={v => up({ pills: v })} placeholder="예: 예약 완료, 필수" /></Field>
      <Toggle label="강조 (큰 카드)" value={f.big} onChange={v => up({ big: v })} />
      <Field label="사진 (최대 3장)"><ImagesEditor tripId={tripId} value={f.images} onChange={v => up({ images: v })} max={3} /></Field>
      <Field label="링크 버튼"><LinksEditor value={f.links} onChange={v => up({ links: v })} /></Field>
      <Field label="자세히 내용 (펼쳐서 보는 부분)"><BlocksEditor value={f.blocks} onChange={v => up({ blocks: v })} /></Field>
      <Field label="이동 경로 (길찾기 버튼이 붙어요)"><RoutesEditor value={f.routes} onChange={v => up({ routes: v })} /></Field>
    </form>
  </Sheet>
}

/* ---------- 지역 탭 편집 (맛집·갈 곳 공용) ---------- */
export function AreasEditor({ col, areas, food, places, onSave, onClose }: { col: 'food' | 'places'; areas: string[]; food: Food[]; places: Place[]; onSave: (ops: Op[], renamed: Record<string, string>) => void; onClose: () => void }) {
  const toast = useToast()
  const [rows, setRows] = useState(() => areas.map(a => ({ key: a, from: a, name: a })))
  const [add, setAdd] = useState('')
  const isFood = col === 'food'
  const items = isFood ? food.map(f => ({ id: f.id, a: f.a || '기타', g: '' })) : places.map(p => ({ id: p.id, a: p.area || '기타', g: p.g || '' }))
  const inArea = (a: string) => items.filter(x => x.a === a)
  const push = () => { const name = add.trim(); if (!name) return rows; const next = [...rows, { key: newId(), from: '', name }]; setRows(next); setAdd(''); return next }
  function submit(e: React.FormEvent) {
    e.preventDefault()
    const all = push().map(r => ({ ...r, name: r.name.trim() }))   // 입력칸에 쓰다 만 지역도 같이 저장
    if (all.some(r => !r.name)) { toast('지역 이름을 넣어주세요'); return }
    if (all.some(r => r.name === '전체')) { toast("'전체'는 지역 이름으로 쓸 수 없어요"); return }
    const changed = all.filter(r => r.from && r.from !== r.name)
    onSave([{ op: 'set', col: 'meta', id: isFood ? 'areas' : 'placeAreas', data: { list: [...new Set(all.map(r => r.name))] } },
      ...changed.flatMap(r => inArea(r.from).map(x => ({ op: 'update' as const, col, id: x.id, data: isFood ? { a: r.name } : x.g === r.from ? { area: r.name, g: r.name } : { area: r.name } })))], Object.fromEntries(changed.map(r => [r.from, r.name])))
  }
  return <Sheet title={isFood ? '맛집 지역' : '갈 곳 지역'} onClose={onClose} footer={<div className="actions"><button type="submit" form="ed-form" className="btn primary grow">저장</button></div>}>
    <form id="ed-form" className="ed" onSubmit={submit} autoComplete="off">
      <div className="rows">
        {rows.map((r, i) => { const n = r.from ? inArea(r.from).length : 0; return <div key={r.key} className="area-row">
          <input type="text" aria-label="지역 이름" maxLength={20} value={r.name} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
          {n ? <span className="hint">{n}곳</span> : <button type="button" className="x" aria-label={`${r.name} 지역 삭제`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>}
        </div> })}
        <div className="area-row"><input type="text" aria-label="새 지역" placeholder="새 지역 (예: 신주쿠)" maxLength={20} value={add} onChange={e => setAdd(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) push() } }} />
          <button type="button" className="btn sm" onClick={push}>추가</button></div>
      </div>
      <p className="hint">이름을 바꾸면 그 지역 {isFood ? '맛집' : '장소'}도 모두 따라가요. 다른 지역과 같은 이름으로 바꾸면 하나로 합쳐져요. {isFood ? '맛집이' : '장소가'} 있는 지역은 지울 수 없어요.</p>
    </form>
  </Sheet>
}

/* ---------- 맛집 ---------- */
export function FoodEditor({ item, areas, food, defaultArea, onSave, onClose, lib, draft }: { lib?: LibEdit; draft?: Partial<Food>   // draft = 새로 쓸 때 미리 채울 내용
  item: Food | null; areas: string[]; food: Food[]; defaultArea: string; onSave: Save; onClose: () => void
}) {
  const toast = useToast()
  const init: Partial<Food> | null | undefined = item || draft
  const [f, setF] = useState(() => ({
    n: init?.n || '', a: init?.a || defaultArea, t: init?.t || '', k: init?.k || '', pr: init?.pr || '', h: init?.h || '', closed: init?.closed || '',
    s: init?.s ? String(init.s) : '', note: init?.note || '', tag: init?.tag || '', q: init?.q || '', addr: init?.addr || '', reg: !init?.nolib, city: init?.city || lib?.city || '',
    links: (init?.links?.length ? init.links : init?.link ? [{ l: '링크', u: init.link }] : []) as Link[],
  }))
  const up = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!f.n.trim()) { toast('가게 이름을 넣어주세요'); return }
    if (lib?.mine && !f.city.trim()) { toast('도시를 정해 주세요'); return }
    const data = compact({ n: f.n.trim(), a: f.a.trim() || '기타', t: f.t, k: f.k.trim(), pr: f.pr.trim(), h: f.h.trim(), closed: f.closed.trim(),
      s: f.s ? +f.s : undefined, note: f.note.trim(), tag: f.tag.trim(), q: f.q.trim(), addr: f.addr.trim(), links: cleanLinks(f.links), order: item ? item.order : nextOrder(food), nolib: !f.reg,
      city: lib?.mine ? f.city.trim() : item?.city, asOf: item && [item.h, item.closed, item.pr].map(x => x || '').join() === [f.h, f.closed, f.pr].map(x => x.trim()).join() ? item.asOf : undefined })   // 가격·영업시간을 고치면 '언제 정보' 표시는 뗌
    onSave([{ op: 'set', col: 'food', id: item?.id || newId(), data }], item ? '수정했어요' : '추가했어요')
  }
  return <Sheet title={item ? '맛집 수정' : '맛집 추가'} onClose={onClose} footer={<Footer isNew={!item} onDelete={lib && !lib.mine ? undefined : () => onSave([{ op: 'delete', col: 'food', id: item!.id }], '삭제했어요')} />}>
    <form id="ed-form" className="ed" onSubmit={submit} autoComplete="off">
      {lib?.hint && <p className="hint lib-hint">{lib.hint}</p>}
      <Field label={<>가게 이름 {req}</>}><Text value={f.n} onChange={v => up({ n: v })} placeholder="예: 규카츠 이로하" autoFocus={!item} /></Field>
      {lib?.mine && <Field label={<>도시 {req}</>}><Chips options={lib.cities} value={f.city} onChange={v => up({ city: v })} free="직접 입력 (예: 오사카)" /></Field>}
      <Field label="지역"><Chips options={lib ? lib.areas(f.city) : areas} value={f.a} onChange={v => up({ a: v })} free="직접 입력 (예: 신주쿠)" /></Field>
      <Field label="분류"><Chips options={['음식', '카페']} labels={{ 카페: '카페 · 간식' }} value={f.t} onChange={v => up({ t: v })} /></Field>
      <div className="row2">
        <Field label="종류"><Text value={f.k} onChange={v => up({ k: v })} placeholder="라멘, 타르트" /></Field>
        <Field label="가격대"><Text value={f.pr} onChange={v => up({ pr: v })} placeholder="1,000~2,000엔" /></Field>
      </div>
      <div className="row2">
        <Field label="영업시간"><Text value={f.h} onChange={v => up({ h: v })} placeholder="11:00~22:00" /></Field>
        <Field label="휴무일"><Text value={f.closed} onChange={v => up({ closed: v })} placeholder="수 휴무 / 무휴" /></Field>
      </div>
      <Field label="추천 (다녀온 별점은 카드의 [다녀왔어요]에서)"><Chips options={['1', '2', '3', '4', '5']} labels={{ 1: '★', 2: '★★', 3: '★★★', 4: '★★★★', 5: '★★★★★' }} value={f.s} onChange={v => up({ s: v })} /></Field>
      <Field label="메모 (위치·팁)"><Area value={f.note} onChange={v => up({ note: v })} placeholder="예: 東口 도보 3분. 현금만" /></Field>
      <Field label="라벨 (이름 옆 작은 표시)"><Text value={f.tag} onChange={v => up({ tag: v })} placeholder="예: 트위터 추천" /></Field>
      <MapFields f={f} up={up} ex="牛かつ いろは 池袋" cnEx="海底捞 王府井" />
      <Field label="링크 버튼"><LinksEditor value={f.links} onChange={v => up({ links: v })} /></Field>
      {!lib?.mine && <><Toggle label="모아보기에 등록" value={f.reg} onChange={v => up({ reg: v })} /><p className="hint">{LIB_HINT}</p></>}
    </form>
  </Sheet>
}

/* ---------- 갈 곳 ---------- */
export function PlaceEditor({ item, groups, areas, places, defaultArea, onSave, onClose, lib, draft }: { lib?: LibEdit; draft?: Partial<Place>   // draft = 새로 쓸 때 미리 채울 내용
  item: Place | null; groups: string[]; areas: string[]; places: Place[]; defaultArea: string; onSave: Save; onClose: () => void
}) {
  const toast = useToast()
  const init: Partial<Place> | null | undefined = item || draft
  const [f, setF] = useState(() => ({
    n: init?.n || '', g: init?.g || '그 외', area: init?.area || defaultArea, th: themesOf(init || {}), thNew: '', k: init?.k || '', h: init?.h || '', res: init?.res || '',
    loc: init?.loc || '', tag: init?.tag || '', q: init?.q || '', addr: init?.addr || '', u: !!init?.u, reg: !init?.nolib, city: init?.city || lib?.city || '',
    links: (init?.links?.length ? init.links : init?.link ? [{ l: '링크', u: init.link }] : []) as Link[],
  }))
  const up = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!f.n.trim()) { toast('이름을 넣어주세요'); return }
    if (lib?.mine && !f.city.trim()) { toast('도시를 정해 주세요'); return }
    const data = compact({ n: f.n.trim(), g: f.g.trim() || '그 외', area: f.area.trim() || '기타', th: withNew(), k: f.k.trim(), h: f.h.trim(), res: f.res.trim(),
      loc: f.loc.trim(), tag: f.tag.trim(), q: f.q.trim(), addr: f.addr.trim(), u: f.u, links: cleanLinks(f.links), order: item ? item.order : nextOrder(places), nolib: !f.reg,
      city: lib?.mine ? f.city.trim() : item?.city, asOf: item && (item.h || '') === f.h.trim() ? item.asOf : undefined })
    onSave([{ op: 'set', col: 'places', id: item?.id || newId(), data }], item ? '수정했어요' : '추가했어요')
  }
  const withNew = () => [...new Set([...f.th, ...f.thNew.split(',').map(s => s.trim()).filter(Boolean)])]   // [추가]를 안 누르고 저장해도 들어가게
  const themes = [...new Set([...places.flatMap(themesOf), ...f.th])]
  return <Sheet title={item ? '장소 수정' : '장소 추가'} onClose={onClose} footer={<Footer isNew={!item} onDelete={lib && !lib.mine ? undefined : () => onSave([{ op: 'delete', col: 'places', id: item!.id }], '삭제했어요')} />}>
    <form id="ed-form" className="ed" onSubmit={submit} autoComplete="off">
      {lib?.hint && <p className="hint lib-hint">{lib.hint}</p>}
      <Field label={<>이름 {req}</>}><Text value={f.n} onChange={v => up({ n: v })} placeholder="예: 치이카와 파크" autoFocus={!item} /></Field>
      {lib?.mine && <Field label={<>도시 {req}</>}><Chips options={lib.cities} value={f.city} onChange={v => up({ city: v })} free="직접 입력 (예: 오사카)" /></Field>}
      <Field label="지역"><Chips options={lib ? lib.areas(f.city) : areas} value={f.area} onChange={v => up({ area: v })} free="직접 입력 (예: 신주쿠)" /></Field>
      <Field label="테마 (여러 개 가능)" hint="지역과 겹쳐서 골라 볼 수 있어요">
        {themes.length > 0 && <div className="chips wrap tight">{themes.map(t => <button type="button" key={t} className="chip sm" aria-pressed={f.th.includes(t)} onClick={() => up({ th: f.th.includes(t) ? f.th.filter(x => x !== t) : [...f.th, t] })}>{t}</button>)}</div>}
        <div className="area-row"><input type="text" aria-label="새 테마" placeholder="새 테마 (예: 오타쿠)" maxLength={20} value={f.thNew} onChange={e => up({ thNew: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) up({ th: withNew(), thNew: '' }) } }} />
          <button type="button" className="btn sm" onClick={() => up({ th: withNew(), thNew: '' })}>추가</button></div>
      </Field>
      <Field label="묶음 (목록의 작은 제목)"><Chips options={groups} value={f.g} onChange={v => up({ g: v })} free="직접 입력 (예: 해리포터)" /></Field>
      <Field label="종류·한 줄 설명"><Text value={f.k} onChange={v => up({ k: v })} placeholder="예: 전시 + 쇼핑" /></Field>
      <Field label="영업시간"><Text value={f.h} onChange={v => up({ h: v })} placeholder="예: 10:00~19:00 · 무휴" /></Field>
      <Field label="예약"><Text value={f.res} onChange={v => up({ res: v })} placeholder="예: 예약 완료 / 선착 예매 필수" /></Field>
      <Field label="설명 (위치·팁)"><Area value={f.loc} onChange={v => up({ loc: v })} min={88} /></Field>
      <Field label="라벨 (이름 옆 작은 표시)"><Text value={f.tag} onChange={v => up({ tag: v })} placeholder="예: 트위터 추천" /></Field>
      <MapFields f={f} up={up} ex="ちいかわパーク サンシャインシティ" cnEx="故宫博物院" />
      <Field label="링크 버튼"><LinksEditor value={f.links} onChange={v => up({ links: v })} /></Field>
      <Toggle label="영업 확인 필요 표시" value={f.u} onChange={v => up({ u: v })} />
      {!lib?.mine && <><Toggle label="모아보기에 등록" value={f.reg} onChange={v => up({ reg: v })} /><p className="hint">{LIB_HINT}</p></>}
    </form>
  </Sheet>
}

export type EditTarget = { col: ColName; id: string | null } | null
