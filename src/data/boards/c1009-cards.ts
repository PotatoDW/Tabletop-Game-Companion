export type DeckId = 'chance' | 'community-chest'

export type CardEffect =
  | { kind: 'cash'; amount: number }
  | { kind: 'move'; targetId: string; collectGo: boolean }
  | { kind: 'back'; spaces: number }
  | { kind: 'nearest'; tileKind: 'railroad' | 'utility'; multiplier: number }
  | { kind: 'jail' }
  | { kind: 'repairs'; perHouse: number; perHotel: number }
  | { kind: 'each-player'; amount: number }
  | { kind: 'keep' }

export type CardDefinition = { id: string; title: string; description: string; effect: CardEffect }

// 采用美式经典玩法的传统参考牌组（2021 年公益福利改版前），每叠 16 张。
// 规则书核对牌数和抽牌流程，具体效果按传统美版参考清单整理，并改写为中文。
// Hasbro 改版公告：https://newsroom.hasbro.com/news-releases/news-release-details/goodbye-second-place-beauty-contest-hello-shopping-local
// 传统美版参考清单：https://www.monopolyland.com/list-monopoly-chance-community-chest-cards/
// 实体录制用版本确定后，可以单独替换本配置。现金的正负以抽牌玩家为基准。
export const c1009Decks: Readonly<Record<DeckId, readonly CardDefinition[]>> = {
  chance: [
    {
      id: 'chance-boardwalk', title: 'Boardwalk trip', description: 'Move to Boardwalk.',
      effect: { kind: 'move', targetId: 'boardwalk', collectGo: false },
    },
    {
      id: 'chance-go', title: 'Return to GO', description: 'Move to GO and collect 200.',
      effect: { kind: 'move', targetId: 'go', collectGo: true },
    },
    {
      id: 'chance-illinois', title: 'Illinois Avenue trip', description: 'Move to Illinois Avenue. Collect 200 if you pass GO.',
      effect: { kind: 'move', targetId: 'illinois', collectGo: true },
    },
    {
      id: 'chance-st-charles', title: 'St. Charles Place trip', description: 'Move to St. Charles Place. Collect 200 if you pass GO.',
      effect: { kind: 'move', targetId: 'st-charles', collectGo: true },
    },
    {
      id: 'chance-railroad-a', title: 'Train ride', description: 'Move to the next railroad. Pay double rent if due.',
      effect: { kind: 'nearest', tileKind: 'railroad', multiplier: 2 },
    },
    {
      // 两张铁路牌的效果相同，仍有独立编号。
      id: 'chance-railroad-b', title: 'Rail transfer', description: 'Move to the next railroad. Pay double rent if due.',
      effect: { kind: 'nearest', tileKind: 'railroad', multiplier: 2 },
    },
    {
      id: 'chance-utility', title: 'Utility visit', description: 'Move to the next utility. If rent is due, roll and pay ten times the total.',
      effect: { kind: 'nearest', tileKind: 'utility', multiplier: 10 },
    },
    {
      id: 'chance-dividend', title: 'Bank dividend', description: 'Collect 50 from the bank.',
      effect: { kind: 'cash', amount: 50 },
    },
    {
      id: 'chance-release', title: 'Get Out of Jail Free', description: 'Keep this card for release or trade it with another player.',
      effect: { kind: 'keep' },
    },
    {
      id: 'chance-back-three', title: 'Back three spaces', description: 'Move back three spaces and resolve the landing.',
      effect: { kind: 'back', spaces: 3 },
    },
    {
      id: 'chance-jail', title: 'Straight to jail', description: 'Go to jail without collecting the GO reward.',
      effect: { kind: 'jail' },
    },
    {
      id: 'chance-repairs', title: 'Building repairs', description: 'Pay 25 per house and 100 per hotel.',
      effect: { kind: 'repairs', perHouse: 25, perHotel: 100 },
    },
    {
      id: 'chance-speeding', title: 'Speeding fine', description: 'Pay 15 to the bank.',
      effect: { kind: 'cash', amount: -15 },
    },
    {
      id: 'chance-reading', title: 'Reading Railroad trip', description: 'Move to Reading Railroad. Collect 200 if you pass GO.',
      effect: { kind: 'move', targetId: 'reading-railroad', collectGo: true },
    },
    {
      id: 'chance-chair', title: 'Board chair', description: 'Pay each other player 50.',
      effect: { kind: 'each-player', amount: -50 },
    },
    {
      id: 'chance-building-loan', title: 'Savings mature', description: 'Collect 150 from the bank.',
      effect: { kind: 'cash', amount: 150 },
    },
  ],
  'community-chest': [
    {
      id: 'chest-go', title: 'Return to GO', description: 'Move to GO and collect 200.',
      effect: { kind: 'move', targetId: 'go', collectGo: true },
    },
    {
      id: 'chest-bank-error', title: 'Bank correction', description: 'Collect 200 from the bank.',
      effect: { kind: 'cash', amount: 200 },
    },
    {
      id: 'chest-doctor', title: 'Medical fee', description: 'Pay 50 to the bank.',
      effect: { kind: 'cash', amount: -50 },
    },
    {
      id: 'chest-stock', title: 'Stock sale', description: 'Collect 50 from the bank.',
      effect: { kind: 'cash', amount: 50 },
    },
    {
      id: 'chest-release', title: 'Get Out of Jail Free', description: 'Keep this card for release or trade it with another player.',
      effect: { kind: 'keep' },
    },
    {
      id: 'chest-jail', title: 'Straight to jail', description: 'Go to jail without collecting the GO reward.',
      effect: { kind: 'jail' },
    },
    {
      id: 'chest-holiday', title: 'Holiday fund', description: 'Collect 100 from the bank.',
      effect: { kind: 'cash', amount: 100 },
    },
    {
      id: 'chest-tax-refund', title: 'Tax refund', description: 'Collect 20 from the bank.',
      effect: { kind: 'cash', amount: 20 },
    },
    {
      id: 'chest-birthday', title: 'Birthday', description: 'Collect 10 from each other player.',
      effect: { kind: 'each-player', amount: 10 },
    },
    {
      id: 'chest-insurance', title: 'Insurance payout', description: 'Collect 100 from the bank.',
      effect: { kind: 'cash', amount: 100 },
    },
    {
      id: 'chest-hospital', title: 'Hospital bill', description: 'Pay 100 to the bank.',
      effect: { kind: 'cash', amount: -100 },
    },
    {
      id: 'chest-school', title: 'School fees', description: 'Pay 50 to the bank.',
      effect: { kind: 'cash', amount: -50 },
    },
    {
      id: 'chest-consulting', title: 'Consultancy fee', description: 'Collect 25 from the bank.',
      effect: { kind: 'cash', amount: 25 },
    },
    {
      id: 'chest-repairs', title: 'Street repairs', description: 'Pay 40 per house and 115 per hotel.',
      effect: { kind: 'repairs', perHouse: 40, perHotel: 115 },
    },
    {
      id: 'chest-contest', title: 'Runner-up', description: 'Collect 10 from the bank.',
      effect: { kind: 'cash', amount: 10 },
    },
    {
      id: 'chest-inheritance', title: 'Inheritance', description: 'Collect 100 from the bank.',
      effect: { kind: 'cash', amount: 100 },
    },
  ],
}
