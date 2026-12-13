// Core table engine for the physical-board companion. The engine never rolls
// dice and never picks a random card by itself: real dice, cards and auctions
// happen on the table, and the operator records the outcome here. A TableSession
// is a ledger Session plus board state, and every mutation is committed as one
// undoable operation that snapshots players and table first.
import type { BoardTile } from '../data/boards/c1009-board.ts'
import type { CardDefinition, DeckId } from '../data/boards/c1009-cards.ts'
import { findBoardEvent, quoteUtilityRent } from './game.ts'
import { applyPayment, BANK, undoPayment, type Payment, type Session } from './ledger.ts'
import type { RulePack } from './rules/rule-pack.ts'

// A landing that still needs a decision. It lives in table.pending until
// settleLanding is called, so the engine can be closed mid-event.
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
// PresentationStep lists the ordered steps for replaying an action: token paths,
// then payment highlights, then drawn cards. Payments reference ledger entry ids
// instead of copying amounts, so the UI always shows the recorded transaction.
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
// TableOperation is one undoable unit. `before` snapshots players and table for
// rollback; `entryIds` names the entries this operation created so undo stamps
// exactly those. Presentation steps are replay-only and never affect state.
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

// Promote a ledger session to a table session: every player starts on tile 0
// and the first player is active.
export function addTable(session: Session): TableSession {
  if (!session.players.length) throw new Error('请先添加玩家。')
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

// The single mutation funnel. Payments are applied through the ledger in order,
// then the resulting table is stored together with a snapshot of the previous
// players and table. Undo therefore restores balances directly instead of
// replaying or reversing individual entries.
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
  const from = payment.from === BANK ? '银行' : getPlayer(session, payment.from).name
  const to = payment.to === BANK ? '银行' : getPlayer(session, payment.to).name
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

  // Apply a batch through a projected session so later payments in the same move
  // can spend money earned earlier in the batch. Returns false for unaffordable
  // optional fees; callers decide whether that is fatal.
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
    if (jail < 0) throw new Error('本棋盘缺少监狱格。')
    if (table.positions[playerId] !== jail) showMovement([table.positions[playerId], jail])
    table.positions[playerId] = jail
    table.pending = { kind: 'jail', playerId, tileIndex }
  }

  // Walk the token to a destination. 'forward'/'backward' routes step square by
  // square and settle 'land-or-pass' events on the way, while 'direct' jumps
  // without touching the path. The destination is settled last.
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
        if (!queue([payment])) throw new Error('余额不足以支付经过该格产生的费用。')
        path = [index]
      }
      showMovement(path)
    }
    table.positions[playerId] = target
    settleAt(target, collectOnGo, rentMultiplier, dice)
  }

  // Settle the destination square: events first, then unowned, own, mortgaged and
  // rent cases. Rent with a known amount is paid immediately; anything needing a
  // dice roll stays pending for settleLanding.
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
      const queued = quote.amount === 0 || queue([{ from: playerId, to: property.ownerId, amount: quote.amount, note: tile.name + '租金' }])
      if (queued) table.pending = null
    }
  }

  // Draw from the matching deck. Held cards are excluded and the queued order is
  // honoured, falling back to a deterministic shuffle. If the deck is empty the
  // landing stays pending so the physical deck can be used instead. Movement
  // effects re-enter follow(), which is why the draw count is capped above.
  function drawCard(deck: DeckId, tileIndex: number) {
    const definitions = decks?.[deck]
    if (!definitions?.length) {
      table.pending = { kind: 'card', playerId, tileIndex }
      return
    }
    if (table.draws.length >= 32) throw new Error('本次移动触发的抽牌次数过多。')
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
    const note = '抽牌：' + title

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
        throw new Error('本棋盘缺少卡片指定类型的地产。')
      }
    }
  }

  follow(targetIndex, steps !== undefined, true, undefined, steps)
  const actualTile = getTile(board, table.positions[playerId])
  const label = actualTile.id === target.id
    ? `${player.name}走到「${target.name}」`
    : `${player.name}走到「${target.name}」，随后前往「${actualTile.name}」`
  return commit(session, table, label, payments, presentation)
}

// Normal dice move: the operator enters the physical dice total and the engine
// derives the destination while treating every passed square as walked.
export function movePlayer(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  playerId: string,
  steps: number,
  decks?: Decks,
): TableSession {
  if (!Number.isInteger(steps) || steps < rules.turn.diceCount || steps > rules.turn.diceCount * rules.turn.diceSides) {
    throw new Error('请输入实体骰子的有效合计点数。')
  }
  const start = session.table.positions[playerId]
  getTile(board, start)
  return resolveMove(session, rules, board, playerId, (start + steps) % board.length, steps, decks)
}

