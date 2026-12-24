// 여행 여러 개 API (React 앱용) — POST /api/v2  { action, token?, tripId?, ... }
// 기존 /api/ledger(도쿄 단일 여행)는 그대로 두고, 같은 ledger_docs 테이블을 다른 컬렉션 이름으로 쓴다.
//
// 저장 구조 (ledger_docs.col / id)
//   sys/auth            { secret }                      토큰 서명 키 (도쿄 이전 시 settings/trip.secret 을 그대로 써서 기존 비밀번호 유지)
//   users/<userId>      { name, pinHash, admin }        관리자가 등록. 관리자는 여행 멤버가 아니어도 모든 여행을 보고 고침
//   trips/<tripId>      { title, city, country, start, end, members:[userId], out:[userId], currency, rateManual, cover }
//                       out = 여행에서 뺀 사람. members 자리는 남겨 두고(번호가 밀리면 지출·메모의 사람이 뒤바뀜) 접속만 막음
//   t:<tripId>:<col>    plan / food / places / meta / memos / expenses / transfers
//   images/<id>         사진 (모든 여행 공용, id 는 무작위)
//
// 여행 안에서 '나'(me)는 trip.members 안의 순서 번호. 지출의 payer/parts/owner, 메모의 owner 가 이 번호라서
// 도쿄 데이터를 그대로 옮겨도 뜻이 같다. 관리자가 멤버가 아니면 me = null (개인 항목은 안 보임, 공용만).
//
// actions
//   ping                                    → { ok, db, envNames }
//   users                                   → { users:[{id,name}] }          첫 화면(/) 이름 목록. 사이트 입장 비밀번호 쿠키 필요
//   tripLogin {tripId}                      → { trip:{title,start,end}, users:[{id,name}] }  초대 링크(/t/<id>)의 로그인 화면. 그 여행 멤버만. 공개
//   bootstrap {sitePw, name, pin}           → 사용자가 하나도 없을 때 첫 관리자 만들기
//   login     {userId, pin}                 → { token, user }   여러 번 틀리면 'locked' (TRIES)
//   me        (token)                       → { user, trips:[요약] }
//   content   (token) {tripId, v?}          → { trip, me, v, plan, food, places, meta } | { unchanged }
//   list      (token) {tripId, v?}          → { me, v, expenses, transfers, memos, meta } | { unchanged }
//   write     (token) {tripId, ops:[{op, col, id, data}]}   col: 여행 컬렉션 또는 'images'
//   rate      (token) {tripId, rate}        → 환율 직접 정하기 (현지 통화 1 = 몇 원). 0 이면 자동
//   receipt   (token) {tripId, image}       → { receipt, usage }   영수증 읽기.  usage (token) {tripId} → { usage }
//   admin.createUser  (관리자) {name, pin, admin?}
//   admin.setPin      (관리자) {userId, pin}
//   admin.saveTrip    (관리자) {trip:{id?, title, city, country, start, end, members, currency}}   members = 지금 같이 가는 사람. 빠진 사람은 out 으로
//   admin.deleteTrip  (관리자) {tripId}   → 여행 문서만 지움 (내용은 남김, 실수 복구용)
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { store, dbEnvNames, hasDbUrl, dbHost } from './_lib/store.js';
import { readReceipt, usageOf, bumpUsage } from './_lib/receipt.js';
import { migrateLegacy } from './_lib/migrate.js';
export const config = { maxDuration: 30 };

