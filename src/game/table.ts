import type { BoardTile } from '../data/boards/c1009-board.ts'
import { findBoardEvent, quoteUtilityRent } from './game.ts'
import { applyPayment, BANK, undoPayment, type Payment, type Session } from './ledger.ts'
import type { RulePack } from './rules/rule-pack.ts'

export type Landing = {
  kind: 'purchase' | 'rent' | 'tax' | 'card' | 'jail'
  playerId: string
  tileIndex: number
  steps?: number
}

export type LandingQuote = {
  kind: Landing['kind']
  playerId: string
  tileIndex: number
  ownerId?: string
  amount?: number
  needsRoll?: boolean
  explanation: string
}

export type PropertyState = { ownerId: string; buildings: number; mortgaged: boolean }
export type TableState = {
  positions: Record<string, number>
  properties: Record<string, PropertyState>
  activePlayerId: string
  pending: Landing | null
}
export type TableOperation = {
  id: string
  label: string
  before: { players: Session['players']; table: TableState }
  entryIds: string[]
}
export type TableSession = Session & { table: TableState; operations: TableOperation[] }

export function addTable(session: Session): TableSession {
  if (!session.players.length) throw new Error('请先添加玩家。')
  return {
    ...session,
    table: {
      positions: Object.fromEntries(session.players.map(player => [player.id, 0])),
      properties: {},
      activePlayerId: session.players[0].id,
      pending: null,
    },
    operations: [],
  }
}

function getPlayer(session: TableSession, id: string) {
  const player = session.players.find(candidate => candidate.id === id)
  if (!player) throw new Error('找不到该玩家。')
  return player
}

function getTile(board: readonly BoardTile[], index: number) {
  const tile = Number.isInteger(index) && board[index]
  if (!tile) throw new Error('找不到该棋盘格。')
  return tile
}

function nextRevision(session: TableSession) {
  const revision = session.revision + 1
  if (!Number.isSafeInteger(revision)) throw new Error('这局的操作次数已达上限。')
  return revision
}

function requireClearLanding(session: TableSession) {
  if (session.table.pending) throw new Error('请先处理当前落地事件。')
}

// 一次棋盘操作可以同时更新位置、地产和多笔付款，撤销时也一并恢复。
function commit(
  session: TableSession,
  table: TableState,
  label: string,
  payments: readonly Payment[] = [],
): TableSession {
  const next = payments.reduce<Session>((state, payment) => applyPayment(state, payment), session)
  const entryIds = next.entries.slice(0, next.entries.length - session.entries.length).map(entry => entry.id)
  return {
    ...session,
    players: next.players,
    entries: next.entries,
    revision: nextRevision(session),
    table,
    operations: [{
      id: globalThis.crypto.randomUUID(),
      label,
      before: { players: session.players, table: session.table },
      entryIds,
    }, ...session.operations],
  }
}

function paymentForEvent(playerId: string, event: ReturnType<typeof findBoardEvent>): Payment | undefined {
  if (event?.effect.kind !== 'bank-payment' || event.effect.amount === 0) return undefined
  const income = event.effect.direction === 'from-bank'
  return {
    from: income ? BANK : playerId,
    to: income ? playerId : BANK,
    amount: event.effect.amount,
    note: event.name,
  }
}

export function payAtTable(session: TableSession, payment: Payment): TableSession {
  const from = payment.from === BANK ? '银行' : getPlayer(session, payment.from).name
  const to = payment.to === BANK ? '银行' : getPlayer(session, payment.to).name
  return commit(session, session.table, `${from} → ${to} · ${payment.amount}`, [payment])
}

export function movePlayer(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  playerId: string,
  steps: number,
): TableSession {
  requireClearLanding(session)
  const player = getPlayer(session, playerId)
  if (!Number.isInteger(steps) || steps < rules.turn.diceCount || steps > rules.turn.diceCount * rules.turn.diceSides) {
    throw new Error('请输入实体骰子的有效合计点数。')
  }
  const start = session.table.positions[playerId]
  getTile(board, start)
  let tileIndex = (start + steps) % board.length
  const landedIndex = tileIndex
  const landed = getTile(board, tileIndex)
  const payments: Payment[] = []
  let pending: Landing | null = null
  let incoming = 0

  for (let step = 1; step <= steps; step += 1) {
    const tile = getTile(board, (start + step) % board.length)
    if (tile.kind !== 'event') continue
    const event = findBoardEvent(rules, tile.eventId)
    const isLanding = step === steps
    if (event && (isLanding || event.trigger === 'land-or-pass')) {
      const payment = paymentForEvent(playerId, event)
      if (payment) {
        if (payment.to === BANK && player.balance + incoming < payment.amount) {
          if (!isLanding) throw new Error('余额不足以支付经过该格产生的费用。')
          pending = { kind: 'tax', playerId, tileIndex, steps }
        } else {
          payments.push(payment)
          incoming += payment.to === BANK ? -payment.amount : payment.amount
        }
      }
    }
  }

  if (landed.kind === 'event') {
    const event = findBoardEvent(rules, landed.eventId)
    if (event?.effect.kind === 'draw-card') pending = { kind: 'card', playerId, tileIndex, steps }
    if (event?.effect.kind === 'send-to-jail') {
      const jail = board.findIndex(tile => tile.kind === 'event' && tile.eventId === 'just-visiting')
      if (jail < 0) throw new Error('本棋盘缺少监狱格。')
      pending = { kind: 'jail', playerId, tileIndex, steps }
      tileIndex = jail
    }
  } else {
    const property = session.table.properties[landed.id]
    if (!property) pending = { kind: 'purchase', playerId, tileIndex, steps }
    else if (property.ownerId !== playerId && !property.mortgaged) pending = { kind: 'rent', playerId, tileIndex, steps }
  }

  return commit(session, {
    ...session.table,
    positions: { ...session.table.positions, [playerId]: tileIndex },
    activePlayerId: playerId,
    pending,
  }, `${player.name}走到「${board[landedIndex].name}」`, payments)
}

