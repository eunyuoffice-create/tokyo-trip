// 영수증 사진 → 서버(Gemini)가 읽은 내용
import { api, ApiError } from '../api'
import type { ExpItem } from '../useList'

export type Usage = { n: number; quotaHit: boolean; resetAt: number }
type Raw = { store: string; storeKo: string; date: string; currency: string; items: { name: string; nameKo: string; qty: number; price: number }[]; total: number; cat: string; isReceipt: boolean; note: string }
export type Read = { isReceipt: boolean; title: string; amount: number; cur: string; day: string; cat: string; note: string; items: ExpItem[] }

export async function readReceipt(tripId: string, image: string): Promise<Read> {
  const { receipt: r } = await api<{ receipt: Raw }>('receipt', { tripId, image }, 40000)
  return { isReceipt: r.isReceipt, title: (r.storeKo || r.store).trim(), amount: r.total || 0, cur: r.currency, day: r.date, cat: r.cat, note: r.note,
    items: r.isReceipt ? r.items.map(x => ({ name: x.name, nameKo: x.nameKo, qty: x.qty || 1, price: x.price || 0, sel: true })) : [] }
}
export function receiptError(e: unknown): string {
  const x = e as ApiError
  if (x.code === 'quota') {
    const u = x.data?.usage as Usage | undefined
    return `오늘 영수증 자동 읽기 한도를 다 썼어요${u ? ` · ${new Date(u.resetAt).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}에 다시 돼요` : ''}`
  }
  return x.code === 'no_key' ? '서버에 영수증 읽기 키(GEMINI_API_KEY)가 없어요' : x.code === 'receipt' ? '영수증을 못 읽었어요. 직접 넣어주세요' : x.offline ? '연결이 느려서 못 읽었어요' : x.message || '실패했어요'
}
