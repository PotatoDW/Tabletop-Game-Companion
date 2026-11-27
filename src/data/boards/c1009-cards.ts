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
      id: 'chance-boardwalk', title: '海滨大道之旅', description: '前往海滨大道。',
      effect: { kind: 'move', targetId: 'boardwalk', collectGo: false },
    },
    {
      id: 'chance-go', title: '回到起点', description: '向前移动到起点，领取 200 游戏币。',
      effect: { kind: 'move', targetId: 'go', collectGo: true },
    },
    {
      id: 'chance-illinois', title: '伊利诺伊大道之旅', description: '前往伊利诺伊大道。若途经起点，领取 200 游戏币。',
      effect: { kind: 'move', targetId: 'illinois', collectGo: true },
    },
    {
      id: 'chance-st-charles', title: '圣查尔斯广场之旅', description: '前往圣查尔斯广场。若途经起点，领取 200 游戏币。',
      effect: { kind: 'move', targetId: 'st-charles', collectGo: true },
    },
    {
      id: 'chance-railroad-a', title: '改搭火车', description: '前往前方最近的铁路。若可收租，按正常租金的两倍支付。',
      effect: { kind: 'nearest', tileKind: 'railroad', multiplier: 2 },
    },
    {
      // 两张铁路牌的效果相同，仍有独立编号。
      id: 'chance-railroad-b', title: '铁路换乘', description: '前往前方最近的铁路。若可收租，按正常租金的两倍支付。',
      effect: { kind: 'nearest', tileKind: 'railroad', multiplier: 2 },
    },
    {
      id: 'chance-utility', title: '公用设施之旅', description: '前往前方最近的公用设施。若可收租，掷骰后按点数的十倍支付。',
      effect: { kind: 'nearest', tileKind: 'utility', multiplier: 10 },
    },
    {
      id: 'chance-dividend', title: '银行股息', description: '从银行领取 50 游戏币。',
      effect: { kind: 'cash', amount: 50 },
    },
    {
      id: 'chance-release', title: '免费出狱卡', description: '保留此卡，可在出狱时使用，也可以与其他玩家交易。',
      effect: { kind: 'keep' },
    },
    {
      id: 'chance-back-three', title: '后退三格', description: '向后移动三格，处理到达格的事件。',
      effect: { kind: 'back', spaces: 3 },
    },
    {
      id: 'chance-jail', title: '直接入狱', description: '前往监狱。此次移动不领取起点奖励。',
      effect: { kind: 'jail' },
    },
    {
      id: 'chance-repairs', title: '房产检修', description: '每栋房屋支付 25，每座酒店支付 100 游戏币。',
      effect: { kind: 'repairs', perHouse: 25, perHotel: 100 },
    },
    {
      id: 'chance-speeding', title: '超速罚款', description: '向银行缴纳 15 游戏币。',
      effect: { kind: 'cash', amount: -15 },
    },
    {
      id: 'chance-reading', title: '雷丁铁路之旅', description: '前往雷丁铁路。若途经起点，领取 200 游戏币。',
      effect: { kind: 'move', targetId: 'reading-railroad', collectGo: true },
    },
    {
      id: 'chance-chair', title: '当选董事会主席', description: '向其他玩家每人支付 50 游戏币。',
      effect: { kind: 'each-player', amount: -50 },
    },
    {
      id: 'chance-building-loan', title: '住房储蓄到期', description: '从银行领取 150 游戏币。',
      effect: { kind: 'cash', amount: 150 },
    },
  ],
  'community-chest': [
    {
      id: 'chest-go', title: '回到起点', description: '向前移动到起点，领取 200 游戏币。',
      effect: { kind: 'move', targetId: 'go', collectGo: true },
    },
    {
      id: 'chest-bank-error', title: '银行更正账目', description: '从银行领取 200 游戏币。',
      effect: { kind: 'cash', amount: 200 },
    },
    {
      id: 'chest-doctor', title: '诊疗费用', description: '向银行支付 50 游戏币。',
      effect: { kind: 'cash', amount: -50 },
    },
    {
      id: 'chest-stock', title: '出售股票', description: '从银行领取 50 游戏币。',
      effect: { kind: 'cash', amount: 50 },
    },
    {
      id: 'chest-release', title: '免费出狱卡', description: '保留此卡，可在出狱时使用，也可以与其他玩家交易。',
      effect: { kind: 'keep' },
    },
    {
      id: 'chest-jail', title: '直接入狱', description: '前往监狱。此次移动不领取起点奖励。',
      effect: { kind: 'jail' },
    },
    {
      id: 'chest-holiday', title: '假日基金到期', description: '从银行领取 100 游戏币。',
      effect: { kind: 'cash', amount: 100 },
    },
    {
      id: 'chest-tax-refund', title: '所得税退税', description: '从银行领取 20 游戏币。',
      effect: { kind: 'cash', amount: 20 },
    },
    {
      id: 'chest-birthday', title: '生日贺礼', description: '从其他玩家每人领取 10 游戏币。',
      effect: { kind: 'each-player', amount: 10 },
    },
    {
      id: 'chest-insurance', title: '保险到期', description: '从银行领取 100 游戏币。',
      effect: { kind: 'cash', amount: 100 },
    },
    {
      id: 'chest-hospital', title: '医院账单', description: '向银行支付 100 游戏币。',
      effect: { kind: 'cash', amount: -100 },
    },
    {
      id: 'chest-school', title: '缴纳学费', description: '向银行支付 50 游戏币。',
      effect: { kind: 'cash', amount: -50 },
    },
    {
      id: 'chest-consulting', title: '咨询报酬', description: '从银行领取 25 游戏币。',
      effect: { kind: 'cash', amount: 25 },
    },
    {
      id: 'chest-repairs', title: '街区整修', description: '每栋房屋支付 40，每座酒店支付 115 游戏币。',
      effect: { kind: 'repairs', perHouse: 40, perHotel: 115 },
    },
    {
      id: 'chest-contest', title: '比赛亚军', description: '从银行领取 10 游戏币。',
      effect: { kind: 'cash', amount: 10 },
    },
    {
      id: 'chest-inheritance', title: '获得遗产', description: '从银行领取 100 游戏币。',
      effect: { kind: 'cash', amount: 100 },
    },
  ],
}
