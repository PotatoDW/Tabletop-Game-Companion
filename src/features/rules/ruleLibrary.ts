import type { BoardTile } from '../../data/boards/c1009-board.ts'
import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import type { Decks } from '../../game/table.ts'

export type NumberField = 'startingBalance' | 'goReward' | 'incomeTax' | 'luxuryTax' | 'jailReleaseFee'
export type TileField = 'deedPrice' | 'streetBaseRent' | 'buildCost'
export type RuleChange =
  | { field: NumberField; value: number }
  | { field: TileField; value: number; tileId: string }
export type RuleCandidate = RuleChange & { photo: number; evidence: string }

export type SavedRulePack = {
  schema: 1
  id: string
  revision: 1
  name: string
  baseId: string
  baseRevision: number
  changes: RuleChange[]
}

export type RulesProfile = { rules: RulePack; board: readonly BoardTile[]; decks: Decks }

const libraryKey = 'monopoly-companion.rule-library'
const base = c1009Profile
const eventFor = { goReward: 'go', incomeTax: 'income-tax', luxuryTax: 'luxury-tax' } as const
export const globalFieldOptions: readonly { field: NumberField; label: string }[] = [
  { field: 'startingBalance', label: '每人初始资金' },
  { field: 'goReward', label: '起点奖励' },
  { field: 'incomeTax', label: '所得税' },
  { field: 'luxuryTax', label: '奢侈税' },
  { field: 'jailReleaseFee', label: '出狱保释金' },
]
export const tileFieldOptions: readonly { field: TileField; label: string; streetOnly: boolean }[] = [
  { field: 'deedPrice', label: '地产售价', streetOnly: false },
  { field: 'streetBaseRent', label: '街道基础租金', streetOnly: true },
  { field: 'buildCost', label: '单栋建房费', streetOnly: true },
]
const fieldNames: Record<NumberField, string> = {
  startingBalance: '每人初始资金',
  goReward: '起点奖励',
  incomeTax: '所得税',
  luxuryTax: '奢侈税',
  jailReleaseFee: '出狱保释金',
}
const tileFieldSuffix: Record<TileField, string> = {
  deedPrice: '售价',
  streetBaseRent: '基础租金',
  buildCost: '建房费',
}

export const supportedDeeds = base.board.flatMap(tile => tile.kind === 'event'
  ? [] : [{ id: tile.id, name: tile.name, kind: tile.kind }])
export const supportedStreets = supportedDeeds.filter(tile => tile.kind === 'street')

const maxMoney = 1_000_000
const maxChanges = 40

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function changeKey(change: RuleChange) {
  return 'tileId' in change ? change.field + ':' + change.tileId : change.field
}

export function parseChange(item: unknown): RuleChange {
  if (!record(item) || typeof item.value !== 'number' || !Number.isSafeInteger(item.value)
    || item.value < 0 || item.value > maxMoney) throw new Error('金额须为 0 到 1,000,000 的整数。')
  const { field, value } = item
  if (field === 'startingBalance' || field === 'goReward' || field === 'incomeTax'
    || field === 'luxuryTax' || field === 'jailReleaseFee') {
    return { field, value }
  }
  if (field !== 'deedPrice' && field !== 'streetBaseRent' && field !== 'buildCost') {
    throw new Error('这个规则字段暂未支持。')
  }
  const tile = base.board.find(candidate => candidate.id === item.tileId)
  if (!tile || tile.kind === 'event') throw new Error('这处地产不在当前支持的棋盘上。')
  if (field === 'streetBaseRent' && tile.kind !== 'street') {
    throw new Error('只有普通街道支持修改基础租金。')
  }
  if (field === 'buildCost' && (tile.kind !== 'street' || value < 2)) {
    throw new Error('普通街道的建房费须为至少 2 的整数。')
  }
  if (field === 'deedPrice' && value === 0) throw new Error('当前版本的地产售价须大于零。')
  return { field, value, tileId: tile.id }
}

export function describeChange(change: RuleChange) {
  if ('tileId' in change) {
    const tile = base.board.find(candidate => candidate.id === change.tileId)!
    const before = change.field === 'deedPrice' && tile.kind !== 'event' ? tile.price
      : change.field === 'streetBaseRent' && tile.kind === 'street' ? tile.rents[0]
      : change.field === 'buildCost' && tile.kind === 'street' ? tile.buildCost : 0
    return { label: tile.name + tileFieldSuffix[change.field], before }
  }
  const label = fieldNames[change.field]
  if (change.field === 'startingBalance') return { label, before: base.rules.setup.startingBalance }
  if (change.field === 'jailReleaseFee') return { label, before: base.rules.jail.releaseFee }
  const eventId = eventFor[change.field]
  const source = base.rules.boardEvents.find(event => event.id === eventId)
  return { label, before: source?.effect.kind === 'bank-payment' ? source.effect.amount : 0 }
}

