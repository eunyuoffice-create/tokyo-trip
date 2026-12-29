import { useEffect } from 'react'

/** 아래로 내리면 추가 버튼 줄과 던져두기 버튼을 숨기고, 올리면 다시 보여 줌 (맨 위·맨 아래에서는 항상 보임). 화면을 다시 그리지 않게 <html> 의 클래스로만 */
export function useBarHide(key: string) {
  useEffect(() => {
    const root = document.documentElement, show = () => root.classList.remove('bar-off')
    let from = window.scrollY, last = from
    const on = () => {
      const y = window.scrollY, max = root.scrollHeight - window.innerHeight
      if (y < 40 || y > max - 40) { show(); from = last = y; return }
      if ((y - last) * (last - from) < 0) from = last   // 방향이 바뀐 곳부터 다시 잼
      last = y
      if (y - from > 24) root.classList.add('bar-off'); else if (from - y > 12) show()
    }
    show(); window.addEventListener('scroll', on, { passive: true })
    return () => { window.removeEventListener('scroll', on); show() }
  }, [key])
}
