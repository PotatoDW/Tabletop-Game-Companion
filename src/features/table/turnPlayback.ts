import { useEffect, useState } from 'react'
import type { CardDefinition } from '../../data/boards/c1009-cards.ts'
import type { Decks, DrawnCard, TableOperation, TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'
import type { Settlement } from './SettlementArrow.tsx'

export const PAYMENT_ARRIVAL_MS = 560
const PAYMENT_DURATION_MS = 2600
const CARD_CLOSE_MS = 380

type Properties = TableSession['table']['properties']

type Step = (
  | { kind: 'move'; playerId: string; path: readonly number[]; duration: number }
  | { kind: 'payment'; settlement: Settlement; duration: number }
  | { kind: 'card'; draw: DrawnCard; duration: number }
  | { kind: 'card-close'; duration: number }
) & { propertiesAfter?: Properties }

type Run = {
  operationId: string
  steps: Step[]
  index: number
  replaying: boolean
  initialPositions: TableSession['table']['positions']
  initialProperties?: Properties
  postedId?: string
}

function cardOf(decks: Decks, draw: DrawnCard): CardDefinition | undefined {
  return decks[draw.deck].find(card => card.id === draw.cardId)
}

function paymentText(session: TableSession, entryId: string) {
  const entry = session.entries.find(item => item.id === entryId && !item.undoneAt)
  if (!entry) return undefined
  const reason = entry.note || 'Transfer'
  return `${reason} · ${accountName(session, entry.from)} → ${accountName(session, entry.to)} · ¤ ${entry.amount.toLocaleString('en-GB')}`
}

export function recentAction(session: TableSession, decks: Decks, playingOperationId?: string) {
  const operation = session.operations.find(item => item.id !== playingOperationId)
  if (!operation) {
    const entry = session.entries.find(item => !item.undoneAt)
    const legacyText = !playingOperationId && entry ? paymentText(session, entry.id) : undefined
    return legacyText ? { title: 'Last transaction', details: [legacyText] } : { title: 'Game started', details: [] }
  }

  const details: string[] = []
  if (operation.presentation?.length) {
    for (const step of operation.presentation) {
      if (step.kind === 'payment') {
        const text = paymentText(session, step.entryId)
        if (text) details.push(text)
      } else if (step.kind === 'card') {
        const card = cardOf(decks, step.draw)
        if (card) details.push(`${step.draw.deck === 'chance' ? 'Chance' : 'Community Chest'} · ${card.title} · ${card.description}`)
      }
    }
  } else {
    for (const id of [...operation.entryIds].reverse()) {
      const text = paymentText(session, id)
      if (text) details.push(text)
    }
  }
  return { title: operation.label, details }
}

export function canReplay(session: TableSession) {
  const latest = session.operations[0]
  return !!(latest?.presentation?.length || latest?.entryIds.length)
}

function operationSteps(operation: TableOperation, next: TableSession, decks: Decks, automatic: boolean): Step[] {
  const source = operation.presentation?.length ? operation.presentation
    : [...operation.entryIds].reverse().map(entryId => ({ kind: 'payment' as const, entryId }))
  const steps: Step[] = []
  for (const step of source) {
    if (step.kind === 'move' && step.path.length >= 2) {
      const duration = Math.max(850, Math.min(1520, 450 + 135 * (step.path.length - 1)))
      steps.push({ ...step, duration })
    } else if (step.kind === 'payment') {
      const entry = next.entries.find(candidate => candidate.id === step.entryId)
      if (entry && !entry.undoneAt) steps.push({
        kind: 'payment', duration: PAYMENT_DURATION_MS,
        settlement: { entry, fromName: accountName(next, entry.from), toName: accountName(next, entry.to), automatic },
      })
    } else if (step.kind === 'card') {
      const card = cardOf(decks, step.draw)
      if (card) steps.push({ ...step, duration: Math.min(3400, Math.max(2000, 1200 + card.description.length * 45)) })
    }
  }
  if (steps.some(step => step.kind === 'card')) steps.push({ kind: 'card-close', duration: CARD_CLOSE_MS })
  return steps
}

function isAutomatic(operation: TableOperation) {
  return operation.presentation?.some(step => step.kind === 'move' || step.kind === 'card') ?? false
}

export function useTurnPlayback(decks: Decks) {
  const [run, setRun] = useState<Run | null>(null)
  const current = run?.steps[run.index]
  const operationId = run?.operationId
  const index = run?.index

  useEffect(() => {
    if (!current || index === undefined || !operationId) return
    const payment = current.kind === 'payment' ? current.settlement.entry : undefined
    const arrival = payment ? window.setTimeout(() => {
      setRun(previous => previous?.operationId === operationId && previous.index === index
        ? { ...previous, postedId: payment.id } : previous)
    }, PAYMENT_ARRIVAL_MS) : undefined
    const completion = window.setTimeout(() => {
      setRun(previous => {
        if (previous?.operationId !== operationId || previous.index !== index) return previous
        return index + 1 < previous.steps.length ? { ...previous, index: index + 1, postedId: undefined } : null
      })
    }, current.duration)
    return () => {
      if (arrival !== undefined) window.clearTimeout(arrival)
      window.clearTimeout(completion)
    }
  }, [current, operationId, index])

  function playOperation(operation: TableOperation, next: TableSession, automatic: boolean, replaying: boolean) {
    const steps = operationSteps(operation, next, decks, automatic)
    if (!steps.length) return
    setRun({ operationId: operation.id, steps, index: 0, replaying, initialPositions: operation.before.table.positions })
  }

  function begin(before: TableSession, next: TableSession, automatic = false) {
    const operation = next.operations[0]
    if (!operation || next.operations.length <= before.operations.length) return
    playOperation(operation, next, automatic, false)
  }

  function beginSequence(before: TableSession, next: TableSession, scenarioDecks: Decks) {
    const count = next.operations.length - before.operations.length
    if (before.id !== next.id || count <= 0) return
    const operations = next.operations.slice(0, count).reverse()
    const steps: Step[] = []
    let initialProperties = before.table.properties
    let previousProperties = initialProperties
    for (const [index, operation] of operations.entries()) {
      steps.push(...operationSteps(operation, next, scenarioDecks, isAutomatic(operation)))
      const propertiesAfter = operations[index + 1]?.before.table.properties ?? next.table.properties
      if (propertiesAfter === previousProperties) continue
      const lastStep = steps[steps.length - 1]
      if (lastStep) lastStep.propertiesAfter = propertiesAfter
      else initialProperties = propertiesAfter
      previousProperties = propertiesAfter
    }
    if (!steps.length) return
    setRun({
      operationId: next.operations[0].id,
      steps,
      index: 0,
      replaying: false,
      initialPositions: before.table.positions,
      initialProperties,
    })
  }

  function replay(session: TableSession) {
    if (run || !canReplay(session)) return
    const operation = session.operations[0]
    // 重播仅使用已保存的步骤，不调用任何对局或存档操作。
    playOperation(operation, session, isAutomatic(operation), true)
  }

  const posted = current?.kind === 'payment' && current.settlement.entry.id === run?.postedId ? current.settlement.entry : undefined
  const previousSteps = run?.steps.slice(0, run.index) ?? []
  const positions = run ? { ...run.initialPositions } : undefined
  let properties = run?.initialProperties
  if (positions) for (const step of previousSteps) {
    if (step.kind === 'move') positions[step.playerId] = step.path[step.path.length - 1]
    if (step.propertiesAfter) properties = step.propertiesAfter
  }
  if (posted && current?.propertiesAfter) properties = current.propertiesAfter

  const cardStep = current?.kind === 'card' ? current
    : [...previousSteps].reverse().find(step => step.kind === 'card' || step.kind === 'card-close')
  const shownCard = cardStep?.kind === 'card' ? cardStep.draw : undefined
  const remaining = run?.steps.slice(run.index) ?? []

  return {
    begin,
    beginSequence,
    replay,
    replaying: run?.replaying ?? false,
    clear: () => setRun(null),
    running: !!run,
    operationId,
    positions,
    properties,
    walk: current?.kind === 'move' ? {
      id: `${operationId}-${index}`, playerId: current.playerId, path: current.path, durationMs: current.duration - 155,
    } : undefined,
    shownCard,
    closingCard: current?.kind === 'card-close',
    payment: current?.kind === 'payment' ? current.settlement : undefined,
    phase: current?.kind,
    posted,
    displayedBalance(playerId: string, actual: number) {
      // 用已保存的最终余额逆推尚未播放的款项。箭头到达时两端同时更新。
      return remaining.reduceRight((balance, step) => {
        if (step.kind !== 'payment' || step.settlement.entry.id === run?.postedId) return balance
        const { entry } = step.settlement
        if (entry.from === playerId) return balance + entry.amount
        if (entry.to === playerId) return balance - entry.amount
        return balance
      }, actual)
    },
  }
}
