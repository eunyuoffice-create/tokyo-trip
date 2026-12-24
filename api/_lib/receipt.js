// 영수증 읽기 (Gemini) + 하루 사용량. api/ledger.js(옛 사이트)와 api/v2.js 가 같이 씀
/* 영수증 사진 → 구조화 JSON. Google Gemini (무료 등급). 모델은 GEMINI_MODEL 로 바꿀 수 있고, 없으면 순서대로 시도 */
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
export async function readReceipt(mime, b64, currencies = ['JPY', 'KRW']) {   // currencies[0] = 현지 통화 (모르면 이걸로)
  const key = process.env.GEMINI_API_KEY;
  // 2026-10 기준: 2.5/2.0 은 새 키에 막힘(404), flash-latest 는 가끔 503(과부하) → 다음 모델로
  const models = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'];
  let lastErr = null; const deadline = Date.now() + 26000; let tried = 0, limited = 0;   // Vercel 함수 30초 안에 끝내기
  for (const model of models) {
    const left = deadline - Date.now(); if (left < 3000) break;
    const c = new AbortController(); const t = setTimeout(() => c.abort(), Math.min(15000, left));
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: c.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: receiptPrompt(currencies) }, { inline_data: { mime_type: mime, data: b64 } }] }],
          generationConfig: { temperature: 0, response_mime_type: 'application/json', response_schema: receiptSchema(currencies) } }) });
      const j = await r.json().catch(() => ({}));
      tried++; if (r.status === 429) limited++;
      if (!r.ok) { lastErr = new Error(`${model}: ${r.status} ${(j.error && j.error.message) || ''}`.trim()); if (r.status === 401 || r.status === 403) break; continue; }   // 키 문제만 중단, 404·429·5xx 는 다음 모델
      const text = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map(p => p.text || '').join('');
      if (!text) { lastErr = new Error(model + ': 빈 응답'); continue; }
      const o = JSON.parse(text);
      const num = v => { const n = +String(v ?? '').replace(/[^\d.\-]/g, ''); return isFinite(n) ? n : 0; };
      const items = (Array.isArray(o.items) ? o.items : []).slice(0, 80).map(it => ({ name: String(it.name || '').slice(0, 60), nameKo: String(it.nameKo || '').slice(0, 60), qty: num(it.qty) || 1, price: num(it.price) })).filter(it => it.name);
      const cats = ['식비', '교통', '덕질', '쇼핑', '입장', '숙소', '기타'];
      return { store: String(o.store || '').slice(0, 80), storeKo: String(o.storeKo || '').slice(0, 80), date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : '', time: String(o.time || '').slice(0, 5),
        currency: currencies.includes(o.currency) ? o.currency : currencies[0], items, subtotal: num(o.subtotal), tax: num(o.tax), total: num(o.total), cat: cats.includes(o.cat) ? o.cat : '기타',
        isReceipt: o.isReceipt !== false, note: String(o.note || '').slice(0, 120), model };
    } catch (e) { lastErr = e; }   // 시간 초과·파싱 실패도 다음 모델로 (deadline 안에서)
    finally { clearTimeout(t); }
  }
  const err = lastErr || new Error('영수증을 읽지 못했어요');
  if (tried && limited === tried) err.quota = true;   // 시도한 모델이 전부 한도 초과(429)
  throw err;
}
