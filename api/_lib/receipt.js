// 영수증 읽기 (Gemini) + 하루 사용량. api/ledger.js(옛 사이트)와 api/v2.js 가 같이 씀
/* 영수증 사진 → 구조화 JSON. Google Gemini (무료 등급). 모델은 GEMINI_MODEL 로 바꿀 수 있고, 없으면 순서대로 시도 */
const CATS = ['식비', '교통', '덕질', '쇼핑', '입장', '숙소', '기타'];
const receiptSchema = curs => ({ type: 'OBJECT', properties: {
  store: { type: 'STRING', description: '가게 이름 원문' }, storeKo: { type: 'STRING', description: '가게 이름 한국어 (브랜드는 통용 표기)' },
  date: { type: 'STRING', description: 'YYYY-MM-DD, 모르면 빈 문자열' }, time: { type: 'STRING', description: 'HH:MM, 모르면 빈 문자열' },
  currency: { type: 'STRING', enum: [...curs, 'OTHER'] },
  items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, nameKo: { type: 'STRING' }, qty: { type: 'NUMBER' }, price: { type: 'NUMBER', description: '그 줄 금액(수량 포함, 세금 포함가 있으면 그것)' } }, required: ['name', 'price'] } },
  subtotal: { type: 'NUMBER' }, tax: { type: 'NUMBER' }, total: { type: 'NUMBER', description: '최종 지불 합계. 합計/お買上/総額/TOTAL' },
  cat: { type: 'STRING', enum: ['식비', '교통', '덕질', '쇼핑', '입장', '숙소', '기타'] },
  isReceipt: { type: 'BOOLEAN', description: '영수증·계산서 사진이면 true' }, note: { type: 'STRING', description: '읽기 애매한 부분 한 줄, 없으면 빈 문자열' } },
  required: ['store', 'storeKo', 'date', 'currency', 'items', 'total', 'cat', 'isReceipt'] });
