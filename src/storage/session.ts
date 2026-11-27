import { BANK, MAX_PAYMENT_NOTE_LENGTH, MAX_PLAYER_NAME_LENGTH } from '../game/ledger.ts'
import type { Session } from '../game/ledger.ts'

export const SESSION_STORAGE_KEY = 'monopoly-companion.session'
const SAVE_VERSION = 1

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

function isSession(value: unknown): value is Session {
  if (!isObject(value) || !isNonemptyText(value.id) || !isMoney(value.revision)) return false
  const { rulePack, players, entries } = value
  if (!isObject(rulePack) || !isNonemptyText(rulePack.id) || !isMoney(rulePack.revision)) return false
  if (!Array.isArray(players) || players.length === 0 || !Array.isArray(entries)) return false

  const accounts = new Set([BANK])
  const names = new Set<string>()
  for (const player of players) {
    if (!isObject(player) || !isNonemptyText(player.id) || accounts.has(player.id)) return false
    if (!isNonemptyText(player.name) || player.name !== player.name.trim()
      || player.name.length > MAX_PLAYER_NAME_LENGTH || names.has(player.name) || !isMoney(player.balance)) return false
    accounts.add(player.id)
    names.add(player.name)
  }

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
  return value.revision === operationCount
}

export function loadSession(): Session | null {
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
  if (!isObject(parsed) || parsed.version !== SAVE_VERSION || !isSession(parsed.session)) {
    throw new Error('本地存档格式无效或版本不兼容，原始数据已保留。')
  }
  return parsed.session
}

export function saveSession(next: Session, expected: Session | null): void {
  const current = loadSession()
  // 写入前对照刚读取的存档，避免旧页面覆盖已经保存的进度。
  if (JSON.stringify(current) !== JSON.stringify(expected)) {
    throw new Error('本地存档已在其他页面更新，请刷新后继续。')
  }

  const revision = expected && expected.id === next.id ? expected.revision + 1 : 0
  if (next.revision !== revision || !isSession(next)) {
    throw new Error('本次操作生成的存档无效，原有存档已保留。')
  }
  try {
    globalThis.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: SAVE_VERSION, session: next }))
  } catch {
    throw new Error('无法保存本次操作。请检查浏览器的本地存储空间后重试。')
  }
}
