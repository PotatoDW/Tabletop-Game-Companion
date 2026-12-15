import { c1009Profile } from '../data/boards/c1009-us-2017.ts'
import type { DeckId } from '../data/boards/c1009-cards.ts'
import { BANK, MAX_PAYMENT_NOTE_LENGTH, MAX_PLAYER_NAME_LENGTH, type Session } from '../game/ledger.ts'
import { addTable, freshDeckState, type TableDeckState, type TableOperation, type TableSession, type TableState } from '../game/table.ts'

export const SESSION_STORAGE_KEY = 'monopoly-companion.session'
const SAVE_VERSION = 3
// 自定义规则包只改金额，棋盘格编号、顺序和牌组沿用该基线。
const { board, decks } = c1009Profile
const deckIds: readonly DeckId[] = ['chance', 'community-chest']
type OldTable = Omit<TableState, keyof TableDeckState>
type SavedTable = Omit<TableSession, 'table' | 'operations'> & {
  table: OldTable
  operations: (Omit<TableOperation, 'before'> & { before: { table: OldTable; players: Session['players'] } })[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonemptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function getPlayerIds(value: unknown): Set<string> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const player of value) {
    if (!isObject(player) || !isNonemptyText(player.id) || ids.has(player.id) || player.id === BANK) return undefined
    if (!isNonemptyText(player.name) || player.name !== player.name.trim()
      || player.name.length > MAX_PLAYER_NAME_LENGTH || names.has(player.name) || !isMoney(player.balance)) return undefined
    ids.add(player.id)
    names.add(player.name)
  }
  return ids
}

function isSession(value: unknown, legacy: boolean): value is Session {
  if (!isObject(value) || !isNonemptyText(value.id) || !isMoney(value.revision)) return false
  const { rulePack, players, entries } = value
  if (!isObject(rulePack) || !isNonemptyText(rulePack.id) || !isMoney(rulePack.revision) || !Array.isArray(entries)) return false
  const playerIds = getPlayerIds(players)
  if (!playerIds) return false
  const accounts = new Set([...playerIds, BANK])
  const entryIds = new Set<string>()
  let operationCount = entries.length
  for (const entry of entries) {
    if (!isObject(entry) || !isNonemptyText(entry.id) || entryIds.has(entry.id)) return false
    if (typeof entry.from !== 'string' || typeof entry.to !== 'string'
      || entry.from === entry.to || !accounts.has(entry.from) || !accounts.has(entry.to)) return false
    if (!isMoney(entry.amount) || entry.amount === 0 || typeof entry.note !== 'string'
      || entry.note.length > MAX_PAYMENT_NOTE_LENGTH || !isTimestamp(entry.createdAt)) return false
    if (entry.undoneAt !== undefined) {
      if (!isTimestamp(entry.undoneAt)) return false
      operationCount += 1
    }
    entryIds.add(entry.id)
  }
  return !legacy || value.revision === operationCount
}

function isPosition(value: unknown): value is number {
  return isMoney(value) && value < board.length
}

function hasCard(deck: unknown, cardId: unknown) {
  return (deck === 'chance' || deck === 'community-chest') && decks[deck].some(card => card.id === cardId)
}

function isDraw(value: unknown, playerIds: ReadonlySet<string>): value is TableDeckState['draws'][number] {
  return isObject(value) && isNonemptyText(value.id) && hasCard(value.deck, value.cardId)
    && typeof value.playerId === 'string' && playerIds.has(value.playerId)
}

function isDeckState(value: Record<string, unknown>, playerIds: ReadonlySet<string>) {
  if (!isObject(value.deckQueues) || !isObject(value.heldCards) || !Array.isArray(value.draws)) return false
  const placed = new Set<string>()
  for (const deck of deckIds) {
    const queue = value.deckQueues[deck]
    if (!Array.isArray(queue)) return false
    for (const id of queue) {
      const key = deck + ':' + String(id)
      if (!hasCard(deck, id) || placed.has(key)) return false
      placed.add(key)
    }
  }
  for (const [id, cards] of Object.entries(value.heldCards)) {
    if (!playerIds.has(id) || !Array.isArray(cards)) return false
    for (const card of cards) {
      if (!isObject(card) || !hasCard(card.deck, card.cardId)) return false
      const key = String(card.deck) + ':' + String(card.cardId)
      if (placed.has(key)) return false
      placed.add(key)
    }
  }
  const drawIds = new Set<string>()
  for (const draw of value.draws) {
    if (!isDraw(draw, playerIds) || drawIds.has(draw.id)) return false
    drawIds.add(draw.id)
  }
  return true
}