const receiptPrompt = curs => `이 사진은 여행 중 받은 영수증(주로 일본, 가끔 한국)입니다. 내용을 읽어 JSON으로 정리하세요.
- store: 영수증 맨 위 가게·브랜드 이름 원문. storeKo: 한국어 표기 (예: ドン・キホーテ→돈키호테, ファミリーマート→패밀리마트, 読めなければ 원문 그대로).
- items: 품목 줄마다 name(원문), nameKo(짧은 한국어 번역), qty(수량, 없으면 1), price(그 줄의 금액). 할인·포인트 줄은 price를 음수로. 소계·세금·합계·거스름돈 줄은 items에 넣지 않습니다.
- total: 실제 지불한 최종 합계 (合計, お買上げ合計, 総額, TOTAL). 세금 포함가. 預り金/お釣り(받은 돈·거스름돈)와 혼동하지 마세요.
- currency: 円·¥·JPY면 JPY, 원·₩면 KRW. 이 여행의 현지 통화는 ${curs[0]}이니 ¥처럼 헷갈리는 기호면 ${curs[0]}. 고를 수 있는 값: ${curs.join(', ')}, 그 외는 OTHER.
- date: 영수증의 날짜를 YYYY-MM-DD로. 일본식 2026年10月25日, 26/10/25, R8.10.25(레이와 8년=2026) 모두 처리. 없으면 "".
- cat: 음식점·편의점·카페·슈퍼 음식 → 식비, 전철·버스·택시·IC카드 충전 → 교통, 캐릭터 굿즈·애니·아이돌 샵 → 덕질, 드럭스토어·옷·잡화·돈키호테 → 쇼핑, 입장권·티켓 → 입장, 호텔 → 숙소, 그 외 → 기타.
- 영수증이 아니면 isReceipt=false.`;
/* Gemini 무료 등급 하루 한도는 태평양 시간 자정에 초기화 (한국·일본 시간 오후 4시, 11월 서머타임 끝나면 오후 5시) */
function ptDayAndReset(now = Date.now()) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(now)).map(x => [x.type, x.value]));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  const offset = wall - Math.floor(now / 1000) * 1000;
  return { day: `${p.year}-${p.month}-${p.day}`, resetAt: Date.UTC(+p.year, +p.month - 1, +p.day + 1) - offset };
}
export async function usageOf(db) { const { day, resetAt } = ptDayAndReset(); let d = null; try { d = await db.get('usage', 'receipt-' + day); } catch (_) {} return { day, n: (d && +d.n) || 0, quotaHit: !!(d && d.quotaHit), resetAt }; }
export async function bumpUsage(db, quota) { const u = await usageOf(db); const next = { n: u.n + (quota ? 0 : 1), quotaHit: quota ? true : u.quotaHit }; try { await db.put('usage', 'receipt-' + u.day, next); } catch (_) {} return { ...u, ...next }; }
// 2026-10 기준: 2.5/2.0 은 새 키에 막힘(404), flash-latest 는 가끔 503(과부하) → 다음 모델로
const MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
/* 사진 + 지시문 → JSON. shape 가 모양을 다듬음(던지면 다음 모델로). order = 모델 순서, first = 한 모델을 기다리는 시간 */
async function askGemini(mime, b64, prompt, schema, shape, order = MODELS, first = 15000) {
  const key = process.env.GEMINI_API_KEY;
  const models = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : order;
  let lastErr = null; const deadline = Date.now() + 26000; let tried = 0, limited = 0;   // Vercel 함수 30초 안에 끝내기
  for (const model of models) {
    const left = deadline - Date.now(); if (left < 3000) break;
    const c = new AbortController(); const t = setTimeout(() => c.abort(), Math.min(first, left));
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: c.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: b64 } }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json', response_schema: schema } }) });
      const j = await r.json().catch(() => ({}));
      tried++; if (r.status === 429) limited++;
      if (!r.ok) { lastErr = new Error(`${model}: ${r.status} ${(j.error && j.error.message) || ''}`.trim()); if (r.status === 401 || r.status === 403) break; continue; }   // 키 문제만 중단, 404·429·5xx 는 다음 모델
      const text = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map(p => p.text || '').join('');
      if (!text) { lastErr = new Error(model + ': 빈 응답'); continue; }
      return { ...shape(JSON.parse(text)), model };
    } catch (e) { lastErr = e; }   // 시간 초과·파싱 실패도 다음 모델로 (deadline 안에서)
    finally { clearTimeout(t); }
  }
  const err = lastErr || new Error('영수증을 읽지 못했어요');
  if (tried && limited === tried) err.quota = true;   // 시도한 모델이 전부 한도 초과(429)
  throw err;
}
const num = v => { const n = +String(v ?? '').replace(/[^\d.\-]/g, ''); return isFinite(n) ? n : 0; };
export function readReceipt(mime, b64, currencies = ['JPY', 'KRW']) {   // currencies[0] = 현지 통화 (모르면 이걸로)
  return askGemini(mime, b64, receiptPrompt(currencies), receiptSchema(currencies), o => {
    const items = (Array.isArray(o.items) ? o.items : []).slice(0, 80).map(it => ({ name: String(it.name || '').slice(0, 60), nameKo: String(it.nameKo || '').slice(0, 60), qty: num(it.qty) || 1, price: num(it.price) })).filter(it => it.name);
    return { store: String(o.store || '').slice(0, 80), storeKo: String(o.storeKo || '').slice(0, 80), date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : '', time: String(o.time || '').slice(0, 5),
      currency: currencies.includes(o.currency) ? o.currency : currencies[0], items, subtotal: num(o.subtotal), tax: num(o.tax), total: num(o.total), cat: CATS.includes(o.cat) ? o.cat : '기타',
      isReceipt: o.isReceipt !== false, note: String(o.note || '').slice(0, 120) };
  });
}

