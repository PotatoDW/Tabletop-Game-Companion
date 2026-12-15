import { BANK, type Session } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'

const formatMoney = new Intl.NumberFormat('en-GB')
const formatTime = new Intl.DateTimeFormat('en-GB', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function accountName(session: Session, id: string) {
  return id === BANK ? 'Bank' : session.players.find(player => player.id === id)?.name ?? 'Unknown account'
}

export function Ledger({ session, limit }: { session: Session; limit?: number }) {
  if (!session.entries.length) {
    return <div className="empty-state"><span className="empty-icon"><Icon name="history" size={22} /></span><strong>No transactions yet</strong><p>Payments appear here.</p></div>
  }
  return <ul className="ledger">
    {session.entries.slice(0, limit).map(entry => (
      <li className={entry.undoneAt ? 'ledger-item is-undone' : 'ledger-item'} key={entry.id}>
        <span className="entry-icon"><Icon name={entry.from === BANK || entry.to === BANK ? 'bank' : 'transfer'} size={18} /></span>
        <div className="entry-info">
          <strong>{accountName(session, entry.from)} <span aria-hidden="true">→</span><span className="sr-only"> to </span> {accountName(session, entry.to)}</strong>
          <small>{formatTime.format(new Date(entry.createdAt))}{entry.note ? ` · ${entry.note}` : ''}</small>
        </div>
        <div className="entry-amount">
          <strong>¤ {formatMoney.format(entry.amount)}</strong>
          {entry.undoneAt && <small>Reversed</small>}
        </div>
      </li>
    ))}
  </ul>
}
