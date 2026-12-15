import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import type { DeckId } from './data/boards/c1009-cards.ts'
import { c1009Profile } from './data/boards/c1009-us-2017.ts'
import { BANK, newSession, type Payment } from './game/ledger.ts'
import {
  addTable, advanceTurn, changeBuildings, classifyDrop, movePlayer, movePlayerTo, moveToTile, moveToken, payAtTable, setActivePlayer,
  settleLanding, settlePhysicalCard, toggleMortgage, transferProperty, undoLabel, undoTable, useJailCard,
  type PhysicalCardEffect, type TableSession,
} from './game/table.ts'
import { loadSession, saveSession, saveSyncedSession, SESSION_STORAGE_KEY } from './storage/session.ts'
import { Icon } from './components/Icon.tsx'
import { TableMenu } from './components/TableMenu.tsx'
import { ConfirmDialog, type Confirmation } from './components/ConfirmDialog.tsx'
import { SetupForm } from './features/setup/SetupForm.tsx'
import { PaymentForm } from './features/bank/PaymentForm.tsx'
import { accountName, Ledger } from './features/history/Ledger.tsx'
import { RulesView } from './features/rules/RulesView.tsx'
import { RuleLibraryPanel } from './features/rules/RuleLibraryPanel.tsx'
import {
  parseRulePack, profileOf, readLibrary, removeRulePack, resolveProfile, storeRulePack,
  type SavedRulePack,
} from './features/rules/ruleLibrary.ts'
import type { RulePack } from './game/rules/rule-pack.ts'
import { BoardView, playerColor } from './features/table/BoardView.tsx'
import { BankCard, PlayerCards, TransferArrow, useTransferArrow } from './features/table/AccountCards.tsx'
import { FloatingPanel } from './features/table/FloatingPanel.tsx'
import { LandingDetails, PlayerDetails, TileDetails } from './features/table/TableDetails.tsx'
import { CardDecks } from './features/table/CardDecks.tsx'
import { SettlementArrow } from './features/table/SettlementArrow.tsx'
import { canReplay, recentAction, useTurnPlayback } from './features/table/turnPlayback.ts'
import { RecentAction } from './features/table/RecentAction.tsx'
import { createDemoSession, DEMO_STORAGE_KEY, prepareDemoScenario, type DemoScenarioId } from './features/demo/demoSession.ts'
import { DemoScenarios } from './features/demo/DemoScenarios.tsx'
import { pendingPrompt } from './features/table/actionPrompts.ts'
import { ProjectionSettlement } from './features/table/ProjectionSettlement.tsx'
import { LanInvitePanel } from './features/lan/LanInviteModal.tsx'
import { MobileCompanion } from './features/mobile/MobileCompanion.tsx'

const defaultRules = c1009Profile.rules
const PREFS_KEY = 'monopoly-companion.prefs'
const VIEW_KEY = 'monopoly-companion.view'
const CLAIM_KEY = 'monopoly-companion.my-player'
type Prefs = { fastMode: boolean; physicalDecks: boolean }
type ViewMode = 'auto' | 'mobile' | 'desktop'
type Prefill = ComponentProps<typeof PaymentForm>['initial']
type Panel =
  | { kind: 'bank' | 'history' | 'rules' | 'landing' | 'setup' | 'rule-library' | 'lan' }
  | { kind: 'account'; id: string }
  | { kind: 'tile'; index: number }
  | { kind: 'unusual-move'; index: number; playerId: string; distance: number }
  | { kind: 'payment'; prefill?: Prefill }

type LanPayload = {
  version: number
  session: TableSession | null
  customPack?: SavedRulePack | null
  connectedClients?: number
}

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { fastMode: false, physicalDecks: true }
    const parsed = JSON.parse(raw) as Partial<Prefs>
    return {
      fastMode: Boolean(parsed.fastMode),
      physicalDecks: parsed.physicalDecks === undefined ? true : Boolean(parsed.physicalDecks),
    }
  } catch {
    return { fastMode: false, physicalDecks: true }
  }
}