// Classify a dragged token. A forward distance within one dice roll counts as a
// normal move; anything else is treated as a plain jump to the target.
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
  }, `校正${player.name}的位置到「${tile.name}」`, [], [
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

// Move to an explicit tile, used for card effects recorded by hand. With events
// disabled only the token (and optional GO income) changes; with events enabled
// the full landing pipeline runs as if the token had walked there.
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
      `${player.name}移动到「${target.name}」`,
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

// Build the UI-facing quote for the pending landing without mutating anything.
// Street rent multiplies the printed table by the color-set bonus, railroads
// scale with owned count, and utilities delegate to quoteUtilityRent. Stale or
// unknown landings throw instead of guessing an amount.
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
  if (pending.kind === 'card-payment' && pending.payments?.length) {
    return {
      ...pending,
      amount: pending.payments.reduce((sum, payment) => sum + payment.amount, 0),
      canPay: canCoverPayments(session.players, pending.payments),
      explanation: '「' + pending.cardTitle + '」的款项待结算。资金备齐后一次支付。',
    }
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
    const multiplier = pending.rentMultiplier ?? 1
    return { ...pending, ownerId, amount: amount * multiplier, explanation: `业主持有 ${count} 条铁路。${multiplier === 1 ? '' : `抽牌要求普通租金乘 ${multiplier}。`}` }
  }

  // A forced rent multiplier (for example a card demanding double rent) is
  // expressed by overriding the rule pack, so quoteUtilityRent stays the only
  // place that knows how utility rent is computed.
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
    const instruction = utility.roll === 'reroll' ? '按规则重掷实体骰子' : '核对这次落地的实体骰子'
    return { ...pending, ownerId, needsRoll: true, allowAmountOverride: true, explanation: `请${instruction}，录入点数或实际结算金额。` }
  }
  return { ...pending, ownerId, amount: utility.amount, allowAmountOverride: needsInput, explanation: utility.explanation }
}

// Resolve the pending landing with the operator's choice. 'buy' also records an
// auction result via auctionPrice/auctionBuyerId, 'pay' settles rent, tax or a
// card debt, and 'dismiss' closes events that need no money. The resolution is
// one commit, so it undoes as a single step.
export function settleLanding(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  choice: 'buy' | 'pay' | 'dismiss',
  options?: { roll?: number; amountOverride?: number; auctionPrice?: number; auctionBuyerId?: string },
): TableSession {
  const quote = quoteLanding(session, rules, board, choice === 'pay' && options?.amountOverride === undefined ? options?.roll : undefined)
  if (!quote) throw new Error('当前没有待处理的落地事件。')
  const tile = getTile(board, quote.tileIndex)
  const table = { ...session.table, pending: null }
  if (choice === 'dismiss') {
    if (quote.kind === 'tax') throw new Error('这笔税费仍未缴纳。')
    if (quote.kind === 'card-payment') throw new Error('这张卡的款项仍未结算。')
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

  if (choice === 'pay' && quote.kind === 'card-payment' && session.table.pending?.payments) {
    if (!quote.canPay) throw new Error('部分付款人余额不足，请先在桌上处理筹款。')
    return commit(session, table, '结算抽牌款项', session.table.pending.payments)
  }

  if (choice === 'pay' && (quote.kind === 'rent' || quote.kind === 'tax')) {
    const override = options?.amountOverride
    if (override !== undefined && !quote.allowAmountOverride) throw new Error('本项金额由棋盘规则决定。')
    if (override !== undefined && (!Number.isSafeInteger(override) || override <= 0)) throw new Error('请输入正整数结算金额。')
    const amount = override ?? quote.amount
    if (amount === undefined) throw new Error('请先录入骰点或实际结算金额。')
    const note = (quote.kind === 'rent' ? `${tile.name}租金` : tile.name) + (override === undefined ? '' : '（手工录入）')
    return commit(session, table, `支付${note}`, amount ? [{ from: quote.playerId, to: quote.ownerId ?? BANK, amount, note }] : [])
  }

  throw new Error('这一步与当前落地事件不匹配。')
}

// Buy or sell one building level. House rules enforced here: the whole color
// group must be owned and unmortgaged, levels must stay within one of each
// other, and physical bank stock limits apply. Selling refunds half the build
// cost, rounded down but never below 1.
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
    : { from: BANK, to: property.ownerId, amount: Math.max(1, Math.floor(tile.buildCost / 2)), note: `${tile.name}${note}` }
  return commit(session, { ...session.table, properties }, `${tile.name}${note}`, [payment])
}

