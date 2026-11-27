import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import { newSession } from '../../game/ledger.ts'
import { addTable, type TableSession } from '../../game/table.ts'

export const DEMO_STORAGE_KEY = 'monopoly-companion.demo'

export function createDemoSession(): TableSession {
  const { rules, board, decks } = c1009Profile
  const session = addTable(newSession(rules, ['玩家甲', '玩家乙'], rules.setup.startingBalance))
  const [owner, visitor] = session.players
  // 两次各走四格，依次演示经过起点、收租以及机会牌的固定奖励。
  const go = board.findIndex(tile => tile.id === 'go')
  const boardwalk = board.findIndex(tile => tile.id === 'boardwalk')
  const baltic = board.find(tile => tile.id === 'baltic')
  const firstCard = decks.chance.find(card => card.id === 'chance-dividend')
  if (go < 0 || boardwalk < 0 || !baltic || !firstCard) throw new Error('演示场景所需的棋格或卡牌不存在。')
  return {
    ...session,
    table: {
      ...session.table,
      activePlayerId: visitor.id,
      positions: { [owner.id]: go, [visitor.id]: boardwalk },
      properties: { [baltic.id]: { ownerId: owner.id, buildings: 0, mortgaged: false } },
      deckQueues: {
        chance: [firstCard.id, ...decks.chance.filter(card => card.id !== firstCard.id).map(card => card.id)],
        'community-chest': decks['community-chest'].map(card => card.id),
      },
    },
  }
}
