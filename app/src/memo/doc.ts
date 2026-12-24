import type { Block, Memo } from '../useList'

/** 여행 정보: 옛 모양(list/text)도 문서(doc) 모양으로 */
export function infoDocOf(m: Memo): Memo {
  if (m.type === 'doc' || m.type === 'flight' || m.type === 'hotel') return m
  if (m.type === 'list' || (!m.type && m.items)) return { ...m, type: 'doc', cover: (m.images || [])[0] || '', links: m.links || [],
    blocks: (m.items || []).map(it => ({ k: 'item', id: it.id, title: it.text, desc: '', img: it.img || '', link: null, done: !!it.done }) as Block) }
  return { ...m, type: 'doc', cover: (m.images || [])[0] || '', links: m.links || [], blocks: [], body: m.body || '' }
}
