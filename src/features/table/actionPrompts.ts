import type { BoardTile } from '../../data/boards/c1009-board.ts'
import type { TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'

export function pendingPrompt(session: TableSession, board: readonly BoardTile[]) {
  const pending = session.table.pending
  if (!pending) return
  const player = accountName(session, pending.playerId)
  const tile = board[pending.tileIndex]
  switch (pending.kind) {
    case 'purchase': return `等待${player}决定是否购买${tile.name}`
    case 'rent': return tile.kind === 'utility'
      ? `等待${player}录入${tile.name}的骰点或租金`
      : `等待${player}结算${tile.name}的租金`
    case 'tax': return `等待${player}结算${tile.name}`
    case 'card-payment': return `等待结算「${pending.cardTitle ?? '抽到的卡牌'}」的款项`
    case 'card': return `等待${player}确认${tile.name}卡牌`
    case 'jail': return `等待${player}确认入狱`
  }
}
