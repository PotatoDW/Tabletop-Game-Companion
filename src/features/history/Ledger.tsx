import { BANK, type Session } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'

const formatMoney = new Intl.NumberFormat('zh-CN')
const formatTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function accountName(session: Session, id: string) {
  return id === BANK ? '银行' : session.players.find(player => player.id === id)?.name ?? '未知账户'
}

export function Ledger({ session, limit }: { session: Session; limit?: number }) {
  if (!session.entries.length) {
    return <div className="empty-state"><span className="empty-icon"><Icon name="history" size={22} /></span><strong>还没有交易</strong><p>完成一笔收款或转账，这里就会显示记录。</p></div>
  }
  return <ul className="ledger">
    {session.entries.slice(0, limit).map(entry => (
      <li className={entry.undoneAt ? 'ledger-item is-undone' : 'ledger-item'} key={entry.id}>
        <span className="entry-icon"><Icon name={entry.from === BANK || entry.to === BANK ? 'bank' : 'transfer'} size={18} /></span>
        <div className="entry-info">
          <strong>{accountName(session, entry.from)} <span aria-hidden="true">→</span><span className="sr-only">向</span> {accountName(session, entry.to)}</strong>
          <small>{formatTime.format(new Date(entry.createdAt))}{entry.note ? ` · ${entry.note}` : ''}</small>
        </div>
        <div className="entry-amount">
          <strong>¤ {formatMoney.format(entry.amount)}</strong>
          {entry.undoneAt && <small>已撤销</small>}
        </div>
      </li>
    ))}
  </ul>
}