export function redemptionPrice(tile: Extract<BoardTile, { mortgage: number }>, rules: RulePack) {
  return Math.ceil(tile.mortgage * (1 + rules.mortgage.redemptionInterestPercent / 100))
}

// Mortgage or redeem one property. Mortgaging pays the printed value to the
// owner, redeeming charges the interest-inclusive price. A street group must be
// clear of buildings before either direction is allowed.
export function toggleMortgage(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  tileId: string,
): TableSession {
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (!tile || tile.kind === 'event' || !property) throw new Error('只有已购入的地产可以办理抵押或赎回。')
  if (!property.mortgaged) {
    if (tile.kind === 'street') {
      const hasBuildings = board
        .filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
        .some(candidate => (session.table.properties[candidate.id]?.buildings ?? 0) > 0)
      if (hasBuildings) throw new Error('请先售出同色组的所有房屋和酒店，再办理抵押。')
    }
    const properties = { ...session.table.properties, [tileId]: { ...property, mortgaged: true } }
    return commit(session, { ...session.table, properties }, `抵押「${tile.name}」`, [
      { from: BANK, to: property.ownerId, amount: tile.mortgage, note: `${tile.name}抵押借款` },
    ])
  }
  const cost = redemptionPrice(tile, rules)
  const properties = { ...session.table.properties, [tileId]: { ...property, mortgaged: false } }
  return commit(session, { ...session.table, properties }, `赎回「${tile.name}」`, [
    { from: property.ownerId, to: BANK, amount: cost, note: `${tile.name}赎回` },
  ])
}

// Hand a property to another player, optionally for an agreed price. The move is
// blocked while rent on that tile is unresolved and while its color group still
// has buildings, so ownership and buildings never drift apart. A zero price is a
// plain hand-over with no ledger entry.
export function transferProperty(
  session: TableSession,
  board: readonly BoardTile[],
  tileId: string,
  newOwnerId: string,
  price = 0,
): TableSession {
  const tile = board.find(candidate => candidate.id === tileId)
  const property = session.table.properties[tileId]
  if (!tile || tile.kind === 'event' || !property) throw new Error('只有已购入的地产可以过户交易。')
  if (property.ownerId === newOwnerId) throw new Error('请选择其他玩家作为接收方。')
  if (session.table.pending?.kind === 'rent' && board[session.table.pending.tileIndex]?.id === tileId) {
    throw new Error('请先完成该地块的当前租金结算，再办理过户。')
  }
  const seller = getPlayer(session, property.ownerId)
  const buyer = getPlayer(session, newOwnerId)
  if (!Number.isSafeInteger(price) || price < 0) throw new Error('交易金额须为大于或等于 0 的整数。')
  if (tile.kind === 'street') {
    const hasBuildings = board
      .filter(candidate => candidate.kind === 'street' && candidate.group === tile.group)
      .some(candidate => (session.table.properties[candidate.id]?.buildings ?? 0) > 0)
    if (hasBuildings) throw new Error('同色组尚有房屋或酒店，请先售出建筑后再转让地产。')
  }
  const properties = { ...session.table.properties, [tileId]: { ...property, ownerId: newOwnerId } }
  const payments: Payment[] = price > 0
    ? [{ from: newOwnerId, to: property.ownerId, amount: price, note: `交易购买${tile.name}` }]
    : []
  const label = price > 0
    ? `${seller.name}以 ¤ ${price.toLocaleString('zh-CN')} 将「${tile.name}」转给${buyer.name}`
    : `${seller.name}将「${tile.name}」过户给${buyer.name}`
  return commit(session, { ...session.table, properties }, label, payments)
}

// Effect chosen by the operator after reading a physical card, mirroring the
// data-driven card effects used by the digital decks.
export type PhysicalCardEffect =
  | { kind: 'cash'; amount: number; note?: string }
  | { kind: 'each-player'; amount: number; note?: string }
  | { kind: 'keep-jail-card' }
  | { kind: 'move'; targetIndex: number; collectGo: boolean; triggerEvents: boolean }
  | { kind: 'jail' }
  | { kind: 'none' }

