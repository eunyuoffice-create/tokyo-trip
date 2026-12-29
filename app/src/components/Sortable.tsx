// 카드를 길게(0.35초) 눌러 끌어서 순서 바꾸기. 짧게 누르거나 바로 움직이면 평소대로(펼치기·스크롤).
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, type SortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useCallback, type ReactNode } from 'react'

/* 한 줄로 쌓인 목록인가 (넓은 화면의 맛집·갈 곳은 여러 칸) */
const oneCol = (rs: { left: number }[]) => rs.every(r => Math.abs(r.left - rs[0].left) < 4)
/** 어느 카드 자리로 갈지. 가운데끼리의 거리로 고르면(closestCenter) 펼친 긴 카드와는 아무리 끌어도 안 바뀌므로, 손가락이 그 카드에 닿거나 끄는 카드의 끝이 그 카드 가운데를 넘으면 바꿈 */
export const overCard: CollisionDetection = args => {
  const { active, collisionRect: box, droppableRects, droppableContainers, pointerCoordinates: at } = args
  const rects = droppableContainers.flatMap(c => { const r = droppableRects.get(c.id); return r ? [{ id: c.id, r }] : [] }), own = rects.find(x => x.id === active.id)?.r
  if (!at || !own) return closestCenter(args)   // 키보드로 옮길 때
  if (!oneCol(rects.map(x => x.r))) { const hit = pointerWithin(args); return hit.length ? hit : closestCenter(args) }
  const mid = (r: { top: number; height: number }) => r.top + r.height / 2
  const down = rects.filter(({ r }) => r.top > own.top && (at.y > r.top || box.bottom > mid(r))).sort((a, b) => b.r.top - a.r.top)[0]
  const up = rects.filter(({ r }) => r.top < own.top && (at.y < r.bottom || box.top < mid(r))).sort((a, b) => a.r.top - b.r.top)[0]
  return [{ id: (box.top >= own.top ? down : up)?.id ?? active.id }]
}
const strategy: SortingStrategy = a => (oneCol(a.rects.filter(Boolean)) ? verticalListSortingStrategy : rectSortingStrategy)(a)

export function SortableList({ ids, onReorder, children }: { ids: string[]; onReorder: (ids: string[]) => void; children: ReactNode }) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 350, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  function end(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = ids.indexOf(String(active.id)), to = ids.indexOf(String(over.id))
    if (from >= 0 && to >= 0) onReorder(arrayMove(ids, from, to))
  }
  return <DndContext sensors={sensors} collisionDetection={overCard} onDragStart={() => { try { navigator.vibrate?.(12) } catch { /* */ } }} onDragEnd={end}>
    <SortableContext items={ids} strategy={strategy}>{children}</SortableContext>
  </DndContext>
}

export function SortableItem({ id, disabled, className, children }: { id: string; disabled?: boolean; className?: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled })
  const ref = useCallback((e: HTMLElement | null) => { setNodeRef(e); setActivatorNodeRef(e) }, [setNodeRef, setActivatorNodeRef])   // 카드 안 버튼의 Enter·스페이스를 끌기가 가로채지 않게
  return <div ref={ref} className={(className || '') + (isDragging ? ' dragging' : '') + (disabled ? '' : ' sortable')}
    style={{ transform: CSS.Translate.toString(transform), transition }} {...attributes} {...listeners} tabIndex={-1}>
    {children}
  </div>
}
