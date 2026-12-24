// 예시 여행(/t/example): 처음 온 사람이 화면을 구경하는 용도. 서버와 저장소를 전혀 안 쓰고, 고쳐도 화면에서만 바뀌었다가 나가면 처음으로 돌아감.
// 가게·예약 번호 등은 지어낸 것. 날짜는 늘 오늘 시작이라 '여행 중' 화면으로 보임.
import type { Content, Food, Member, Place, PlanItem, Trip } from './api'
import type { Expense, ListData, Memo, Transfer } from './useList'

export const DEMO = 'example'
export const isDemo = (tripId: unknown) => tripId === DEMO
const pad = (n: number) => String(n).padStart(2, '0')
const dayAt = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export const DEMO_TIPS: Record<string, string> = {
  '': '날짜를 눌러 하루 일정을 봐요. 연필로 고치고, 길게 눌러 끌면 순서가 바뀌어요.',
  food: '가고 싶은 식당을 지역별로 모아 둬요. [지도]를 누르면 구글맵이 열려요.',
  places: '가고 싶은 곳을 지역별로 모아 둬요.',
  memo: '내 메모는 나만, 공용 메모는 같이 보고 체크해요.',
  ledger: '공용 지출을 넣으면 누가 얼마를 줘야 하는지 계산돼요. 개인 지출은 나만 보여요.',
}

const order = <T extends object>(xs: T[]) => xs.map((x, i) => ({ ...x, order: (i + 1) * 1000 }))
const trip = (me: Member): Trip => ({ id: DEMO, title: '오사카 여행 (예시)', city: '오사카', country: '일본', start: dayAt(0), end: dayAt(2), currency: 'JPY', rate: 9.5, cover: '', members: [me, { id: 'demo-friend', name: '친구' }] })

export function demoContent(me: Member): Content {
  const [d1, d2, d3] = [dayAt(0), dayAt(1), dayAt(2)]
  const plan: PlanItem[] = order([
    { id: 'p1', day: d1, t: '11:00', p: '간사이공항', title: '공항 도착', r: { f: '간사이공항', t: '난바역', how: '공항 급행 한 번에', fq: '関西空港駅', tq: '難波駅' } },
    { id: 'p2', day: d1, t: '15:00', p: '난바', title: '숙소 체크인', d: ['짐만 먼저 맡겨도 돼요.', '예약 이름은 여권 영문 이름으로 말하기.'] },
    { id: 'p3', day: d1, t: '18:00', p: '도톤보리', title: '도톤보리 구경하고 저녁', pills: ['저녁', '야경'], big: true },
    { id: 'p4', day: d2, t: '09:00', p: '유니버설시티', title: '유니버설 스튜디오', pills: ['예약 완료'], big: true, d: ['입장권 QR을 미리 캡처해 두기.'] },
    { id: 'p5', day: d3, t: '10:00', p: '오사카성', title: '오사카성 산책' },
    { id: 'p6', day: d3, t: '15:00', p: '간사이공항', title: '집으로 출발' },
  ])
  const food: Food[] = order([
    { id: 'f1', a: '도톤보리', n: '예시 타코야키', t: '음식', k: '타코야키', pr: '1,000엔 이하', s: 3, note: '줄이 길면 옆 골목 가게로.', q: '道頓堀 たこ焼き' },
    { id: 'f2', a: '난바', n: '예시 라멘집', t: '음식', k: '라멘', pr: '1,000~2,000엔', h: '11:00~22:00', closed: '수 휴무', q: '難波 ラーメン' },
    { id: 'f3', a: '난바', n: '예시 커피', t: '카페', k: '커피 · 푸딩', q: '難波 カフェ' },
  ])
  const places: Place[] = order([
    { id: 'g1', g: '관광', area: '도톤보리', n: '도톤보리', k: '야경 · 간판 사진', loc: '해 진 뒤에 가면 간판이 다 켜져 있어요.', q: '道頓堀' },
    { id: 'g2', g: '관광', area: '오사카성', n: '오사카성', k: '공원 산책', q: '大阪城' },
    { id: 'g3', g: '쇼핑', area: '난바', n: '신사이바시 상점가', k: '선물 · 드럭스토어', q: '心斎橋筋商店街' },
  ])
  return { v: '', me: 0, trip: trip(me), plan, food, places, areas: [], placeAreas: [], at: Date.now() }
}

export function demoList(): ListData {
  const now = Date.now(), d1 = dayAt(0)
  const memos: Memo[] = [
    { id: 'm1', type: 'list', owner: 0, title: '내 준비물', order: 2, items: [{ id: 'a', text: '여권', done: true, doneBy: 0 }, { id: 'b', text: '충전기' }, { id: 'c', text: '상비약' }] },
    { id: 'm2', type: 'list', owner: null, title: '같이 살 선물', order: 2, items: [{ id: 'a', text: '과자 세트', who: 0 }, { id: 'b', text: '동전 파스', who: 1, done: true, doneBy: 1 }] },
    { id: 'm3', type: 'doc', cat: 'info', owner: null, title: '알아 두면 좋은 것', order: 2, blocks: [{ k: 'sec', id: 'a', title: '교통카드', body: '공항역에서 사고 편의점에서 충전해요.' }] },
    { id: 'm4', type: 'flight', cat: 'info', owner: null, title: '예시 항공', order: 1, legs: [{ d: '가는 편', no: 'EX101', f: 'ICN', ft: '09:00', t: 'KIX', tt: '10:50' }, { d: '오는 편', no: 'EX102', f: 'KIX', ft: '18:00', t: 'ICN', tt: '19:50' }] },
    { id: 'm5', type: 'doc', kind: 'move', cat: 'info', owner: null, title: '공항에서 난바까지', order: 1, blocks: [{ k: 'sec', id: 'a', title: '공항 급행', body: '갈아타지 않고 난바역까지 가요.' }] },
    { id: 'm6', type: 'hotel', cat: 'info', owner: null, title: '예시 호텔 난바', order: 1, hotel: { addr: '오사카 난바역 근처', cin: '15:00', cout: '11:00', q: '難波駅', hv: 2 } },
  ]
  const both = { owner: null, parts: [0, 1], settled: false }
  const expenses: Expense[] = [
    { id: 'e1', ...both, title: '숙소 2박', amount: 180000, cur: 'KRW', day: 'pre', cat: '숙소', payer: 0, settled: true, settledBy: 1, ts: now - 5000 },
    { id: 'e2', ...both, title: '공항 급행 2명', amount: 2000, cur: 'JPY', day: d1, cat: '교통', payer: 1, ts: now - 4000 },
    { id: 'e3', ...both, title: '도톤보리 저녁', amount: 6000, cur: 'JPY', day: d1, cat: '식비', payer: 0, ts: now - 3000 },
    { id: 'e4', owner: 0, title: '내 기념품', amount: 1500, cur: 'JPY', day: d1, cat: '쇼핑', payer: 0, parts: [0], ts: now - 2000 },
  ]
  const transfers: Transfer[] = []
  return { v: '', me: 0, memos, expenses, transfers, rate: { value: 9.5, manual: true, date: '' }, meta: {}, at: now }
}
