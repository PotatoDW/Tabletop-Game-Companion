import { chinaCities } from '../../data/boards/china-cities.ts'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import type { Decks } from '../../game/table.ts'

export type NumberField = 'startingBalance' | 'goReward' | 'incomeTax' | 'luxuryTax' | 'jailReleaseFee'
export const rentFields = ['streetBaseRent', 'rent1', 'rent2', 'rent3', 'rent4', 'hotelRent'] as const
export type TileField = 'deedName' | 'deedPrice' | 'buildCost' | 'setRent' | typeof rentFields[number]
export type RuleChange =
  | { field: NumberField; value: number }
  | { field: Exclude<TileField, 'deedName'>; value: number; tileId: string }
  | { field: 'deedName'; value: string; tileId: string }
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
  { field: 'startingBalance', label: 'Starting cash' },
  { field: 'goReward', label: 'GO reward' },
  { field: 'incomeTax', label: 'Income Tax' },
  { field: 'luxuryTax', label: 'Luxury Tax' },
  { field: 'jailReleaseFee', label: 'Bail' },
]
const fieldNames: Record<NumberField, string> = {
  startingBalance: 'Starting cash',
  goReward: 'GO reward',
  incomeTax: 'Income Tax',
  luxuryTax: 'Luxury Tax',
  jailReleaseFee: 'Bail',
}
const tileFieldSuffix: Record<TileField, string> = {
  deedName: 'Property name', deedPrice: 'Purchase price', streetBaseRent: 'Base rent',
  setRent: 'Full colour set rent', rent1: 'Rent · 1 house', rent2: 'Rent · 2 houses',
  rent3: 'Rent · 3 houses', rent4: 'Rent · 4 houses', hotelRent: 'Hotel rent', buildCost: 'Cost per house',
}
export const tileFieldOptions = (Object.keys(tileFieldSuffix) as TileField[]).map(field => ({
  field, label: tileFieldSuffix[field], streetOnly: field !== 'deedName' && field !== 'deedPrice',
}))

// 名称可以变，内部地契编号不变。位置 0 为 GO，事件格不能绑定地产。
export const supportedDeeds = base.board.flatMap((tile, position) => tile.kind === 'event'
  ? [] : [{ id: tile.id, position, name: tile.name, kind: tile.kind }])
export const supportedStreets = supportedDeeds.filter(tile => tile.kind === 'street')
export const chinaCityChanges: RuleChange[] = supportedDeeds.flatMap(tile => {
  const value = chinaCities[tile.position]
  return value && value !== tile.name ? [{ field: 'deedName' as const, tileId: tile.id, value }] : []
})
export function formatRuleValue(value: number | string) {
  return typeof value === 'number' ? '¤ ' + value.toLocaleString('en-GB') : value
}

const maxMoney = 1_000_000
const maxChanges = 256

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function changeKey(change: RuleChange) {
  return 'tileId' in change ? change.field + ':' + change.tileId : change.field
}

export function parseChange(item: unknown): RuleChange {
  if (!record(item)) throw new Error('Invalid rule.')
  const { field, value } = item
  const byPosition = supportedDeeds.find(d => d.position === item.position)
  const deed = item.tileId === undefined ? byPosition : supportedDeeds.find(d => d.id === item.tileId)
  if (item.position !== undefined && (!byPosition || byPosition !== deed)) {
    throw new Error('Invalid or conflicting board position. Count from GO (0).')
  }
  if (field === 'deedName') {
    if (!deed || typeof value !== 'string' || !value.trim() || value.trim().length > 40 ||
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) {
      throw new Error('Choose a property and enter a name of 1–40 characters.')
    }
    return { field, tileId: deed.id, value: value.trim() }
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maxMoney) {
    throw new Error('Enter an integer from 0 to 1,000,000.')
  }
  if (field === 'startingBalance' || field === 'goReward' || field === 'incomeTax'
    || field === 'luxuryTax' || field === 'jailReleaseFee') {
    if (item.tileId !== undefined || item.position !== undefined) throw new Error('Unexpected property for a general rule.')
    return { field, value }
  }
  const option = tileFieldOptions.find(o => o.field === field)
  if (!option || option.field === 'deedName') throw new Error('Unsupported field.')
  if (!deed) throw new Error('Property missing from this board.')
  if (option.streetOnly && deed.kind !== 'street') throw new Error('Only streets support building costs and rent tiers.')
  if (field === 'buildCost' && value < 2) throw new Error('Building cost must be at least 2.')
  if (field === 'deedPrice' && value === 0) throw new Error('Price must be positive.')
  return { field: option.field, value, tileId: deed.id }
}

export function describeChange(change: RuleChange) {
  if ('tileId' in change) {
    const position = base.board.findIndex(t => t.id === change.tileId)
    const tile = base.board[position]
    if (!tile || tile.kind === 'event') throw new Error('Unknown property.')
    const label = '#' + position + ' ' + tile.name + ' · ' + tileFieldSuffix[change.field]
    if (change.field === 'deedName') return { label, before: tile.name }
    if (change.field === 'deedPrice') return { label, before: tile.price }
    if (tile.kind !== 'street') throw new Error('Not a street.')
    const before = change.field === 'buildCost' ? tile.buildCost
      : change.field === 'setRent' ? tile.rents[0] * base.rules.rent.completeColorSetMultiplier
      : tile.rents[rentFields.indexOf(change.field)]
    return { label, before }
  }
  const label = fieldNames[change.field]
  if (change.field === 'startingBalance') return { label, before: base.rules.setup.startingBalance }
  if (change.field === 'jailReleaseFee') return { label, before: base.rules.jail.releaseFee }
  const eventId = eventFor[change.field]
  const source = base.rules.boardEvents.find(event => event.id === eventId)
  return { label, before: source?.effect.kind === 'bank-payment' ? source.effect.amount : 0 }
}

