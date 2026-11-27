import { useEffect, useLayoutEffect, useState } from 'react'
import type { LedgerEntry } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'

type Settlement = { entry: LedgerEntry; fromName: string; toName: string; automatic: boolean; delay?: number }
type Point = { x: number; y: number }

export function useSettlementQueue() {
  const [queue, setQueue] = useState<Settlement[]>([])
  const [visibleId, setVisibleId] = useState('')
  const [postedId, setPostedId] = useState('')
  const next = queue[0]

  useEffect(() => {
    if (!next) return
    const id = next.entry.id
    const delay = next.delay ?? 0
    const show = window.setTimeout(() => setVisibleId(id), delay)
    const post = window.setTimeout(() => setPostedId(id), delay + 320)
    const complete = window.setTimeout(() => setQueue(items => items.filter(item => item.entry.id !== id)), delay + 1450)
    return () => {
      window.clearTimeout(show)
      window.clearTimeout(post)
      window.clearTimeout(complete)
    }
  }, [next])

  function enqueue(items: Settlement[]) {
    if (items.length) setQueue(current => [...current, ...items])
  }

  // 存档先原子提交。展示金额跟随每条箭头的动画抵达，随后与实际余额一致。
  function displayedBalance(playerId: string, actual: number) {
    return queue.reduceRight((balance, { entry }) => {
      if (entry.id === postedId) return balance
      if (entry.from === playerId) return balance + entry.amount
      if (entry.to === playerId) return balance - entry.amount
      return balance
    }, actual)
  }

  return {
    enqueue,
    clear: () => setQueue([]),
    queued: queue.length > 0,
    current: next?.entry.id === visibleId ? next : undefined,
    posted: next?.entry.id === postedId ? next.entry : undefined,
    displayedBalance,
  }
}

function accountPoint(accountId: string): Point | undefined {
  const node = [...document.querySelectorAll<HTMLElement>('[data-table-account]')]
    .find(card => card.dataset.tableAccount === accountId)
  if (!node) return
  const rect = node.getBoundingClientRect()
  if (rect.right < 8 || rect.left > window.innerWidth - 8 || rect.bottom < 8 || rect.top > window.innerHeight - 8) return
  return { x: rect.left + rect.width * .5, y: Math.max(20, Math.min(window.innerHeight - 20, rect.top + rect.height * .4)) }
}

export function SettlementArrow({ settlement }: { settlement: Settlement }) {
  const { entry, fromName, toName, automatic } = settlement
  const [line, setLine] = useState<{ start: Point; end: Point } | null>(null)
  useLayoutEffect(() => {
    function measure() {
      const start = accountPoint(entry.from)
      const end = accountPoint(entry.to)
      setLine(start && end ? { start, end } : null)
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [entry.from, entry.to])

  const label = `¤ ${entry.amount.toLocaleString('zh-CN')}`
  const description = `${automatic ? '自动结算' : '已记账'} · ${fromName} → ${toName}`
  if (!line) return <div className="settlement-receipt" role="status">
    <span><Icon name="arrow" size={18} /> {description}</span><strong>{label}</strong>
  </div>

  const { start, end } = line
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lift = Math.min(76, Math.max(37, Math.hypot(dx, dy) * .16))
  const mostlyVertical = Math.abs(dx) < Math.abs(dy) * .65
  const direction = Math.min(start.y, end.y) < 130 ? 1 : -1
  const bowX = mostlyVertical ? lift * (start.x < window.innerWidth / 2 ? 1 : -1) : 0
  const bowY = mostlyVertical ? 0 : lift * direction
  const c1 = { x: start.x + dx * .28 + bowX, y: start.y + dy * .24 + bowY }
  const c2 = { x: start.x + dx * .72 + bowX, y: start.y + dy * .76 + bowY }
  const route = `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`
  const x = Math.min(Math.max((start.x + end.x) * .5 + bowX * 1.85, 110), window.innerWidth - 110)
  const y = Math.min(Math.max((start.y + end.y) * .5 + bowY * .75 + (mostlyVertical ? 0 : direction * 36), 48), window.innerHeight - 52)
  return <div className="settlement-overlay">
    <svg className="settlement-svg" aria-hidden="true">
      <defs><marker id="settlement-arrowhead" markerWidth="20" markerHeight="18" refX="17" refY="9" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0L20 9L0 18L5 9Z" fill="#f5bc52" />
      </marker></defs>
      <path className="settlement-shadow" d={route} />
      <path className="settlement-line" d={route} pathLength="1" markerEnd="url(#settlement-arrowhead)" />
    </svg>
    <div className="settlement-label" role="status" style={{ left: x, top: y }}><small>{description}</small><strong>{label}</strong></div>
  </div>
}
