// 메모 글 서식 (기존 사이트 bodyHtml/mdLinks 와 같은 규칙):
//   [이름](https://…) 링크 버튼 · 주소 자동 링크 · **굵게** · !!빨강!!
//   줄 맨 앞 '## ' 소제목 · '- ' 점 목록 · 빈 줄 문단
import type { ReactNode } from 'react'

function emph(t: string, key: string): ReactNode[] {
  const out: ReactNode[] = []; const re = /\*\*([^*\n]{1,80}?)\*\*|!!([^!\n]{1,60}?)!!/g; let m: RegExpExecArray | null; let last = 0; let i = 0
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index))
    out.push(m[1] !== undefined ? <b key={key + 'b' + i++} className="em">{m[1]}</b> : <span key={key + 'r' + i++} className="red">{m[2]}</span>)
    last = m.index + m[0].length
  }
  if (last < t.length) out.push(t.slice(last))
  return out
}
function linkify(t: string, key: string): ReactNode[] {
  const out: ReactNode[] = []; const re = /(https?:\/\/[^\s<>"']+?)([.,)!?]*)(?=\s|$)/g; let m: RegExpExecArray | null; let last = 0; let i = 0
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(...emph(t.slice(last, m.index), key + 'e' + i))
    out.push(<a key={key + 'u' + i++} href={m[1]} target="_blank" rel="noreferrer" className="lnk">{m[1].replace(/^https?:\/\//, '').slice(0, 40)}</a>)
    if (m[2]) out.push(m[2])
    last = m.index + m[0].length
  }
  if (last < t.length) out.push(...emph(t.slice(last), key + 'e' + i))
  return out
}
/** 한 줄 안의 서식 */
export function Inline({ text }: { text: string }) {
  const out: ReactNode[] = []; const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g; let m: RegExpExecArray | null; let last = 0; let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(...linkify(text.slice(last, m.index), 's' + i))
    out.push(<a key={'m' + i++} href={m[2]} target="_blank" rel="noreferrer" className="lnkx">{m[1]} ↗</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(...linkify(text.slice(last), 'z'))
  return <>{out}</>
}
/** 여러 줄 글 (글 메모 본문) */
export function Body({ text }: { text: string }) {
  const out: ReactNode[] = []; let ul: ReactNode[] = []
  const close = (k: number) => { if (ul.length) { out.push(<ul key={'ul' + k} className="mul">{ul}</ul>); ul = [] } }
  String(text || '').split('\n').forEach((l, i) => {
    const s = l.trim(); let m: RegExpMatchArray | null
    if (!s) { close(i); out.push(<div key={i} className="mbr" />); return }
    if ((m = s.match(/^##\s*(.+)/))) { close(i); out.push(<div key={i} className="mh2"><Inline text={m[1]} /></div>); return }
    if ((m = s.match(/^[-•]\s+(.+)/))) { ul.push(<li key={i}><Inline text={m[1]} /></li>); return }
    close(i); out.push(<div key={i} className="mp"><Inline text={s} /></div>)
  })
  close(-1)
  return <div className="mbody">{out}</div>
}
export function LinkBtns({ links }: { links?: { l: string; u: string }[] }) {
  const ls = (links || []).filter(x => x && x.u)
  if (!ls.length) return null
  return <div className="links">{ls.map((x, i) => <a key={i} className="btn sm" href={x.u} target="_blank" rel="noreferrer">{x.l || x.u.replace(/^https?:\/\//, '').slice(0, 28)} ↗</a>)}</div>
}
export const FormatHelp = () => (
  <details className="fhelp"><summary>글씨 꾸미기 · 서식 도움말</summary>
    <div><code>**굵게**</code> → <b>굵게</b></div>
    <div><code>!!빨강!!</code> → <span className="red">빨강</span></div>
    <div><code>## 소제목</code> → 줄 맨 앞에 쓰면 작은 제목</div>
    <div><code>- 항목</code> → 줄 맨 앞에 쓰면 점 목록</div>
    <div><code>[이름](https://…)</code> → 링크 버튼. 주소만 써도 자동 링크</div>
    <div><code>빈 줄</code> → 문단 나누기</div>
  </details>
)
export async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return true } catch { /* 아래 방법 */ }
  try {
    const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length); const ok = document.execCommand('copy'); ta.remove(); return ok
  } catch { return false }
}
