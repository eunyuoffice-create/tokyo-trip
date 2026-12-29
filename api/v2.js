// 여행 여러 개 API (React 앱용) — POST /api/v2  { action, token?, tripId?, ... }
// 기존 /api/ledger(도쿄 단일 여행)는 그대로 두고, 같은 ledger_docs 테이블을 다른 컬렉션 이름으로 쓴다.
//
// 저장 구조 (ledger_docs.col / id)
//   sys/auth            { secret }                      토큰 서명 키 (도쿄 이전 시 settings/trip.secret 을 그대로 써서 기존 비밀번호 유지)
//   users/<userId>      { name, pinHash, admin, can }   관리자가 등록. name = 로그인 닉네임(겹칠 수 없음). can = 관리자가 허락한 권한 { create, edit, members }. 관리자는 여행 멤버가 아니어도 모든 여행을 보고 고침
//   trips/<tripId>      { title, city, country, start, end, members:[userId], out:[userId], currency, rateManual, cover }
//                       out = 여행에서 뺀 사람. members 자리는 남겨 두고(번호가 밀리면 지출·메모의 사람이 뒤바뀜) 접속만 막음
//   joins/<tripId>:<userId>  { at }                 참가 신청 (수락·거절하면 지움)
//   t:<tripId>:<col>    plan / food / places / meta / memos / expenses / transfers
//   t:<tripId>:reviews  { s: 1~5, text, by, upd }   다녀온 후기. id = '<food|places>:<카드 id>:<멤버 번호>' (사람마다 하나, 자기 것만 고침)
//   t:my-<userId>:<food|places|memos>   모아보기에 직접 쓴 것 (여행에 안 속함. 모두 보고 쓴 사람만 고침). 클라이언트는 tripId 'my' 로 부름
//   images/<id>         사진 (모든 여행 공용, id 는 무작위)
//
// 여행 안에서 '나'(me)는 trip.members 안의 순서 번호. 지출의 payer/parts/owner, 메모의 owner 가 이 번호라서
// 도쿄 데이터를 그대로 옮겨도 뜻이 같다. 관리자가 멤버가 아니면 me = null (개인 항목은 안 보임, 공용만).
//
// actions
//   ping                                    → { ok, db, envNames }
//   start                                   → { ready } | { ready:false, legacy }   첫 화면(/). 계정이 하나도 없을 때(처음 설정)만 사이트 입장 비밀번호 쿠키 필요
//   tripLogin {tripId}                      → { trip:{title,start,end} }   초대 링크(/t/<id>)의 로그인 화면. 공개라서 사람 이름은 안 줌
//   bootstrap {sitePw, name, pin}           → 사용자가 하나도 없을 때 첫 관리자 만들기
//   login     {name, pin}                   → { token, user }   여러 번 틀리면 'locked' (TRIES)
//   signup    {tripId, name, pin}           → { token, user }   초대 링크로 온 새 사람: 계정 만들고 바로 참가 신청
//   join      (token) {tripId}              → 참가 신청.  joinReply (token) {tripId, userId, ok} → 수락·거절 (관리자·만든 사람·members 권한)
//   me        (token)                       → { user, trips:[요약] }
//   library   (token) {v?}                  → { v, trips, food, places, memos } | { unchanged }   모아보기: 내가 볼 수 있는 여행들의 맛집·갈 곳·여행 정보 메모(공용만, 항공·숙소·이동 제외)
//   account   (token) {pin, name?, newPin?}  → { user }   내 닉네임·비밀번호 바꾸기. pin = 지금 비밀번호
//   content   (token) {tripId, v?}          → { trip, me, v, plan, food, places, meta } | { unchanged }
//   list      (token) {tripId, v?}          → { me, v, expenses, transfers, memos, meta } | { unchanged }
//   write     (token) {tripId, ops:[{op, col, id, data}]}   col: 여행 컬렉션 또는 'images'
//   rate      (token) {tripId, rate}        → 환율 직접 정하기 (현지 통화 1 = 몇 원). 0 이면 자동
//   receipt   (token) {tripId, image}       → { receipt, usage }   영수증 읽기.  usage (token) {tripId} → { usage }
//   admin.createUser  (관리자·members 권한) {name, pin, admin?}   admin 은 관리자만
//   admin.setCan      (관리자) {userId, can:{create,edit,members}}
//   admin.setPin      (관리자) {userId, pin}
//   admin.saveTrip    (관리자·권한 있는 여행자: 새로 만들기 create, 이름·날짜 edit 또는 만든 사람, 사람 members) {trip:{id?, title, city, country, start, end, members, currency}}   members = 지금 같이 가는 사람. 빠진 사람은 out 으로
//   admin.deleteTrip / restoreTrip (관리자) {tripId}   → 숨김 표시만
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { store, dbEnvNames, hasDbUrl, dbHost } from './_lib/store.js';
import { readPayments, readReceipt, usageOf, bumpUsage } from './_lib/receipt.js';
import { migrateLegacy } from './_lib/migrate.js';
export const config = { maxDuration: 30 };