function isTable(value: unknown, playerIds: ReadonlySet<string>, requireDecks: boolean): value is OldTable {
  if (!isObject(value) || !isObject(value.positions) || !isObject(value.properties)) return false
  if (requireDecks && !isDeckState(value, playerIds)) return false
  if (typeof value.activePlayerId !== 'string' || !playerIds.has(value.activePlayerId)) return false
  if (Object.keys(value.positions).length !== playerIds.size) return false
  for (const id of playerIds) {
    if (!isPosition(value.positions[id])) return false
  }

  for (const [id, property] of Object.entries(value.properties)) {
    const tile = board.find(candidate => candidate.id === id)
    if (!tile || tile.kind === 'event' || !isObject(property)
      || typeof property.ownerId !== 'string' || !playerIds.has(property.ownerId)
      || !isMoney(property.buildings) || property.buildings > (tile.kind === 'street' ? 5 : 0)
      || typeof property.mortgaged !== 'boolean' || (property.mortgaged && property.buildings !== 0)) return false
  }

  const pending = value.pending
  if (pending === null) return true
  if (!isObject(pending) || typeof pending.playerId !== 'string' || !playerIds.has(pending.playerId)
    || !isPosition(pending.tileIndex) || (pending.steps !== undefined && (!isMoney(pending.steps) || pending.steps === 0))) return false
  const tile = board[pending.tileIndex]
  if (pending.kind === 'jail') {
    const current = board[value.positions[pending.playerId] as number]
    return current.kind === 'event' && current.eventId === 'just-visiting'
      && tile.kind === 'event' && ['go-to-jail', 'chance', 'community-chest'].includes(tile.eventId)
  }
  if (value.positions[pending.playerId] !== pending.tileIndex) return false
  if (pending.kind === 'card-payment') {
    return requireDecks && tile.kind === 'event' && ['chance', 'community-chest'].includes(tile.eventId)
      && isNonemptyText(pending.cardTitle) && Array.isArray(pending.payments) && pending.payments.length > 0
      && pending.payments.every(payment => isObject(payment)
        && typeof payment.from === 'string' && (payment.from === BANK || playerIds.has(payment.from))
        && typeof payment.to === 'string' && (payment.to === BANK || playerIds.has(payment.to)) && payment.from !== payment.to
        && isMoney(payment.amount) && payment.amount > 0 && typeof payment.note === 'string' && payment.note.length <= MAX_PAYMENT_NOTE_LENGTH)
  }
  if (pending.kind === 'tax' || pending.kind === 'card') return tile.kind === 'event'
  if (pending.kind === 'purchase') return tile.kind !== 'event' && !Object.hasOwn(value.properties, tile.id)
  if (pending.kind === 'rent' && tile.kind !== 'event') {
    const property = value.properties[tile.id]
    return isObject(property) && property.ownerId !== pending.playerId && property.mortgaged === false
      && (pending.rentMultiplier === undefined || (requireDecks && tile.kind !== 'street' && isMoney(pending.rentMultiplier) && pending.rentMultiplier > 0))
  }
  return false
}

function isPresentation(
  value: unknown,
  playerIds: ReadonlySet<string>,
  startPositions: Readonly<Record<string, number>>,
  entryIds: readonly string[],
) {
  // 旧存档没有演示顺序。已有顺序的存档须和棋子起点、流水顺序匹配。
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  const positions = new Map(Object.entries(startPositions))
  const draws = new Set<string>()
  let paymentIndex = entryIds.length - 1
  for (const step of value) {
    if (!isObject(step)) return false
    if (step.kind === 'move') {
      if (typeof step.playerId !== 'string' || !playerIds.has(step.playerId)
        || !Array.isArray(step.path) || step.path.length < 2 || step.path.length > board.length
        || !step.path.every(isPosition) || step.path[0] !== positions.get(step.playerId)) return false
      positions.set(step.playerId, step.path[step.path.length - 1])
    } else if (step.kind === 'payment') {
      if (paymentIndex < 0 || step.entryId !== entryIds[paymentIndex]) return false
      paymentIndex -= 1
    } else if (step.kind === 'card') {
      if (!isDraw(step.draw, playerIds) || draws.has(step.draw.id)) return false
      draws.add(step.draw.id)
    } else {
      return false
    }
  }
  return paymentIndex === -1
}

