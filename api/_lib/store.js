// 문서 저장소: 기본은 Neon(Postgres) ledger_docs 테이블 (Vercel 미리보기는 dbConfig 참고), LEDGER_FAKE=1 이면 로컬 JSON 파일(개발용)
let impl = null;

const isPg = v => /^postgres(ql)?:\/\//.test(v || '');
function prodUrl() {
  const env = process.env;
  for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'DATABASE_URL_UNPOOLED', 'POSTGRES_URL_NON_POOLING'])
    if (isPg(env[k])) return env[k];
  const keys = Object.keys(env).filter(k => !k.startsWith('PREVIEW_') && isPg(env[k]));
  return keys.length ? env[keys[0]] : '';
}
/* 어느 DB의 어느 테이블을 쓸지.
   운영·로컬: ledger_docs.
   Vercel 미리보기(2026-11-06): Neon 연동이 운영 DB 변수를 Preview 에도 넣어 두고 수정 불가라서,
     - PREVIEW_ 로 시작하는 postgres 변수(별도 DB)가 있으면 그 DB 의 ledger_docs
     - 없으면 운영 DB 의 **preview_docs** 테이블 (처음 한 번 ledger_docs 를 복사, 사진(images)은 복사 않고 원본에서 읽기만).
       미리보기 코드는 ledger_docs 에 절대 쓰지 않는다 (아래 neonStore 는 table 에만 씀, source 는 SELECT 만). */
function dbConfig() {
  const env = process.env;
  if (env.VERCEL_ENV === 'preview') {
    if (isPg(env.PREVIEW_DATABASE_URL)) return { url: env.PREVIEW_DATABASE_URL, table: 'ledger_docs' };
    const k = Object.keys(env).sort().find(k => k.startsWith('PREVIEW_') && isPg(env[k]));
    if (k) return { url: env[k], table: 'ledger_docs' };
    return { url: prodUrl(), table: 'preview_docs', source: 'ledger_docs' };
  }
  return { url: prodUrl(), table: 'ledger_docs' };
}
const dbUrl = () => dbConfig().url;
export function dbEnvNames() {
  return Object.keys(process.env).filter(k => /DATABASE|POSTGRES|NEON|PG/i.test(k)).sort();
}
// 어느 DB에 붙었는지 확인용 (호스트 이름·테이블만, 비밀번호 없음)
export function dbHost() { try { const c = dbConfig(); return new URL(c.url).hostname + ' / ' + c.table } catch (_) { return '' } }
export function hasDbUrl() { return !!dbUrl() || !!process.env.LEDGER_FAKE; }

