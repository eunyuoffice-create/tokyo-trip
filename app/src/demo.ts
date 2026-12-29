// 예시 여행(/t/example): 처음 온 사람이 화면을 구경하는 용도. 서버와 저장소를 전혀 안 쓰고, 고쳐도 화면에서만 바뀌었다가 나가면 처음으로 돌아감.
// 가게·예약 번호 등은 지어낸 것. 날짜는 늘 오늘 시작이라 '여행 중' 화면으로 보임.
import type { Content, Food, Member, Place, PlanItem, Trip } from './api'
import type { Drop, Expense, ListData, Memo, Transfer } from './useList'

export const DEMO = 'example'
export const isDemo = (tripId: unknown) => tripId === DEMO
const pad = (n: number) => String(n).padStart(2, '0')
const dayAt = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export const DEMO_TIPS: Record<string, string> = {
  '': '날짜를 눌러 하루 일정을 봐요. [하루 동선 보기]는 그날 갈 곳을 지도에서 이어 줘요. 연필로 고치고, 길게 눌러 끌면 순서가 바뀌어요. 오른쪽 아래 말풍선에는 링크·후보를 잠깐 던져 둬요.',
  food: '가고 싶은 식당을 지역별로 모아 둬요. [지도]를 누르면 구글맵이 열리고, [+ 일정]을 누르면 고른 날 일정에 들어가요. 다녀온 뒤에는 [다녀왔어요]로 별점과 후기를 남겨요.',
  places: '가고 싶은 곳을 지역별로 모아 둬요. [+ 일정]을 누르면 고른 날 일정에 들어가고, 다녀온 뒤에는 [다녀왔어요]로 후기를 남겨요.',
  memo: '내 메모는 나만, 공용 메모는 같이 보고 체크해요. 아래 [여행 정보]에서 디저트 체크리스트를 눌러 보세요.',
  ledger: '공용 지출을 넣으면 누가 얼마를 줘야 하는지 계산돼요. 개인 지출은 나만 보여요. 사진이 붙은 지출을 누르면 영수증을 볼 수 있어요.',
}

const order = <T extends object>(xs: T[]) => xs.map((x, i) => ({ ...x, order: (i + 1) * 1000 }))
const trip = (me: Member): Trip => ({ id: DEMO, title: '오사카 여행 (예시)', city: '오사카', country: '일본', start: dayAt(0), end: dayAt(2), currency: 'JPY', rate: 9.5, cover: '', members: [me, { id: 'demo-friend', name: '친구' }] })

