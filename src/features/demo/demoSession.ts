import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import { findBoardEvent } from '../../game/game.ts'
import { newSession } from '../../game/ledger.ts'
import { addTable, movePlayer, settleLanding, type TableSession } from '../../game/table.ts'
import type { RulesProfile } from '../rules/ruleLibrary.ts'

export const DEMO_STORAGE_KEY = 'monopoly-companion.demo'

export type DemoScenarioId = 'go' | 'rent' | 'purchase' | 'chance'

function tileIndex(profile: RulesProfile, id: string): number {
  const index = profile.board.findIndex(tile => tile.id === id)
  if (index < 0) throw new Error('Required spaces are missing.')
  return index
}

function balticStreet(profile: RulesProfile) {
  const tile = profile.board[tileIndex(profile, 'baltic')]
  if (tile.kind !== 'street') throw new Error('Select a street for this demo.')
  return tile
}

function goReward(profile: RulesProfile) {
  const event = findBoardEvent(profile.rules, 'go')
  if (event?.trigger !== 'land-or-pass' || event.effect.kind !== 'bank-payment' || event.effect.direction !== 'from-bank') {
    throw new Error('GO demo unavailable.')
  }
  return event.effect.amount
}

function chanceDividend(profile: RulesProfile) {
  const card = profile.decks.chance.find(item => item.id === 'chance-dividend')
  if (!card || card.effect.kind !== 'cash' || card.effect.amount < 0) {
    throw new Error('The Bank dividend card is missing.')
  }
  return { id: card.id, title: card.title, amount: card.effect.amount }
}

function formatMoney(amount: number) {
  return `${amount.toLocaleString('en-GB')} credits`
}

export function createDemoSession(profile: RulesProfile = c1009Profile): TableSession {
  const session = addTable(newSession(profile.rules, ['Player A', 'Player B'], profile.rules.setup.startingBalance))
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
    return amount > profile.rules.setup.startingBalance ? `B starts with ${formatMoney(amount)}.` : ''
  }

  return [
    {
      id: 'go',
      title: 'Passing GO',
      description: reward ? `B passes GO and collects ${formatMoney(reward)}.` : 'B passes GO. No reward is due.',
    },
    {
      id: 'rent',
      title: 'Paying rent',
      description: street.rents[0]
        ? `B lands on A’s ${street.name} and pays A ${formatMoney(street.rents[0])}. ${fundingNote(street.rents[0])}`.trim()
        : `B lands on A’s ${street.name}. No rent is due.`,
    },
    {
      id: 'purchase',
      title: 'Buying property',
      description: `B lands on unowned ${street.name} and buys it for ${formatMoney(street.price)}. ${fundingNote(street.price)}`.trim(),
    },
    {
      id: 'chance',
      title: 'Drawing Chance',
      description: card.amount
        ? `B draws “${card.title}” and collects ${formatMoney(card.amount)}.`
        : `B draws “${card.title}”. No payment is due.`,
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
      throw new Error('Unsupported demo move.')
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
      throw new Error('No route through GO.')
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
      throw new Error('No Chance space available.')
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