// Apply a manually entered card effect. activeDecks is passed through so a card
// that moves the token can still draw follow-up cards. Money effects become
// ordinary ledger payments, so they show up in history and undo normally.
export function settlePhysicalCard(
  session: TableSession,
  rules: RulePack,
  board: readonly BoardTile[],
  decks: Decks,
  effect: PhysicalCardEffect,
  activeDecks?: Decks,
): TableSession {
  const pending = session.table.pending
  if (!pending || pending.kind !== 'card') throw new Error('当前没有待处理的线下抽卡事件。')
  const tile = getTile(board, pending.tileIndex)
  const player = getPlayer(session, pending.playerId)
  const baseTable: TableState = { ...session.table, pending: null }
  const deckName = tile.kind === 'event' && tile.eventId === 'chance' ? '机会卡' : '公益福利卡'

  if (effect.kind === 'none') {
    return commit(session, baseTable, `${player.name}完成「${tile.name}」线下抽卡`)
  }

  if (effect.kind === 'jail') {
    const jailIndex = board.findIndex(item => item.kind === 'event' && item.eventId === 'just-visiting')
    if (jailIndex < 0) throw new Error('本棋盘缺少监狱格。')
    const start = session.table.positions[pending.playerId]
    const positions = { ...session.table.positions, [pending.playerId]: jailIndex }
    return commit(
      session,
      { ...baseTable, positions, draws: [] },
      `${player.name}${deckName}：直接前往监狱`,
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
        `${player.name}${deckName}：前往「${target.name}」`,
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
    if (!keepCard) throw new Error('当前规则包未定义出狱卡。')
    const alreadyHeld = Object.values(session.table.heldCards)
      .flat()
      .some(card => card.deck === deck && card.cardId === keepCard.id)
    if (alreadyHeld) throw new Error(`${deckName}的出狱卡已被其他玩家持有。`)
    const heldCards = {
      ...session.table.heldCards,
      [pending.playerId]: [...(session.table.heldCards[pending.playerId] ?? []), { deck, cardId: keepCard.id }],
    }
    const deckQueues = {
      ...session.table.deckQueues,
      [deck]: session.table.deckQueues[deck].filter(id => id !== keepCard.id),
    }
    return commit(session, { ...baseTable, heldCards, deckQueues }, `${player.name}获得一张${deckName}出狱卡`)
  }

  if (!Number.isSafeInteger(effect.amount) || effect.amount === 0) {
    throw new Error('请输入非零的整数金额。')
  }
  const absAmount = Math.abs(effect.amount)
  const income = effect.amount > 0
  const customNote = effect.note?.trim()
  const note = customNote || `${deckName}${income ? '奖励' : '支出'}`

  if (effect.kind === 'cash') {
    const payment: Payment = {
      from: income ? BANK : pending.playerId,
      to: income ? pending.playerId : BANK,
      amount: absAmount,
      note,
    }
    return commit(session, baseTable, `${player.name}${deckName}：${income ? '领' : '付'} ¤ ${absAmount.toLocaleString('zh-CN')}`, [payment])
  }

  const others = session.players.filter(person => person.id !== pending.playerId)
  if (!others.length) return commit(session, baseTable, `${player.name}完成「${tile.name}」线下抽卡`)
  const payments: Payment[] = others.map(person => ({
    from: income ? person.id : pending.playerId,
    to: income ? pending.playerId : person.id,
    amount: absAmount,
    note: customNote || `${deckName}全员${income ? '收款' : '付款'}`,
  }))
  return commit(
    session,
    baseTable,
    `${player.name}${deckName}：${income ? '向每人收取' : '向每人支付'} ¤ ${absAmount.toLocaleString('zh-CN')}`,
    payments,
  )
}

export function useJailCard(session: TableSession, playerId: string): TableSession {
  const player = getPlayer(session, playerId)
  const cards = session.table.heldCards[playerId] ?? []
  if (!cards.length) throw new Error(`${player.name}目前没有出狱卡。`)
  const [used, ...rest] = cards
  const heldCards = { ...session.table.heldCards }
  if (rest.length) heldCards[playerId] = rest
  else delete heldCards[playerId]
  const currentQueue = session.table.deckQueues[used.deck]
  const deckQueues = currentQueue.length > 0 && !currentQueue.includes(used.cardId)
    ? { ...session.table.deckQueues, [used.deck]: [...currentQueue, used.cardId] }
    : session.table.deckQueues
  return commit(session, { ...session.table, heldCards, deckQueues }, `${player.name}使用了一张出狱卡`)
}

export function undoLabel(session: TableSession): string | undefined {
  const entry = session.entries.find(candidate => !candidate.undoneAt)
  return session.operations[0]?.label ?? (entry ? entry.note || '最近一笔银行交易' : undefined)
}

// Undo the newest operation: restore the players/table snapshot and stamp the
// ledger entries it created as undone. Sessions with no operations (only manual
// payments) fall back to undoPayment, keeping the two undo layers consistent.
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
