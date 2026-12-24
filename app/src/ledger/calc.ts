// 정산 계산 (화면 없음). 기존 ledger.js 의 sharesOf·balances·flows·myTotals·autoCalc 와 같은 식 — 바꾸면 도쿄 잔액이 달라지니 주의
import type { Expense, ExpItem, Transfer } from '../useList'

const SYM: Record<string, string> = { JPY: '¥', KRW: '₩', CNY: 'CN¥', USD: '$', EUR: '€', TWD: 'NT$', THB: '฿', VND: '₫', HKD: 'HK$' }
const WHOLE = new Set(['JPY', 'KRW', 'VND'])   // 소수점 없는 통화
export const sym = (cur: string) => SYM[cur] || cur + ' '
export const eps = (cur: string) => WHOLE.has(cur) ? 0.5 : 0.005
export const round = (n: number, cur: string) => WHOLE.has(cur) ? Math.round(n) : Math.round(n * 100) / 100
export const fmt = (n: number, cur: string) => { const r = round(Math.abs(n), cur); return (n < 0 && r ? '-' : '') + sym(cur) + r.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) }
export const parseNum = (s: unknown) => { const v = parseFloat(String(s ?? '').replace(/[^\d.-]/g, '')); return isFinite(v) ? v : 0 }

export const ownerOf = (e: { owner?: number | null | string }) => e.owner === null || e.owner === undefined || e.owner === '' ? null : +e.owner
export const isShared = (e: Expense) => ownerOf(e) === null

/** 이 지출에서 사람마다의 몫 (n = 여행자 수) */
export function sharesOf(e: Expense, n: number): number[] {
  const out = new Array<number>(n).fill(0)
  if (!isShared(e)) { const o = ownerOf(e)!; if (o < n) out[o] = e.amount; return out }
  const parts = (e.parts?.length ? e.parts : out.map((_, i) => i)).filter(i => i < n)
  if (e.custom && typeof e.custom === 'object') {   // 직접 나눔: 남거나 모자란 돈은 첫 사람에게
    parts.forEach(i => { out[i] = +e.custom![i] || 0 })
    const rest = e.amount - out.reduce((a, b) => a + b, 0)
    if (Math.abs(rest) > 0.001 && parts.length) out[parts[0]] += rest
    return out
  }
  parts.forEach(i => { out[i] = e.amount / parts.length })
  return out
}
/** 통화별 잔액: + 받을 돈, - 줄 돈. 정산 완료한 지출과 닫힌 송금은 빠짐 */
export function balances(expenses: Expense[], transfers: Transfer[], cur: string, n: number): number[] {
  const b = new Array<number>(n).fill(0)
  expenses.filter(e => isShared(e) && e.cur === cur && !e.settled).forEach(e => { if (e.payer < n) b[e.payer] += e.amount; sharesOf(e, n).forEach((s, i) => { b[i] -= s }) })
  openTransfers(transfers, cur).forEach(t => { if (t.from < n) b[t.from] += t.amount; if (t.to < n) b[t.to] -= t.amount })
  return b
}
export const openTransfers = (ts: Transfer[], cur: string) => ts.filter(t => t.cur === cur && t.kind !== 'settle' && !t.closed)

export type Flow = { from: number; to: number; amount: number; cur: string }
/** 누가 누구에게 얼마 (많이 받을 사람 ← 많이 줄 사람부터) */
export function flows(b: number[], cur: string): Flow[] {
  const z = eps(cur)
  const cred = b.map((v, i) => ({ i, v })).filter(x => x.v > z).sort((a, c) => c.v - a.v)
  const debt = b.map((v, i) => ({ i, v: -v })).filter(x => x.v > z).sort((a, c) => c.v - a.v)
  const out: Flow[] = []; let ci = 0, di = 0
  while (ci < cred.length && di < debt.length) {
    const m = Math.min(cred[ci].v, debt[di].v); out.push({ from: debt[di].i, to: cred[ci].i, amount: m, cur })
    cred[ci].v -= m; debt[di].v -= m; if (cred[ci].v < z) ci++; if (debt[di].v < z) di++
  }
  return out
}

/* 품목 합산 = 영수증 품목 몫 + 직접 넣은 품목(man).
   영수증 품목은 실제 낸 합계가 기준: 다 고르면 합계 그대로, 일부를 빼면 가격 비율만큼 합계에서 뺌(세금·쿠폰도 같이) */
const on = (x: ExpItem) => x.sel !== false
const sum = (a: ExpItem[]) => a.reduce((t, x) => t + (+x.price || 0), 0)
export function autoCalc(items: ExpItem[], rcTotal: number): number {
  const rc = items.filter(x => !x.man), man = sum(items.filter(x => x.man && on(x)))
  if (!rc.length) return man
  const all = sum(rc), sel = sum(rc.filter(on)); if (!(rcTotal > 0)) return sel + man
  return (rc.every(on) ? rcTotal : all > 0 ? rcTotal * sel / all : rc.some(on) ? rcTotal : 0) + man
}
/** 품목 합이 영수증 합계와 크게 다르면(합계를 잘못 읽었을 수 있음) 품목 합, 아니면 null */
export function rcMismatch(items: ExpItem[], rcTotal: number): number | null {
  const all = sum(items.filter(x => !x.man)); if (!(rcTotal > 0 && all > 0)) return null
  const r = rcTotal / all; return r < 0.7 || r > 1.4 ? all : null
}
/** 상품 바로 아래 붙은 할인 줄(가격이 마이너스)들. 쿠폰·포인트 같은 전체 할인은 제외 */
const WIDE = /クーポン|coupon|쿠폰|ポイント|포인트|会計|合計|総額|全品|전체|まとめ/i
export function attached(items: ExpItem[], i: number): number[] {
  const out: number[] = []; if (items[i].price < 0) return out
  for (let k = i + 1; k < items.length && items[k].price < 0 && !WIDE.test(items[k].name + ' ' + items[k].nameKo); k++) out.push(k)
  return out
}