export function parseDraft(raw: unknown, photoCount: number) {
  if (!record(raw) || !Array.isArray(raw.changes) || !Array.isArray(raw.notes)) throw new Error('识别结果缺少规则草稿。')
  const edition = record(raw.edition) && typeof raw.edition.code === 'string' ? raw.edition.code.trim().slice(0, 36) : ''
  const editionName = record(raw.edition) && typeof raw.edition.name === 'string' ? raw.edition.name.trim().slice(0, 40) : ''
  const editionEvidence = record(raw.edition) && typeof raw.edition.evidence === 'string' ? raw.edition.evidence.trim().slice(0, 160) : ''
  const notes = raw.notes.filter((note): note is string => typeof note === 'string').slice(0, 12).map(note => note.slice(0, 200))
  const candidates = new Map<string, RuleCandidate>()
  const conflicts = new Set<string>()
  for (const item of raw.changes.slice(0, maxChanges)) {
    try {
      const change = parseChange(item)
      if (!record(item) || typeof item.photo !== 'number' || !Number.isInteger(item.photo)
        || item.photo < 1 || item.photo > photoCount || typeof item.evidence !== 'string' || !item.evidence.trim()) {
        throw new Error('部分候选项缺少对应照片或证据，已略过。')
      }
      const id = changeKey(change)
      const previous = candidates.get(id)
      if (previous && previous.value !== change.value) conflicts.add(id)
      candidates.set(id, { ...change, photo: item.photo, evidence: item.evidence.trim().slice(0, 160) })
    } catch (error) {
      const message = error instanceof Error ? error.message : '略过了一条无效的候选规则。'
      if (!notes.includes(message)) notes.push(message)
    }
  }
  for (const id of conflicts) {
    notes.push(describeChange(candidates.get(id)!).label + '出现多个金额，请先核对照片。')
    candidates.delete(id)
  }
  const all = [...candidates.values()]
  const changes = all.filter(change => describeChange(change).before !== change.value)
  const unchangedCount = all.length - changes.length
  return { edition, editionName, editionEvidence, changes, unchangedCount, notes }
}

export function parseRulePack(value: unknown): SavedRulePack {
  if (!record(value) || value.schema !== 1 || value.revision !== 1
    || typeof value.id !== 'string' || !/^custom-[0-9a-f-]{36}$/.test(value.id)
    || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 40
    || value.baseId !== base.rules.id || value.baseRevision !== base.rules.revision
    || !Array.isArray(value.changes) || value.changes.length < 1 || value.changes.length > maxChanges) {
    throw new Error('这个规则包的格式或基础版本暂不支持。')
  }
  const changes = value.changes.map(parseChange)
  if (new Set(changes.map(changeKey)).size !== changes.length) throw new Error('同一规则出现了多次，请先核对。')
  return {
    schema: 1, id: value.id, revision: 1, name: value.name.trim(),
    baseId: base.rules.id, baseRevision: base.rules.revision, changes,
  }
}

export function createRulePack(name: string, changes: readonly RuleChange[]) {
  return parseRulePack({
    schema: 1, id: 'custom-' + crypto.randomUUID(), revision: 1, name,
    baseId: base.rules.id, baseRevision: base.rules.revision, changes,
  })
}

export function readLibrary() {
  const contents = localStorage.getItem(libraryKey)
  if (!contents) return []
  const value: unknown = JSON.parse(contents)
  if (!Array.isArray(value)) throw new Error('无法读取本机规则库。')
  return value.map(parseRulePack)
}

export function storeRulePack(pack: SavedRulePack) {
  const valid = parseRulePack(pack)
  const current = readLibrary()
  const existing = current.find(item => item.id === valid.id)
  // 同一编号不可被不同内容覆盖，保证存档按开局时的版本恢复。
  if (existing && JSON.stringify(existing) !== JSON.stringify(valid)) {
    throw new Error('同一编号已有不同配置，请保存为新的规则包。')
  }
  if (existing) return current
  const next = [...current, valid]
  localStorage.setItem(libraryKey, JSON.stringify(next))
  return next
}

export function removeRulePack(id: string) {
  const current = readLibrary()
  const next = current.filter(item => item.id !== id)
  localStorage.setItem(libraryKey, JSON.stringify(next))
  return next
}

export function profileOf(pack?: SavedRulePack): RulesProfile {
  if (!pack) return base
  const values = new Map(pack.changes.map(change => [changeKey(change), change.value]))
  const rules: RulePack = {
    ...base.rules,
    id: pack.id,
    revision: pack.revision,
    name: pack.name,
    setup: { ...base.rules.setup, startingBalance: values.get('startingBalance') ?? base.rules.setup.startingBalance },
    jail: { ...base.rules.jail, releaseFee: values.get('jailReleaseFee') ?? base.rules.jail.releaseFee },
    boardEvents: base.rules.boardEvents.map(event => {
      if (event.effect.kind !== 'bank-payment') return event
      const field = Object.entries(eventFor).find(([, id]) => id === event.id)?.[0]
      const amount = field ? values.get(field) : undefined
      return amount === undefined ? event : { ...event, effect: { ...event.effect, amount } }
    }),
  }
  const board: BoardTile[] = base.board.map(tile => {
    if (tile.kind === 'event') return tile
    const customPrice = values.get('deedPrice:' + tile.id)
    const price = customPrice ?? tile.price
    const mortgage = customPrice === undefined ? tile.mortgage : Math.max(1, Math.floor(price / 2))
    if (tile.kind !== 'street') return { ...tile, price, mortgage }
    const baseRent = values.get('streetBaseRent:' + tile.id)
    const buildCost = values.get('buildCost:' + tile.id) ?? tile.buildCost
    return {
      ...tile,
      price,
      mortgage,
      buildCost,
      rents: baseRent === undefined ? tile.rents : [baseRent, ...tile.rents.slice(1)],
    }
  })
  return { rules, board, decks: base.decks }
}

export function resolveProfile(library: readonly SavedRulePack[], id: string, revision: number) {
  if (id === base.rules.id && revision === base.rules.revision) return profileOf()
  const pack = library.find(item => item.id === id && item.revision === revision)
  return pack ? profileOf(pack) : undefined
}
