import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import { BANK, type LedgerEntry, type Session } from '../../game/ledger.ts'
import type { PropertyState } from '../../game/table.ts'
import { Icon } from '../../components/Icon.tsx'
import { groupColors, playerColor } from './BoardView.tsx'

type Drag = {
  from: string
  pointerId: number
  start: { x: number; y: number }
  end: { x: number; y: number }
  target?: string
}

function accountAt(x: number, y: number) {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-table-account]') ?? null
}

export function useTransferArrow(onTransfer: (from: string, to: string) => void) {
  const pointer = useRef<Drag | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const ignoreClickUntil = useRef(0)

  function begin(event: ReactPointerEvent<HTMLButtonElement>, from: string) {
    if (event.button !== 0 || pointer.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const start = { x: event.clientX, y: event.clientY }
    pointer.current = { from, pointerId: event.pointerId, start, end: start }
  }

  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = pointer.current
    if (!current || event.pointerId !== current.pointerId) return
    const end = { x: event.clientX, y: event.clientY }
    if (Math.hypot(end.x - current.start.x, end.y - current.start.y) < 8) {
      setDrag(null)
      return
    }
    const account = accountAt(end.x, end.y)
    const target = account?.dataset.tableAccount
    const next = { ...current, end, target: target === current.from ? undefined : target }
    pointer.current = next
    setDrag(next)
  }

  function cancel() {
    pointer.current = null
    setDrag(null)
  }

  function finish(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = pointer.current
    if (!current || event.pointerId !== current.pointerId) return
    const moved = Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) >= 8
    const target = accountAt(event.clientX, event.clientY)?.dataset.tableAccount
    cancel()
    if (moved) {
      ignoreClickUntil.current = Date.now() + 450
      if (target && target !== current.from) onTransfer(current.from, target)
    }
  }

  function handle(from: string, onClick: () => void) {
    return {
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => begin(event, from),
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClick: () => { if (Date.now() >= ignoreClickUntil.current) onClick() },
    }
  }

  return { drag, handle }
}

export function TransferArrow({ drag }: { drag: Drag }) {
  const { start, end, target } = drag
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lift = Math.min(84, Math.hypot(dx, dy) * 0.22)
  const curve = `M ${start.x} ${start.y} C ${start.x + dx * .28} ${start.y + dy * .2 - lift}, ${start.x + dx * .78} ${end.y - lift}, ${end.x} ${end.y}`
  const stroke = target ? '#2563eb' : '#f97316'
  return <svg className="transfer-arrow" aria-hidden="true">
    <defs>
      <marker id="table-arrow-head" markerWidth="20" markerHeight="18" refX="17" refY="9" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0L20 9L0 18L5 9Z" fill={stroke} />
      </marker>
    </defs>
    <circle cx={start.x} cy={start.y} r="6" fill={stroke} />
    <path d={curve} stroke="#0f172a" strokeWidth="9" fill="none" opacity=".28" strokeLinecap="round" />
    <path d={curve} stroke={stroke} strokeWidth="4.5" fill="none" strokeLinecap="round" markerEnd="url(#table-arrow-head)" />
  </svg>
}

type CardsProps = {
  players: Session['players']
  board: readonly BoardTile[]
  properties: Readonly<Record<string, PropertyState>>
  heldCards: Readonly<Record<string, readonly unknown[]>>
  namesOfPositions: Readonly<Record<string, string>>
  activeId: string
  canSwitchActive?: boolean
  onSelectActive?: (id: string) => void
  onAccount: (id: string) => void
  onTransfer: (from: string, to?: string) => void
  arrow: ReturnType<typeof useTransferArrow>
  shownBalance?: (playerId: string, actual: number) => number
  posted?: LedgerEntry
  transferDisabled?: boolean
}

