import { c1009Profile } from '../data/boards/c1009-us-2017.ts'
import { BANK, MAX_PAYMENT_NOTE_LENGTH, MAX_PLAYER_NAME_LENGTH, type Session } from '../game/ledger.ts'
import { addTable, type TableSession, type TableState } from '../game/table.ts'

export const SESSION_STORAGE_KEY = 'monopoly-companion.session'
const SAVE_VERSION = 2
const { board } = c1009Profile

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

function isTable(value: unknown, playerIds: ReadonlySet<string>): value is TableState {
  if (!isObject(value) || !isObject(value.positions) || !isObject(value.properties)) return false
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
  if (pending.kind === 'jail') return tile.kind === 'event' && tile.eventId === 'go-to-jail'
  if (value.positions[pending.playerId] !== pending.tileIndex) return false
  if (pending.kind === 'tax' || pending.kind === 'card') return tile.kind === 'event'
  if (pending.kind === 'purchase') return tile.kind !== 'event' && !Object.hasOwn(value.properties, tile.id)
  if (pending.kind === 'rent' && tile.kind !== 'event') {
    const property = value.properties[tile.id]
    return isObject(property) && property.ownerId !== pending.playerId && property.mortgaged === false
  }
  return false
}

function isTableSession(value: unknown): value is TableSession {
  if (!isObject(value)) return false
  const { table, operations } = value
  if (!isSession(value, false) || !Array.isArray(operations) || operations.length > value.revision) return false
  const playerIds = new Set(value.players.map(player => player.id))
  if (!isTable(table, playerIds)) return false

  const operationIds = new Set<string>()
  const availableEntries = new Set(value.entries.filter(entry => !entry.undoneAt).map(entry => entry.id))
  for (const operation of operations) {
    if (!isObject(operation) || !isNonemptyText(operation.id) || operationIds.has(operation.id)
      || !isNonemptyText(operation.label) || !isObject(operation.before) || !Array.isArray(operation.entryIds)) return false
    const beforeIds = getPlayerIds(operation.before.players)
    if (!beforeIds || beforeIds.size !== playerIds.size || [...playerIds].some(id => !beforeIds.has(id))
      || !isTable(operation.before.table, playerIds)) return false
    for (const id of operation.entryIds) {
      if (typeof id !== 'string' || !availableEntries.delete(id)) return false
    }
    operationIds.add(operation.id)
  }
  return true
}

export function loadSession(): TableSession | null {
  let raw: string | null
  try {
    raw = globalThis.localStorage.getItem(SESSION_STORAGE_KEY)
  } catch {
    throw new Error('无法读取本地存档。请允许浏览器使用本地存储后再试。')
  }
  if (raw === null) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('本地存档无法读取，原始数据已保留。')
  }
  if (isObject(parsed)) {
    // 旧版没有棋盘位置或地产归属。保留已有账户和流水，棋子从起点开始。
    if (parsed.version === 1 && isSession(parsed.session, true)) return addTable(parsed.session)
    if (parsed.version === SAVE_VERSION && isTableSession(parsed.session)) return parsed.session
  }
  throw new Error('本地存档格式无效或版本不兼容，原始数据已保留。')
}

export function saveSession(next: TableSession, expected: TableSession | null): void {
  const current = loadSession()
  // 写入前对照刚读取的存档，避免旧页面覆盖已经保存的进度。
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new Error('本地存档已在其他页面更新，请刷新后继续。')
  }

  const revision = expected && expected.id === next.id ? expected.revision + 1 : 0
  if (next.revision !== revision || !isTableSession(next)) {
    throw new Error('本次操作生成的存档无效，原有存档已保留。')
  }
  try {
    globalThis.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: SAVE_VERSION, session: next }))
  } catch {
    throw new Error('无法保存本次操作。请检查浏览器的本地存储空间后重试。')
  }
}
