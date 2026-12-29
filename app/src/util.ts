import type { PlanItem, Route } from './api'
const W = ['일', '월', '화', '수', '목', '금', '토']
export const weekday = (d: string) => W[new Date(d + 'T00:00:00').getDay()]
export const md = (d: string) => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : ''
export function dateRange(a: string, b: string) {
  if (!a) return '날짜 미정'
  const y = a.slice(0, 4)
  return `${y}. ${md(a)} (${weekday(a)})` + (b && b !== a ? ` ~ ${md(b)} (${weekday(b)})` : '')
}
export function dday(start: string, end: string, today: string) {
  if (!start) return ''
  const days = Math.round((Date.parse(start) - Date.parse(today)) / 864e5)
  if (days > 0) return `D-${days}`
  if (end && today <= end) return '여행 중'
  return ''
}
export const mapUrl = (q: string) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q)
export const dirUrl = (f: string, t: string, mode = 'transit') =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(f)}&destination=${encodeURIComponent(t)}&travelmode=${mode}`

/** 우리가 만든 구글맵 검색 주소면 검색어를 꺼냄 */
export function mapQuery(u?: string) { try { const x = new URL(u || ''); return /(^|\.)google\.com$/.test(x.hostname) && x.pathname.startsWith('/maps/search') ? x.searchParams.get('query') || '' : '' } catch { return '' } }
export const routesOf = (it: PlanItem): Route[] => it.r ? (Array.isArray(it.r) ? it.r : [it.r]) : []
/** 여러 곳을 순서대로 잇는 구글맵 길찾기. 경유지는 휴대폰 브라우저에서 3곳까지라 5곳씩 나눔 (이어지는 곳은 겹침). 대중교통은 경유지를 못 써서 이동수단은 안 정함 */
export function dayUrls(qs: string[]) {
  const xs = qs.filter((q, i) => q !== qs[i - 1]), out: string[] = [], e = encodeURIComponent
  for (let i = 0; i < xs.length - 1; i += 4) { const p = xs.slice(i, i + 5), mid = p.slice(1, -1); out.push(`https://www.google.com/maps/dir/?api=1&origin=${e(p[0])}&destination=${e(p[p.length - 1])}` + (mid.length ? '&waypoints=' + e(mid.join('|')) : '')) }
  return out
}

/* ---------- 중국 ---------- */
/** 구글맵에서 복사해 온 주소인가 (검색어를 알 수 없는 짧은 주소 포함) */
export function isGmap(u?: string) { try { const x = new URL(u || ''); return x.hostname === 'maps.app.goo.gl' || (/(^|\.)google\.[a-z.]+$/.test(x.hostname) && x.pathname.startsWith('/maps')) } catch { return false } }
/** '시위안쥐 (玺源居涮肉)' → '玺源居涮肉' */
export const hanIn = (n?: string) => ((n || '').match(/\(([^)]*[\u4e00-\u9fff][^)]*)\)/) || [])[1] || ''
export const hasHan = (s?: string) => /[\u4e00-\u9fff]/.test(s || '')
const CN: [RegExp, string][] = [[/베이징|북경|北京/, '110000'], [/상하이|상해|上海/, '310000'], [/톈진|텐진|천진|天津/, '120000'], [/충칭|중경|重庆/, '500000'], [/칭다오|청도시|青岛/, '370200'], [/광저우|广州/, '440100'], [/선전|심천|深圳/, '440300'],
  [/청두|성도|成都/, '510100'], [/시안|서안|西安/, '610100'], [/항저우|항주|杭州/, '330100'], [/쑤저우|소주|苏州/, '320500'], [/난징|남경|南京/, '320100'], [/다롄|대련|大连/, '210200'], [/하얼빈|哈尔滨/, '230100'], [/장자제|장가계|张家界/, '430800'],
  [/샤먼|하문|厦门/, '350200'], [/구이린|계림|桂林/, '450300'], [/싼야|三亚/, '460200'], [/쿤밍|昆明/, '530100'], [/옌타이|연태|烟台/, '370600'], [/웨이하이|위해|威海/, '371000']]
const cityCode = (city: string) => CN.find(([re]) => re.test(city))?.[1] || ''
const cityZh = (city: string) => CN.find(([re]) => re.test(city))?.[0].source.split('|').pop() || ''
/** 구글맵용 검색어: 중국은 도시 이름을 붙임 (故宫博物院 만 찾으면 타이베이가 나옴) */
export const googleQ = (q: string, m: { cn: boolean; city: string }) => { const z = m.cn ? cityZh(m.city) : ''; return z && !q.includes(z) ? z + ' ' + q : q }
export const isChina = (t: { city?: string; country?: string; currency?: string }) => t.currency === 'CNY' || /중국|中国|china/i.test(t.country || '') || !!cityCode(t.city || '')
/** 고덕지도 검색. 휴대폰에서는 앱이 열리고, 앱이 없으면 내려받기 화면이 나옴 */
export const amapUrl = (q: string, city = '') => { const c = cityCode(city); return `https://uri.amap.com/search?keyword=${encodeURIComponent(q)}${c ? '&city=' + c : ''}&view=map&src=trip&callnative=1` }

/* 기기 시간 기준 오늘 (toISOString 은 UTC 라 한국·일본 오전 9시 전엔 어제가 됨) */
export function todayLocal() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
