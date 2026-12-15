import { c1009Decks } from './c1009-cards.ts'
import { c1009Board } from './c1009-board.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'

// 版本规则包：每个版本的规则参数和棋盘事件集中维护在一份文件中。
export const c1009US2017 = {
  id: 'monopoly-c1009-us-2017',
  revision: 1,
  name: 'US Classic C1009',
  source: {
    manual: 'Hasbro 101C100900 (2017 English rules)',
    url: 'https://www.hasbro.com/common/documents/dad288661c4311ddbd0b0800200c9a66/97DF546B6BF64A70A2A759D3FA5BD804.pdf',
  },
  setup: { minPlayers: 2, maxPlayers: 6, startingBalance: 1500 },
  turn: { diceCount: 2, diceSides: 6, consecutiveDoublesLimit: 3 },
  auction: { openingBid: 10, minimumRaise: 1 },
  rent: {
    completeColorSetMultiplier: 2,
    railroadByOwnedCount: [25, 50, 100, 200],
    // 普通落到公用事业格时，C1009 使用重掷点数。
    utility: { roll: 'reroll', multiplierByOwnedCount: [4, 10] },
  },
  buildings: { housesInBank: 32, hotelsInBank: 12, housesPerHotel: 4 },
  mortgage: { redemptionInterestPercent: 10 },
  jail: { releaseFee: 50, maxDoublesAttempts: 3 },
  boardEvents: [
    { id: 'go', name: 'GO', trigger: 'land-or-pass', effect: { kind: 'bank-payment', direction: 'from-bank', amount: 200 } },
    { id: 'income-tax', name: 'Income Tax', trigger: 'land', effect: { kind: 'bank-payment', direction: 'to-bank', amount: 200 } },
    { id: 'luxury-tax', name: 'Luxury Tax', trigger: 'land', effect: { kind: 'bank-payment', direction: 'to-bank', amount: 100 } },
    { id: 'free-parking', name: 'Free Parking', trigger: 'land', effect: { kind: 'none' } },
    { id: 'chance', name: 'Chance', trigger: 'land', effect: { kind: 'draw-card', deck: 'chance' } },
    { id: 'community-chest', name: 'Community Chest', trigger: 'land', effect: { kind: 'draw-card', deck: 'community-chest' } },
    { id: 'just-visiting', name: 'Just Visiting', trigger: 'land', effect: { kind: 'none' } },
    { id: 'go-to-jail', name: 'Go to Jail', trigger: 'land', effect: { kind: 'send-to-jail' } },
  ],
} as const satisfies RulePack

// 游戏页从同一个版本容器读取规则参数与棋盘布局。
export const c1009Profile = { rules: c1009US2017, board: c1009Board, decks: c1009Decks } as const