export function moveToken(session: TableSession, board: readonly BoardTile[], playerId: string, tileIndex: number): TableSession {
  requireClearLanding(session)
  const player = getPlayer(session, playerId)
  const tile = getTile(board, tileIndex)
  if (session.table.positions[playerId] === tileIndex) return session
  return commit(session, {
    ...session.table,
    positions: { ...session.table.positions, [playerId]: tileIndex },
  }, `校正${player.name}的位置到「${tile.name}」`)
}

export function setActivePlayer(session: TableSession, id: string): TableSession {
  requireClearLanding(session)
  getPlayer(session, id)
  if (session.table.activePlayerId === id) return session
  // 选中下一位玩家属于操作界面状态，不占用一步撤销。
  return { ...session, table: { ...session.table, activePlayerId: id }, revision: nextRevision(session) }
}

export function quoteLanding(session: TableSession, rules: RulePack, board: readonly BoardTile[], roll?: number): LandingQuote | null {
  const pending = session.table.pending
  if (!pending) return null
  const tile = getTile(board, pending.tileIndex)
  if (pending.kind === 'purchase' && tile.kind !== 'event') {
    return { ...pending, amount: tile.price, explanation: '可以按标价购买；不购买时在桌上拍卖，再录入结果。' }
  }

  if (pending.kind === 'tax' && tile.kind === 'event') {
    const event = findBoardEvent(rules, tile.eventId)
    if (event?.effect.kind !== 'bank-payment') throw new Error('缺少该格的收费规则。')
    return { ...pending, amount: event.effect.amount, explanation: '余额不足时，可以先处理实体筹款，再回来缴费。' }
  }

  if (pending.kind === 'card') {
    return { ...pending, explanation: '请从对应实体牌堆抽牌并执行。可以用银行或玩家卡片录入卡牌引起的收付款，随后确认。' }
  }
  if (pending.kind === 'jail') {
    return { ...pending, explanation: '棋子已移到监狱格。请在实体棋盘上处理接下来的出狱流程。' }
  }

  if (pending.kind !== 'rent' || tile.kind === 'event') throw new Error('该落地事件已失效，请核对棋盘。')
  const property = session.table.properties[tile.id]
  if (!property || property.ownerId === pending.playerId || property.mortgaged) throw new Error('该地产当前无需支付租金。')
  const { ownerId } = property
  if (tile.kind === 'street') {
    const complete = board.filter(item => item.kind === 'street' && item.group === tile.group)
      .every(item => session.table.properties[item.id]?.ownerId === ownerId)
    const multiplier = property.buildings === 0 && complete ? rules.rent.completeColorSetMultiplier : 1
    const amount = tile.rents[property.buildings] * multiplier
    const explanation = property.buildings === 5 ? '按酒店租金收取。'
      : property.buildings ? `按 ${property.buildings} 栋房屋的租金收取。`
      : complete ? `业主集齐同色组，基础租金乘 ${multiplier}。` : '按产权卡的基础租金收取。'
    return { ...pending, ownerId, amount, explanation }
  }

  const count = board.filter(item => item.kind === tile.kind && session.table.properties[item.id]?.ownerId === ownerId).length
  if (tile.kind === 'railroad') {
    const amount = rules.rent.railroadByOwnedCount[count - 1]
    if (amount === undefined) throw new Error('规则包缺少该铁路数量对应的租金。')
    return { ...pending, ownerId, amount, explanation: `业主持有 ${count} 条铁路。` }
  }

  const utility = quoteUtilityRent(rules, {
    ownedCount: count,
    mortgaged: false,
    landingRoll: pending.steps,
    reroll: roll,
  })
  if (utility.status === 'needs-roll') {
    return { ...pending, ownerId, needsRoll: true, explanation: '请重掷实体骰子，再录入合计点数计算公用事业租金。' }
  }
  return { ...pending, ownerId, amount: utility.amount, explanation: utility.explanation }
}