export function demoContent(me: Member): Content {
  const [d1, d2, d3] = [dayAt(0), dayAt(1), dayAt(2)]
  const plan: PlanItem[] = order([
    { id: 'p1', day: d1, t: '11:00', p: '간사이공항', title: '공항 도착', r: { f: '간사이공항', t: '난바역', how: '공항 급행 한 번에', fq: '関西空港駅', tq: '難波駅' } },
    { id: 'p2', day: d1, t: '15:00', p: '난바', title: '숙소 체크인', q: '難波駅', d: ['짐만 먼저 맡겨도 돼요.', '예약 이름은 여권 영문 이름으로 말하기.'] },
    { id: 'p3', day: d1, t: '18:00', p: '도톤보리', title: '도톤보리 구경하고 저녁', q: '道頓堀', pills: ['저녁', '야경'], big: true },
    { id: 'p4', day: d2, t: '09:00', p: '유니버설시티', title: '유니버설 스튜디오', q: 'ユニバーサル・スタジオ・ジャパン', pills: ['예약 완료'], big: true, d: ['입장권 QR을 미리 캡처해 두기.'] },
    { id: 'p5', day: d3, t: '10:00', p: '오사카성', title: '오사카성 산책', q: '大阪城' },
    { id: 'p6', day: d3, t: '15:00', p: '간사이공항', title: '집으로 출발', q: '関西空港駅' },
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
  return { v: '', me: 0, trip: trip(me), plan, food, places, areas: [], placeAreas: [],
    reviews: [{ id: 'food:f1:1', s: 5, text: '줄은 길지만 또 가고 싶음!' }, { id: 'food:f2:0', s: 4, text: '국물이 진해요' }, { id: 'food:f2:1', s: 3 }, { id: 'places:g1:1', s: 5, text: '밤에 가야 예뻐요' }], at: Date.now() }
}

export function demoList(): ListData {
  const now = Date.now(), [d1, d2, d3] = [dayAt(0), dayAt(1), dayAt(2)]
  const memos: Memo[] = [
    { id: 'm1', type: 'list', owner: 0, title: '내 준비물', order: 2, items: [{ id: 'a', text: '여권', done: true, doneBy: 0 }, { id: 'b', text: '충전기' }, { id: 'c', text: '상비약' }] },
    { id: 'm2', type: 'list', owner: null, title: '같이 살 선물', order: 2, items: [{ id: 'a', text: '과자 세트', who: 0 }, { id: 'b', text: '동전 파스', who: 1, done: true, doneBy: 1 }] },
    { id: 'm3', type: 'doc', cat: 'info', owner: null, title: '알아 두면 좋은 것', order: 2, blocks: [{ k: 'sec', id: 'a', title: '교통카드', body: '공항역에서 사고 편의점에서 충전해요.' }] },
    // 체크리스트 사진은 도쿄 쇼핑 메모(notes-v2.js)에서 쓰던 것. 가격은 그때 적어 둔 값
    { id: 'm7', type: 'doc', cat: 'info', owner: null, title: '일본 편의점 디저트 도장 깨기', tag: '디저트', order: 9, blocks: [
      { k: 'sec', id: 's1', title: '세븐일레븐', body: '가격은 대략이에요. 먹은 건 체크!' },
      { k: 'item', id: 'i2', img: 'img/hot/7-1.jpg', title: '오하요 크림브륄레', desc: '375엔 · 윗면이 바삭한 아이스크림', done: true },
      { k: 'item', id: 'i3', img: 'img/hot/7-2.jpg', title: '고구마 모찌볼', desc: '390엔' },
      { k: 'item', id: 'i4', img: 'img/hot/7-7.jpg', title: '타마고산도', desc: '259엔 · 디저트는 아니지만 필수', done: true },
      { k: 'item', id: 'i5', img: 'img/hot/7-8.jpg', title: '초코바나나 크레이프', desc: '270엔' },
      { k: 'sec', id: 's6', title: '패밀리마트', body: '' },
      { k: 'item', id: 'i7', img: 'img/hot/fm-2.jpg', title: '수플레 푸딩', desc: '338엔' },
      { k: 'item', id: 'i8', img: 'img/hot/fm-3.jpg', title: '더블 슈크림', desc: '192엔', done: true },
      { k: 'item', id: 'i9', img: 'img/hot/fm-6.jpg', title: '홋카이도 멜론빵', desc: '135엔' },
      { k: 'item', id: 'i10', img: 'img/hot/fm-1.jpg', title: '크림 커피 젤리', desc: '145엔' },
      { k: 'sec', id: 's11', title: '미니스톱', body: '' },
      { k: 'item', id: 'i12', img: 'img/hot/ms-1.jpg', title: '홋카이도 밀크 소프트', desc: '313엔' },
      { k: 'item', id: 'i13', img: 'img/hot/ms-3.jpg', title: '푸딩 롤케이크', desc: '246엔' },
      { k: 'item', id: 'i14', img: 'img/hot/ms-7.jpg', title: '말차 버터 도라야키', desc: '268엔' },
    ] },
    { id: 'm8', type: 'doc', cat: 'info', owner: null, title: '선물용 과자', tag: '선물', order: 8, blocks: [
      { k: 'sec', id: 's1', title: '회사·가족 선물', body: '하나씩 포장된 게 나눠 주기 편해요.\n- !!생초콜릿은 냉장이라 마지막 날에 사기!!' },
      { k: 'item', id: 'i2', img: 'img/gift/shiroikoibito.jpg', title: '시로이코이비토', desc: '12매 1,144엔' },
      { k: 'item', id: 'i3', img: 'img/donki/royce.jpg', title: '로이스 생초콜릿', desc: '20개입 약 1,215엔' },
      { k: 'item', id: 'i4', img: 'img/gift/yokumoku.jpg', title: '요쿠모쿠 시가르', desc: '20개입 1,998엔', done: true },
      { k: 'item', id: 'i5', img: 'img/gift/jagapokkuru.jpg', title: '자가포쿠루', desc: '10봉 · 홋카이도 감자 스틱' },
      { k: 'item', id: 'i6', img: 'img/donki/kitkat.jpg', title: '킷캣 진한 말차', desc: '10개입 · 부담 없는 선물', done: true },
    ] },
    { id: 'm9', type: 'doc', cat: 'info', owner: null, title: '드럭스토어 쇼핑', tag: '쇼핑', order: 7, blocks: [
      { k: 'sec', id: 's1', title: '많이 걷는 날용', body: '' },
      { k: 'item', id: 'i2', img: 'img/drug/kyusoku.jpg', title: '휴족시간', desc: '18매 약 968엔 · 자기 전에 종아리에', done: true },
      { k: 'item', id: 'i3', img: 'img/drug/roihi.jpg', title: '동전 파스', desc: '156매 약 1,042엔' },
      { k: 'item', id: 'i4', img: 'img/donki/megrhythm.jpg', title: '메구리즘 아이마스크', desc: '12매 약 1,408엔' },
      { k: 'sec', id: 's5', title: '화장품', body: '' },
      { k: 'item', id: 'i6', img: 'img/donki/biore-uv.jpg', title: '비오레 UV 아쿠아리치', desc: '70g 약 1,078엔' },
      { k: 'item', id: 'i7', img: 'img/donki/senka.jpg', title: '센카 퍼펙트 휩', desc: '120g 약 547엔' },
      { k: 'item', id: 'i8', img: 'img/donki/fino.jpg', title: '피노 헤어마스크', desc: '230g 약 767엔' },
    ] },
    { id: 'm10', type: 'doc', cat: 'info', owner: null, title: '집에 가져올 소스', tag: '쇼핑', order: 6, blocks: [
      { k: 'sec', id: 's1', title: '마트·돈키호테', body: '- !!액체류는 꼭 부치는 짐에 넣기!!' },
      { k: 'item', id: 'i2', img: 'img/hot/s-mentai.jpg', title: '명란 마요네즈', desc: '명란 좋아하면 일단 담기' },
      { k: 'item', id: 'i3', img: 'img/hot/s-rayu.jpg', title: '먹는 라유', desc: '밥에도 면에도 잘 어울림', done: true },
      { k: 'item', id: 'i4', img: 'img/hot/s-tamagoshoyu.jpg', title: '타마고 간장', desc: '날달걀 밥용 · 많이 짜지 않음' },
      { k: 'item', id: 'i5', img: 'img/hot/s-goldencurry.jpg', title: '골든커리 매운맛', desc: '고체 카레' },
    ] },
    { id: 'm11', type: 'list', owner: null, title: '오사카에서 꼭 먹기', order: 3, items: [{ id: 'a', text: '타코야키', done: true, doneBy: 1 }, { id: 'b', text: '오코노미야키' }, { id: 'c', text: '쿠시카츠' }, { id: 'd', text: '키츠네 우동', done: true, doneBy: 0 }, { id: 'e', text: '551 호라이 고기만두' }, { id: 'f', text: '치즈 타르트', who: 1 }] },
    { id: 'm12', type: 'list', owner: 0, title: '내 디저트 위시리스트', order: 3, items: [{ id: 'a', text: '푸딩 맛집 한 곳은 가기' }, { id: 'b', text: '말차 파르페' }, { id: 'c', text: '과일 산도', done: true, doneBy: 0 }, { id: 'd', text: '편의점 아이스크림 하루에 하나' }, { id: 'e', text: '컵 모양 뽑기도 해 보기' }] },
    { id: 'm13', type: 'text', owner: 0, title: '까먹지 말 것', order: 1, body: '- 돼지코 챙기기\n- 동전 지갑 따로 들고 다니기\n- 면세는 여권 실물이 있어야 됨' },
    { id: 'm4', type: 'flight', cat: 'info', owner: null, title: '예시 항공', order: 1, legs: [{ d: '가는 편', no: 'EX101', f: 'ICN', ft: '09:00', t: 'KIX', tt: '10:50' }, { d: '오는 편', no: 'EX102', f: 'KIX', ft: '18:00', t: 'ICN', tt: '19:50' }] },
    { id: 'm5', type: 'doc', kind: 'move', cat: 'info', owner: null, title: '공항에서 난바까지', order: 1, blocks: [{ k: 'sec', id: 'a', title: '공항 급행', body: '갈아타지 않고 난바역까지 가요.' }] },
    { id: 'm6', type: 'hotel', cat: 'info', owner: null, title: '예시 호텔 난바', order: 1, hotel: { addr: '오사카 난바역 근처', cin: '15:00', cout: '11:00', q: '難波駅', hv: 2 } },
  ]
  const both = { owner: null, parts: [0, 1], settled: false }, mine = { owner: 0, payer: 0, parts: [0] }
  const expenses: Expense[] = [
    { id: 'e1', ...both, title: '숙소 2박', amount: 180000, cur: 'KRW', day: 'pre', cat: '숙소', payer: 0, settled: true, settledBy: 1, ts: now - 5000 },
    { id: 'e2', ...both, title: '공항 급행 2명', amount: 2000, cur: 'JPY', day: d1, cat: '교통', payer: 1, ts: now - 4000 },
    { id: 'e3', ...both, title: '도톤보리 저녁', amount: 6000, cur: 'JPY', day: d1, cat: '식비', payer: 0, ts: now - 3000 },
    // 영수증 사진: Wikimedia Commons, CC0 (Gyoza no Ohsho Receipt in June 2026 N13P 01). 직원 이름은 가림
    { id: 'e5', ...both, title: '교자노오쇼 점심', memo: '영수증을 찍으면 품목과 합계를 읽어 줘요.', amount: 2033, cur: 'JPY', day: d1, cat: '식비', payer: 0, ts: now - 1000, receipt: 'img/demo/receipt.jpg', rcTotal: 2033, autoSum: true, items: [
      { name: '中華そば', nameKo: '중화소바', qty: 1, price: 748, sel: true }, { name: '特選セットA', nameKo: '특선 세트 A', qty: 1, price: 1120, sel: true }, { name: '特セット餃子+3個', nameKo: '세트 교자 3개 추가', qty: 1, price: 165, sel: true }] },
    { id: 'e6', ...both, title: '편의점 간식', amount: 1240, cur: 'JPY', day: d1, cat: '식비', payer: 1, ts: now - 900, autoSum: true, items: [
      { name: '푸딩', nameKo: '푸딩', qty: 2, price: 500, sel: true, man: true }, { name: '달걀 샌드위치', nameKo: '달걀 샌드위치', qty: 1, price: 320, sel: true, man: true }, { name: '녹차', nameKo: '녹차', qty: 2, price: 420, sel: true, man: true }] },
    { id: 'e7', ...both, title: '유니버설 입장권 2장', amount: 17800, cur: 'JPY', day: d2, cat: '입장', payer: 0, ts: now - 800 },
    { id: 'e8', ...both, title: '유니버설 점심', memo: '친구가 더 비싼 걸 먹어서 직접 나눔', amount: 4200, cur: 'JPY', day: d2, cat: '식비', payer: 1, custom: { 0: 1800, 1: 2400 }, ts: now - 700 },
    { id: 'e9', ...both, title: '숙소까지 택시', amount: 2600, cur: 'JPY', day: d2, cat: '교통', payer: 1, ts: now - 600 },
    { id: 'e10', ...both, title: '오사카성 천수각 입장', amount: 1200, cur: 'JPY', day: d3, cat: '입장', payer: 0, ts: now - 500 },
    // 개인 지출. 영수증 사진 2장: Wikimedia Commons, Public domain (Receipt issued by Osaka Municipal Transportation Bureau / Kintetsu Railway). 카드번호는 가림
    { id: 'e11', ...mine, title: '교통카드 충전 (우메다역)', amount: 1000, cur: 'JPY', day: d1, cat: '교통', ts: now - 1900, receipt: 'img/demo/receipt-umeda.jpg', rcTotal: 1000, autoSum: true, items: [{ name: 'チャージ', nameKo: '충전', qty: 1, price: 1000, sel: true }] },
    { id: 'e4', ...mine, title: '내 기념품', amount: 1500, cur: 'JPY', day: d1, cat: '쇼핑', ts: now - 2000 },
    { id: 'e12', ...mine, title: '캐릭터 머리띠', amount: 2800, cur: 'JPY', day: d2, cat: '덕질', ts: now - 400 },
    { id: 'e13', ...mine, title: '교통카드 또 충전 (긴테쓰)', amount: 1000, cur: 'JPY', day: d2, cat: '교통', ts: now - 300, receipt: 'img/demo/receipt-kintetsu.jpg', rcTotal: 1000, autoSum: true, items: [{ name: 'チャージ', nameKo: '충전', qty: 1, price: 1000, sel: true }] },
    { id: 'e14', ...mine, title: '드럭스토어', amount: 3300, cur: 'JPY', day: d3, cat: '쇼핑', ts: now - 200, autoSum: true, items: [
      { name: '동전 파스', nameKo: '동전 파스', qty: 2, price: 1300, sel: true, man: true }, { name: '안약', nameKo: '안약', qty: 1, price: 800, sel: true, man: true }, { name: '입욕제', nameKo: '입욕제', qty: 3, price: 1200, sel: true, man: true }] },
    { id: 'e15', ...mine, title: '여행자 보험', amount: 12000, cur: 'KRW', day: 'pre', cat: '기타', ts: now - 6000 },
  ]
  const transfers: Transfer[] = []
  const drops: Drop[] = [
    { id: 'd1', by: 1, at: now - 40 * 6e4, text: '난바역 앞 호텔 3박 42만원, 조식 있음\nhttps://example.com/hotel-namba', h0: true, h1: true },
    { id: 'd1c', to: 'd1', by: 0, at: now - 20 * 6e4, text: '조식 있으면 여기가 낫다' },
    { id: 'd2', by: 0, at: now - 5 * 36e5, text: '우메다 쪽은 더 싼데 역에서 10분 걸어야 해\nhttps://example.com/hotel-umeda' },
    { id: 'd3', by: 1, at: now - 26 * 36e5, text: '여기 타코야키 줄 길대. 가 볼까?', h0: true, kept: '맛집' },
  ]
  return { v: '', me: 0, memos, expenses, transfers, drops, rate: { value: 9.5, manual: true, date: '' }, meta: {}, at: now }
}
