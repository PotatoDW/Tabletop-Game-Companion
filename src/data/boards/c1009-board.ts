export type StreetGroup = 'brown' | 'light-blue' | 'pink' | 'orange' | 'red' | 'yellow' | 'green' | 'dark-blue'

export type BoardTile =
  | { kind: 'event'; id: string; name: string; eventId: string }
  | { kind: 'street'; id: string; name: string; group: StreetGroup; price: number; mortgage: number; buildCost: number; setRent?: number; rents: readonly number[] }
  | { kind: 'railroad' | 'utility'; id: string; name: string; price: number; mortgage: number }

type StreetTile = Extract<BoardTile, { kind: 'street' }>

function event(id: string, name: string, eventId = id): BoardTile {
  return { kind: 'event', id, name, eventId }
}

function street(
  id: string,
  name: string,
  group: StreetGroup,
  price: number,
  mortgage: number,
  buildCost: number,
  rents: StreetTile['rents'],
): StreetTile {
  return { kind: 'street', id, name, group, price, mortgage, buildCost, rents }
}

function railroad(id: string, name: string): BoardTile {
  return { kind: 'railroad', id, name, price: 200, mortgage: 100 }
}

function utility(id: string, name: string): BoardTile {
  return { kind: 'utility', id, name, price: 150, mortgage: 75 }
}

// 从起点顺着实体棋盘前进。重复的卡牌格使用不同格号，共用规则包中的同一种事件。
//
// 租金表的顺序为：裸地、1 至 4 栋房屋、酒店。完整同色组的裸地倍率由规则包决定。
// Hasbro C1009 英文说明书 101C100900 用于核对规则与部分地契示例。
// https://www.hasbro.com/common/documents/dad288661c4311ddbd0b0800200c9a66/97DF546B6BF64A70A2A759D3FA5BD804.pdf
// 完整数表按传统美版录入，与公开棋盘参考表交叉核对。
// https://monopolyclub.com/rules/classic/board-layout
export const c1009Board: readonly BoardTile[] = [
  event('go', 'GO'),
  street('mediterranean', 'Mediterranean Avenue', 'brown', 60, 30, 50, [2, 10, 30, 90, 160, 250]),
  event('community-chest-1', 'Community Chest', 'community-chest'),
  street('baltic', 'Baltic Avenue', 'brown', 60, 30, 50, [4, 20, 60, 180, 320, 450]),
  event('income-tax', 'Income Tax'),
  railroad('reading-railroad', 'Reading Railroad'),
  street('oriental', 'Oriental Avenue', 'light-blue', 100, 50, 50, [6, 30, 90, 270, 400, 550]),
  event('chance-1', 'Chance', 'chance'),
  street('vermont', 'Vermont Avenue', 'light-blue', 100, 50, 50, [6, 30, 90, 270, 400, 550]),
  street('connecticut', 'Connecticut Avenue', 'light-blue', 120, 60, 50, [8, 40, 100, 300, 450, 600]),
  event('jail', 'Jail / Just Visiting', 'just-visiting'),
  street('st-charles', 'St. Charles Place', 'pink', 140, 70, 100, [10, 50, 150, 450, 625, 750]),
  utility('electric-company', 'Electric Company'),
  street('states', 'States Avenue', 'pink', 140, 70, 100, [10, 50, 150, 450, 625, 750]),
  street('virginia', 'Virginia Avenue', 'pink', 160, 80, 100, [12, 60, 180, 500, 700, 900]),
  railroad('pennsylvania-railroad', 'Pennsylvania Railroad'),
  street('st-james', 'St. James Place', 'orange', 180, 90, 100, [14, 70, 200, 550, 750, 950]),
  event('community-chest-2', 'Community Chest', 'community-chest'),
  street('tennessee', 'Tennessee Avenue', 'orange', 180, 90, 100, [14, 70, 200, 550, 750, 950]),
  street('new-york', 'New York Avenue', 'orange', 200, 100, 100, [16, 80, 220, 600, 800, 1000]),
  event('free-parking', 'Free Parking'),
  street('kentucky', 'Kentucky Avenue', 'red', 220, 110, 150, [18, 90, 250, 700, 875, 1050]),
  event('chance-2', 'Chance', 'chance'),
  street('indiana', 'Indiana Avenue', 'red', 220, 110, 150, [18, 90, 250, 700, 875, 1050]),
  street('illinois', 'Illinois Avenue', 'red', 240, 120, 150, [20, 100, 300, 750, 925, 1100]),
  railroad('b-and-o-railroad', 'B&O Railroad'),
  street('atlantic', 'Atlantic Avenue', 'yellow', 260, 130, 150, [22, 110, 330, 800, 975, 1150]),
  street('ventnor', 'Ventnor Avenue', 'yellow', 260, 130, 150, [22, 110, 330, 800, 975, 1150]),
  utility('water-works', 'Water Works'),
  street('marvin-gardens', 'Marvin Gardens', 'yellow', 280, 140, 150, [24, 120, 360, 850, 1025, 1200]),
  event('go-to-jail', 'Go to Jail'),
  street('pacific', 'Pacific Avenue', 'green', 300, 150, 200, [26, 130, 390, 900, 1100, 1275]),
  street('north-carolina', 'North Carolina Avenue', 'green', 300, 150, 200, [26, 130, 390, 900, 1100, 1275]),
  event('community-chest-3', 'Community Chest', 'community-chest'),
  street('pennsylvania', 'Pennsylvania Avenue', 'green', 320, 160, 200, [28, 150, 450, 1000, 1200, 1400]),
  railroad('short-line', 'Short Line'),
  event('chance-3', 'Chance', 'chance'),
  street('park-place', 'Park Place', 'dark-blue', 350, 175, 200, [35, 175, 500, 1100, 1300, 1500]),
  event('luxury-tax', 'Luxury Tax'),
  street('boardwalk', 'Boardwalk', 'dark-blue', 400, 200, 200, [50, 200, 600, 1400, 1700, 2000]),
]