const TRIP_COLS = new Set(['plan', 'food', 'places', 'meta', 'memos', 'expenses', 'transfers']);
const CONTENT_COLS = ['plan', 'food', 'places', 'meta'];
const LIST_COLS = ['expenses', 'transfers', 'memos', 'meta'];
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
const pubUser = (id, u) => ({ id, name: u.name, admin: !!u.admin });
const pinOk = pin => /^\d{4,8}$/.test(String(pin || ''));
const rateOf = t => ({ value: +t.rateManual > 0 ? +t.rateManual : (t.rateAuto && +t.rateAuto.value) || null, manual: +t.rateManual > 0, date: (t.rateAuto && t.rateAuto.date) || '' });
/** 여행 하나. 지운 여행(deleted)은 없는 것으로 */
async function liveTrip(db, id) { const t = KEY_RE.test(id) && await db.get('trips', id); return t && !t.deleted ? t : null; }
/** 지금 이 여행에 있는 사람인가 (뺀 사람은 아님) */
const isIn = (t, uid) => (t.members || []).includes(uid) && !(t.out || []).includes(uid);
function pubTrip(id, t, users) {
  return { id, title: t.title || '', city: t.city || '', country: t.country || '', start: t.start || '', end: t.end || '',
    currency: t.currency || 'KRW', rate: +t.rateManual > 0 ? +t.rateManual : (t.rateAuto && +t.rateAuto.value) || null, cover: t.cover || '',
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

    // 초대 링크로 연 로그인 화면: 여행 이름과 그 여행 멤버만
    if (action === 'tripLogin') {
      const id = String(body.tripId || ''), t = await liveTrip(db, id);
      if (!t) return fail(res, 404, 'no_trip');
      const p = pubTrip(id, t, await usersMap(db));
      return ok(res, { trip: { title: p.title, start: p.start, end: p.end }, users: p.members.filter(m => !m.out) });
    }

    if (['users', 'migrateLegacy', 'bootstrap'].includes(action) && !gateOk(req)) return fail(res, 401, 'gate');
    if (action === 'users') {
      const users = await usersMap(db);
      const list = Object.entries(users).map(([id, u]) => ({ id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      // 아직 아무도 없고 옛 도쿄 데이터가 있으면 '가져오기'를 보여 줄 수 있게 멤버 이름만 알려 줌
      let legacy;
      if (!list.length) { const t = await db.get('settings', 'trip'); if (t) legacy = (t.people || []).map(p => p.name); }
      return ok(res, { users: list, legacy });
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
      const id = String(body.userId || '');
      const u = KEY_RE.test(id) ? await db.get('users', id) : null;
      if (!u) return fail(res, 200, 'pin');
      for (const [k, ms, max] of TRIES) if (await db.hit('tries', id + ':' + k, ms) > max) return fail(res, 200, 'locked');   // 먼저 세고 나서 확인
      if (hashPin(secret, body.pin) !== u.pinHash) return fail(res, 200, 'pin');
      await clearTries(db, id);
      return ok(res, { token: makeToken(secret, id), user: pubUser(id, u) });
    }

    // ---- 여기부터 로그인 필요 ----
    const userId = readToken(secret, body.token);
    const user = userId && await db.get('users', userId);
    if (!user) return fail(res, 200, 'auth');
    const isAdmin = !!user.admin;

    // 사진 한 장 (id 는 무작위. <img> 로 바로 못 쓰니 data URL 로)
    if (action === 'image') {
      const doc = await db.get('images', String(body.id || ''));
      if (!doc) return fail(res, 404, 'not_found');
      return ok(res, { data: doc.data, w: doc.w, h: doc.h });
    }

    if (action === 'me') {
      const users = await usersMap(db);
      const all = await db.all('trips');
      const trips = all.filter(r => !r.data.deleted).filter(r => isAdmin || isIn(r.data, userId))
        .map(r => ({ ...pubTrip(r.id, r.data, users), joined: isIn(r.data, userId) }))
        .sort((a, b) => String(b.start).localeCompare(String(a.start)));
      return ok(res, { user: pubUser(userId, user), trips, users: isAdmin ? Object.entries(users).map(([id, u]) => pubUser(id, u)) : undefined,
        deletedTrips: isAdmin ? all.filter(r => r.data.deleted).sort((a, b) => b.data.deleted - a.data.deleted).map(r => pubTrip(r.id, r.data, users)) : undefined });
    }

    if (action.startsWith('admin.')) {
      if (!isAdmin) return fail(res, 403, 'forbidden');
      if (action === 'admin.createUser') {
        const name = String(body.name || '').trim().slice(0, 12);
        if (!name || !pinOk(body.pin)) return fail(res, 400, '이름과 4~8자리 숫자 비밀번호가 필요해요');
        const id = 'u-' + randomBytes(4).toString('hex');
        await db.put('users', id, { name, pinHash: hashPin(secret, body.pin), admin: !!body.admin, created: Date.now() });
        return ok(res, { user: { id, name, admin: !!body.admin } });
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
        const title = String(t.title || '').trim().slice(0, 40);
        if (!title) return fail(res, 400, '여행 이름이 필요해요');
        const users = await usersMap(db);
        const want = [...new Set((Array.isArray(t.members) ? t.members : []).map(String))].filter(m => users[m]);
        const prev = await db.get('trips', id);
        if ((t.id && !prev) || (prev && prev.deleted)) return fail(res, 404, '지운 여행이에요');   // 옛 화면에서 저장해도 되살아나지 않게
        // 멤버 순서 = 지출·메모의 번호. 있던 사람의 자리는 절대 안 바꾸고 새 사람만 뒤에. 빠진 사람은 out 에 넣어 접속만 막음 (다시 넣으면 원래 번호로)
        const had = (prev && prev.members) || [], members = [...had, ...want.filter(m => !had.includes(m))], out = had.filter(m => !want.includes(m));
        if (t.start && t.end && t.end < t.start) return fail(res, 400, '끝나는 날이 시작하는 날보다 빨라요');
        const next = { ...(prev || { created: Date.now() }), title, city: String(t.city || '').slice(0, 30), country: String(t.country || '').slice(0, 30),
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
    const tripId = String(body.tripId || '');
    const trip = await liveTrip(db, tripId);
    if (!trip) return fail(res, 404, 'no_trip');
    const idx = isIn(trip, userId) ? trip.members.indexOf(userId) : -1;
    if (idx < 0 && !isAdmin) return fail(res, 403, 'forbidden');
    const me = idx < 0 ? null : idx;
    const visible = (col, d) => !PRIVATE_COLS.has(col) || ownerOf(d) === null || (me !== null && ownerOf(d) === me);

    if (action === 'content') {
      const v = 'c' + await db.version([...CONTENT_COLS.map(c => tcol(tripId, c)), 'trips']);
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
    if (action === 'receipt') {
      if (!process.env.GEMINI_API_KEY) return fail(res, 200, 'no_key');
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image || ''));
      if (!m) return fail(res, 400, 'bad image');
      if (m[2].length > 2400000) return fail(res, 413, '사진이 너무 커요');
      try { const receipt = await readReceipt(m[1], m[2], [...new Set([trip.currency || 'KRW', 'KRW'])]); return ok(res, { receipt, usage: await bumpUsage(db) }); }
      catch (e) { const quota = !!(e && e.quota); return fail(res, 200, quota ? 'quota' : 'receipt', { usage: quota ? await bumpUsage(db, true) : await usageOf(db) }); }
    }

    if (action === 'list') {
      const t2 = await refreshRate(db, tripId, trip);
      const v = 'l' + me + ':' + await db.version(LIST_COLS.map(c => tcol(tripId, c)));
      if (body.v && body.v === v) return ok(res, { unchanged: true, v, me, rate: rateOf(t2) });
      const out = {};
      for (const col of LIST_COLS) { out[col] = {}; for (const r of await db.all(tcol(tripId, col))) if (visible(col, r.data)) out[col][r.id] = r.data; }
      return ok(res, { v, me, rate: rateOf(t2), ...out, ts: Date.now() });
    }

    if (action === 'write') {
      const ops = Array.isArray(body.ops) ? body.ops : [];
      if (!ops.length || ops.length > 50) return fail(res, 400, 'bad ops');
      for (const op of ops) if (!(TRIP_COLS.has(op.col) || op.col === 'images') || !ID_RE.test(String(op.id || '')) || !['set', 'update', 'delete'].includes(op.op)) return fail(res, 400, 'bad op');
      for (const op of ops) if (op.col === 'images' && op.data && typeof op.data.data === 'string' && op.data.data.length > 600000) return fail(res, 413, '사진이 너무 커요');
      const by = me === null ? 'u:' + userId : me;
      for (const op of ops) {
        const col = op.col === 'images' ? 'images' : tcol(tripId, op.col), id = String(op.id);
        const existing = await db.get(col, id);
        if (existing && !visible(op.col, existing)) return fail(res, 403, 'forbidden');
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
function parseBody(b) {
  if (!b) return {};
  if (typeof b === 'string') { try { return JSON.parse(b); } catch (_) { return {}; } }
  return b;
}
