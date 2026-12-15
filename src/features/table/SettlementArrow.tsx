import { useLayoutEffect, useState } from 'react'
import type { LedgerEntry } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'

export type Settlement = { entry: LedgerEntry; fromName: string; toName: string; automatic: boolean }
type Point = { x: number; y: number }

function accountRect(accountId: string): DOMRect | undefined {
  const node = [...document.querySelectorAll<HTMLElement>('[data-table-account]')]
    .find(card => card.dataset.tableAccount === accountId)
  if (!node) return
  const rect = node.getBoundingClientRect()
  if (rect.right < 8 || rect.left > window.innerWidth - 8 || rect.bottom < 8 || rect.top > window.innerHeight - 8) return
  return rect
}

function accountPoint(rect: DOMRect, other: DOMRect): Point {
  const center = rect.left + rect.width / 2
  const otherCenter = other.left + other.width / 2
  // 让箭头从卡片边缘进出，保留余额与正负金额的阅读空间。
  const rightEdge = Math.abs(center - otherCenter) < 40 ? center < window.innerWidth / 2 : otherCenter > center
  return {
    x: rightEdge ? rect.right - 1 : rect.left + 1,
    y: Math.max(20, Math.min(window.innerHeight - 20, rect.top + rect.height * .4)),
  }
}

export function SettlementArrow({ settlement }: { settlement: Settlement }) {
  const { entry, fromName, toName, automatic } = settlement
  const [line, setLine] = useState<{ start: Point; end: Point } | null>(null)
  useLayoutEffect(() => {
    function measure() {
      const from = accountRect(entry.from)
      const to = accountRect(entry.to)
      setLine(from && to ? { start: accountPoint(from, to), end: accountPoint(to, from) } : null)
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [entry.from, entry.to])

  const label = `¤ ${entry.amount.toLocaleString('en-GB')}`
  const reason = entry.note.trim() || (automatic ? 'Settlement' : 'Transfer')
  const heading = `${automatic ? 'Auto payment' : 'Recorded'} · ${reason}`
  const description = `${fromName} → ${toName}`
  if (!line) return <div className="settlement-receipt" role="status">
    <small>{heading}</small><span><Icon name="arrow" size={18} /> {description}</span><strong>{label}</strong>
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
        <path d="M0 0L20 9L0 18L5 9Z" fill="#2563eb" />
      </marker></defs>
      <path className="settlement-shadow" d={route} />
      <path className="settlement-line" d={route} pathLength="1" markerEnd="url(#settlement-arrowhead)" />
    </svg>
    <div className="settlement-label" role="status" style={{ left: x, top: y }}><small>{heading}</small><span>{description}</span><strong>{label}</strong></div>
  </div>
}
