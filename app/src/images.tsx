// 사진: 기존 사이트와 같은 images 컬렉션(data URL). 올릴 때 1280px·WebP(안 되면 JPEG)·~400KB 로 줄임.
// 보여 줄 때는 action:'image' 로 받고, 브라우저 Cache Storage 에 넣어 두어 오프라인에서도 보이게.
import { useEffect, useState } from 'react'
import { api } from './api'
import { isDemo } from './demo'
import { send } from './outbox'
import { newId } from './useTrip'

const mem = new Map<string, string>()
const CACHE = 'v2-images'
const ckey = (id: string) => '/__img/' + encodeURIComponent(id)

export async function imageSrc(id: string): Promise<string> {
  if (mem.has(id)) return mem.get(id)!
  try { const c = await caches.open(CACHE); const r = await c.match(ckey(id)); if (r) { const s = await r.text(); mem.set(id, s); return s } } catch { /* Cache Storage 없음 */ }
  const j = await api<{ data: string }>('image', { id })
  mem.set(id, j.data)
  try { const c = await caches.open(CACHE); await c.put(ckey(id), new Response(j.data)) } catch { /* */ }
  return j.data
}

// 'img/…'(사이트에 같이 올라간 사진 파일)·http·data: 는 그대로 주소로, 나머지는 images 컬렉션 id
const isPath = (ref: string) => /^(img\/|\/img\/|https?:|data:)/.test(ref)
export function Img({ id, className, onClick, fallback }: { id: string; className?: string; fallback?: string; onClick?: (src: string) => void }) {
  const direct = isPath(id) ? (id.startsWith('img/') ? '/' + id : id).replace(/\.t$/, '') : ''   // 파일 사진은 작은 사진(.t)이 따로 없음
  const [src, setSrc] = useState(direct || mem.get(id) || '')
  useEffect(() => { let ok = true; if (!src && !direct) imageSrc(id).catch(e => { if (fallback) return imageSrc(fallback); throw e }).then(s => ok && setSrc(s)).catch(() => {}); return () => { ok = false } }, [id, src, direct, fallback])
  return src ? <img className={className} src={src} alt="" loading="lazy" onClick={onClick ? () => onClick(src) : undefined} /> : <span className={(className || '') + ' img-ph'} />
}

function resize(file: File, max = 1280): Promise<{ data: string; w: number; h: number }> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const im = new Image()
    im.onload = () => {
      const r = Math.min(1, max / Math.max(im.width, im.height)); const w = Math.round(im.width * r), h = Math.round(im.height * r)
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(im, 0, 0, w, h)
      const enc = (type: string, q: number) => { const d = c.toDataURL(type, q); return d.startsWith('data:' + type) ? d : null }
      let q = 0.8; let d = enc('image/webp', q) || enc('image/jpeg', q)!; const type = d.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
      while (d.length > 420000 && q > 0.4) { q -= 0.12; d = enc(type, q)! }
      URL.revokeObjectURL(url)
      if (d.length > 580000 && max > 400) { resize(file, Math.round(max * .75)).then(res, rej); return }   // 서버 한도(60만 자) 안으로
      res({ data: d, w, h })
    }
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이미지를 열 수 없어요')) }
    im.src = url
  })
}

/** 사진 한 장 고르기 (camera 면 카메라 바로). 취소하면 null */
export function pickFile(camera: boolean): Promise<File | null> {
  return new Promise(resolve => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; if (camera) inp.setAttribute('capture', 'environment'); inp.style.display = 'none'
    document.body.appendChild(inp)
    const done = (f: File | null) => { inp.remove(); resolve(f) }
    inp.onchange = () => done(inp.files?.[0] || null); inp.oncancel = () => done(null); inp.click()
  })
}
/** 영수증 사진: 원본(1600px)과 목록용 작은 사진(<id>.t)을 같이 저장 */
/** 여러 장 고르기 (결제 앱 캡처). 저장하지 않음 */
export function pickFiles(max: number): Promise<File[]> {
  return new Promise(resolve => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.style.display = 'none'
    document.body.appendChild(inp)
    const done = (fs: File[]) => { inp.remove(); resolve(fs.slice(0, max)) }
    inp.onchange = () => done([...(inp.files || [])]); inp.oncancel = () => done([]); inp.click()
  })
}
/** 캡처를 읽기 좋은 크기로. 길게 이어 붙인 캡처는 글자가 뭉개지지 않게 조금씩 겹쳐 나눔 */
export function shotTiles(file: File): Promise<string[]> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image()
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이미지를 열 수 없어요')) }
    im.onload = () => {
      const W = im.width, H = im.height, tall = H > W * 2.6, h = tall ? Math.round(W * 2) : H, stepY = tall ? Math.round(W * 1.7) : H, out: string[] = []
      for (let y = 0; out.length < 8; y += stepY) {
        const top = Math.max(0, Math.min(y, H - h)), r = Math.min(1, 1600 / Math.max(W, h)), c = document.createElement('canvas'); c.width = Math.round(W * r); c.height = Math.round(h * r)
        c.getContext('2d')!.drawImage(im, 0, top, W, h, 0, 0, c.width, c.height); out.push(c.toDataURL('image/jpeg', .82))
        if (top + h >= H) break
      }
      URL.revokeObjectURL(url); res(out)
    }
    im.src = url
  })
}
export async function uploadReceipt(tripId: string, file: File) {
  const [r, t] = await Promise.all([resize(file, 1600), resize(file, 240)]); const id = 'im-' + newId()
  mem.set(id, r.data); mem.set(id + '.t', t.data)
  if (!isDemo(tripId)) try { const c = await caches.open(CACHE); await c.put(ckey(id), new Response(r.data)); await c.put(ckey(id + '.t'), new Response(t.data)) } catch { /* */ }
  const how = await send(tripId, [{ op: 'set', col: 'images', id, data: { ...r, kind: 'receipt' } }, { op: 'set', col: 'images', id: id + '.t', data: { data: t.data, kind: 'thumb' } }])
  return { id, data: r.data, queued: how === 'queued' }
}
export const dropReceipt = (tripId: string, id: string) => { send(tripId, [id, id + '.t'].map(x => ({ op: 'delete' as const, col: 'images', id: x }))).catch(() => {}) }

/** 사진 고르기 → 줄여서 저장(오프라인이면 대기열) → id 목록 */
export function pickImages(tripId: string, max: number): Promise<string[]> {
  return new Promise(resolve => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = max > 1; inp.style.display = 'none'
    document.body.appendChild(inp)
    inp.onchange = async () => {
      const files = [...(inp.files || [])].slice(0, max); inp.remove(); const ids: string[] = []
      for (const f of files) {
        try { const { data, w, h } = await resize(f); const id = 'im-' + newId(); mem.set(id, data); await send(tripId, [{ op: 'set', col: 'images', id, data: { data, w, h } }]); ids.push(id) }
        catch { /* 한 장 실패는 건너뜀 */ }
      }
      resolve(ids)
    }
    inp.click()
  })
}
