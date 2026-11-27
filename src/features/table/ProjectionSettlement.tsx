import type { Settlement } from './SettlementArrow.tsx'
import '../../styles/presentation.css'

export function ProjectionSettlement({ payment, arrived, phase }: {
  payment?: Settlement
  arrived: boolean
  phase: string
}) {
  return <section className="projection-settlement" aria-label="结算区" aria-live="polite" aria-atomic="true">
    <div className="projection-settlement-detail">
      <span className="projection-caption">{payment ? payment.entry.note || '自主转账' : '结算区'}</span>
      {payment ? <strong className="projection-route">
        <span>{payment.fromName}</span><span className="projection-route-arrow">→</span><span>{payment.toName}</span>
      </strong> : <strong>{phase}</strong>}
    </div>
    {payment && <div className="projection-settlement-amount">
      <strong>¤ {payment.entry.amount.toLocaleString('zh-CN')}</strong>
      <span>{arrived ? '已入账' : '结算中'}</span>
    </div>}
  </section>
}
