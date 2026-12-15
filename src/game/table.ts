import type { BoardTile } from '../data/boards/c1009-board.ts'
import type { CardDefinition, DeckId } from '../data/boards/c1009-cards.ts'
import { findBoardEvent, quoteUtilityRent } from './game.ts'
import { applyPayment, BANK, undoPayment, type Payment, type Session } from './ledger.ts'
import type { RulePack } from './rules/rule-pack.ts'

// 棋盘、钱包和结算共用同一套租金，已建房时不再叠加同色组倍率。
export function streetRent(tile: Extract<BoardTile, { kind: 'street' }>, buildings: number, complete: boolean, rules: RulePack) {
  if (!buildings && complete) return tile.setRent ?? tile.rents[0] * rules.rent.completeColorSetMultiplier
  return tile.rents[buildings]
}

export type Landing = {
  kind: 'purchase' | 'rent' | 'tax' | 'card' | 'jail' | 'card-payment'
  playerId: string
  tileIndex: number
  steps?: number
  rentMultiplier?: number
  payments?: Payment[]
  cardTitle?: string
}

export type LandingQuote = {
  kind: Landing['kind']
  playerId: string
  tileIndex: number
  ownerId?: string
  amount?: number
  needsRoll?: boolean
  allowAmountOverride?: boolean
  canPay?: boolean
  explanation: string
}

export type Decks = Readonly<Record<DeckId, readonly CardDefinition[]>>
export type DrawnCard = { id: string; deck: DeckId; cardId: string; playerId: string }
export type PresentationStep =
  | { kind: 'move'; playerId: string; path: number[] }
  | { kind: 'payment'; entryId: string }
  | { kind: 'card'; draw: DrawnCard }
type PresentationDraft = Exclude<PresentationStep, { kind: 'payment' }> | { kind: 'payment'; paymentIndex: number }
export type TableDeckState = {
  deckQueues: Record<DeckId, string[]>
  draws: DrawnCard[]
  heldCards: Record<string, { deck: DeckId; cardId: string }[]>
}
export type PropertyState = { ownerId: string; buildings: number; mortgaged: boolean }
export type TableState = {
  positions: Record<string, number>
  properties: Record<string, PropertyState>
  activePlayerId: string
  pending: Landing | null
} & TableDeckState
export type TableOperation = {
  id: string
  label: string
  before: { players: Session['players']; table: TableState }
  entryIds: string[]
  presentation?: PresentationStep[]
}
export type TableSession = Session & { table: TableState; operations: TableOperation[] }

export function freshDeckState(): TableDeckState {
  return { deckQueues: { chance: [], 'community-chest': [] }, draws: [], heldCards: {} }
}