const TRIP_COLS = new Set(['plan', 'food', 'places', 'meta', 'memos', 'expenses', 'transfers', 'drops', 'reviews']);
const CONTENT_COLS = ['plan', 'food', 'places', 'meta', 'reviews'];
const LIST_COLS = ['expenses', 'transfers', 'memos', 'meta', 'drops'];
const DROP_DAYS = 7;   // 던져두기: ♡ 없는 글은 글·댓글이 마지막으로 바뀐 때(서버 시각 upd) 뒤 이만큼 지나면 지움
const REVIEW_RE = /^(food|places):(.+):(\d+)$/;
const PRIVATE_COLS = new Set(['expenses', 'memos']);
const ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const KEY_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;   // userId·tripId (토큰·컬렉션 이름에 들어가므로 좁게)
const TOKEN_DAYS = 90;
// 비밀번호 틀림 제한: 초대 링크 화면은 누구나 열 수 있으므로 숫자 4자리 대입을 막음. [저장 id 접미사, 기간, 최대 횟수]
const TRIES = [['10m', 10 * 60e3, 5], ['1d', 864e5, 30]];
const clearTries = (db, userId) => Promise.all(TRIES.map(([k]) => db.del('tries', userId + ':' + k)));
// 사이트 입장 비밀번호 쿠키 확인 (middleware.js 와 같은 값). /api/v2 는 미들웨어가 막지 않으므로 여기서 확인한다.
// 로컬 dev/server.js 는 미들웨어가 없어서 V2_GATE=off 로 끔
function gateOk(req) {
  const pw = process.env.SITE_PASSWORD;
  if (!pw || process.env.V2_GATE === 'off') return true;
  const m = String((req.headers && req.headers.cookie) || '').match(/(?:^|;\s*)trip_gate=([^;]+)/);
  return !!m && m[1] === createHash('sha256').update('tokyo-trip-gate|v1|' + pw).digest('hex');
}
const tcol = (tripId, col) => `t:${tripId}:${col}`;

const hashPin = (secret, pin) => createHash('sha256').update(secret + ':' + String(pin)).digest('hex');
const sign = (secret, s) => createHmac('sha256', secret).update(s).digest('hex');
function makeToken(secret, userId) { const exp = Date.now() + TOKEN_DAYS * 864e5; const p = 'u_' + userId + '.' + exp; return p + '.' + sign(secret, p); }
function readToken(secret, t) {
  if (typeof t !== 'string') return null;
  const [u, exp, sig] = t.split('.');
  if (!/^u_[a-z0-9-]+$/.test(u || '') || !/^\d+$/.test(exp || '') || !sig) return null;
  const want = sign(secret, u + '.' + exp);
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig)) || +exp < Date.now()) return null;
  return u.slice(2);
}
const ownerOf = d => (d && d.owner !== null && d.owner !== undefined && d.owner !== '') ? +d.owner : null;
const CAN = ['create', 'edit', 'members'];
const canOf = u => Object.fromEntries(CAN.map(k => [k, !!u.admin || !!(u.can && u.can[k])]));
const pubUser = (id, u) => ({ id, name: u.name, admin: !!u.admin, can: canOf(u) });
const nick = s => String(s || '').normalize('NFC').trim().toLowerCase();   // 닉네임 비교: 앞뒤 공백·대소문자 무시
const nameTaken = (users, name) => Object.values(users).some(u => nick(u.name) === nick(name));
const pinOk = pin => /^\d{4,8}$/.test(String(pin || ''));
const rateOf = t => ({ value: +t.rateManual > 0 ? +t.rateManual : (t.rateAuto && +t.rateAuto.value) || null, manual: +t.rateManual > 0, date: (t.rateAuto && t.rateAuto.date) || '' });
/** 여행 하나. 지운 여행(deleted)은 없는 것으로 */
async function liveTrip(db, id) { const t = KEY_RE.test(id) && await db.get('trips', id); return t && !t.deleted ? t : null; }
/** 참가 신청을 받아 줄 수 있는 사람인가 */
const canAccept = (t, uid, u) => !!u.admin || (isIn(t, uid) && (canOf(u).members || t.by === uid));
/** 이 여행에 온 신청 [{id,name}] (이미 들어온 사람 제외) */
async function joinsOf(db, id, t, users) {
  return (await db.all('joins')).filter(r => r.id.startsWith(id + ':')).sort((a, b) => a.data.at - b.data.at)
    .map(r => r.id.slice(id.length + 1)).filter(uid => users[uid] && !isIn(t, uid)).map(uid => ({ id: uid, name: users[uid].name }));
}
/** 지금 이 여행에 있는 사람인가 (뺀 사람은 아님) */
const isIn = (t, uid) => (t.members || []).includes(uid) && !(t.out || []).includes(uid);
function pubTrip(id, t, users) {
  return { id, title: t.title || '', city: t.city || '', country: t.country || '', start: t.start || '', end: t.end || '',
    currency: t.currency || 'KRW', rate: +t.rateManual > 0 ? +t.rateManual : (t.rateAuto && +t.rateAuto.value) || null, cover: t.cover || '', ...(t.by ? { by: t.by } : {}),
    members: (t.members || []).map(uid => ({ id: uid, name: (users[uid] && users[uid].name) || '(삭제됨)', ...((t.out || []).includes(uid) ? { out: true } : {}) })) };
}
/* 환율 자동: 현지 통화 1 = 몇 원. 6시간마다, 'list' 때 받아 trips/<id>.rateAuto 에 저장. 실패해도 기존 값 유지 */
async function refreshRate(db, id, trip) {
  const cur = trip.currency || 'KRW';
  if (cur === 'KRW' || (trip.rateAuto && Date.now() - (trip.rateAuto.at || 0) < 6 * 3600e3)) return trip;
  let got = null;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/' + cur, { signal: AbortSignal.timeout(4000) }); const j = await r.json();
    if (+j.rates.KRW > 0) got = { value: +j.rates.KRW, date: String(j.time_last_update_utc || '').slice(5, 16).trim(), src: 'ExchangeRate-API' };
  } catch (_) {}
  const rateAuto = { ...(trip.rateAuto || {}), ...(got || {}), at: Date.now() };
  try { await db.patch('trips', id, { rateAuto }); } catch (_) {}
  return { ...trip, rateAuto };
}
async function usersMap(db) { const m = {}; for (const r of await db.all('users')) m[r.id] = r.data; return m; }
async function secretOf(db, create) {
  const a = await db.get('sys', 'auth');
  if (a && a.secret) return a.secret;
  if (!create) return null;
  const secret = randomBytes(32).toString('hex');
  await db.put('sys', 'auth', { secret, created: Date.now() });
  return secret;
}