export function PlayerCards({
  players, board, properties, heldCards, namesOfPositions, activeId,
  canSwitchActive = true, onSelectActive, onAccount, onTransfer, arrow, shownBalance, posted, transferDisabled,
}: CardsProps) {
  return <div className="table-player-list">
    {players.map((player, index) => {
      const delta = posted?.to === player.id ? posted.amount : posted?.from === player.id ? -posted.amount : 0
      const cash = shownBalance?.(player.id, player.balance) ?? player.balance
      const ownedTiles = board.filter(tile => tile.kind !== 'event' && properties[tile.id]?.ownerId === player.id)
      const assetValue = ownedTiles.reduce((sum, tile) => {
        if (tile.kind === 'event') return sum
        const prop = properties[tile.id]
        const baseVal = prop.mortgaged ? tile.mortgage : tile.price
        const bVal = tile.kind === 'street' ? prop.buildings * tile.buildCost : 0
        return sum + baseVal + bVal
      }, cash)
      const jailCards = heldCards[player.id]?.length ?? 0
      const isActive = player.id === activeId
      const color = playerColor(index)

      return <article
        className="table-account"
        data-table-account={player.id}
        data-target={arrow.drag?.target === player.id}
        data-active={isActive}
        style={{ '--player-accent': color } as React.CSSProperties}
        key={player.id}
      >
        <div className="account-main" onClick={() => {
          if (!isActive && canSwitchActive && onSelectActive) onSelectActive(player.id)
        }}>
          <div className="account-ident">
            <span className="account-dot" style={{ background: color }}>{index + 1}</span>
            <div className="account-title-group">
              <strong>{player.name}</strong>
              <span className="account-location">
                <Icon name="pin" size={12} /> {namesOfPositions[player.id] ?? 'GO'}
              </span>
            </div>
            {isActive && <span className="account-active">Active</span>}
          </div>

          <div className="account-balance-row">
            <span className="account-money">
              ¤ {cash.toLocaleString('en-GB')}
              {!!delta && <span key={posted?.id} className={`account-delta ${delta > 0 ? 'positive' : 'negative'}`}>
                {delta > 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('en-GB')}
              </span>}
            </span>
            <span className="account-worth">Worth ¤ {assetValue.toLocaleString('en-GB')}</span>
          </div>

          {(ownedTiles.length > 0 || jailCards > 0) && <div className="account-assets-strip">
            {ownedTiles.length > 0 && <span className="account-deed-dots" title={`Owns ${ownedTiles.length} {ownedTiles.length === 1 ? 'deed' : 'deeds'}`}>
              {ownedTiles.map(tile => {
                const prop = properties[tile.id]
                const dotColor = tile.kind === 'street' ? groupColors[tile.group]
                  : tile.kind === 'railroad' ? '#334155' : '#64748b'
                return <span
                  key={tile.id}
                  className="deed-dot"
                  data-mortgaged={prop.mortgaged || undefined}
                  style={{ background: dotColor }}
                  title={`${tile.name}${prop.mortgaged ? ' (mortgaged)' : prop.buildings ? ` (${prop.buildings === 5 ? 'Hotel' : prop.buildings + ' houses'})` : ''}`}
                />
              })}
              <small>{ownedTiles.length} {ownedTiles.length === 1 ? 'deed' : 'deeds'}</small>
            </span>}
            {jailCards > 0 && <span className="account-jail-pill">Jail cards × {jailCards}</span>}
          </div>}
        </div>

        <div className="account-footer">
          <button type="button" className="account-action-btn" onClick={() => onAccount(player.id)}>
            Details
          </button>
          <button type="button" className="account-link" aria-label={`Drag from ${player.name} to pay`}
            disabled={transferDisabled} {...arrow.handle(player.id, () => onTransfer(player.id))}>
            <Icon name="transfer" size={14} /> Transfer
          </button>
        </div>
      </article>
    })}
  </div>
}

export function BankCard({ arrow, onAccount, onTransfer, onReceive, transferDisabled }: {
  arrow: ReturnType<typeof useTransferArrow>
  onAccount: (id: string) => void
  onTransfer: (from: string, to?: string) => void
  onReceive: () => void
  transferDisabled?: boolean
}) {
  return <article className="table-account bank-account" data-table-account={BANK} data-target={arrow.drag?.target === BANK}>
    <div className="bank-header">
      <button type="button" className="bank-title-btn" onClick={() => onAccount(BANK)}>
        <span className="account-dot bank-dot"><Icon name="bank" size={17} /></span>
        <div>
          <strong>Bank</strong>
          <small>Payments and adjustments</small>
        </div>
      </button>
    </div>
    <div className="bank-quick-row">
      <button type="button" className="button button-secondary" disabled={transferDisabled} onClick={() => onTransfer(BANK)}>Bank payout</button>
      <button type="button" className="button button-secondary" disabled={transferDisabled} onClick={onReceive}>Pay bank</button>
    </div>
    <button type="button" className="account-link" aria-label="Drag to pay from bank"
      disabled={transferDisabled} {...arrow.handle(BANK, () => onTransfer(BANK))}>
      <Icon name="arrow" size={14} /> Drag to a player to pay
    </button>
  </article>
}