export function parseDraft(raw: unknown, photoCount: number) {
  if (!record(raw) || !Array.isArray(raw.changes) || !Array.isArray(raw.notes)) throw new Error('No draft returned.')
  const edition = record(raw.edition) && typeof raw.edition.code === 'string' ? raw.edition.code.trim().slice(0, 36) : ''
  const editionName = record(raw.edition) && typeof raw.edition.name === 'string' ? raw.edition.name.trim().slice(0, 40) : ''
  const editionEvidence = record(raw.edition) && typeof raw.edition.evidence === 'string' ? raw.edition.evidence.trim().slice(0, 160) : ''
  const notes = raw.notes.filter((note): note is string => typeof note === 'string').slice(0, 12).map(note => note.slice(0, 200))
  const candidates = new Map<string, RuleCandidate>()
  const conflicts = new Set<string>()
  if (raw.changes.length > maxChanges) throw new Error('Too many suggestions. Try fewer photos.')
  for (const item of raw.changes) {
    try {
      const change = parseChange(item)
      if (!record(item) || typeof item.photo !== 'number' || !Number.isInteger(item.photo)
        || item.photo < 1 || item.photo > photoCount || typeof item.evidence !== 'string' || !item.evidence.trim()) {
        throw new Error('Skipped suggestions without photo evidence.')
      }
      const id = changeKey(change)
      const previous = candidates.get(id)
      if (previous && previous.value !== change.value) conflicts.add(id)
      candidates.set(id, { ...change, photo: item.photo, evidence: item.evidence.trim().slice(0, 160) })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Skipped an invalid suggestion.'
      if (!notes.includes(message)) notes.push(message)
    }
  }
  for (const id of conflicts) {
    const conflict = candidates.get(id)
    if (!conflict) continue
    notes.push(describeChange(conflict).label + ' · Conflicting values. Check the photo.')
    candidates.delete(id)
    // 同一格出现两个不同名称时，其他金额也可能属于另一张地契。
    if (id.startsWith('deedName:')) {
      for (const [key, change] of candidates) {
        if ('tileId' in change && change.tileId === id.slice('deedName:'.length)) candidates.delete(key)
      }
    }
  }
  const all = [...candidates.values()]
  const changes = all.filter(change => {
    if (describeChange(change).before !== change.value) return true
    // 如果裸地租金变了，原有同色组金额也要保留，否则会按新裸租自动翻倍。
    if (change.field !== 'setRent') return false
    const rent = candidates.get('streetBaseRent:' + change.tileId)
    return !!rent && describeChange(rent).before !== rent.value
  })
  const unchangedCount = all.length - changes.length
  return { edition, editionName, editionEvidence, changes, unchangedCount, notes }
}

export function parseRulePack(value: unknown): SavedRulePack {
  if (!record(value) || value.schema !== 1 || value.revision !== 1
    || typeof value.id !== 'string' || !/^custom-[0-9a-f-]{36}$/.test(value.id)
    || typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 40
    || value.baseId !== base.rules.id || value.baseRevision !== base.rules.revision
    || !Array.isArray(value.changes) || value.changes.length < 1 || value.changes.length > maxChanges) {
    throw new Error('Unsupported format or edition.')
  }
  const changes = value.changes.map(parseChange)
  if (new Set(changes.map(changeKey)).size !== changes.length) throw new Error('Check duplicate rules.')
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
  if (!Array.isArray(value)) throw new Error('Cannot load rule library.')
  return value.map(parseRulePack)
}

export function storeRulePack(pack: SavedRulePack) {
  const valid = parseRulePack(pack)
  const current = readLibrary()
  const existing = current.find(item => item.id === valid.id)
  // 同一编号不可被不同内容覆盖，保证存档按开局时的版本恢复。
  if (existing && JSON.stringify(existing) !== JSON.stringify(valid)) {
    throw new Error('ID already in use. Save as a new pack.')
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
  const values = new Map<string, number>()
  const names = new Map<string, string>()
  for (const change of pack.changes) {
    if (change.field === 'deedName') names.set(change.tileId, change.value)
    else values.set(changeKey(change), change.value)
  }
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
    const name = names.get(tile.id) ?? tile.name
    if (tile.kind !== 'street') return { ...tile, name, price, mortgage }
    return {
      ...tile, name, price, mortgage,
      buildCost: values.get('buildCost:' + tile.id) ?? tile.buildCost,
      setRent: values.get('setRent:' + tile.id),
      rents: rentFields.map((key, i) => values.get(key + ':' + tile.id) ?? tile.rents[i]),
    }
  })
  // 移动牌沿用稳定的目标编号，显示文本跟随当前地名和起点奖励。
  function deck(id: keyof Decks) {
    return base.decks[id].map(card => {
      if (card.effect.kind !== 'move') return card
      const { targetId, collectGo } = card.effect
      const target = board.find(t => t.id === targetId)
      if (!target) return card
      const reward = values.get('goReward') ?? describeChange({ field: 'goReward', value: 0 }).before
      const extra = !collectGo ? '.' : targetId === 'go' ? ' and collect ' + reward + '.'
        : '. Collect ' + reward + ' if you pass GO.'
      return { ...card, title: targetId === 'go' ? card.title : target.name + ' trip',
        description: 'Move to ' + target.name + extra }
    })
  }
  return { rules, board, decks: { chance: deck('chance'), 'community-chest': deck('community-chest') } }
}

export function resolveProfile(library: readonly SavedRulePack[], id: string, revision: number) {
  if (id === base.rules.id && revision === base.rules.revision) return profileOf()
  const pack = library.find(item => item.id === id && item.revision === revision)
  return pack ? profileOf(pack) : undefined
}
