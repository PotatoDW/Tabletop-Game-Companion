import { createGame } from './game.ts'
import type { GameState } from './game.ts'
import type { RulePack } from './rules/rule-pack.ts'

export const BANK = 'bank'
export const MAX_PLAYER_NAME_LENGTH = 24
export const MAX_PAYMENT_NOTE_LENGTH = 80

export type Payment = { from: string; to: string; amount: number; note: string }
export type LedgerEntry = Payment & { id: string; createdAt: string; undoneAt?: string }
export type Session = GameState & {
  id: string
  revision: number
  entries: LedgerEntry[]
}

export function newSession(rules: RulePack, names: readonly string[], startingBalance: number): Session {
  if (!Number.isSafeInteger(startingBalance) || startingBalance < 0) {
    throw new Error('开局资金必须是大于或等于 0 的整数。')
  }
  if (names.some(name => name.trim().length > MAX_PLAYER_NAME_LENGTH)) {
    throw new Error(`玩家姓名最多 ${MAX_PLAYER_NAME_LENGTH} 个字符。`)
  }
  const game = createGame({
    ...rules,
    setup: { ...rules.setup, startingBalance },
  }, names)
  return { ...game, id: globalThis.crypto.randomUUID(), revision: 0, entries: [] }
}

function transferBalances(players: Session['players'], from: string, to: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('金额必须是大于 0 的整数，且不能超过系统支持的范围。')
  }
  if (from === to) throw new Error('付款方和收款方必须不同。')

  const payer = players.find(player => player.id === from)
  const recipient = players.find(player => player.id === to)
  if ((!payer && from !== BANK) || (!recipient && to !== BANK)) {
    throw new Error('找不到对应的玩家，请重新选择。')
  }
  if (payer && payer.balance < amount) throw new Error(`${payer.name} 的余额不足。`)
  if (recipient && !Number.isSafeInteger(recipient.balance + amount)) {
    throw new Error('收款后的余额超出系统支持的范围。')
  }

  // 所有校验通过后才同时生成付款方和收款方的新余额。
  return players.map(player => {
    if (player.id === from) return { ...player, balance: player.balance - amount }
    if (player.id === to) return { ...player, balance: player.balance + amount }
    return player
  })
}

function nextRevision(session: Session) {
  const revision = session.revision + 1
  if (!Number.isSafeInteger(revision)) throw new Error('这局的操作次数已达上限。')
  return revision
}

export function applyPayment(session: Session, payment: Payment): Session {
  const { from, to, amount } = payment
  const note = payment.note.trim()
  if (note.length > MAX_PAYMENT_NOTE_LENGTH) {
    throw new Error(`备注最多 ${MAX_PAYMENT_NOTE_LENGTH} 个字符。`)
  }
  const players = transferBalances(session.players, from, to, amount)
  const entry: LedgerEntry = {
    from, to, amount, note,
    id: globalThis.crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  }
  return { ...session, revision: nextRevision(session), players, entries: [entry, ...session.entries] }
}

export function undoPayment(session: Session): Session {
  const entry = session.entries.find(item => item.undoneAt === undefined)
  if (!entry) throw new Error('当前没有可以撤销的交易。')
  const players = transferBalances(session.players, entry.to, entry.from, entry.amount)
  const undoneAt = new Date().toISOString()
  return {
    ...session,
    revision: nextRevision(session),
    players,
    // 保留原交易与撤销时间，便于回看。
    entries: session.entries.map(item => item.id === entry.id ? { ...item, undoneAt } : item),
  }
}
