import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import { findBoardEvent } from '../../game/game.ts'
import { newSession } from '../../game/ledger.ts'
import { addTable, movePlayer, settleLanding, type TableSession } from '../../game/table.ts'
import type { RulesProfile } from '../rules/ruleLibrary.ts'

export const DEMO_STORAGE_KEY = 'monopoly-companion.demo'

export type DemoScenarioId = 'go' | 'rent' | 'purchase' | 'chance'

function tileIndex(profile: RulesProfile, id: string): number {
  const index = profile.board.findIndex(tile => tile.id === id)
  if (index < 0) throw new Error('当前规则包缺少演示所需的棋格。')
  return index
}

function balticStreet(profile: RulesProfile) {
  const tile = profile.board[tileIndex(profile, 'baltic')]
  if (tile.kind !== 'street') throw new Error('当前规则包的演示地产需要是普通街道。')
  return tile
}

function goReward(profile: RulesProfile) {
  const event = findBoardEvent(profile.rules, 'go')
  if (event?.trigger !== 'land-or-pass' || event.effect.kind !== 'bank-payment' || event.effect.direction !== 'from-bank') {
    throw new Error('当前规则包不支持经过起点领取奖励的演示。')
  }
  return event.effect.amount
}

function chanceDividend(profile: RulesProfile) {
  const card = profile.decks.chance.find(item => item.id === 'chance-dividend')
  if (!card || card.effect.kind !== 'cash' || card.effect.amount < 0) {
    throw new Error('当前规则包缺少可演示的机会牌「银行股息」。')
  }
  return { id: card.id, title: card.title, amount: card.effect.amount }
}

function formatMoney(amount: number) {
  return `${amount.toLocaleString('zh-CN')} 游戏币`
}

export function createDemoSession(profile: RulesProfile = c1009Profile): TableSession {
  const session = addTable(newSession(profile.rules, ['玩家甲', '玩家乙'], profile.rules.setup.startingBalance))
  const start = tileIndex(profile, 'go')
  return {
    ...session,
    table: {
      ...session.table,
      positions: Object.fromEntries(session.players.map(player => [player.id, start])),
    },
  }
}

export function getDemoScenarios(profile: RulesProfile): Array<{ id: DemoScenarioId; title: string; description: string }> {
  const reward = goReward(profile)
  const street = balticStreet(profile)
  const card = chanceDividend(profile)

  function fundingNote(amount: number) {
    return amount > profile.rules.setup.startingBalance ? `乙的演示余额预置为 ${formatMoney(amount)}。` : ''
  }

  return [
    {
      id: 'go',
      title: '经过起点',
      description: reward ? `乙经过起点，银行发放 ${formatMoney(reward)}。` : '乙经过起点。奖励为 0，余额保持不变。',
    },
    {
      id: 'rent',
      title: '落地付租',
      description: street.rents[0]
        ? `乙走到甲的「${street.name}」，自动向甲支付 ${formatMoney(street.rents[0])}。 ${fundingNote(street.rents[0])}`.trim()
        : `乙走到甲的「${street.name}」。基础租金为 0，双方余额保持不变。`,
    },
    {
      id: 'purchase',
      title: '购买地产',
      description: `乙走到无主的「${street.name}」，按标价 ${formatMoney(street.price)} 购买。 ${fundingNote(street.price)}`.trim(),
    },
    {
      id: 'chance',
      title: '抽取机会卡',
      description: card.amount
        ? `乙落到机会格，翻开预设的「${card.title}」，从银行领取 ${formatMoney(card.amount)}。`
        : `乙落到机会格，翻开预设的「${card.title}」。卡牌金额为 0，余额保持不变。`,
    },
  ]
}

export function prepareDemoScenario(profile: RulesProfile, id: DemoScenarioId): { before: TableSession; after: TableSession } {
  const { board, rules, decks } = profile
  const before = createDemoSession(profile)
  const [owner, visitor] = before.players
  before.table.activePlayerId = visitor.id

  function ownTile(tileId: string, ownerId: string) {
    before.table.properties[tileId] = { ownerId, buildings: 0, mortgaged: false }
  }

  function walkTo(target: number) {
    const start = before.table.positions[visitor.id]
    const steps = (target - start + board.length) % board.length
    if (steps === 0 || steps < rules.turn.diceCount || steps > rules.turn.diceCount * rules.turn.diceSides) {
      throw new Error('当前规则包不支持该演示的预设走法。')
    }
    return movePlayer(before, rules, board, visitor.id, steps, decks)
  }

  if (id === 'go') {
    goReward(profile)
    const start = tileIndex(profile, 'boardwalk')
    const go = tileIndex(profile, 'go')
    const target = tileIndex(profile, 'mediterranean')
    const passDistance = (go - start + board.length) % board.length
    const targetDistance = (target - start + board.length) % board.length
    if (passDistance === 0 || passDistance >= targetDistance || board[target].kind === 'event') {
      throw new Error('当前棋盘不支持经过起点的预设走法。')
    }
    before.table.positions[visitor.id] = start
    ownTile(board[target].id, visitor.id)
    return { before, after: walkTo(target) }
  }

  if (id === 'chance') {
    const card = chanceDividend(profile)
    const target = tileIndex(profile, 'chance-1')
    const tile = board[target]
    const event = tile.kind === 'event' ? findBoardEvent(rules, tile.eventId) : undefined
    if (event?.effect.kind !== 'draw-card' || event.effect.deck !== 'chance') {
      throw new Error('当前棋盘缺少可演示的机会格。')
    }
    before.table.deckQueues.chance = [card.id, ...decks.chance.filter(item => item.id !== card.id).map(item => item.id)]
    return { before, after: walkTo(target) }
  }

  const street = balticStreet(profile)
  const amount = id === 'rent' ? street.rents[0] : street.price
  // 只调整演示局的付款人余额，让有效的高额规则可以立即演示。
  visitor.balance = Math.max(visitor.balance, amount)
  if (id === 'rent') ownTile(street.id, owner.id)
  const landing = walkTo(tileIndex(profile, street.id))
  const after = id === 'purchase' ? settleLanding(landing, rules, board, 'buy') : landing
  return { before, after }
}
