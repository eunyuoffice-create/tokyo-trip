import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/* 아래에서 올라오는 시트 (PC 는 가운데 모달). 바깥을 누르거나 Esc 로 닫힘 */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape' || (e.target as Element).closest?.('input,textarea,select') || [...document.querySelectorAll('.sheet-ov')].pop() !== box.current) return; e.stopImmediatePropagation(); onClose() }   // 겹쳐 있으면 맨 위 창만. 글 쓰는 중에는 안 닫음
    document.addEventListener('keydown', onKey, true)   // 창 안에서 누른 키는 위로 안 올라오므로(아래 stopPropagation) 먼저 받음
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey, true); document.body.style.overflow = prev }
  }, [onClose])
  return createPortal(
    // 포털이어도 React 이벤트는 부모 컴포넌트로 올라가므로(카드 안에서 연 시트), 끌기 감지가 시트 안 누름을 받지 않게 막음
    <div ref={box} className="sheet-ov" onMouseDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose() }}
      onPointerDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-h"><h2>{title}</h2><button type="button" className="btn ghost sm" onClick={onClose}>닫기</button></div>
        <div className="sheet-b">{children}</div>
        {footer && <div className="sheet-f">{footer}</div>}
      </div>
    </div>, document.body)
}

/* 가운데 알림창 (브라우저 alert 대신) */
export function AlertBox({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return createPortal(<div className="alert-ov" onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
    <div className="alert" role="alertdialog" aria-modal="true" aria-label={title}><b>{title}</b><p>{children}</p><button type="button" className="btn primary" autoFocus onClick={onClose}>확인</button></div>
  </div>, document.body)
}

/* 두 번 눌러야 실행 (삭제 등). 브라우저 확인창 대신 */
export function ArmButton({ label, armedLabel, onConfirm, className = 'btn danger' }: { label: string; armedLabel: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false)
  const t = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(t.current), [])
  return <button type="button" className={className + (armed ? ' armed' : '')} onClick={() => {
    if (armed) { clearTimeout(t.current); onConfirm(); return }
    setArmed(true); t.current = window.setTimeout(() => setArmed(false), 3000)
  }}>{armed ? armedLabel : label}</button>
}

/* 토스트 */
const ToastCtx = createContext<(msg: string, undo?: () => void) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('')
  const [undo, setUndo] = useState<(() => void) | null>(null)
  const t = useRef<number | undefined>(undefined)
  const show = useCallback((m: string, u?: () => void) => { setMsg(m); setUndo(() => u || null); clearTimeout(t.current); t.current = window.setTimeout(() => setMsg(''), u ? 7000 : 2600) }, [])
  return <ToastCtx.Provider value={show}>{children}{msg && createPortal(<div className="toast" role="status">{msg}{undo && <button type="button" onClick={() => { setMsg(''); undo() }}>되돌리기</button>}</div>, document.body)}</ToastCtx.Provider>
}