/* 알리페이·위챗페이 거래 내역(또는 결제 완료 화면) 캡처 → 결제 목록 */
const paySchema = { type: 'OBJECT', properties: { isPay: { type: 'BOOLEAN', description: '결제·거래 내역 화면이면 true' }, rows: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
  store: { type: 'STRING', description: '가게·상대 이름 원문' }, storeKo: { type: 'STRING', description: '짧은 한국어 이름' },
  date: { type: 'STRING', description: 'YYYY-MM-DD, 모르면 빈 문자열' }, time: { type: 'STRING', description: 'HH:MM (24시간), 모르면 빈 문자열' },
  amount: { type: 'NUMBER', description: '금액. 부호 없이' }, refunded: { type: 'NUMBER', description: '그 줄에 적힌 일부 환불액, 없으면 0' },
  kind: { type: 'STRING', enum: ['pay', 'transfer', 'refund', 'in', 'closed'] }, cat: { type: 'STRING', enum: CATS } },
  required: ['store', 'storeKo', 'date', 'time', 'amount', 'refunded', 'kind', 'cat'] } } }, required: ['isPay', 'rows'] };
const payPrompt = today => `이 사진은 중국 여행 중 쓴 결제 앱(支付宝 알리페이 또는 微信支付 위챗페이)의 거래 내역 목록이나 결제 완료 화면 캡처입니다. 화면에 있는 거래를 위에서부터 한 줄도 빠뜨리지 말고 rows에 넣으세요. 화면 언어는 중국어·영어·한국어일 수 있습니다.
- 오늘은 ${today}입니다. 今天/Today=오늘, 昨天/Yesterday=어제. 연도가 없으면 오늘에서 가장 가까운 지난 날짜로 계산하세요.
- store: 거래 이름 원문. storeKo: 한국인이 알아볼 짧은 한국어 이름 (예: 海底捞火锅(王府井店)→하이디라오 훠궈 왕푸징점, 滴滴出行→디디 택시, 北京地铁→베이징 지하철, 瑞幸咖啡→루이싱 커피). 주문 번호나 설명은 빼세요.
- amount: 그 거래의 금액(위안). 원래 가격과 할인 뒤 가격이 같이 있으면 실제 낸 금액.
- kind: 가게에 낸 돈=pay, 사람에게 보낸 돈(转账·红包)=transfer, 환불받은 줄(退款, + 금액)=refund, 받은 돈·충전·출금·余额宝 수익=in, 취소되거나(交易关闭·已关闭·거래 끄기·거래 종료) 전액 환불된(已全额退款) 결제=closed. 금액 앞에 - 도 + 도 없이 숫자만 있는 줄은 대개 취소된 거래(closed)입니다. 수령 확인 대기중(等待确认收货)은 이미 낸 돈이므로 pay.
- refunded: 결제 줄에 일부 환불(已退款¥10 등)이 적혀 있으면 그 금액, 없으면 0.
- cat: 음식점·카페·편의점·배달 → 식비, 지하철·택시·버스·기차·공유 자전거 → 교통, 캐릭터·애니·아이돌 굿즈 → 덕질, 그 밖의 물건 → 쇼핑, 입장권·공연 → 입장, 호텔 → 숙소, 그 외 → 기타.
- 월별 합계(支出·收入) 줄, 광고, 메뉴는 넣지 마세요. 화면 위아래 끝에서 잘려 이름이나 금액이 안 보이는 줄도 넣지 마세요. 보이지 않는 거래를 지어내지 마세요. 날짜나 시각이 메뉴에 가려 안 보이면 월 제목으로 짐작하지 말고 date와 time을 빈 문자열로 두세요.
- 거래 화면이 아니면 isPay=false, rows=[].`;
export function readPayments(mime, b64, today) {
  return askGemini(mime, b64, payPrompt(today), paySchema, o => ({ isPay: o.isPay !== false, rows: (Array.isArray(o.rows) ? o.rows : []).slice(0, 60).map(x => ({
    store: String(x.store || '').slice(0, 80), storeKo: String(x.storeKo || '').slice(0, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x.date : '', time: /^\d{2}:\d{2}/.test(x.time || '') ? x.time.slice(0, 5) : '',
    amount: Math.round((Math.abs(num(x.amount)) - Math.abs(num(x.refunded))) * 100) / 100, kind: ['transfer', 'refund', 'in', 'closed'].includes(x.kind) ? x.kind : 'pay', cat: CATS.includes(x.cat) ? x.cat : '기타' })).filter(x => x.amount > 0) }), ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest'], 16000);   // 여러 장을 읽으니 빠른 모델부터
}
