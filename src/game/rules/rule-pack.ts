export type BoardEvent = Readonly<{
  id: string
  name: string
  trigger: 'land' | 'land-or-pass'
  effect:
    | Readonly<{ kind: 'bank-payment'; direction: 'to-bank' | 'from-bank'; amount: number }>
    | Readonly<{ kind: 'draw-card'; deck: 'chance' | 'community-chest' }>
    | Readonly<{ kind: 'send-to-jail' }>
    | Readonly<{ kind: 'none' }>
}>

// 规则包只描述版本配置。玩家与每局的实时状态由游戏模块创建。
export type RulePack = Readonly<{
  id: string
  revision: number
  name: string
  source: Readonly<{ manual: string; url: string }>
  setup: Readonly<{ minPlayers: number; maxPlayers: number; startingBalance: number }>
  turn: Readonly<{ diceCount: number; diceSides: number; consecutiveDoublesLimit: number }>
  auction: Readonly<{ openingBid: number; minimumRaise: number }>
  rent: Readonly<{
    completeColorSetMultiplier: number
    railroadByOwnedCount: readonly number[]
    utility: Readonly<{
      roll: 'landing-roll' | 'reroll'
      multiplierByOwnedCount: readonly number[]
    }>
  }>
  buildings: Readonly<{ housesInBank: number; hotelsInBank: number; housesPerHotel: number }>
  mortgage: Readonly<{ redemptionInterestPercent: number }>
  jail: Readonly<{ releaseFee: number; maxDoublesAttempts: number }>
  boardEvents: readonly BoardEvent[]
}>