function readViewMode(): ViewMode {
  try {
    const raw = sessionStorage.getItem(VIEW_KEY)
    return raw === 'mobile' || raw === 'desktop' ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

function readClaimedPlayer(): string | null {
  try { return sessionStorage.getItem(CLAIM_KEY) }
  catch { return null }
}

function readInitial(demo: boolean, storageKey: string): { session: TableSession | null; error: string } {
  try {
    let session = loadSession(storageKey)
    if (demo && !session) {
      session = createDemoSession()
      saveSession(session, null, storageKey)
    }
    return { session, error: '' }
  } catch (error) {
    return { session: null, error: error instanceof Error ? error.message : 'Cannot load the saved game.' }
  }
}

export function App() {
  const [demo, setDemo] = useState(() => new URLSearchParams(window.location.search).get('mode') === 'demo')

  function switchMode(nextDemo: boolean) {
    const url = new URL(window.location.href)
    if (nextDemo) url.searchParams.set('mode', 'demo')
    else url.searchParams.delete('mode')
    window.history.replaceState(null, '', url)
    setDemo(nextDemo)
  }

  return <Workspace key={demo ? 'demo' : 'game'} demo={demo} switchMode={switchMode} />
}

function Workspace({ demo, switchMode }: { demo: boolean; switchMode: (demo: boolean) => void }) {
  const storageKey = demo ? DEMO_STORAGE_KEY : SESSION_STORAGE_KEY
  const [initial] = useState(() => readInitial(demo, storageKey))
  const [session, setSession] = useState(initial.session)
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const [viewMode, setViewMode] = useState<ViewMode>(readViewMode)
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia('(max-width: 720px)').matches)
  const [myPlayerId, setMyPlayerId] = useState<string | null>(readClaimedPlayer)
  const [lanConnected, setLanConnected] = useState(false)
  const [connectedClients, setConnectedClients] = useState(1)
  const lanVersion = useRef(0)
  const sessionRef = useRef(session)
  sessionRef.current = session

  const [library, setLibrary] = useState<SavedRulePack[]>(() => {
    try { return readLibrary() } catch { return [] }
  })
  const libraryRef = useRef(library)
  libraryRef.current = library

  const [selectedPack, setSelectedPack] = useState(initial.session?.rulePack.id ?? defaultRules.id)
  const activeId = session?.rulePack.id ?? defaultRules.id
  const activeRevision = session?.rulePack.revision ?? defaultRules.revision
  const activeCustomPack = useMemo(
    () => library.find(item => item.id === activeId && item.revision === activeRevision),
    [library, activeId, activeRevision],
  )
  const profile = useMemo(() => resolveProfile(library, activeId, activeRevision), [library, activeId, activeRevision])
  const { rules, board, decks } = profile ?? c1009Profile
  const setupProfile = useMemo(() => profileOf(library.find(item => item.id === selectedPack)), [library, selectedPack])
  const setupRules = setupProfile.rules
  const loadError = initial.error || (!profile ? 'Missing rule pack. Import the original JSON in Rule Library.' : '')
  const [panel, setPanel] = useState<Panel | null>(initial.session?.table.pending ? { kind: 'landing' } : null)
  const [panelError, setPanelError] = useState('')
  const [moveError, setMoveError] = useState('')
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const [autoOpenPending, setAutoOpenPending] = useState(false)
  const [previewStep, setPreviewStep] = useState<number | null>(null)
  const playback = useTurnPlayback(decks)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [activeDemoScenario, setActiveDemoScenario] = useState<DemoScenarioId | null>(null)

  const fastMode = demo ? false : prefs.fastMode
  const physicalDecks = demo ? false : prefs.physicalDecks
  const activeDecks = physicalDecks ? undefined : decks
  const isMobileView = !demo && Boolean(session && profile) && (viewMode === 'mobile' || (viewMode === 'auto' && isNarrow))

  function updatePref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
    setPrefs(current => {
      const next = { ...current, [key]: value }
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* 忽略存储异常 */ }
      return next
    })
  }

  function changeViewMode(next: ViewMode) {
    setViewMode(next)
    try { sessionStorage.setItem(VIEW_KEY, next) } catch { /* 忽略 */ }
  }

  function claimPlayer(id: string | null) {
    setMyPlayerId(id)
    try {
      if (id) sessionStorage.setItem(CLAIM_KEY, id)
      else sessionStorage.removeItem(CLAIM_KEY)
    } catch { /* 忽略 */ }
  }

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)')
    const listener = (event: MediaQueryListEvent) => setIsNarrow(event.matches)
    mq.addEventListener('change', listener)
    return () => mq.removeEventListener('change', listener)
  }, [])

  // 局域网 SSE 实时多端同步（非演示模式）
  useEffect(() => {
    if (demo) return
    let closed = false
    const source = new EventSource('/api/lan/events')

    function applyRemote(payload: LanPayload) {
      if (closed) return
      setLanConnected(true)
      if (typeof payload.connectedClients === 'number') setConnectedClients(payload.connectedClients)
      lanVersion.current = payload.version
      if (payload.customPack) {
        try {
          const validPack = parseRulePack(payload.customPack)
          setLibrary(storeRulePack(validPack))
        } catch { /* 忽略无效自定义包 */ }
      }
      const remote = payload.session
      const local = sessionRef.current
      if (!remote) {
        // 服务端刚启动尚无房间，若本机已有存档则主动同步到局域网房间。
        if (local) {
          const localPack = libraryRef.current.find(p => p.id === local.rulePack.id && p.revision === local.rulePack.revision) ?? null
          fetch('/api/lan/state', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session: local, customPack: localPack, force: true }),
          }).catch(() => { /* 忽略离线错误 */ })
        }
        return
      }
      if (local && local.id === remote.id && local.revision === remote.revision) return
      if (saveSyncedSession(remote, storageKey)) {
        const latestOp = remote.operations[0]
        const prevTopOp = local?.operations[0]?.id
        if (local && local.id === remote.id && latestOp && latestOp.id !== prevTopOp) {
          setNotice(`Sync · ${latestOp.label}`)
        } else if (local && local.id === remote.id && remote.table.activePlayerId !== local.table.activePlayerId) {
          const nextName = accountName(remote, remote.table.activePlayerId)
          setNotice(`Turn passed to ${nextName}`)
        }
        setSession(remote)
        setStale(false)
      }
    }

    source.addEventListener('state', event => {
      try { applyRemote(JSON.parse((event as MessageEvent).data) as LanPayload) }
      catch { /* 忽略异常帧 */ }
    })
    source.addEventListener('clients', event => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { connectedClients?: number }
        if (typeof data.connectedClients === 'number') setConnectedClients(data.connectedClients)
      } catch { /* 忽略 */ }
    })
    source.onerror = () => { if (!closed) setLanConnected(false) }
    return () => {
      closed = true
      source.close()
    }
  }, [demo, storageKey])

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== storageKey) return
      // 局域网 SSE 在线时由实时推送统一同步，避免同机开双标签页测试联机误报冲突。
      if (lanConnected) return
      try {
        const stored = loadSession(storageKey)
        if (stored && (stored.id !== session?.id || stored.revision !== session?.revision)) {
          setSession(stored)
          setStale(false)
        }
      } catch { setStale(true) }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [session, storageKey, lanConnected])

  function openPanel(next: Panel | null) {
    setPanelError('')
    setPanel(next)
  }

  function pushLanState(next: TableSession, force = false) {
    if (demo) return
    const pack = libraryRef.current.find(p => p.id === next.rulePack.id && p.revision === next.rulePack.revision) ?? null
    fetch('/api/lan/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: next,
        customPack: pack,
        expectedVersion: lanVersion.current,
        force,
      }),
    })
      .then(async res => {
        if (res.ok) {
          const data = await res.json() as LanPayload
          lanVersion.current = data.version
          if (typeof data.connectedClients === 'number') setConnectedClients(data.connectedClients)
        } else if (res.status === 409) {
          const data = await res.json() as { error?: string; state?: LanPayload }
          if (data.state?.session && saveSyncedSession(data.state.session, storageKey)) {
            lanVersion.current = data.state.version
            setSession(data.state.session)
            setNotice(data.error || 'Game updated on another device. Changes loaded.')
          }
        }
      })
      .catch(() => { /* 无局域网服务端时静默退化为纯本机模式 */ })
  }

  function commit(next: TableSession, automatic = false, forceLan = false) {
    if (stale) throw new Error('Game changed in another tab. Refresh to continue.')
    if (lanConnected) {
      if (!saveSyncedSession(next, storageKey)) throw new Error('Invalid save. Previous game retained.')
    } else {
      saveSession(next, session, storageKey)
    }
    setSession(next)
    if (demo) setActiveDemoScenario(null)
    if (!fastMode && !isMobileView && session?.id === next.id) playback.begin(session, next, automatic)
    else playback.clear()
    pushLanState(next, forceLan)
  }

  function start(names: string[], balance: number, openingRules: RulePack = setupRules) {
    const next = addTable(newSession(openingRules, names, balance))
    function finish() {
      commit(next, false, true)
      claimPlayer(null)
      setAutoOpenPending(false)
      setMoveError('')
      setNotice('')
      openPanel(null)
    }
    if (!session) return finish()
    setConfirmation({ title: 'Start a new game?', description: 'This replaces the board, players and history for everyone connected.', action: 'Start over', run: finish })
  }

  function savePack(pack: SavedRulePack) {
    setLibrary(storeRulePack(pack))
    setSelectedPack(pack.id)
    if (session?.table.pending && pack.id === session.rulePack.id && !profile) setAutoOpenPending(true)
  }

  function askDeletePack(pack: SavedRulePack) {
    if (pack.id === session?.rulePack.id) return
    setConfirmation({
      title: `Delete pack “${pack.name}”?`,
      description: 'Export the JSON first if you want a copy. This cannot be undone.',
      action: 'Delete',
      run: () => {
        const next = removeRulePack(pack.id)
        setLibrary(next)
        if (selectedPack === pack.id) setSelectedPack(defaultRules.id)
        setNotice(`Deleted “${pack.name}”.`)
      },
    })
  }

  const setupForm = <>
    <div className="rule-pack-row">
      <label className="field rule-pack-select"><span>Game rules</span>
        <select value={setupRules.id} onChange={event => setSelectedPack(event.target.value)}>
          <option value={defaultRules.id}>{defaultRules.name}</option>
          {library.map(pack => <option key={pack.id} value={pack.id}>{pack.name} ({pack.changes.length} {pack.changes.length === 1 ? 'change' : 'changes'})</option>)}
        </select>
      </label>
      {!demo && <button type="button" className="button button-secondary rule-pack-manage-btn" onClick={() => openPanel({ kind: 'rule-library' })}>
        <Icon name="camera" size={16} /> Photo import
      </button>}
    </div>
    <SetupForm key={setupRules.id} rules={setupRules} onStart={start} />
  </>

  function showDemoSession(next: TableSession, scenario: DemoScenarioId | null) {
    if (stale || JSON.stringify(loadSession(DEMO_STORAGE_KEY)) !== JSON.stringify(session)) {
      throw new Error('Practice changed in another tab. Refresh to continue.')
    }
    if (!saveSyncedSession(next, DEMO_STORAGE_KEY)) throw new Error('Could not save practice.')
    setSession(next)
    playback.clear()
    setSelectedPack(next.rulePack.id)
    setActiveDemoScenario(scenario)
    setAutoOpenPending(false)
    setPreviewStep(null)
    setConfirmation(null)
    setMoveError('')
    setNotice('')
    openPanel(null)
  }

  function resetDemo(packId = selectedPack) {
    try {
      const selectedProfile = profileOf(library.find(pack => pack.id === packId))
      showDemoSession(createDemoSession(selectedProfile), null)
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : 'Could not reset practice.')
    }
  }

  function playDemoScenario(id: DemoScenarioId) {
    if (playback.running) return
    try {
      const { before, after } = prepareDemoScenario(setupProfile, id)
      showDemoSession(after, id)
      playback.beginSequence(before, after, setupProfile.decks)
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : 'Cannot play this demo.')
    }
  }

  function transfer(from: string, to?: string) {
    if (playback.running) return
    let prefill: Prefill
    if (from === BANK) prefill = { mode: 'income', playerId: to }
    else if (to === BANK) prefill = { mode: 'expense', playerId: from }
    else prefill = { mode: 'transfer', playerId: from, recipientId: to }
    openPanel({ kind: 'payment', prefill })
  }

  const arrow = useTransferArrow(transfer)
  const moverIndex = profile && session ? session.players.findIndex(player => player.id === session.table.activePlayerId) : -1
  const mover = moverIndex >= 0 && session ? session.players[moverIndex] : undefined
  const pending = session?.table.pending
  const pendingText = session ? pendingPrompt(session, board) : undefined
  const reveal = playback.shownCard
  const revealedCard = reveal ? decks[reveal.deck].find(card => card.id === reveal.cardId) : undefined

  function availableCards(deck: DeckId) {
    const queue = session?.table.deckQueues[deck]
    if (queue?.length) return queue.length
    const held = Object.values(session?.table.heldCards ?? {}).flat().filter(card => card.deck === deck).length
    return decks[deck].length - held
  }

  useEffect(() => {
    if (!autoOpenPending || playback.running) return
    setAutoOpenPending(false)
    if (pending) setPanel(current => current ?? { kind: 'landing' })
  }, [autoOpenPending, playback.running, pending])

  function finishMove(next: TableSession) {
    if (next === session) return
    setPreviewStep(null)
    commit(next, true)
    setMoveError('')
    setNotice('')
    openPanel(null)
    setAutoOpenPending(!!next.table.pending)
  }

  function recordMove(playerId: string, targetIndex: number) {
    if (!session || playback.running || pending || stale) return
    const { distance, normal } = classifyDrop(session.table.positions[playerId], targetIndex, board.length, rules)
    if (!distance) return
    if (!normal) {
      openPanel({ kind: 'unusual-move', playerId, index: targetIndex, distance })
      return
    }
    try {
      finishMove(movePlayerTo(session, rules, board, activeDecks, playerId, targetIndex))
    } catch (error) { setMoveError(error instanceof Error ? error.message : 'Cannot record move.') }
  }

  function quickStepMove(playerId: string, steps: number) {
    if (!session || playback.running || pending || stale) return
    try {
      finishMove(movePlayer(session, rules, board, playerId, steps, activeDecks))
    } catch (error) { setMoveError(error instanceof Error ? error.message : 'Cannot record steps.') }
  }

  function switchActiveTurn(id: string) {
    if (!session || playback.running || pending || stale || session.table.activePlayerId === id) return
    try {
      const next = setActivePlayer(session, id)
      commit(next)
      setPreviewStep(null)
    } catch (error) { setMoveError(error instanceof Error ? error.message : 'Cannot switch player.') }
  }

  function handleAdvanceTurn() {
    if (!session || playback.running || pending || stale) return
    try {
      const next = advanceTurn(session)
      if (next !== session) {
        commit(next)
        setPreviewStep(null)
        setNotice(`Turn passed to ${accountName(next, next.table.activePlayerId)}`)
      }
    } catch (error) { setMoveError(error instanceof Error ? error.message : 'Cannot pass turn.') }
  }

  function handleSpecialMove(playerId: string, targetIndex: number, options: { collectGo: boolean; triggerEvents: boolean }) {
    if (!session || playback.running || pending || stale) return
    try {
      finishMove(moveToTile(session, rules, board, activeDecks, playerId, targetIndex, options))
    } catch (error) { setMoveError(error instanceof Error ? error.message : 'Cannot move token.') }
  }

  function pay(payment: Payment) {
    if (!session) return
    if (playback.running) throw new Error('Wait for the demo to finish before paying.')
    const next = payAtTable(session, payment)
    commit(next)
    setNotice('')
    openPanel(null)
    setAutoOpenPending(!!next.table.pending)
  }

  function panelAction(run: () => TableSession, message: string, nextPanel?: Panel | null) {
    try {
      if (playback.running) throw new Error('Wait for the demo to finish.')
      const next = run()
      if (next !== session) commit(next)
      setPanelError('')
      setNotice(message)
      if (nextPanel !== undefined) openPanel(nextPanel)
    } catch (error) { setPanelError(error instanceof Error ? error.message : 'Action incomplete.') }
  }

  const latestAction = session ? undoLabel(session) : undefined
  function askUndo() {
    if (!session || !latestAction) return
    const current = session
    setConfirmation({
      title: 'Undo last action?',
      description: `Undo “${latestAction}” and restore the previous board and balances.`,
      action: 'Undo',
      run: () => {
        const next = undoTable(current)
        commit(next)
        playback.clear()
        setAutoOpenPending(false)
        setMoveError('')
        setNotice('Last action undone.')
        openPanel(next.table.pending ? { kind: 'landing' } : null)
      },
    })
  }

  let floating: { title: string; subtitle: string; body: React.ReactNode } | undefined
  if (panel?.kind === 'rules') {
    floating = {
      title: 'Rules',
      subtitle: activeCustomPack ? 'Custom rule pack' : 'Rule pack',
      body: <div className="rules-in-float"><RulesView rules={rules} activePack={activeCustomPack} /></div>,
    }
  }
  if (panel?.kind === 'rule-library') {
    floating = {
      title: 'Rule Library',
      subtitle: 'DeepSeek photo import or manual setup',
      body: <RuleLibraryPanel library={library} activePackId={session?.rulePack.id} onSave={savePack} onDelete={askDeletePack} />,
    }
  }
  if (panel?.kind === 'lan') {
    floating = {
      title: 'Join by QR code',
      subtitle: 'Live updates over local Wi-Fi',
      body: <LanInvitePanel
        connectedClients={connectedClients}
        isMobileView={isMobileView}
        onToggleView={() => {
          changeViewMode(isMobileView ? 'desktop' : 'mobile')
          openPanel(null)
        }}
      />,
    }
  }
  if (profile && session && panel) {
    if (panel.kind === 'setup') {
      floating = { title: 'Set up a game', subtitle: 'New game', body: setupForm }
    }
    if (panel.kind === 'account') {
      const id = panel.id
      const name = accountName(session, id)
      floating = {
        title: name, subtitle: 'Player and properties',
        body: <PlayerDetails session={session} board={board} id={id}
          transferDisabled={playback.running || stale}
          onTransfer={() => transfer(id)}
          onTile={index => openPanel({ kind: 'tile', index })}
          onSetActive={() => panelAction(() => setActivePlayer(session, id), `Current player “${name}”.`, null)}
          onUseJailCard={() => panelAction(() => useJailCard(session, id), `${name} used a Get Out of Jail Free card.`)} />,
      }
    }
    if (panel.kind === 'bank') {
      floating = { title: 'Bank actions', subtitle: 'Payments and adjustments', body: <div className="float-body">
        <div className="float-actions">
          <button type="button" className="button button-primary" disabled={playback.running || stale} onClick={() => transfer(BANK, pending?.playerId ?? mover?.id)}>Pay player <Icon name="arrow" size={17} /></button>
          <button type="button" className="button button-secondary" disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: pending?.playerId ?? mover?.id } })}>Collect from player <Icon name="arrow" size={17} /></button>
          {rules.boardEvents.map(event => {
            const effect = event.effect
            if (effect.kind !== 'bank-payment') return null
            return <button type="button" className="button button-secondary" key={event.id} disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: {
              mode: effect.direction === 'from-bank' ? 'income' : 'expense',
              playerId: mover?.id, amount: effect.amount, note: `Record ${event.name}`,
            } })}>Record {event.name}<strong>¤ {effect.amount}</strong></button>
          })}
          <button type="button" className="button button-secondary" disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: {
            mode: 'expense', playerId: pending?.playerId ?? mover?.id, amount: rules.jail.releaseFee, note: 'Jail fee',
          } })}>Bail<strong>¤ {rules.jail.releaseFee}</strong></button>
        </div>
        <p className="muted">GO, fixed rent and taxes settle automatically. Use these controls for adjustments.</p>
        {pending && !playback.running && <button className="text-button" type="button" onClick={() => openPanel({ kind: 'landing' })}>Back to pending action</button>}
      </div> }
    }
    if (panel.kind === 'payment') {
      floating = { title: 'Review payment', subtitle: 'Bank', body: <PaymentForm session={session} initial={panel.prefill} onPay={pay} /> }
    }
    if (panel.kind === 'history') {
      floating = { title: 'Transaction history', subtitle: `Total · ${session.entries.length} ${session.entries.length === 1 ? 'entry' : 'entries'}`, body: <Ledger session={session} /> }
    }
    if (panel.kind === 'unusual-move') {
      const { playerId, index, distance } = panel
      const player = accountName(session, playerId)
      const destination = board[index].name
      function confirmDrop(triggerEvents: boolean) {
        try {
          if (!session) return
          finishMove(triggerEvents
            ? movePlayerTo(session, rules, board, activeDecks, playerId, index)
            : moveToken(session, board, playerId, index))
        } catch (error) { setPanelError(error instanceof Error ? error.message : 'Could not record move.') }
      }
      floating = { title: `${player} → ${destination}`, subtitle: 'Confirm unusual move', body: <div className="unusual-move-options">
        <p>Distance · {distance} spaces. Dice range {rules.turn.diceCount}–{rules.turn.diceCount * rules.turn.diceSides} spaces.</p>
        <button type="button" className="button button-primary" onClick={() => confirmDrop(false)}>Position only</button>
        <button type="button" className="button button-secondary" onClick={() => confirmDrop(true)}>Apply landing action</button>
        <button type="button" className="button button-secondary" onClick={() => openPanel(null)}>Cancel move</button>
      </div> }
    }
    if (panel.kind === 'tile') {
      const index = panel.index
      const tile = board[index]
      floating = { title: tile.name, subtitle: `Space ${index + 1} `, body: <TileDetails session={session} rules={rules} board={board} tile={tile}
        onMove={() => mover && panelAction(() => moveToken(session, board, mover.id, index), `Moved ${mover.name} to “${tile.name}”.`, null)}
        onBuild={delta => panelAction(() => changeBuildings(session, rules, board, tile.id, delta), `“${tile.name}” buildings and balance updated.`)}
        onMortgage={() => panelAction(() => toggleMortgage(session, rules, board, tile.id), `“${tile.name}” mortgage and balance updated.`)}
        onTransferProperty={(newOwnerId, price) => panelAction(
          () => transferProperty(session, board, tile.id, newOwnerId, price),
          `Transferred “${tile.name}”.`,
          null,
        )} /> }
    }
    if (panel.kind === 'landing' && pending) {
      floating = { title: board[pending.tileIndex].name, subtitle: pendingText ?? 'Pending action',
        body: <LandingDetails session={session} rules={rules} board={board}
          onSettle={(choice, options) => panelAction(() => settleLanding(session, rules, board, choice, options), 'Landing resolved.', null)}
          onPhysicalCard={(effect: PhysicalCardEffect) => panelAction(
            () => settlePhysicalCard(session, rules, board, decks, effect, activeDecks),
            'Physical card recorded.',
            null,
          )}
          onBank={() => openPanel({ kind: 'bank' })} /> }
    }
  }

  // 专属手机端竖屏视图
  if (isMobileView && session) {
    return <>
      <MobileCompanion
        session={session}
        rules={rules}
        board={board}
        activeCustomPack={activeCustomPack}
        myPlayerId={myPlayerId}
        connectedClients={connectedClients}
        lanConnected={lanConnected}
        fastMode={fastMode}
        physicalDecks={physicalDecks}
        latestAction={latestAction}
        notice={notice}
        errorMessage={moveError || loadError}
        onClearNotice={() => setNotice('')}
        onClaimPlayer={claimPlayer}
        onSwitchToDesktop={() => changeViewMode('desktop')}
        onQuickRoll={quickStepMove}
        onSpecialMove={handleSpecialMove}
        onSwitchTurn={switchActiveTurn}
        onAdvanceTurn={handleAdvanceTurn}
        onOpenLanding={() => openPanel({ kind: 'landing' })}
        onOpenTile={index => openPanel({ kind: 'tile', index })}
        onOpenTransfer={transfer}
        onOpenBankExpense={id => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: id } })}
        onOpenBankIncome={id => openPanel({ kind: 'payment', prefill: { mode: 'income', playerId: id } })}
        onUseJailCard={id => panelAction(() => useJailCard(session, id), 'Used a Get Out of Jail Free card.')}
        onUndo={askUndo}
        onOpenLan={() => openPanel({ kind: 'lan' })}
        onOpenRuleLibrary={() => openPanel({ kind: 'rule-library' })}
        onOpenSetup={() => openPanel({ kind: 'setup' })}
        onToggleFast={() => updatePref('fastMode', !fastMode)}
        onTogglePhysical={() => updatePref('physicalDecks', !physicalDecks)}
      />
      {floating && <FloatingPanel key={panel?.kind} title={floating.title} subtitle={floating.subtitle} onClose={() => openPanel(null)}>
        {panelError && <p className="form-error" role="alert">{panelError}</p>}
        {floating.body}
      </FloatingPanel>}
      {confirmation && <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />}
    </>
  }

  const shownPositions = playback.positions ?? session?.table.positions ?? {}
  const shownProperties = playback.properties ?? session?.table.properties ?? {}
  const recent = session
    ? activeDemoScenario && playback.running && !playback.replaying
      ? { title: 'Rule demo', details: [] }
      : recentAction(session, decks, playback.replaying ? undefined : playback.operationId)
    : undefined
  const playbackPhase = playback.phase === 'move' ? 'Moving token'
    : playback.shownCard ? 'Card drawn'
    : pendingText ?? (mover ? `Waiting for ${mover.name} to move` : 'Ready to move')
  const settlementPanel = <ProjectionSettlement payment={playback.payment} arrived={!!playback.posted} phase={playbackPhase} />
  const positionNames = Object.fromEntries(Object.entries(shownPositions).map(([id, index]) => [id, board[index]?.name ?? 'GO']))

  const minRoll = rules.turn.diceCount
  const maxRoll = rules.turn.diceCount * rules.turn.diceSides
  const rollNumbers = Array.from({ length: maxRoll - minRoll + 1 }, (_, i) => minRoll + i)
  const moverPos = mover && session ? session.table.positions[mover.id] : 0
  const previewIndex = previewStep !== null && session && mover && !pending && !playback.running
    ? (moverPos + previewStep) % board.length
    : undefined
  const previewTile = previewIndex !== undefined ? board[previewIndex] : undefined
  const previewPassesGo = previewStep !== null && moverPos + previewStep >= board.length
  const previewOwner = previewTile && session?.table.properties[previewTile.id]
    ? accountName(session, session.table.properties[previewTile.id].ownerId)
    : undefined

  const nextMover = session && moverIndex >= 0 && session.players.length > 1
    ? session.players[(moverIndex + 1) % session.players.length]
    : undefined

  return <div className="table-app">
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="table-topbar"><div className="table-header-inner">
      <div className="table-brand">
        <span className="table-brand-mark"><Icon name="dice" size={21} /></span>
        <div className="table-brand-copy">
          <strong>Tabletop<span className="brand-extension"> Companion</span></strong>
          <span className="brand-rule-name" title={session ? rules.name : setupRules.name}>
            {activeCustomPack && <span className="brand-ai-dot" />}
            <span>{session ? rules.name : setupRules.name}</span>
          </span>
        </div>
      </div>

      <nav className="table-actions" aria-label="Table controls">
        {demo && <span className="table-mode-tag">Practice</span>}
        {session && !demo && <button type="button" className="button button-secondary" onClick={() => changeViewMode('mobile')}>
          <Icon name="smartphone" size={16} /> Wallet
        </button>}
        {demo ? <button type="button" className="button button-primary" onClick={() => switchMode(false)}>Back to game</button>
          : <button type="button" className="button button-primary table-join-button" aria-label="Join" onClick={() => openPanel({ kind: 'lan' })}>
            <Icon name="qr" size={17} /> <span>Join</span>
          </button>}
        <TableMenu>
          <div className="table-menu-group" role="group" aria-label="Rules and demos">
            <p className="table-menu-caption" aria-hidden="true">Rules and demos</p>
            <button type="button" onClick={() => openPanel({ kind: 'rules' })}><Icon name="rules" size={16} /> Rules</button>
            {demo ? <button type="button" disabled={playback.running} onClick={() => resetDemo()}><Icon name="undo" size={16} /> Reset demo</button>
              : <>
                <button type="button" onClick={() => openPanel({ kind: 'rule-library' })}><Icon name="sparkles" size={16} /> Rule Library</button>
                <button type="button" onClick={() => switchMode(true)}><Icon name="play" size={16} /> Rule demos</button>
              </>}
          </div>
          {session && !demo && <div className="table-menu-group" role="group" aria-label="Game settings">
            <p className="table-menu-caption" aria-hidden="true">Game settings</p>
            <button type="button" aria-pressed={fastMode} aria-label="Fast mode" onClick={() => updatePref('fastMode', !fastMode)}>
              <Icon name="zap" size={16} /> Speed <span>{fastMode ? 'Fast' : 'Normal'}</span>
            </button>
            <button type="button" aria-pressed={physicalDecks} aria-label="Physical cards" onClick={() => updatePref('physicalDecks', !physicalDecks)}>
              <Icon name="layers" size={16} /> Deck mode <span>{physicalDecks ? 'Physical' : 'Digital'}</span>
            </button>
            <button type="button" onClick={() => openPanel({ kind: 'setup' })}><Icon name="plus" size={16} /> New game</button>
          </div>}
        </TableMenu>
      </nav>
    </div></header>

    <main id="main" className="table-frame">
      {notice && <div role="status" className="notice notice-dismissible"><span>{notice}</span><button type="button" className="notice-close" aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
      {!session && lanConnected && connectedClients > 1 && <div role="status" className="notice">Connected · {connectedClients} devices. Choose a player when the host starts.</div>}
      {moveError && <p role="alert" className="save-warning">{moveError}</p>}
      {loadError && <p role="alert" className="save-warning">{loadError}</p>}
      {stale && <div className="save-warning" role="alert">Game updated in another tab.<button type="button" className="text-button" onClick={() => window.location.reload()}>Refresh game</button></div>}

      {session && mover ? <div className={demo ? 'table-layout table-layout-demo' : 'table-layout'}>
        {demo && <DemoScenarios profile={setupProfile} packs={library} activeScenario={activeDemoScenario}
          playing={playback.running} onSelectPack={resetDemo} onPlay={playDemoScenario} />}
        <section className="table-board-wrap" aria-label="Game board">
          <div className="table-turn">
            <span className="table-turn-dot" style={{ background: playerColor(moverIndex) }}>{moverIndex + 1}</span>
            <div className="table-turn-text">
              <h1>{mover.name}’s turn</h1>
              <small><Icon name="pin" size={13} /> <span>{positionNames[mover.id] ?? 'GO'}</span></small>
            </div>
            {pending && !playback.running ? <button type="button" className="button table-turn-pending" onClick={() => {
              setAutoOpenPending(false)
              openPanel({ kind: 'landing' })
            }}>Resolve</button> : nextMover && !playback.running && <button type="button" className="button button-secondary" title={`Next · ${nextMover.name}`} onClick={handleAdvanceTurn}>
              Next <Icon name="arrow" size={15} />
            </button>}
          </div>
          <BoardView
            board={board}
            players={session.players}
            positions={shownPositions}
            properties={shownProperties}
            activePlayerId={mover.id}
            previewIndex={previewIndex}
            onTile={index => openPanel({ kind: 'tile', index })}
            onMove={recordMove}
            walk={playback.walk}
            movementBlocked={!!pending || stale || playback.running}
            blockedMessage={stale ? 'Refresh before moving.' : playback.running ? 'Settling…' : pendingText}
          >
            <div className="board-hub">
              <div className="hub-roll-box">
                <div className="hub-roll-head">
                  <span>Dice total</span>
                  <small className="hub-roll-preview">
                    {previewTile ? (
                      <>
                        {previewPassesGo ? 'Via GO → ' : '→ '}
                        <strong>{previewTile.name}</strong>
                        {previewTile.kind !== 'event' && (previewOwner ? ` (owner · ${previewOwner})` : ` (price ¤ ${previewTile.price})`)}
                      </>
                    ) : 'Tap total or drag a token'}
                  </small>
                </div>
                <div className="hub-roll-grid" onMouseLeave={() => setPreviewStep(null)}>
                  {rollNumbers.map(steps => (
                    <button
                      key={steps}
                      type="button"
                      className="hub-roll-btn"
                      disabled={!!pending || playback.running || stale}
                      onMouseEnter={() => setPreviewStep(steps)}
                      onFocus={() => setPreviewStep(steps)}
                      onBlur={() => setPreviewStep(null)}
                      onClick={() => quickStepMove(mover.id, steps)}
                    >{steps}</button>
                  ))}
                </div>
              </div>

              <CardDecks
                remaining={{
                  chance: availableCards('chance'),
                  'community-chest': availableCards('community-chest'),
                }}
                physicalMode={physicalDecks}
                revealed={reveal && revealedCard ? {
                  id: reveal.id, deck: reveal.deck, title: revealedCard.title, description: revealedCard.description,
                  playerName: accountName(session, reveal.playerId),
                } : undefined}
                closing={playback.closingCard}
              />
            </div>
          </BoardView>
          {playback.payment && <div className="table-projection-mobile">{settlementPanel}</div>}
        </section>

        <aside className="table-rail table-rail-players" aria-label="Players">
          <div className="rail-header">
            <h2 className="table-rail-title">Players</h2>
            <span className="rail-count">{session.players.length} · Tap to switch</span>
          </div>
          <PlayerCards
            players={session.players}
            board={board}
            properties={shownProperties}
            heldCards={session.table.heldCards}
            namesOfPositions={positionNames}
            activeId={mover.id}
            canSwitchActive={!playback.running && !pending && !stale}
            onSelectActive={switchActiveTurn}
            arrow={arrow}
            onAccount={id => openPanel({ kind: 'account', id })}
            onTransfer={transfer}
            shownBalance={playback.displayedBalance}
            posted={playback.posted}
            transferDisabled={playback.running || stale}
          />
        </aside>

        <aside className="table-rail table-rail-tools" aria-label="Bank & history">
          <div className="rail-header">
            <h2 className="table-rail-title">Bank & history</h2>
            <span className="status-pill" data-active={lanConnected && !stale}><span />{stale ? 'Refresh' : lanConnected ? `Live · ${Math.max(1, connectedClients)} online` : 'Local save'}</span>
          </div>
          <BankCard
            arrow={arrow}
            onAccount={() => openPanel({ kind: 'bank' })}
            onTransfer={transfer}
            onReceive={() => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: pending?.playerId ?? mover.id } })}
            transferDisabled={playback.running || stale}
          />
          {playback.running && <div className="table-projection-desktop">{settlementPanel}</div>}
          {recent && <RecentAction title={recent.title} details={recent.details} playing={playback.running}
            replaying={playback.replaying}
            onReplay={canReplay(session) ? () => { openPanel(null); playback.replay(session) } : undefined}
            onSkip={playback.running ? playback.clear : undefined} />}
          <div className="rail-tools">
            <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}>
              <Icon name="history" size={16} /> History ({session.entries.length})
            </button>
            <button type="button" className="button button-secondary" onClick={askUndo} disabled={!latestAction || stale}>
              <Icon name="undo" size={16} /> Undo last action
            </button>
          </div>
        </aside>
      </div> : <div className="table-lobby">
        <section className="panel table-lobby-setup">
          <h1>New game</h1>
          {!loadError && setupForm}
        </section>
        <section className="panel table-lobby-try">
          <h2>Quick start</h2>
          <p className="muted">Try two players or explore the rules in a separate practice game.</p>
          <div className="table-lobby-actions">
            {!loadError && <button type="button" className="button button-secondary" onClick={() => {
              try { start(['Player A', 'Player B'], setupRules.setup.startingBalance, setupRules) }
              catch (error) { setNotice(error instanceof Error ? error.message : 'Cannot start quick game.') }
            }}><Icon name="users" size={17} /> Quick play (2)</button>}
            <button type="button" className="button button-secondary" onClick={() => switchMode(true)}>
              <Icon name="play" size={17} /> Explore demos
            </button>
          </div>
          <p className="table-lobby-join"><Icon name="qr" size={17} /><span>Phones on the same Wi-Fi can scan the code under Join.</span></p>
        </section>
      </div>}
    </main>

    {arrow.drag && <TransferArrow drag={arrow.drag} />}
    {playback.payment && <SettlementArrow key={playback.payment.entry.id} settlement={playback.payment} />}
    {floating && <FloatingPanel key={panel?.kind} title={floating.title} subtitle={floating.subtitle} onClose={() => openPanel(null)}>
      {panelError && <p className="form-error" role="alert">{panelError}</p>}
      {floating.body}
    </FloatingPanel>}
    {confirmation && <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />}
  </div>
}