const ORIGINS = [/^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/];
function cors(req, res) {
  const o = req.headers && req.headers.origin;
  if (o && ORIGINS.some(r => r.test(o))) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
const ok = (res, o) => res.status(200).json({ ok: true, ...o });
const fail = (res, code, error, extra) => res.status(code).json({ ok: false, error, ...extra });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const body = req.method === 'POST' ? parseBody(req.body) : (req.query || {});
    const action = String(body.action || 'ping');
    if (action === 'ping') {
      let db = false; try { await store(); db = true; } catch (_) {}
      if (!gateOk(req)) return ok(res, { db });
      return ok(res, { db, hasUrl: hasDbUrl(), envNames: dbEnvNames(), dbHost: dbHost(), env: process.env.VERCEL_ENV || 'local' });
    }
    const db = await store();

    // 초대 링크로 연 로그인 화면: 여행 이름과 날짜만
    if (action === 'tripLogin') {
      const id = String(body.tripId || ''), t = await liveTrip(db, id);
      if (!t) return fail(res, 404, 'no_trip');
      return ok(res, { trip: { title: t.title || '', start: t.start || '', end: t.end || '' } });
    }

    if (action === 'start' && (await db.all('users')).length) return ok(res, { ready: true });
    if (['start', 'migrateLegacy', 'bootstrap'].includes(action) && !gateOk(req)) return fail(res, 401, 'gate');
    if (action === 'start') {
      // 아직 아무도 없고 옛 도쿄 데이터가 있으면 '가져오기'를 보여 줄 수 있게 멤버 이름만 알려 줌
      let legacy;
      const t = await db.get('settings', 'trip'); if (t) legacy = (t.people || []).map(p => p.name);
      return ok(res, { ready: false, legacy });
    }

    // 옛 도쿄 데이터 → 새 구조 (사용자가 하나도 없을 때 한 번만). 사이트 입장 비밀번호로 확인
    if (action === 'migrateLegacy') {
      if (Object.keys(await usersMap(db)).length) return fail(res, 409, 'already_setup');
      const sitePw = process.env.SITE_PASSWORD || '';
      if (!sitePw) return fail(res, 400, 'no_site_pw');
      const a = createHash('sha256').update(String(body.sitePw || '')).digest(), b = createHash('sha256').update(sitePw).digest();
      if (!timingSafeEqual(a, b)) return fail(res, 200, 'site_pw');
      const r = await migrateLegacy(db, { adminName: String(body.admin || ''), apply: true });
      return ok(res, { writes: r.writes, log: r.log });
    }

    if (action === 'bootstrap') {
      if (Object.keys(await usersMap(db)).length) return fail(res, 409, 'already_setup');
      const sitePw = process.env.SITE_PASSWORD || '';
      if (sitePw) {
        const a = createHash('sha256').update(String(body.sitePw || '')).digest(), b = createHash('sha256').update(sitePw).digest();
        if (!timingSafeEqual(a, b)) return fail(res, 200, 'site_pw');
      }
      const name = String(body.name || '').trim().slice(0, 12);
      if (!name || !pinOk(body.pin)) return fail(res, 400, '이름과 4~8자리 숫자 비밀번호가 필요해요');
      const secret = await secretOf(db, true);
      const id = 'u-' + randomBytes(4).toString('hex');
      const u = { name, pinHash: hashPin(secret, body.pin), admin: true, created: Date.now() };
      await db.put('users', id, u);
      return ok(res, { token: makeToken(secret, id), user: pubUser(id, u) });
    }

    const secret = await secretOf(db, false);
    if (!secret) return fail(res, 200, 'not_setup');

    if (action === 'login') {
      const n = nick(body.name), hit = n && (await db.all('users')).find(r => nick(r.data.name) === n);
      if (!hit) return fail(res, 200, 'pin');   // 없는 닉네임인지 비밀번호가 틀린 건지 구별해 주지 않음
      const id = hit.id, u = hit.data;
      for (const [k, ms, max] of TRIES) if (await db.hit('tries', id + ':' + k, ms) > max) return fail(res, 200, 'locked');   // 먼저 세고 나서 확인
      if (hashPin(secret, body.pin) !== u.pinHash) return fail(res, 200, 'pin');
      await clearTries(db, id);
      return ok(res, { token: makeToken(secret, id), user: pubUser(id, u) });
    }

    // 초대 링크로 온 새 사람. 여행 id(무작위)를 아는 사람만 만들 수 있고, 수락 전에는 여행 내용을 못 봄
    if (action === 'signup') {
      const id = String(body.tripId || ''), t = await liveTrip(db, id);
      if (!t) return fail(res, 404, 'no_trip');
      const name = String(body.name || '').normalize('NFC').trim().slice(0, 12);
      if (!name || !pinOk(body.pin)) return fail(res, 400, '닉네임과 4~8자리 숫자 비밀번호가 필요해요');
      if (await db.hit('tries', 'signup:' + id, 864e5) > 40) return fail(res, 200, 'busy', { msg: '오늘은 이 링크로 더 가입할 수 없어요. 여행을 만든 사람에게 알려 주세요.' });
      if (nameTaken(await usersMap(db), name)) return fail(res, 409, 'name_taken', { msg: '이미 있는 닉네임이에요. 본인이면 [로그인]으로, 아니면 다른 닉네임으로 해 주세요.' });
      const uid = 'u-' + randomBytes(8).toString('hex'), u = { name, pinHash: hashPin(secret, body.pin), admin: false, created: Date.now(), via: id };
      await db.put('users', uid, u); await db.put('joins', id + ':' + uid, { at: Date.now() });
      return ok(res, { token: makeToken(secret, uid), user: pubUser(uid, u) });
    }

    // ---- 여기부터 로그인 필요 ----
    const userId = readToken(secret, body.token);
    const user = userId && await db.get('users', userId);
    if (!user) return fail(res, 200, 'auth');
    const isAdmin = !!user.admin, can = canOf(user);

    // 사진 한 장 (id 는 무작위. <img> 로 바로 못 쓰니 data URL 로)
    if (action === 'image') {
      const doc = await db.get('images', String(body.id || ''));
      if (!doc) return fail(res, 404, 'not_found');
      return ok(res, { data: doc.data, w: doc.w, h: doc.h });
    }

    if (action === 'me') {
      const users = await usersMap(db);
      const all = await db.all('trips');
      const joins = (await db.all('joins')).map(r => r.id.split(':')), live = all.filter(r => !r.data.deleted);
      const asksOf = r => canAccept(r.data, userId, user) ? joins.filter(([t, u]) => t === r.id && users[u] && !isIn(r.data, u)).length : 0;
      const asking = live.filter(r => !isIn(r.data, userId) && joins.some(([t, u]) => t === r.id && u === userId)).map(r => ({ id: r.id, title: r.data.title || '' }));
      const trips = live.filter(r => isAdmin || isIn(r.data, userId))
        .map(r => ({ ...pubTrip(r.id, r.data, users), joined: isIn(r.data, userId), asks: asksOf(r) }))
        .sort((a, b) => String(b.start).localeCompare(String(a.start)));
      return ok(res, { user: pubUser(userId, user), trips, asking, users: isAdmin ? Object.entries(users).map(([id, u]) => pubUser(id, u)) : undefined,   // 전체 이름 목록은 관리자만 (멤버 추가를 허락받은 사람에게도 안 줌)
        deletedTrips: isAdmin ? all.filter(r => r.data.deleted).sort((a, b) => b.data.deleted - a.data.deleted).map(r => pubTrip(r.id, r.data, users)) : undefined });
    }

    // 모아보기: 볼 수 있는 여행은 me 와 같은 규칙 (멤버인 여행, 관리자는 전부. 지운 여행 제외)
    if (action === 'library') {
      // 가입한 사람은 모든 여행에서 모인 것을 봄. 내가 없는 여행(other)은 여행 id(= 초대 링크)·이름·날짜와 등록 안 한 것을 보내지 않고, id 는 알아볼 수 없는 값으로 바꿈
      const COLS = ['food', 'places', 'memos'], hide = s => 'x' + sign(secret, 'lib:' + s).slice(0, 16);
      const [trips, users] = await Promise.all([db.all('trips'), usersMap(db)]);
      const from = [
        ...trips.filter(r => !r.data.deleted).map(({ id, data: d }) => isAdmin || isIn(d, userId)
          ? { at: id, id, title: d.title || '', city: d.city || '', country: d.country || '', start: d.start || '' }
          : { at: id, id: hide(id), title: '다른 사람의 여행', city: d.city || '', country: d.country || '', start: String(d.start || '').slice(0, 7), other: true }),
        ...Object.keys(users).map(u => ({ at: 'my-' + u, id: u === userId ? 'my' : hide(u), title: u === userId ? '직접 등록' : '다른 사람이 등록', city: '', country: '', start: '', ...(u !== userId && { other: true }) })),
      ];
      const byCol = new Map(from.flatMap(f => COLS.map(c => [tcol(f.at, c), [c, f]])));
      const people = new Map(trips.map(r => [r.id, r.data.members || []])), revCol = new Map(from.filter(f => people.has(f.at)).map(f => [tcol(f.at, 'reviews'), f])), cols = [...byCol.keys(), ...revCol.keys()];
      const v = 'e' + createHash('sha256').update(JSON.stringify([from, Object.values(users).map(u => u.name)])).digest('hex').slice(0, 12) + await db.version(cols);
      if (body.v && body.v === v) return ok(res, { unchanged: true, v });
      const info = x => x.data.cat === 'info' && ownerOf(x.data) === null && !['flight', 'hotel'].includes(x.data.type) && x.data.kind !== 'move' && x.id !== 'note-move';
      const undone = xs => Array.isArray(xs) ? xs.map(b => b && typeof b === 'object' && 'done' in b ? { ...b, done: false } : b) : xs;
      const out = { food: [], places: [], memos: [] }, used = new Set();
      const rows = await db.allIn(cols), revs = new Map();   // 후기는 카드에 rv 로 붙임. 내가 없는 여행 것은 별점·글만 (이름·번호·시각 안 보냄)
      for (const x of rows) {
        const f = revCol.get(x.col), m = f && REVIEW_RE.exec(x.id); if (!m) continue;
        const k = tcol(f.at, m[1]) + '/' + m[2], who = users[people.get(f.at)[+m[3]]];
        if (!revs.has(k)) revs.set(k, []);
        revs.get(k).push({ s: x.data.s, text: x.data.text || '', ...(!f.other && { who: who ? who.name : '?' }) });
      }
      for (const x of rows) {
        if (revCol.has(x.col)) continue;
        const [col, f] = byCol.get(x.col), { by: _by, ...d } = x.data;
        if (col === 'memos' && !info(x)) continue;
        if (f.other) {
          if (d.nolib) continue;
          if (/완료/.test(String(d.res || ''))) delete d.res;
          if (col === 'memos') { d.blocks = undone(d.blocks); d.items = undone(d.items); }
        }
        const rv = revs.get(x.col + '/' + x.id);
        used.add(f.id); out[col].push({ ...d, id: x.id, trip: f.id, ...(rv && { rv }) });
      }
      return ok(res, { v, ...out, trips: from.filter(f => !f.other || used.has(f.id)).map(({ at: _at, ...f }) => f) });
    }

    if (action === 'account') {
      for (const [k, ms, max] of TRIES) if (await db.hit('tries', userId + ':' + k, ms) > max) return fail(res, 200, 'locked');
      if (hashPin(secret, body.pin) !== user.pinHash) return fail(res, 200, 'pin');
      await clearTries(db, userId);
      const name = String(body.name ?? user.name).trim().slice(0, 12), next = {};
      if (!name) return fail(res, 400, '닉네임을 넣어주세요');
      if (name !== user.name) {
        const others = await usersMap(db); delete others[userId];
        if (nameTaken(others, name)) return fail(res, 409, '이미 있는 닉네임이에요. 다른 닉네임으로 해 주세요');
        next.name = name;
      }
      if (body.newPin) { if (!pinOk(body.newPin)) return fail(res, 400, '새 비밀번호는 숫자 4~8자리로 해 주세요'); next.pinHash = hashPin(secret, body.newPin); }
      if (Object.keys(next).length) await db.patch('users', userId, next);
      return ok(res, { user: pubUser(userId, { ...user, ...next }) });
    }

    if (action.startsWith('admin.')) {
      // 관리자가 아니어도 허락받은 일은 할 수 있음 (saveTrip 은 아래에서 항목별로 확인)
      if (!isAdmin && !(action === 'admin.createUser' && can.members) && action !== 'admin.saveTrip') return fail(res, 403, 'forbidden');
      if (action === 'admin.createUser') {
        const name = String(body.name || '').trim().slice(0, 12);
        if (!name || !pinOk(body.pin)) return fail(res, 400, '이름과 4~8자리 숫자 비밀번호가 필요해요');
        if (nameTaken(await usersMap(db), name)) return fail(res, 409, 'name_taken', { msg: isAdmin ? '이미 있는 닉네임이에요. 위 여행자 목록에서 고르거나 다른 닉네임으로 해 주세요' : '이 사람을 여행에 넣으려면 관리자에게 추가해 달라고 하거나, 초대 링크를 보내 참가 신청을 받으세요.' });
        const id = 'u-' + randomBytes(4).toString('hex'), u = { name, pinHash: hashPin(secret, body.pin), admin: isAdmin && !!body.admin, created: Date.now(), by: userId };
        await db.put('users', id, u);
        return ok(res, { user: pubUser(id, u) });
      }
      if (action === 'admin.setCan') {
        const id = String(body.userId || ''), c = body.can || {};
        if (!KEY_RE.test(id) || !await db.patch('users', id, { can: Object.fromEntries(CAN.map(k => [k, c[k] === true])) })) return fail(res, 404, '없는 계정이에요');
        return ok(res, {});
      }
      if (action === 'admin.setPin') {
        const id = String(body.userId || ''); const u = KEY_RE.test(id) && await db.get('users', id);
        if (!u || !pinOk(body.pin)) return fail(res, 400, '4~8자리 숫자');
        await db.patch('users', id, { pinHash: hashPin(secret, body.pin) });
        await clearTries(db, id);   // 비밀번호를 새로 정해 주면 잠금도 풀림
        return ok(res, {});
      }
      if (action === 'admin.saveTrip') {
        const t = body.trip || {};
        const id = t.id ? String(t.id) : ('tr-' + randomBytes(8).toString('hex'));
        if (!KEY_RE.test(id)) return fail(res, 400, 'bad id');
        const users = await usersMap(db);
        const prev = await db.get('trips', id);
        if ((t.id && !prev) || (prev && prev.deleted)) return fail(res, 404, '지운 여행이에요');   // 옛 화면에서 저장해도 되살아나지 않게
        const mine = prev && isIn(prev, userId);
        const okInfo = isAdmin || (prev ? mine && (can.edit || prev.by === userId) : can.create), okPeople = isAdmin || (can.members && (prev ? mine : can.create));
        if (!okInfo && !okPeople) return fail(res, 403, 'forbidden');
        if (!okInfo) for (const k of ['title', 'city', 'country', 'start', 'end', 'currency']) t[k] = prev[k];   // 허락 안 된 항목은 보내도 원래 값으로
        const title = String(t.title || '').trim().slice(0, 40);
        if (!title) return fail(res, 400, '여행 이름이 필요해요');
        const now = ((prev && prev.members) || []).filter(m => !(prev.out || []).includes(m));
        const asked = !okPeople ? now : Array.isArray(t.members) ? t.members.map(String) : [];
        const want = [...new Set(isAdmin ? asked : [...asked, userId])].filter(m => users[m])   // 관리자가 아니면 자기 자신은 못 뺌
          .filter(m => isAdmin || m === userId || ((prev && prev.members) || []).includes(m) || users[m].by === userId);   // 그리고 이 여행에 있(었)던 사람이나 자기가 새로 등록한 사람만 넣을 수 있음
        // 멤버 순서 = 지출·메모의 번호. 있던 사람의 자리는 절대 안 바꾸고 새 사람만 뒤에. 빠진 사람은 out 에 넣어 접속만 막음 (다시 넣으면 원래 번호로)
        const had = (prev && prev.members) || [], members = [...had, ...want.filter(m => !had.includes(m))], out = had.filter(m => !want.includes(m));
        if (t.start && t.end && t.end < t.start) return fail(res, 400, '끝나는 날이 시작하는 날보다 빨라요');
        const next = { ...(prev || { created: Date.now(), by: userId }), title, city: String(t.city || '').slice(0, 30), country: String(t.country || '').slice(0, 30),
          start: /^\d{4}-\d{2}-\d{2}$/.test(t.start || '') ? t.start : '', end: /^\d{4}-\d{2}-\d{2}$/.test(t.end || '') ? t.end : '',
          currency: /^[A-Z]{3}$/.test(t.currency || '') ? t.currency : 'KRW', rateManual: +t.rateManual > 0 ? +t.rateManual : (prev && prev.rateManual) || 0, members, out };
        if (prev && (prev.currency || 'KRW') !== next.currency) { next.rateAuto = null; next.rateManual = 0; }   // 통화가 바뀌면 옛 환율은 버림
        await db.put('trips', id, next);
        return ok(res, { trip: pubTrip(id, next, users) });
      }
      // 삭제 = 숨김 표시만. 일정·메모·지출은 그대로 두고 restoreTrip 으로 되살림
      if (action === 'admin.deleteTrip' || action === 'admin.restoreTrip') {
        const id = String(body.tripId || ''), del = action === 'admin.deleteTrip';
        if (!KEY_RE.test(id) || !await db.patch('trips', id, { deleted: del ? Date.now() : 0 })) return fail(res, 404, 'no_trip');
        return ok(res, {});
      }
      return fail(res, 400, 'unknown action');
    }

    // ---- 여행 단위 ----
    const own = body.tripId === 'my' && action === 'write';   // 모아보기에 직접 쓰기: 내 것만
    const tripId = own ? 'my-' + userId : String(body.tripId || '');
    const trip = own ? { members: [userId] } : await liveTrip(db, tripId);
    if (!trip) return fail(res, 404, 'no_trip');
    const idx = isIn(trip, userId) ? trip.members.indexOf(userId) : -1;
    if (action === 'join') {
      if (idx < 0) await db.put('joins', tripId + ':' + userId, { at: Date.now() });
      return ok(res, { joined: idx >= 0 });
    }
    // 멤버가 아니면 로그인 화면과 같은 정보(이름·날짜)와 신청했는지만
    if (idx < 0 && !isAdmin) return fail(res, 403, 'forbidden', action === 'content' ? { trip: { title: trip.title || '', start: trip.start || '', end: trip.end || '' }, asked: !!await db.get('joins', tripId + ':' + userId) } : {});
    if (action === 'joinReply') {
      const uid = String(body.userId || ''), jid = tripId + ':' + uid;
      if (!canAccept(trip, userId, user)) return fail(res, 403, 'forbidden');
      if (!KEY_RE.test(uid) || !await db.get('joins', jid)) return fail(res, 404, 'no_join', { msg: '이미 처리한 신청이에요' });
      if (body.ok === true && await db.get('users', uid)) {   // 자리(번호)는 그대로 두고 새 사람만 뒤에. 뺐던 사람이면 원래 번호로
        const had = trip.members || [];
        await db.patch('trips', tripId, { members: had.includes(uid) ? had : [...had, uid], out: (trip.out || []).filter(m => m !== uid) });
      }
      await db.del('joins', jid);
      return ok(res, {});
    }
    const me = idx < 0 ? null : idx;
    const visible = (col, d) => !PRIVATE_COLS.has(col) || ownerOf(d) === null || (me !== null && ownerOf(d) === me);

    if (action === 'content') {
      const v = 'c' + await db.version([...CONTENT_COLS.map(c => tcol(tripId, c)), 'trips', 'users']);   // users: 닉네임이 바뀌면 여행 화면 이름도 새로
      if (body.v && body.v === v) return ok(res, { unchanged: true, v });
      const out = {};
      for (const col of CONTENT_COLS) { out[col] = {}; for (const r of await db.all(tcol(tripId, col))) out[col][r.id] = r.data; }
      return ok(res, { v, me, trip: pubTrip(tripId, trip, await usersMap(db)), ...out });
    }

    if (action === 'rate') {
      const rate = +body.rate; if (!(rate >= 0 && rate < 1e6)) return fail(res, 400, '환율은 숫자로 넣어주세요');
      await db.patch('trips', tripId, { rateManual: rate });
      return ok(res, { trip: pubTrip(tripId, { ...trip, rateManual: rate }, await usersMap(db)) });
    }

    if (action === 'usage') return ok(res, { usage: await usageOf(db) });
    if (action === 'receipt' || action === 'payments') {   // payments: 알리페이·위챗 거래 내역 캡처(저장 안 함) {image, today}
      if (!process.env.GEMINI_API_KEY) return fail(res, 200, 'no_key');
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
      if (!m) return fail(res, 400, 'bad image');
      if (m[2].length > 2400000) return fail(res, 413, '사진이 너무 커요');
      const today = String(body.today || ''); if (action === 'payments' && !/^\d{4}-\d{2}-\d{2}$/.test(today)) return fail(res, 400, 'bad day');
      try { if (action === 'payments') return ok(res, { payments: await readPayments(m[1], m[2], today), usage: await bumpUsage(db) }); const receipt = await readReceipt(m[1], m[2], [...new Set([trip.currency || 'KRW', 'KRW'])]); return ok(res, { receipt, usage: await bumpUsage(db) }); }
      catch (e) { const quota = !!(e && e.quota); return fail(res, 200, quota ? 'quota' : 'receipt', { usage: quota ? await bumpUsage(db, true) : await usageOf(db) }); }
    }

    if (action === 'list') {
      const t2 = await refreshRate(db, tripId, trip);
      const joins = canAccept(trip, userId, user) ? await joinsOf(db, tripId, trip, await usersMap(db)) : undefined;   // 신청은 바뀐 게 없다는 답에도 늘 같이
      const v = 'l' + me + ':' + Math.floor(Date.now() / 864e5) + ':' + await db.version(LIST_COLS.map(c => tcol(tripId, c)));
      if (body.v && body.v === v) return ok(res, { unchanged: true, v, me, joins, rate: rateOf(t2) });
      const out = {};
      for (const col of LIST_COLS) { out[col] = {}; for (const r of await db.all(tcol(tripId, col))) if (visible(col, r.data)) out[col][r.id] = r.data; }
      for (const id of oldDrops(out.drops)) { const d = await db.get(tcol(tripId, 'drops'), id); if (d && !hearted(d)) await delDrop(db, tripId, id, d); delete out.drops[id]; }
      return ok(res, { v, me, joins, rate: rateOf(t2), ...out, ts: Date.now() });
    }

    if (action === 'write') {
      const ops = Array.isArray(body.ops) ? body.ops : [];
      if (!ops.length || ops.length > 50) return fail(res, 400, 'bad ops');
      for (const op of ops) if (!(TRIP_COLS.has(op.col) || op.col === 'images') || !ID_RE.test(String(op.id || '')) || !['set', 'update', 'delete'].includes(op.op)) return fail(res, 400, 'bad op');
      if (own && ops.some(op => !['food', 'places', 'memos', 'images'].includes(op.col))) return fail(res, 400, 'bad op');
      for (const op of ops) if (op.col === 'images' && op.data && typeof op.data.data === 'string' && op.data.data.length > 600000) return fail(res, 413, '사진이 너무 커요');
      for (const op of ops) if (op.col === 'reviews') {   // 후기: 여행 멤버가 자기 번호로만. 내용은 별점과 글만 받음
        const m = REVIEW_RE.exec(String(op.id));
        if (me === null || !m || m[3] !== String(me)) return fail(res, 403, 'forbidden');
        if (op.op === 'delete') continue;
        const s = op.data && op.data.s;
        if (op.op !== 'set' || !Number.isInteger(s) || s < 1 || s > 5) return fail(res, 400, 'bad op');
        op.data = { s, text: String(op.data.text || '').trim().slice(0, 200) };
      }
      const by = me === null ? 'u:' + userId : me;
      for (const op of ops) {
        const col = op.col === 'images' ? 'images' : tcol(tripId, op.col), id = String(op.id);
        const existing = await db.get(col, id);
        if (existing && !visible(op.col, existing)) return fail(res, 403, 'forbidden');
        if (op.col === 'drops' && existing) {   // 글은 쓴 사람만 고치고 지움. 다른 사람은 자기 ♡ 와 [남기기] 표시만
          const mine = existing.by === by, keys = Object.keys(op.data || {});
          if (!mine && (op.op !== 'update' || !keys.every(k => k === 'kept' || k === 'keepImg' || (me !== null && k === 'h' + me)))) return fail(res, 403, 'forbidden');
          if (op.op === 'delete') {   // 글을 지우면 달린 댓글도 같이
            await delDrop(db, tripId, id, existing);
            if (!existing.to) for (const r of await db.all(col)) if (r.data.to === id) await delDrop(db, tripId, r.id, r.data);
            continue;
          }
        }
        if (op.op === 'delete') { await db.del(col, id); continue; }
        const data = (op.data && typeof op.data === 'object' && !Array.isArray(op.data)) ? op.data : {};
        if (PRIVATE_COLS.has(op.col)) {
          const next = op.op === 'update' ? { ...(existing || {}), ...data } : data;
          const o = ownerOf(next);
          if (o !== null && o !== me) return fail(res, 403, 'forbidden');
          if (me !== null && existing && ownerOf(existing) === null && o === me && existing.by !== undefined && existing.by !== me) return fail(res, 403, 'forbidden');
        }
        if (op.op === 'update') { if (!existing) return fail(res, 409, `missing ${op.col}/${id}`); await db.patch(col, id, { ...data, upd: Date.now() }); }
        else await db.put(col, id, { ...data, by: existing ? (existing.by ?? by) : by, upd: Date.now() });
      }
      return ok(res, { ts: Date.now() });
    }

    return fail(res, 400, 'unknown action');
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
}
const hearted = d => Object.keys(d).some(k => /^h\d+$/.test(k) && d[k]);
/* 사라질 때가 된 글과 거기 달린 댓글의 id. ♡ 가 하나라도 있으면 계속 남음 */
function oldDrops(drops) {
  const last = {}, old = [], end = Date.now() - DROP_DAYS * 864e5;
  for (const [id, d] of Object.entries(drops)) { const k = d.to || id; last[k] = Math.max(last[k] || 0, +d.upd || 0); }
  for (const [id, d] of Object.entries(drops)) { const k = d.to || id; if (last[k] < end && !(drops[k] && hearted(drops[k]))) old.push(id); }
  return old;
}
/* 던져둔 글 지우기. 사진은 다른 글로 옮기지 않았을 때만 같이 지움 */
async function delDrop(db, tripId, id, d) {
  await db.del(tcol(tripId, 'drops'), id);
  if (d.img && !d.keepImg && /^im-/.test(String(d.img))) await db.del('images', String(d.img));
}
function parseBody(b) {
  if (!b) return {};
  if (typeof b === 'string') { try { return JSON.parse(b); } catch (_) { return {}; } }
  return b;
}