export function settleLanding(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  choice: 'buy' | 'pay' | 'dismiss',
  options?: { roll?: number; auctionPrice?: number; auctionBuyerId?: string },
): TableSession {
  const quote = quoteLanding(session, rules, board, choice === 'pay' ? options?.roll : undefined)
  if (!quote) throw new Error('当前没有待处理的落地事件。')
  const tile = getTile(board, quote.tileIndex)
  const table = { ...session.table, pending: null }
  if (choice === 'dismiss') {
    if (quote.kind === 'tax') throw new Error('这笔税费仍未缴纳。')
    const label = quote.kind === 'purchase' ? `「${tile.name}」拍卖无人出价`
      : quote.kind === 'rent' ? `「${tile.name}」未收取租金`
      : `确认「${tile.name}」事件`
    return commit(session, table, label)
  }

  if (choice === 'buy' && quote.kind === 'purchase' && tile.kind !== 'event') {
    if (session.table.properties[tile.id]) throw new Error('该地产已有业主。')
    const buyerId = options?.auctionPrice !== undefined ? options.auctionBuyerId ?? quote.playerId : quote.playerId
    const buyer = getPlayer(session, buyerId)
    const amount = options?.auctionPrice ?? tile.price
    if (options?.auctionPrice !== undefined && amount < rules.auction.openingBid) {
      throw new Error(`拍卖成交价不得低于 ${rules.auction.openingBid}。`)
    }
    const property = { ownerId: buyerId, buildings: 0, mortgaged: false }
    const action = options?.auctionPrice === undefined ? '购买' : '拍得'
    return commit(session, {
      ...table,
      properties: { ...table.properties, [tile.id]: property },
    }, `${buyer.name}${action}「${tile.name}」`, [{ from: buyerId, to: BANK, amount, note: `${action}${tile.name}` }])
  }

  if (choice === 'pay' && (quote.kind === 'rent' || quote.kind === 'tax')) {
    if (quote.needsRoll || quote.amount === undefined) throw new Error('请先录入用于计算租金的骰点。')
    const note = quote.kind === 'rent' ? `${tile.name}租金` : tile.name
    return commit(session, table, `支付${note}`, [{ from: quote.playerId, to: quote.ownerId ?? BANK, amount: quote.amount, note }])
  }

  throw new Error('这一步与当前落地事件不匹配。')
}

export function changeBuildings(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  tileId: string,
  delta: 1 | -1,
): TableSession {
  if (delta !== 1 && delta !== -1) throw new Error('每次只能增加或出售一级建筑。')
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (tile?.kind !== 'street' || !property) throw new Error('只有已经购入的街道可以管理房屋。')
  const group = board.filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
  const groupProperties = group.map(candidate => session.table.properties[candidate.id])
  if (groupProperties.some(candidate => candidate?.ownerId !== property.ownerId)) throw new Error('先集齐同色组再建造。')
  if (groupProperties.some(candidate => candidate.mortgaged)) throw new Error('请先赎回同色组中已抵押的地产。')

  const buildings = property.buildings + delta
  if (buildings < 0 || buildings > 5) throw new Error('该地产不能再进行这项建造操作。')
  const levels = group.map(candidate => candidate.id === tileId ? buildings : session.table.properties[candidate.id].buildings)
  if (Math.max(...levels) - Math.min(...levels) > 1) throw new Error('同色组内必须均衡建造或出售，每块地最多相差一级。')

  const properties = { ...session.table.properties, [tileId]: { ...property, buildings } }
  const occupied = Object.values(properties)
  const houses = occupied.reduce((sum, item) => sum + (item.buildings === 5 ? 0 : item.buildings), 0)
  const hotels = occupied.filter(item => item.buildings === 5).length
  if (houses > rules.buildings.housesInBank || hotels > rules.buildings.hotelsInBank) {
    throw new Error('实体银行没有足够的房屋或酒店库存。')
  }
  const note = delta > 0 ? (buildings === 5 ? '升级酒店' : '购买房屋') : (property.buildings === 5 ? '出售酒店' : '出售房屋')
  const payment = delta > 0
    ? { from: property.ownerId, to: BANK, amount: tile.buildCost, note: `${tile.name}${note}` }
    : { from: BANK, to: property.ownerId, amount: tile.buildCost / 2, note: `${tile.name}${note}` }
  return commit(session, { ...session.table, properties }, `${tile.name}${note}`, [payment])
}

export function undoLabel(session: TableSession): string | undefined {
  const entry = session.entries.find(candidate => !candidate.undoneAt)
  return session.operations[0]?.label ?? (entry ? entry.note || '最近一笔银行交易' : undefined)
}

export function undoTable(session: TableSession): TableSession {
  const [operation, ...operations] = session.operations
  if (!operation) return { ...session, ...undoPayment(session) }

  const undoneAt = new Date().toISOString()
  const entryIds = new Set(operation.entryIds)
  return {
    ...session,
    revision: nextRevision(session),
    players: operation.before.players,
    table: operation.before.table,
    operations,
    entries: session.entries.map(entry => entryIds.has(entry.id) ? { ...entry, undoneAt } : entry),
  }
}