function isTableSession(value: unknown, requireDecks: true): value is TableSession
function isTableSession(value: unknown, requireDecks: false): value is SavedTable
function isTableSession(value: unknown, requireDecks: boolean): value is SavedTable {
  if (!isObject(value)) return false
  const { table, operations } = value
  if (!isSession(value, false) || !Array.isArray(operations) || operations.length > value.revision) return false
  const playerIds = new Set(value.players.map(player => player.id))
  if (!isTable(table, playerIds, requireDecks)) return false

  const operationIds = new Set<string>()
  const availableEntries = new Set(value.entries.filter(entry => !entry.undoneAt).map(entry => entry.id))
  for (const operation of operations) {
    if (!isObject(operation) || !isNonemptyText(operation.id) || operationIds.has(operation.id)
      || !isNonemptyText(operation.label) || !isObject(operation.before) || !Array.isArray(operation.entryIds)) return false
    const beforeIds = getPlayerIds(operation.before.players)
    if (!beforeIds || beforeIds.size !== playerIds.size || [...playerIds].some(id => !beforeIds.has(id))
      || !isTable(operation.before.table, playerIds, requireDecks)) return false
    for (const id of operation.entryIds) {
      if (typeof id !== 'string' || !availableEntries.delete(id)) return false
    }
    if (!isPresentation(operation.presentation, playerIds, operation.before.table.positions, operation.entryIds)) return false
    operationIds.add(operation.id)
  }
  return true
}

function upgradeV2(session: SavedTable): TableSession {
  return {
    ...session,
    table: { ...session.table, ...freshDeckState() },
    operations: session.operations.map(operation => ({
      ...operation,
      before: { ...operation.before, table: { ...operation.before.table, ...freshDeckState() } },
    })),
  }
}

export function loadSession(storageKey = SESSION_STORAGE_KEY): TableSession | null {
  let raw: string | null
  try {
    raw = globalThis.localStorage.getItem(storageKey)
  } catch {
    throw new Error('Allow browser storage to load the game.')
  }
  if (raw === null) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Cannot load game. Original data retained.')
  }
  if (isObject(parsed)) {
    // 旧版没有棋盘位置或地产归属。保留已有账户和流水，棋子从起点开始。
    if (parsed.version === 1 && isSession(parsed.session, true)) return addTable(parsed.session)
    // 旧棋盘和撤销快照补齐牌堆字段，其他数据原样保留。
    if (parsed.version === 2 && isTableSession(parsed.session, false)) return upgradeV2(parsed.session)
    if (parsed.version === SAVE_VERSION && isTableSession(parsed.session, true)) return parsed.session
  }
  throw new Error('Invalid or incompatible save. Original data retained.')
}

export function saveSession(next: TableSession, expected: TableSession | null, storageKey = SESSION_STORAGE_KEY): void {
  const current = loadSession(storageKey)
  // 写入前对照刚读取的存档，避免旧页面覆盖已经保存的进度。
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new Error('Game changed. Refresh to continue.')
  }

  const revision = expected && expected.id === next.id ? expected.revision + 1 : 0
  if (next.revision !== revision || !isTableSession(next, true)) {
    throw new Error('Invalid save. Previous game retained.')
  }
  try {
    globalThis.localStorage.setItem(storageKey, JSON.stringify({ version: SAVE_VERSION, session: next }))
  } catch {
    throw new Error('Cannot save. Check local storage space.')
  }
}

export function saveSyncedSession(next: TableSession, storageKey = SESSION_STORAGE_KEY): boolean {
  if (!isTableSession(next, true)) return false
  try {
    globalThis.localStorage.setItem(storageKey, JSON.stringify({ version: SAVE_VERSION, session: next }))
    return true
  } catch {
    return false
  }
}
