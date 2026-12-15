import type { BoardTile } from '../../data/boards/c1009-board.ts'
import type { TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'

export function pendingPrompt(session: TableSession, board: readonly BoardTile[]) {
  const pending = session.table.pending
  if (!pending) return
  const player = accountName(session, pending.playerId)
  const tile = board[pending.tileIndex]
  switch (pending.kind) {
    case 'purchase': return `${player} · Decide whether to buy ${tile.name}`
    case 'rent': return tile.kind === 'utility'
      ? `${player} · Enter ${tile.name} roll or rent`
      : `${player} · Settle ${tile.name} rent`
    case 'tax': return `${player} · Settle ${tile.name}`
    case 'card-payment': return `Payment due for “${pending.cardTitle ?? 'Card'}”`
    case 'card': return `${player} · Confirm ${tile.name} card`
    case 'jail': return `${player} · Confirm jail`
  }
}
