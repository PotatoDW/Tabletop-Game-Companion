import type { BoardEvent, RulePack } from './rules/rule-pack.ts'

export type GameState = {
  rulePack: { id: string; revision: number }
  players: { id: string; name: string; balance: number }[]
}

export function createGame(rules: RulePack, playerNames: readonly string[]): GameState {
  const { minPlayers, maxPlayers, startingBalance } = rules.setup
  if (playerNames.length < minPlayers || playerNames.length > maxPlayers) {
    throw new RangeError(`This edition supports ${minPlayers} to ${maxPlayers} players.`)
  }
  const names = playerNames.map((name) => name.trim())
  if (names.some((name) => !name) || new Set(names).size !== names.length) {
    throw new Error('Enter unique player names.')
  }
  return {
    rulePack: { id: rules.id, revision: rules.revision },
    players: names.map((name, index) => ({
      id: `player-${index + 1}`,
      name,
      balance: startingBalance,
    })),
  }
}

export function findBoardEvent(rules: RulePack, id: string): BoardEvent | undefined {
  return rules.boardEvents.find((event) => event.id === id)
}

type UtilityRentInput = Readonly<{
  ownedCount: number
  mortgaged: boolean
  landingRoll?: number
  reroll?: number
}>

export function quoteUtilityRent(rules: RulePack, input: UtilityRentInput) {
  if (input.mortgaged) {
    return { status: 'quoted', amount: 0, explanation: 'Mortgaged.' } as const
  }

  const { roll, multiplierByOwnedCount } = rules.rent.utility
  const multiplier = multiplierByOwnedCount[input.ownedCount - 1]
  if (!Number.isInteger(input.ownedCount) || multiplier === undefined) {
    throw new RangeError('Invalid utility count.')
  }

  // 点数来源由规则包决定，避免把两种版本的骰点混用。
  const points = input[roll === 'reroll' ? 'reroll' : 'landingRoll']
  if (points === undefined) return { status: 'needs-roll', roll } as const

  const { diceCount, diceSides } = rules.turn
  if (!Number.isInteger(points) || points < diceCount || points > diceCount * diceSides) {
    throw new RangeError('Invalid dice total.')
  }
  const amount = points * multiplier
  return { status: 'quoted', amount, explanation: `${points} × ${multiplier} = ${amount}` } as const
}