export function addTable(session: Session): TableSession {
  if (!session.players.length) throw new Error('Add a player first.')
  return {
    ...session,
    table: {
      ...freshDeckState(),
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
  if (!player) throw new Error('Player not found.')
  return player
}

function getTile(board: readonly BoardTile[], index: number) {
  const tile = Number.isInteger(index) && board[index]
  if (!tile) throw new Error('Space not found.')
  return tile
}

function nextRevision(session: TableSession) {
  const revision = session.revision + 1
  if (!Number.isSafeInteger(revision)) throw new Error('Game action limit reached.')
  return revision
}

function requireClearLanding(session: TableSession) {
  if (session.table.pending) throw new Error('Resolve the current action first.')
}

// 一次棋盘操作可以同时更新位置、地产和多笔付款，撤销时也一并恢复。
function commit(
  session: TableSession,
  table: TableState,
  label: string,
  payments: readonly Payment[] = [],
  drafts?: readonly PresentationDraft[],
): TableSession {
  const next = payments.reduce<Session>((state, payment) => applyPayment(state, payment), session)
  const entryIds = next.entries.slice(0, next.entries.length - session.entries.length).map(entry => entry.id)
  const chronologicalIds = [...entryIds].reverse()
  const presentation = drafts
    ? drafts.map((step): PresentationStep => step.kind === 'payment'
      ? { kind: 'payment', entryId: chronologicalIds[step.paymentIndex] } : step)
    : chronologicalIds.map((entryId): PresentationStep => ({ kind: 'payment', entryId }))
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
      ...(presentation.length ? { presentation } : {}),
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
  const from = payment.from === BANK ? 'Bank' : getPlayer(session, payment.from).name
  const to = payment.to === BANK ? 'Bank' : getPlayer(session, payment.to).name
  return commit(session, session.table, `${from} → ${to} · ${payment.amount}`, [payment])
}

function forwardDistance(start: number, target: number, length: number) {
  return (target - start + length) % length
}

function canCoverPayments(players: Session['players'], payments: readonly Payment[]) {
  const balances = new Map(players.map(player => [player.id, player.balance]))
  for (const payment of payments) {
    if (payment.from !== BANK) {
      const balance = balances.get(payment.from)
      if (balance === undefined || balance < payment.amount) return false
      balances.set(payment.from, balance - payment.amount)
    }
    if (payment.to !== BANK) balances.set(payment.to, (balances.get(payment.to) ?? 0) + payment.amount)
  }
  return true
}

function shuffleDeck(ids: string[], seed: string) {
  // 对局编号本身随机，按它洗牌能让撤销首次抽牌后仍抽到同一张。
  let state = 2166136261
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
  for (let index = ids.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const other = Math.floor(state / 4294967296 * (index + 1))
    const previous = ids[other]
    ids[other] = ids[index]
    ids[index] = previous
  }
  return ids
}

// 将通过起点、到达格、抽牌、后续移动及付款合并为同一步。
function resolveMove(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  playerId: string,
  targetIndex: number,
  steps?: number,
  decks?: Decks,
): TableSession {
  requireClearLanding(session)
  const player = getPlayer(session, playerId)
  const target = getTile(board, targetIndex)
  const table = { ...session.table, positions: { ...session.table.positions }, activePlayerId: playerId, draws: [] as DrawnCard[] }
  const payments: Payment[] = []
  const presentation: PresentationDraft[] = []
  let projected: Session = session

  function queue(items: readonly Payment[]) {
    if (!canCoverPayments(projected.players, items)) return false
    // 用已有付款规则验证整个批次，失败时不会提交其中任何一笔。
    projected = items.reduce<Session>((state, item) => applyPayment(state, item), projected)
    items.forEach((_, index) => presentation.push({ kind: 'payment', paymentIndex: payments.length + index }))
    payments.push(...items)
    return true
  }

  function showMovement(path: number[]) {
    if (path.length > 1) presentation.push({ kind: 'move', playerId, path })
  }

  function sendToJail(tileIndex: number) {
    const jail = board.findIndex(tile => tile.kind === 'event' && tile.eventId === 'just-visiting')
    if (jail < 0) throw new Error('No jail space.')
    if (table.positions[playerId] !== jail) showMovement([table.positions[playerId], jail])
    table.positions[playerId] = jail
    table.pending = { kind: 'jail', playerId, tileIndex }
  }

  function follow(
    target: number,
    collectPassing: boolean,
    collectOnGo: boolean,
    rentMultiplier?: number,
    dice?: number,
    route: 'forward' | 'backward' | 'direct' = collectPassing ? 'forward' : 'direct',
  ) {
    getTile(board, target)
    const start = table.positions[playerId]
    if (route === 'direct') {
      if (target !== start) showMovement([start, target])
    } else {
      const forward = route === 'forward'
      const distance = forward ? forwardDistance(start, target, board.length) : forwardDistance(target, start, board.length)
      let path = [start]
      for (let step = 1; step <= distance; step += 1) {
        const index = (start + (forward ? step : -step) + board.length) % board.length
        path.push(index)
        if (!collectPassing || step === distance) continue
        const tile = getTile(board, index)
        if (tile.kind !== 'event') continue
        const event = findBoardEvent(rules, tile.eventId)
        if (event?.trigger !== 'land-or-pass') continue
        const payment = paymentForEvent(playerId, event)
        if (!payment) continue
        // 到达会触发款项的棋格后停一下，结算完成才继续沿路径走。
        showMovement(path)
        if (!queue([payment])) throw new Error('Cannot cover this fee.')
        path = [index]
      }
      showMovement(path)
    }
    table.positions[playerId] = target
    settleAt(target, collectOnGo, rentMultiplier, dice)
  }

  function settleAt(tileIndex: number, collectOnGo: boolean, rentMultiplier?: number, dice?: number) {
    const tile = getTile(board, tileIndex)
    const landing = { playerId, tileIndex, steps: dice }
    if (tile.kind === 'event') {
      const event = findBoardEvent(rules, tile.eventId)
      const payment = tile.eventId === 'go' && !collectOnGo ? undefined : paymentForEvent(playerId, event)
      if (payment && !queue([payment])) table.pending = { ...landing, kind: 'tax' }
      if (event?.effect.kind === 'draw-card') drawCard(event.effect.deck, tileIndex)
      if (event?.effect.kind === 'send-to-jail') sendToJail(tileIndex)
      return
    }

    const property = table.properties[tile.id]
    if (!property) {
      table.pending = { ...landing, kind: 'purchase' }
      return
    }
    if (property.ownerId === playerId || property.mortgaged) return
    table.pending = { ...landing, kind: 'rent', rentMultiplier }
    const quote = quoteLanding({ ...session, players: projected.players, table }, rules, board)
    if (quote?.amount !== undefined && !quote.needsRoll) {
      const queued = quote.amount === 0 || queue([{ from: playerId, to: property.ownerId, amount: quote.amount, note: tile.name + ' rent' }])
      if (queued) table.pending = null
    }
  }

  function drawCard(deck: DeckId, tileIndex: number) {
    const definitions = decks?.[deck]
    if (!definitions?.length) {
      table.pending = { kind: 'card', playerId, tileIndex }
      return
    }
    if (table.draws.length >= 32) throw new Error('Too many cards in one move.')
    const held = new Set(Object.values(table.heldCards).flat().filter(card => card.deck === deck).map(card => card.cardId))
    const cards = definitions.filter(card => !held.has(card.id))
    const byId = new Map(cards.map(card => [card.id, card]))
    const queued = table.deckQueues[deck].filter(id => byId.has(id))
    const order = queued.length ? queued : shuffleDeck(cards.map(card => card.id), session.id + ':' + deck)
    const [id, ...remaining] = order
    const card = byId.get(id)
    if (!card) {
      table.pending = { kind: 'card', playerId, tileIndex }
      return
    }
    const { effect, title } = card
    table.deckQueues = { ...table.deckQueues, [deck]: effect.kind === 'keep' ? remaining : [...remaining, id] }
    const draw = { id: globalThis.crypto.randomUUID(), deck, cardId: id, playerId }
    table.draws = [...table.draws, draw]
    presentation.push({ kind: 'card', draw })
    const note = 'Card · ' + title

    function applyCardPayments(items: Payment[]) {
      if (items.length && !queue(items)) {
        table.pending = { kind: 'card-payment', playerId, tileIndex, payments: items, cardTitle: title }
      }
    }

    switch (effect.kind) {
      case 'cash': {
        if (!effect.amount) return
        const income = effect.amount > 0
        applyCardPayments([{ from: income ? BANK : playerId, to: income ? playerId : BANK, amount: Math.abs(effect.amount), note }])
        return
      }
      case 'repairs': {
        const cost = Object.values(table.properties).reduce((sum, property) => {
          if (property.ownerId !== playerId) return sum
          return sum + (property.buildings === 5 ? effect.perHotel : property.buildings * effect.perHouse)
        }, 0)
        if (cost) applyCardPayments([{ from: playerId, to: BANK, amount: cost, note }])
        return
      }
      case 'each-player': {
        if (!effect.amount) return
        const income = effect.amount > 0
        applyCardPayments(session.players.filter(person => person.id !== playerId).map(person => ({
          from: income ? person.id : playerId, to: income ? playerId : person.id, amount: Math.abs(effect.amount), note,
        })))
        return
      }
      case 'jail':
        sendToJail(tileIndex)
        return
      case 'keep':
        table.heldCards = { ...table.heldCards, [playerId]: [...(table.heldCards[playerId] ?? []), { deck, cardId: id }] }
        return
      case 'move': {
        const target = board.findIndex(tile => tile.id === effect.targetId)
        follow(target, effect.collectGo, effect.collectGo, undefined, undefined, 'forward')
        return
      }
      case 'back': {
        const target = (tileIndex - effect.spaces % board.length + board.length) % board.length
        follow(target, false, false, undefined, undefined, 'backward')
        return
      }
      case 'nearest': {
        for (let step = 1; step < board.length; step += 1) {
          const target = (tileIndex + step) % board.length
          if (board[target].kind !== effect.tileKind) continue
          follow(target, true, true, effect.multiplier)
          return
        }
        throw new Error('No matching property.')
      }
    }
  }

  follow(targetIndex, steps !== undefined, true, undefined, steps)
  const actualTile = getTile(board, table.positions[playerId])
  const label = actualTile.id === target.id
    ? `${player.name} landed on “${target.name}”`
    : `${player.name} landed on “${target.name}”, then moved to “${actualTile.name}”`
  return commit(session, table, label, payments, presentation)
}

export function movePlayer(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  playerId: string,
  steps: number,
  decks?: Decks,
): TableSession {
  if (!Number.isInteger(steps) || steps < rules.turn.diceCount || steps > rules.turn.diceCount * rules.turn.diceSides) {
    throw new Error('Enter a valid dice total.')
  }
  const start = session.table.positions[playerId]
  getTile(board, start)
  return resolveMove(session, rules, board, playerId, (start + steps) % board.length, steps, decks)
}

export function classifyDrop(start: number, target: number, length: number, rules: RulePack) {
  const distance = forwardDistance(start, target, length)
  const { diceCount, diceSides } = rules.turn
  return { distance, normal: distance >= diceCount && distance <= diceCount * diceSides }
}

export function movePlayerTo(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  decks: Decks | undefined,
  playerId: string,
  targetIndex: number,
): TableSession {
  const start = session.table.positions[playerId]
  getTile(board, start)
  getTile(board, targetIndex)
  if (targetIndex === start) return session
  // 可能来自双骰的前进距离按正常走棋结算。其他拖放只处理目的格。
  const { distance, normal } = classifyDrop(start, targetIndex, board.length, rules)
  return resolveMove(session, rules, board, playerId, targetIndex, normal ? distance : undefined, decks)
}

export function moveToken(session: TableSession, board: readonly BoardTile[], playerId: string, tileIndex: number): TableSession {
  requireClearLanding(session)
  const player = getPlayer(session, playerId)
  const tile = getTile(board, tileIndex)
  if (session.table.positions[playerId] === tileIndex) return session
  return commit(session, {
    ...session.table,
    positions: { ...session.table.positions, [playerId]: tileIndex },
    draws: [],
  }, `Moved ${player.name} to “${tile.name}”`, [], [
    { kind: 'move', playerId, path: [session.table.positions[playerId], tileIndex] },
  ])
}

export function setActivePlayer(session: TableSession, id: string): TableSession {
  requireClearLanding(session)
  getPlayer(session, id)
  if (session.table.activePlayerId === id) return session
  // 选中下一位玩家属于操作界面状态，不占用一步撤销。
  return { ...session, table: { ...session.table, activePlayerId: id }, revision: nextRevision(session) }
}

export function advanceTurn(session: TableSession): TableSession {
  requireClearLanding(session)
  if (session.players.length < 2) return session
  const currentIndex = session.players.findIndex(player => player.id === session.table.activePlayerId)
  const nextPlayer = session.players[(currentIndex + 1) % session.players.length]
  return setActivePlayer(session, nextPlayer.id)
}

export function moveToTile(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  decks: Decks | undefined,
  playerId: string,
  targetIndex: number,
  options: { collectGo: boolean; triggerEvents: boolean },
): TableSession {
  requireClearLanding(session)
  const player = getPlayer(session, playerId)
  const target = getTile(board, targetIndex)
  const start = session.table.positions[playerId]
  if (!options.triggerEvents) {
    const payments: Payment[] = []
    if (options.collectGo && (targetIndex === 0 || targetIndex < start)) {
      const goPay = paymentForEvent(playerId, findBoardEvent(rules, 'go'))
      if (goPay) payments.push(goPay)
    }
    return commit(
      session,
      { ...session.table, positions: { ...session.table.positions, [playerId]: targetIndex }, activePlayerId: playerId, draws: [] },
      `${player.name} moved to “${target.name}”`,
      payments,
      start !== targetIndex ? [{ kind: 'move', playerId, path: [start, targetIndex] }] : [],
    )
  }
  const distance = forwardDistance(start, targetIndex, board.length)
  return resolveMove(
    session,
    rules,
    board,
    playerId,
    targetIndex,
    options.collectGo ? (distance || board.length) : undefined,
    decks,
  )
}

export function quoteLanding(session: TableSession, rules: RulePack, board: readonly BoardTile[], roll?: number): LandingQuote | null {
  const pending = session.table.pending
  if (!pending) return null
  const tile = getTile(board, pending.tileIndex)
  if (pending.kind === 'purchase' && tile.kind !== 'event') {
    return { ...pending, amount: tile.price, explanation: 'Buy at list price or hold an auction and enter the result.' }
  }

  if (pending.kind === 'tax' && tile.kind === 'event') {
    const event = findBoardEvent(rules, tile.eventId)
    if (event?.effect.kind !== 'bank-payment') throw new Error('Missing fee rule.')
    return { ...pending, amount: event.effect.amount, explanation: 'Raise cash at the table, then return to pay.' }
  }

  if (pending.kind === 'card') {
    return { ...pending, explanation: 'Draw a physical card. Record any payments and confirm when done.' }
  }
  if (pending.kind === 'card-payment' && pending.payments?.length) {
    return {
      ...pending,
      amount: pending.payments.reduce((sum, payment) => sum + payment.amount, 0),
      canPay: canCoverPayments(session.players, pending.payments),
      explanation: '“' + pending.cardTitle + '” pending. Pay in full when ready.',
    }
  }
  if (pending.kind === 'jail') {
    return { ...pending, explanation: 'Token moved to jail. Handle release at the table.' }
  }

  if (pending.kind !== 'rent' || tile.kind === 'event') throw new Error('Check the board. This landing is no longer valid.')
  const property = session.table.properties[tile.id]
  if (!property || property.ownerId === pending.playerId || property.mortgaged) throw new Error('No rent due.')
  const { ownerId } = property
  if (tile.kind === 'street') {
    const complete = board.filter(item => item.kind === 'street' && item.group === tile.group)
      .every(item => session.table.properties[item.id]?.ownerId === ownerId)
    const multiplier = property.buildings === 0 && complete ? rules.rent.completeColorSetMultiplier : 1
    const amount = streetRent(tile, property.buildings, complete, rules)
    const explanation = property.buildings === 5 ? 'Hotel rent.'
      : property.buildings ? `Rent for ${property.buildings} ${property.buildings === 1 ? 'house' : 'houses'}.`
      : complete && tile.setRent !== undefined ? 'Full colour set rent.' : complete ? `Full set. Base rent × ${multiplier}.` : 'Base rent applies.'
    return { ...pending, ownerId, amount, explanation }
  }

  const count = board.filter(item => item.kind === tile.kind && session.table.properties[item.id]?.ownerId === ownerId).length
  if (tile.kind === 'railroad') {
    const amount = rules.rent.railroadByOwnedCount[count - 1]
    if (amount === undefined) throw new Error('Missing railroad rent.')
    const multiplier = pending.rentMultiplier ?? 1
    return { ...pending, ownerId, amount: amount * multiplier, explanation: `Owner holds ${count} ${count === 1 ? 'railroad' : 'railroads'}. ${multiplier === 1 ? '' : `Card multiplier × ${multiplier}.`}` }
  }

  const special = pending.rentMultiplier
  const utilityRules: RulePack = special === undefined ? rules : {
    ...rules,
    rent: { ...rules.rent, utility: { roll: 'reroll', multiplierByOwnedCount: rules.rent.utility.multiplierByOwnedCount.map(() => special) } },
  }
  const needsInput = utilityRules.rent.utility.roll === 'reroll' || pending.steps === undefined
  const utility = quoteUtilityRent(utilityRules, {
    ownedCount: count,
    mortgaged: false,
    landingRoll: pending.steps ?? roll,
    reroll: roll,
  })
  if (utility.status === 'needs-roll') {
    const instruction = utility.roll === 'reroll' ? 'roll both dice again' : 'check your roll'
    return { ...pending, ownerId, needsRoll: true, allowAmountOverride: true, explanation: `Please ${instruction} and enter the total or amount.` }
  }
  return { ...pending, ownerId, amount: utility.amount, allowAmountOverride: needsInput, explanation: utility.explanation }
}

export function settleLanding(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  choice: 'buy' | 'pay' | 'dismiss',
  options?: { roll?: number; amountOverride?: number; auctionPrice?: number; auctionBuyerId?: string },
): TableSession {
  const quote = quoteLanding(session, rules, board, choice === 'pay' && options?.amountOverride === undefined ? options?.roll : undefined)
  if (!quote) throw new Error('No pending landing.')
  const tile = getTile(board, quote.tileIndex)
  const table = { ...session.table, pending: null }
  if (choice === 'dismiss') {
    if (quote.kind === 'tax') throw new Error('Tax still due.')
    if (quote.kind === 'card-payment') throw new Error('Card payment still due.')
    const label = quote.kind === 'purchase' ? `“${tile.name}” received no bids`
      : quote.kind === 'rent' ? `“${tile.name}” rent unclaimed`
      : `Resolved “${tile.name}”`
    return commit(session, table, label)
  }

  if (choice === 'buy' && quote.kind === 'purchase' && tile.kind !== 'event') {
    if (session.table.properties[tile.id]) throw new Error('Already owned.')
    const buyerId = options?.auctionPrice !== undefined ? options.auctionBuyerId ?? quote.playerId : quote.playerId
    const buyer = getPlayer(session, buyerId)
    const amount = options?.auctionPrice ?? tile.price
    if (options?.auctionPrice !== undefined && amount < rules.auction.openingBid) {
      throw new Error(`Minimum bid · ${rules.auction.openingBid}.`)
    }
    const property = { ownerId: buyerId, buildings: 0, mortgaged: false }
    const action = options?.auctionPrice === undefined ? ' bought ' : ' won at auction · '
    return commit(session, {
      ...table,
      properties: { ...table.properties, [tile.id]: property },
    }, `${buyer.name}${action}“${tile.name}”`, [{ from: buyerId, to: BANK, amount, note: `${action}${tile.name}` }])
  }

  if (choice === 'pay' && quote.kind === 'card-payment' && session.table.pending?.payments) {
    if (!quote.canPay) throw new Error('Some players need more cash.')
    return commit(session, table, 'Card settlement', session.table.pending.payments)
  }

  if (choice === 'pay' && (quote.kind === 'rent' || quote.kind === 'tax')) {
    const override = options?.amountOverride
    if (override !== undefined && !quote.allowAmountOverride) throw new Error('The board sets this amount.')
    if (override !== undefined && (!Number.isSafeInteger(override) || override <= 0)) throw new Error('Enter a positive integer.')
    const amount = override ?? quote.amount
    if (amount === undefined) throw new Error('Enter the dice total or amount.')
    const note = (quote.kind === 'rent' ? `${tile.name} rent` : tile.name) + (override === undefined ? '' : ' (manual)')
    return commit(session, table, `Pay ${note}`, amount ? [{ from: quote.playerId, to: quote.ownerId ?? BANK, amount, note }] : [])
  }

  throw new Error('Action does not match this landing.')
}

export function changeBuildings(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  tileId: string,
  delta: 1 | -1,
): TableSession {
  if (delta !== 1 && delta !== -1) throw new Error('Change one building at a time.')
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (tile?.kind !== 'street' || !property) throw new Error('Only owned streets can have buildings.')
  const group = board.filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
  const groupProperties = group.map(candidate => session.table.properties[candidate.id])
  if (groupProperties.some(candidate => candidate?.ownerId !== property.ownerId)) throw new Error('Complete the set first.')
  if (groupProperties.some(candidate => candidate.mortgaged)) throw new Error('Redeem all mortgages in this set first.')

  const buildings = property.buildings + delta
  if (buildings < 0 || buildings > 5) throw new Error('Building limit reached.')
  const levels = group.map(candidate => candidate.id === tileId ? buildings : session.table.properties[candidate.id].buildings)
  if (Math.max(...levels) - Math.min(...levels) > 1) throw new Error('Build or sell evenly. Keep levels within one step.')

  const properties = { ...session.table.properties, [tileId]: { ...property, buildings } }
  const occupied = Object.values(properties)
  const houses = occupied.reduce((sum, item) => sum + (item.buildings === 5 ? 0 : item.buildings), 0)
  const hotels = occupied.filter(item => item.buildings === 5).length
  if (houses > rules.buildings.housesInBank || hotels > rules.buildings.hotelsInBank) {
    throw new Error('Bank stock is too low.')
  }
  const note = delta > 0 ? (buildings === 5 ? 'Build hotel' : 'Build house') : (property.buildings === 5 ? 'Sell hotel' : 'Sell house')
  const payment = delta > 0
    ? { from: property.ownerId, to: BANK, amount: tile.buildCost, note: `${tile.name} · ${note}` }
    : { from: BANK, to: property.ownerId, amount: Math.max(1, Math.floor(tile.buildCost / 2)), note: `${tile.name} · ${note}` }
  return commit(session, { ...session.table, properties }, `${tile.name} · ${note}`, [payment])
}

export function redemptionPrice(tile: Extract<BoardTile, { mortgage: number }>, rules: RulePack) {
  // 利息先按整数百分比计算，避免 200 × 1.1 向上取整为 221。
  return tile.mortgage + Math.ceil(tile.mortgage * rules.mortgage.redemptionInterestPercent / 100)
}

export function toggleMortgage(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  tileId: string,
): TableSession {
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (!tile || tile.kind === 'event' || !property) throw new Error('Buy the property first.')
  if (!property.mortgaged) {
    if (tile.kind === 'street') {
      const hasBuildings = board
        .filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
        .some(candidate => (session.table.properties[candidate.id]?.buildings ?? 0) > 0)
      if (hasBuildings) throw new Error('Sell all buildings in this set before mortgaging.')
    }
    const properties = { ...session.table.properties, [tileId]: { ...property, mortgaged: true } }
    return commit(session, { ...session.table, properties }, `Mortgaged “${tile.name}”`, [
      { from: BANK, to: property.ownerId, amount: tile.mortgage, note: `${tile.name} mortgage` },
    ])
  }
  const cost = redemptionPrice(tile, rules)
  const properties = { ...session.table.properties, [tileId]: { ...property, mortgaged: false } }
  return commit(session, { ...session.table, properties }, `Redeemed “${tile.name}”`, [
    { from: property.ownerId, to: BANK, amount: cost, note: `${tile.name} · Redeem` },
  ])
}

export function transferProperty(
  session: TableSession,
  board: readonly BoardTile[],
  tileId: string,
  newOwnerId: string,
  price = 0,
): TableSession {
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (!tile || tile.kind === 'event' || !property) throw new Error('Only owned deeds can be traded.')
  if (property.ownerId === newOwnerId) throw new Error('Select another player.')
  if (session.table.pending?.kind === 'rent' && board[session.table.pending.tileIndex]?.id === tileId) {
    throw new Error('Settle rent before trading.')
  }
  const seller = getPlayer(session, property.ownerId)
  const buyer = getPlayer(session, newOwnerId)
  if (!Number.isSafeInteger(price) || price < 0) throw new Error('Enter a non-negative whole price.')
  if (tile.kind === 'street') {
    const hasBuildings = board
      .filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
      .some(candidate => (session.table.properties[candidate.id]?.buildings ?? 0) > 0)
    if (hasBuildings) throw new Error('Sell buildings in the set before trading.')
  }
  const properties = { ...session.table.properties, [tileId]: { ...property, ownerId: newOwnerId } }
  const payments: Payment[] = price > 0
    ? [{ from: newOwnerId, to: property.ownerId, amount: price, note: `Trade · ${tile.name}` }]
    : []
  const label = price > 0
    ? `${seller.name} sold for ¤ ${price.toLocaleString('en-GB')} · “${tile.name}” to ${buyer.name}`
    : `${seller.name} transferred “${tile.name}” to ${buyer.name}`
  return commit(session, { ...session.table, properties }, label, payments)
}

export type PhysicalCardEffect =
  | { kind: 'cash'; amount: number; note?: string }
  | { kind: 'each-player'; amount: number; note?: string }
  | { kind: 'keep-jail-card' }
  | { kind: 'move'; targetIndex: number; collectGo: boolean; triggerEvents: boolean }
  | { kind: 'jail' }
  | { kind: 'none' }

export function settlePhysicalCard(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  decks: Decks,
  effect: PhysicalCardEffect,
  activeDecks?: Decks,
): TableSession {
  const pending = session.table.pending
  if (!pending || pending.kind !== 'card') throw new Error('No physical card pending.')
  const tile = getTile(board, pending.tileIndex)
  const player = getPlayer(session, pending.playerId)
  const baseTable: TableState = { ...session.table, pending: null }
  const deckName = tile.kind === 'event' && tile.eventId === 'chance' ? 'Chance' : 'Community Chest'

  if (effect.kind === 'none') {
    return commit(session, baseTable, `${player.name} resolved “${tile.name}” physical card`)
  }

  if (effect.kind === 'jail') {
    const jailIndex = board.findIndex(item => item.kind === 'event' && item.eventId === 'just-visiting')
    if (jailIndex < 0) throw new Error('No jail space.')
    const start = session.table.positions[pending.playerId]
    const positions = { ...session.table.positions, [pending.playerId]: jailIndex }
    return commit(
      session,
      { ...baseTable, positions, draws: [] },
      `${player.name} · ${deckName} · Go to jail`,
      [],
      start !== jailIndex ? [{ kind: 'move', playerId: pending.playerId, path: [start, jailIndex] }] : [],
    )
  }

  if (effect.kind === 'move') {
    const target = getTile(board, effect.targetIndex)
    const start = session.table.positions[pending.playerId]
    const cleared: TableSession = { ...session, table: baseTable }
    if (!effect.triggerEvents) {
      const payments: Payment[] = []
      const passesOrLandsGo = effect.collectGo && (effect.targetIndex === 0 || effect.targetIndex < start)
      if (passesOrLandsGo) {
        const goPay = paymentForEvent(pending.playerId, findBoardEvent(rules, 'go'))
        if (goPay) payments.push(goPay)
      }
      return commit(
        session,
        { ...baseTable, positions: { ...session.table.positions, [pending.playerId]: effect.targetIndex }, draws: [] },
        `${player.name} · ${deckName} · Move to “${target.name}”`,
        payments,
        start !== effect.targetIndex ? [{ kind: 'move', playerId: pending.playerId, path: [start, effect.targetIndex] }] : [],
      )
    }
    const distance = forwardDistance(start, effect.targetIndex, board.length)
    return resolveMove(
      cleared,
      rules,
      board,
      pending.playerId,
      effect.targetIndex,
      effect.collectGo ? (distance || board.length) : undefined,
      activeDecks,
    )
  }

  if (effect.kind === 'keep-jail-card') {
    const deck: DeckId = tile.kind === 'event' && tile.eventId === 'chance' ? 'chance' : 'community-chest'
    const keepCard = decks[deck].find(card => card.effect.kind === 'keep')
    if (!keepCard) throw new Error('Missing jail card rule.')
    const alreadyHeld = Object.values(session.table.heldCards)
      .flat()
      .some(card => card.deck === deck && card.cardId === keepCard.id)
    if (alreadyHeld) throw new Error(`${deckName} jail card is already held.`)
    const heldCards = {
      ...session.table.heldCards,
      [pending.playerId]: [...(session.table.heldCards[pending.playerId] ?? []), { deck, cardId: keepCard.id }],
    }
    const deckQueues = {
      ...session.table.deckQueues,
      [deck]: session.table.deckQueues[deck].filter(id => id !== keepCard.id),
    }
    return commit(session, { ...baseTable, heldCards, deckQueues }, `${player.name} received a ${deckName} jail card`)
  }

  if (!Number.isSafeInteger(effect.amount) || effect.amount === 0) {
    throw new Error('Enter a non-zero whole amount.')
  }
  const absAmount = Math.abs(effect.amount)
  const income = effect.amount > 0
  const customNote = effect.note?.trim()
  const note = customNote || `${deckName}${income ? ' reward' : ' charge'}`

  if (effect.kind === 'cash') {
    const payment: Payment = {
      from: income ? BANK : pending.playerId,
      to: income ? pending.playerId : BANK,
      amount: absAmount,
      note,
    }
    return commit(session, baseTable, `${player.name} · ${deckName} · ${income ? 'Collect ' : 'Pay '} ¤ ${absAmount.toLocaleString('en-GB')}`, [payment])
  }

  const others = session.players.filter(person => person.id !== pending.playerId)
  if (!others.length) return commit(session, baseTable, `${player.name} resolved “${tile.name}” physical card`)
  const payments: Payment[] = others.map(person => ({
    from: income ? person.id : pending.playerId,
    to: income ? pending.playerId : person.id,
    amount: absAmount,
    note: customNote || `${deckName} · All players · ${income ? 'Credit' : 'Debit'}`,
  }))
  return commit(
    session,
    baseTable,
    `${player.name} · ${deckName} · ${income ? 'Collect from each player' : 'Pay each player'} ¤ ${absAmount.toLocaleString('en-GB')}`,
    payments,
  )
}

export function useJailCard(session: TableSession, playerId: string): TableSession {
  const player = getPlayer(session, playerId)
  const cards = session.table.heldCards[playerId] ?? []
  if (!cards.length) throw new Error(`${player.name} has no jail card.`)
  const [used, ...rest] = cards
  const heldCards = { ...session.table.heldCards }
  if (rest.length) heldCards[playerId] = rest
  else delete heldCards[playerId]
  const currentQueue = session.table.deckQueues[used.deck]
  const deckQueues = currentQueue.length > 0 && !currentQueue.includes(used.cardId)
    ? { ...session.table.deckQueues, [used.deck]: [...currentQueue, used.cardId] }
    : session.table.deckQueues
  return commit(session, { ...session.table, heldCards, deckQueues }, `${player.name} used a jail card`)
}

export function undoLabel(session: TableSession): string | undefined {
  const entry = session.entries.find(candidate => !candidate.undoneAt)
  return session.operations[0]?.label ?? (entry ? entry.note || 'Last bank transaction' : undefined)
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