async function neonStore() {
  const { url, table: T, source } = dbConfig();
  if (!url) throw new Error('DB 접속 정보(DATABASE_URL)가 없어요. Vercel → Storage에서 Neon을 이 프로젝트에 연결하고 Redeploy 하세요.');
  if (!/^(ledger|preview)_docs$/.test(T)) throw new Error('bad table');
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(url);
  const q = (text, params = []) => sql(text, params);   // 테이블 이름은 위에서 고정된 두 값 중 하나라 문자열로 넣어도 안전
  await q(`CREATE TABLE IF NOT EXISTS ${T} (
    col text NOT NULL, id text NOT NULL, data jsonb NOT NULL,
    updated timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (col, id))`);
  if (source) {   // 미리보기 테이블: 처음 한 번 운영 내용 복사 (사진 제외). 표시 행으로 한 번만
    const done = await q(`SELECT 1 FROM ${T} WHERE col = 'sys' AND id = 'preview-copied'`);
    if (!done.length) {
      await q(`INSERT INTO ${T} (col, id, data, updated) SELECT col, id, data, updated FROM ${source} WHERE col <> 'images' ON CONFLICT DO NOTHING`);
      await q(`INSERT INTO ${T} (col, id, data) VALUES ('sys', 'preview-copied', $1::jsonb) ON CONFLICT DO NOTHING`, [JSON.stringify({ at: Date.now() })]);
    }
  }
  return {
    async all(col) {
      const rows = col ? await q(`SELECT col, id, data FROM ${T} WHERE col = $1`, [col]) : await q(`SELECT col, id, data FROM ${T}`);
      return rows.map(r => ({ col: r.col, id: r.id, data: r.data }));
    },
    async allIn(cols) { return (await q(`SELECT col, id, data FROM ${T} WHERE col = ANY($1)`, [cols])).map(r => ({ col: r.col, id: r.id, data: r.data })); },
    async get(col, id) {
      const r = await q(`SELECT data FROM ${T} WHERE col = $1 AND id = $2`, [col, id]);
      if (r.length) return r[0].data;
      if (source && col === 'images') { const o = await q(`SELECT data FROM ${source} WHERE col = 'images' AND id = $1`, [id]); return o.length ? o[0].data : null; }   // 읽기만
      return null;
    },
    async put(col, id, data) {
      await q(`INSERT INTO ${T} (col, id, data) VALUES ($1, $2, $3::jsonb)
               ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data, updated = now()`, [col, id, JSON.stringify(data)]);
    },
    async patch(col, id, data) {
      const r = await q(`UPDATE ${T} SET data = data || $3::jsonb, updated = now() WHERE col = $1 AND id = $2 RETURNING id`, [col, id, JSON.stringify(data)]);
      return r.length > 0;
    },
    // 시도 횟수 +1 (한 문장이라 동시에 여러 번 눌러도 정확). windowMs 가 지났으면 1부터 다시. 돌려주는 값 = 이번까지의 횟수
    async hit(col, id, windowMs) {
      const now = Date.now();
      const r = await q(`INSERT INTO ${T} AS x (col, id, data) VALUES ($1, $2, jsonb_build_object('n', 1, 'at', $3::bigint))
        ON CONFLICT (col, id) DO UPDATE SET updated = now(), data = CASE WHEN (x.data->>'at')::bigint < $4::bigint THEN EXCLUDED.data
          ELSE jsonb_build_object('n', (x.data->>'n')::int + 1, 'at', (x.data->>'at')::bigint) END
        RETURNING (data->>'n')::int AS n`, [col, id, now, now - windowMs]);
      return r[0].n;
    },
    async del(col, id) { await q(`DELETE FROM ${T} WHERE col = $1 AND id = $2`, [col, id]); },
    // 변경 감지용 버전: 행 수 + 마지막 수정 시각 (삭제는 행 수로 잡힘). 내용은 안 읽어서 가볍다
    async version(cols) {
      const r = await q(`SELECT count(*)::int n, coalesce(max(updated), 'epoch')::text m FROM ${T} WHERE col = ANY($1)`, [cols]);
      return r[0].n + '|' + r[0].m;
    },
  };
}

async function fakeStore() {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const file = process.env.LEDGER_FAKE_FILE || fileURLToPath(new URL('../../dev/.data.json', import.meta.url)); // 경로에 한글이 있어도 동작
  let mem = {};
  try { mem = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { mem = {}; }
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(mem, null, 1)); } catch (_) {} };
  const key = (c, i) => c + '/' + i;
  const boot = Date.now().toString(36); const ver = {}; const bump = c => { ver[c] = (ver[c] || 0) + 1; };
  return {
    async all(col) { return Object.entries(mem).filter(([k]) => !col || k.startsWith(col + '/')).map(([k, data]) => ({ col: k.split('/')[0], id: k.slice(k.indexOf('/') + 1), data })); },
    async allIn(cols) { return (await Promise.all(cols.map(c => this.all(c)))).flat(); },
    async get(col, id) { return mem[key(col, id)] ?? null; },
    async put(col, id, data) { mem[key(col, id)] = data; bump(col); save(); },
    async patch(col, id, data) { const k = key(col, id); if (!(k in mem)) return false; mem[k] = { ...mem[k], ...data }; bump(col); save(); return true; },
    async hit(col, id, windowMs) {
      const k = key(col, id), p = mem[k], now = Date.now();
      mem[k] = p && p.at >= now - windowMs ? { n: p.n + 1, at: p.at } : { n: 1, at: now }; save(); return mem[k].n;
    },
    async del(col, id) { delete mem[key(col, id)]; bump(col); save(); },
    async version(cols) { return boot + '|' + cols.map(c => ver[c] || 0).join('.'); },
  };
}

export async function store() {
  if (!impl) impl = (process.env.LEDGER_FAKE ? fakeStore() : neonStore()).catch(e => { impl = null; throw e; });
  return impl;
}
