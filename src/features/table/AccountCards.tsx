import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { BANK, type LedgerEntry, type Session } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'
import { playerColor } from './BoardView.tsx'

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
      // 拖放结束后抑制浏览器合成的点击，以免覆盖已选中的收款方。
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
  return <svg className="transfer-arrow" aria-hidden="true">
    <defs>
      <marker id="table-arrow-head" markerWidth="21" markerHeight="19" refX="18" refY="9.5" orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0L21 9.5L0 19L5 9.5Z" fill={target ? '#ffe4a0' : '#ff8155'} />
      </marker>
    </defs>
    <circle cx={start.x} cy={start.y} r="6" fill="#ffb489" />
    <path d={curve} stroke="#1c211c" strokeWidth="9" fill="none" opacity=".68" strokeLinecap="round" />
    <path d={curve} stroke={target ? '#ffe4a0' : '#ff8155'} strokeWidth="5" fill="none" strokeLinecap="round" markerEnd="url(#table-arrow-head)" />
  </svg>
}

type CardsProps = {
  players: Session['players']
  namesOfPositions: Readonly<Record<string, string>>
  propertyCounts: Readonly<Record<string, number>>
  activeId: string
  onAccount: (id: string) => void
  onTransfer: (from: string, to?: string) => void
  arrow: ReturnType<typeof useTransferArrow>
  shownBalance?: (playerId: string, actual: number) => number
  posted?: LedgerEntry
  transferDisabled?: boolean
}

export function PlayerCards({ players, namesOfPositions, propertyCounts, activeId, onAccount, onTransfer, arrow, shownBalance, posted, transferDisabled }: CardsProps) {
  return <div className="table-player-list">
    {players.map((player, index) => {
      const delta = posted?.to === player.id ? posted.amount : posted?.from === player.id ? -posted.amount : 0
      return <article className="table-account" data-table-account={player.id}
      data-target={arrow.drag?.target === player.id} data-active={player.id === activeId} key={player.id}>
      <button type="button" className="account-detail" onClick={() => onAccount(player.id)} aria-label={`查看 ${player.name} 详情`}>
        <span className="account-ident"><span className="account-dot" style={{ background: playerColor(index) }}>{index + 1}</span>
          <strong>{player.name}</strong>{player.id === activeId && <span className="account-active">当前</span>}</span>
        <span className="account-money">¤ {(shownBalance?.(player.id, player.balance) ?? player.balance).toLocaleString('zh-CN')}
          {!!delta && <span key={posted?.id} className={`account-delta ${delta > 0 ? 'positive' : 'negative'}`}>{delta > 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('zh-CN')}</span>}
        </span>
        <span className="account-meta">{namesOfPositions[player.id] ?? '起点'} · {propertyCounts[player.id] ?? 0} 处地产</span>
      </button>
      <button type="button" className="account-link" aria-label={`从 ${player.name} 发起转账`} disabled={transferDisabled} {...arrow.handle(player.id, () => onTransfer(player.id))}>
        <Icon name="arrow" size={16} /> 拉出转账箭头
      </button>
    </article>
    })}
  </div>
}

export function BankCard({ arrow, onAccount, onTransfer, transferDisabled }: Pick<CardsProps, 'arrow' | 'onAccount' | 'onTransfer' | 'transferDisabled'>) {
  return <article className="table-account bank-account" data-table-account={BANK} data-target={arrow.drag?.target === BANK}>
    <button type="button" className="account-detail" aria-label="打开银行操作" onClick={() => onAccount(BANK)}>
      <span className="account-ident"><span className="account-dot bank-dot"><Icon name="bank" size={19} /></span><strong>银行</strong></span>
      <span className="account-meta">发放、收款与棋盘事件</span>
    </button>
    <button type="button" className="account-link" aria-label="从银行发起付款" disabled={transferDisabled} {...arrow.handle(BANK, () => onTransfer(BANK))}><Icon name="arrow" size={16} /> 拉出付款箭头</button>
  </article>
}
