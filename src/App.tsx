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
    return { session: null, error: error instanceof Error ? error.message : '无法读取本机存档。' }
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
  const loadError = initial.error || (!profile ? '这局使用的规则包缺失。请打开规则库，导入当时导出的 JSON。' : '')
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
          setNotice(`实时同步：${latestOp.label}`)
        } else if (local && local.id === remote.id && remote.table.activePlayerId !== local.table.activePlayerId) {
          const nextName = accountName(remote, remote.table.activePlayerId)
          setNotice(`已切换到「${nextName}」的回合`)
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
            setNotice(data.error || '其他设备刚刚更新了状态，已同步最新进度。')
          }
        }
      })
      .catch(() => { /* 无局域网服务端时静默退化为纯本机模式 */ })
  }

  function commit(next: TableSession, automatic = false, forceLan = false) {
    if (stale) throw new Error('本局已在其他标签页更新，请刷新后继续。')
    if (lanConnected) {
      if (!saveSyncedSession(next, storageKey)) throw new Error('本次操作生成的存档无效，原有存档已保留。')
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
    setConfirmation({ title: '开始新对局？', description: '新对局会替换本机及联机房间的棋盘、玩家和交易流水。', action: '替换并开始', run: finish })
  }

  function savePack(pack: SavedRulePack) {
    setLibrary(storeRulePack(pack))
    setSelectedPack(pack.id)
    if (session?.table.pending && pack.id === session.rulePack.id && !profile) setAutoOpenPending(true)
  }

  function askDeletePack(pack: SavedRulePack) {
    if (pack.id === session?.rulePack.id) return
    setConfirmation({
      title: `删除规则包「${pack.name}」？`,
      description: '删除后无法在本机恢复，如需留存请先导出 JSON 文件。',
      action: '确认删除',
      run: () => {
        const next = removeRulePack(pack.id)
        setLibrary(next)
        if (selectedPack === pack.id) setSelectedPack(defaultRules.id)
        setNotice(`已删除规则包「${pack.name}」。`)
      },
    })
  }

  const setupForm = <>
    <div className="rule-pack-row">
      <label className="field rule-pack-select"><span>对局规则包</span>
        <select value={setupRules.id} onChange={event => setSelectedPack(event.target.value)}>
          <option value={defaultRules.id}>{defaultRules.name}</option>
          {library.map(pack => <option key={pack.id} value={pack.id}>{pack.name}（{pack.changes.length} 项改动）</option>)}
        </select>
      </label>
      {!demo && <button type="button" className="button button-secondary rule-pack-manage-btn" onClick={() => openPanel({ kind: 'rule-library' })}>
        <Icon name="camera" size={16} /> AI 拍照导入
      </button>}
    </div>
    <SetupForm key={setupRules.id} rules={setupRules} onStart={start} />
  </>

  function showDemoSession(next: TableSession, scenario: DemoScenarioId | null) {
    if (stale || JSON.stringify(loadSession(DEMO_STORAGE_KEY)) !== JSON.stringify(session)) {
      throw new Error('演示已在其他页面更新，请刷新后重试。')
    }
    if (!saveSyncedSession(next, DEMO_STORAGE_KEY)) throw new Error('无法保存当前演示。')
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
      setMoveError(error instanceof Error ? error.message : '无法重置演示。')
    }
  }

  function playDemoScenario(id: DemoScenarioId) {
    if (playback.running) return
    try {
      const { before, after } = prepareDemoScenario(setupProfile, id)
      showDemoSession(after, id)
      playback.beginSequence(before, after, setupProfile.decks)
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : '无法播放当前演示。')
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
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法记录移动。') }
  }

  function quickStepMove(playerId: string, steps: number) {
    if (!session || playback.running || pending || stale) return
    try {
      finishMove(movePlayer(session, rules, board, playerId, steps, activeDecks))
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法记录步进。') }
  }

  function switchActiveTurn(id: string) {
    if (!session || playback.running || pending || stale || session.table.activePlayerId === id) return
    try {
      const next = setActivePlayer(session, id)
      commit(next)
      setPreviewStep(null)
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法切换当前玩家。') }
  }

  function handleAdvanceTurn() {
    if (!session || playback.running || pending || stale) return
    try {
      const next = advanceTurn(session)
      if (next !== session) {
        commit(next)
        setPreviewStep(null)
        setNotice(`已交棒给「${accountName(next, next.table.activePlayerId)}」的回合`)
      }
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法切换下一位玩家。') }
  }

  function handleSpecialMove(playerId: string, targetIndex: number, options: { collectGo: boolean; triggerEvents: boolean }) {
    if (!session || playback.running || pending || stale) return
    try {
      finishMove(moveToTile(session, rules, board, activeDecks, playerId, targetIndex, options))
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法移动位置。') }
  }

  function pay(payment: Payment) {
    if (!session) return
    if (playback.running) throw new Error('请等本步演示结束后再付款。')
    const next = payAtTable(session, payment)
    commit(next)
    setNotice('')
    openPanel(null)
    setAutoOpenPending(!!next.table.pending)
  }

  function panelAction(run: () => TableSession, message: string, nextPanel?: Panel | null) {
    try {
      if (playback.running) throw new Error('请等本步演示结束。')
      const next = run()
      if (next !== session) commit(next)
      setPanelError('')
      setNotice(message)
      if (nextPanel !== undefined) openPanel(nextPanel)
    } catch (error) { setPanelError(error instanceof Error ? error.message : '操作未完成。') }
  }

  const latestAction = session ? undoLabel(session) : undefined
  function askUndo() {
    if (!session || !latestAction) return
    const current = session
    setConfirmation({
      title: '撤销最近一步？',
      description: `将撤销「${latestAction}」，恢复这一步之前的棋盘和资金。`,
      action: '确认撤销',
      run: () => {
        const next = undoTable(current)
        commit(next)
        playback.clear()
        setAutoOpenPending(false)
        setMoveError('')
        setNotice('已撤销最近一步。')
        openPanel(next.table.pending ? { kind: 'landing' } : null)
      },
    })
  }

  let floating: { title: string; subtitle: string; body: React.ReactNode } | undefined
  if (panel?.kind === 'rules') {
    floating = {
      title: '规则详情',
      subtitle: activeCustomPack ? '自定义版本规则包' : '版本规则包',
      body: <div className="rules-in-float"><RulesView rules={rules} activePack={activeCustomPack} /></div>,
    }
  }
  if (panel?.kind === 'rule-library') {
    floating = {
      title: 'AI 规则库',
      subtitle: 'DeepSeek 拍照识规 · 手动规则包',
      body: <RuleLibraryPanel library={library} activePackId={session?.rulePack.id} onSave={savePack} onDelete={askDeletePack} />,
    }
  }
  if (panel?.kind === 'lan') {
    floating = {
      title: '多手机扫码联机',
      subtitle: '局域网零延迟实时同步',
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
      floating = { title: '设置新对局', subtitle: '重新开局', body: setupForm }
    }
    if (panel.kind === 'account') {
      const id = panel.id
      const name = accountName(session, id)
      floating = {
        title: name, subtitle: '玩家详情与地产',
        body: <PlayerDetails session={session} board={board} id={id}
          transferDisabled={playback.running || stale}
          onTransfer={() => transfer(id)}
          onTile={index => openPanel({ kind: 'tile', index })}
          onSetActive={() => panelAction(() => setActivePlayer(session, id), `已切换当前回合玩家为「${name}」。`, null)}
          onUseJailCard={() => panelAction(() => useJailCard(session, id), `${name}已使用 1 张出狱卡。`)} />,
      }
    }
    if (panel.kind === 'bank') {
      floating = { title: '中央银行操作', subtitle: '收支与补记事件', body: <div className="float-body">
        <div className="float-actions">
          <button type="button" className="button button-primary" disabled={playback.running || stale} onClick={() => transfer(BANK, pending?.playerId ?? mover?.id)}>向玩家发放 <Icon name="arrow" size={17} /></button>
          <button type="button" className="button button-secondary" disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: pending?.playerId ?? mover?.id } })}>向玩家收款 <Icon name="arrow" size={17} /></button>
          {rules.boardEvents.map(event => {
            const effect = event.effect
            if (effect.kind !== 'bank-payment') return null
            return <button type="button" className="button button-secondary" key={event.id} disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: {
              mode: effect.direction === 'from-bank' ? 'income' : 'expense',
              playerId: mover?.id, amount: effect.amount, note: `补记${event.name}`,
            } })}>补记{event.name}<strong>¤ {effect.amount}</strong></button>
          })}
          <button type="button" className="button button-secondary" disabled={playback.running || stale} onClick={() => openPanel({ kind: 'payment', prefill: {
            mode: 'expense', playerId: pending?.playerId ?? mover?.id, amount: rules.jail.releaseFee, note: '出狱费用',
          } })}>出狱保释金<strong>¤ {rules.jail.releaseFee}</strong></button>
        </div>
        <p className="muted">起点奖励、固定租金和税费会随走棋自动结算，此处用于手动补记或特殊收支。</p>
        {pending && !playback.running && <button className="text-button" type="button" onClick={() => openPanel({ kind: 'landing' })}>返回待结算事件</button>}
      </div> }
    }
    if (panel.kind === 'payment') {
      floating = { title: '核对付款', subtitle: '桌面银行', body: <PaymentForm session={session} initial={panel.prefill} onPay={pay} /> }
    }
    if (panel.kind === 'history') {
      floating = { title: '交易流水', subtitle: `本局共 ${session.entries.length} 笔`, body: <Ledger session={session} /> }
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
        } catch (error) { setPanelError(error instanceof Error ? error.message : '无法记录这次移动。') }
      }
      floating = { title: `${player} → ${destination}`, subtitle: '确认特殊落点', body: <div className="unusual-move-options">
        <p>沿棋盘正向相距 {distance} 格，超出本局掷骰的 {rules.turn.diceCount}–{rules.turn.diceCount * rules.turn.diceSides} 格范围。</p>
        <button type="button" className="button button-primary" onClick={() => confirmDrop(false)}>仅校正位置</button>
        <button type="button" className="button button-secondary" onClick={() => confirmDrop(true)}>执行落地事件</button>
        <button type="button" className="button button-secondary" onClick={() => openPanel(null)}>取消移动</button>
      </div> }
    }
    if (panel.kind === 'tile') {
      const index = panel.index
      const tile = board[index]
      floating = { title: tile.name, subtitle: `棋盘第 ${index + 1} 格`, body: <TileDetails session={session} rules={rules} board={board} tile={tile}
        onMove={() => mover && panelAction(() => moveToken(session, board, mover.id, index), `已把${mover.name}放到「${tile.name}」。`, null)}
        onBuild={delta => panelAction(() => changeBuildings(session, rules, board, tile.id, delta), `「${tile.name}」的建筑和余额已更新。`)}
        onMortgage={() => panelAction(() => toggleMortgage(session, rules, board, tile.id), `「${tile.name}」的抵押状态和余额已更新。`)}
        onTransferProperty={(newOwnerId, price) => panelAction(
          () => transferProperty(session, board, tile.id, newOwnerId, price),
          `已完成「${tile.name}」的产权过户。`,
          null,
        )} /> }
    }
    if (panel.kind === 'landing' && pending) {
      floating = { title: board[pending.tileIndex].name, subtitle: pendingText ?? '到达棋格 · 待结算',
        body: <LandingDetails session={session} rules={rules} board={board}
          onSettle={(choice, options) => panelAction(() => settleLanding(session, rules, board, choice, options), '本次落地事件已处理。', null)}
          onPhysicalCard={(effect: PhysicalCardEffect) => panelAction(
            () => settlePhysicalCard(session, rules, board, decks, effect, activeDecks),
            '已记入线下抽卡结果。',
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
        onUseJailCard={id => panelAction(() => useJailCard(session, id), '已使用 1 张出狱卡。')}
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
      ? { title: '正在演示规则', details: [] }
      : recentAction(session, decks, playback.replaying ? undefined : playback.operationId)
    : undefined
  const playbackPhase = playback.phase === 'move' ? '棋子移动中'
    : playback.shownCard ? '展示卡牌'
    : pendingText ?? (mover ? `等待 ${mover.name} 走棋` : '等待走棋')
  const settlementPanel = <ProjectionSettlement payment={playback.payment} arrived={!!playback.posted} phase={playbackPhase} />
  const positionNames = Object.fromEntries(Object.entries(shownPositions).map(([id, index]) => [id, board[index]?.name ?? '起点']))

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
    <a className="skip-link" href="#main">跳到主要内容</a>
    <header className="table-topbar"><div className="table-header-inner">
      <div className="table-brand">
        <span className="table-brand-mark"><Icon name="dice" size={21} /></span>
        <div>
          <strong>大富翁助手</strong>
          <button type="button" className="brand-rule-pill" onClick={() => openPanel({ kind: 'rules' })} title={rules.name}>
            {activeCustomPack && <span className="brand-ai-dot" />}
            <span>{session && profile ? rules.name : '实体桌游数字指挥台'}</span>
          </button>
        </div>
      </div>

      <nav className="table-actions" aria-label="工作台操作">
        {demo && <span className="table-mode-tag">现场演示</span>}
        {session && !demo && <div className="topbar-toggles" role="group" aria-label="游玩节奏设置">
          <button type="button" className="toggle-chip" aria-pressed={fastMode}
            title={fastMode ? '当前为极速模式：跳过付款动画立即入账' : '当前为动画模式：完整演示走棋与付款动画'}
            onClick={() => updatePref('fastMode', !fastMode)}>
            <Icon name="zap" size={14} /> {fastMode ? '极速' : '动画'}
          </button>
          <button type="button" className="toggle-chip" aria-pressed={physicalDecks}
            title={physicalDecks ? '当前为实体抽卡：落格时弹出快捷记账浮层' : '当前为数字牌堆：落格自动抽牌结算'}
            onClick={() => updatePref('physicalDecks', !physicalDecks)}>
            <Icon name="layers" size={14} /> {physicalDecks ? '实体牌' : '数字牌'}
          </button>
        </div>}

        {!demo && <button type="button" className="button button-primary" onClick={() => openPanel({ kind: 'lan' })}>
          <Icon name="qr" size={15} /> 扫码联机{lanConnected && connectedClients > 1 ? ` · ${connectedClients}台` : ''}
        </button>}
        {session && !demo && <button type="button" className="button button-secondary" onClick={() => changeViewMode('mobile')}>
          <Icon name="smartphone" size={15} /> 手机视图
        </button>}
        {!demo && <button type="button" className="button button-accent" onClick={() => openPanel({ kind: 'rule-library' })}>
          <Icon name="sparkles" size={15} /> AI 规则库
        </button>}
        <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'rules' })}>
          <Icon name="rules" size={15} /> 规则
        </button>
        {demo ? <>
          <button type="button" className="button button-secondary" disabled={playback.running} onClick={() => resetDemo()}>重置演示</button>
          <button type="button" className="button button-primary" onClick={() => switchMode(false)}>返回正式对局</button>
        </> : <button type="button" className="button button-secondary" onClick={() => switchMode(true)}>
          <Icon name="play" size={14} /> 演示
        </button>}
        {session && <>
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}>
            <Icon name="history" size={15} /> 流水
          </button>
          {!demo && <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'setup' })}>
            <Icon name="plus" size={15} /> 新局
          </button>}
        </>}
      </nav>
    </div></header>

    <main id="main" className="table-frame">
      {notice && <div role="status" className="notice notice-dismissible"><span>{notice}</span><button type="button" className="notice-close" aria-label="关闭提示" onClick={() => setNotice('')}>×</button></div>}
      {!session && lanConnected && connectedClients > 1 && <div role="status" className="notice">已有 {connectedClients} 台设备连入局域网房间，房主开局后所有手机将自动同步进入角色选择。</div>}
      {moveError && <p role="alert" className="save-warning">{moveError}</p>}
      {loadError && <p role="alert" className="save-warning">{loadError}</p>}
      {stale && <div className="save-warning" role="alert">此对局已在其他标签页更新。<button type="button" className="text-button" onClick={() => window.location.reload()}>刷新并读取最新存档</button></div>}

      {session && mover ? <div className={demo ? 'table-layout table-layout-demo' : 'table-layout'}>
        {demo && <DemoScenarios profile={setupProfile} packs={library} activeScenario={activeDemoScenario}
          playing={playback.running} onSelectPack={resetDemo} onPlay={playDemoScenario} />}
        <aside className="table-rail table-rail-players" aria-label="玩家仪表盘">
          <div className="rail-header">
            <p className="table-rail-title">玩家仪表盘</p>
            <span className="rail-count">{session.players.length} 人 · 点卡片切回合</span>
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

        <section className="table-board-wrap" aria-label="游玩棋盘">
          <div className="table-projection-mobile">{settlementPanel}</div>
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
            blockedMessage={stale ? '请刷新后继续走棋。' : playback.running ? '正在播放本步结算动画…' : pendingText}
          >
            <div className="board-hub">
              <div className="hub-turn-bar">
                <span className="hub-turn-dot" style={{ background: playerColor(moverIndex) }}>{moverIndex + 1}</span>
                <div className="hub-turn-text">
                  <strong>{mover.name} 的回合</strong>
                  <small>当前位于「{positionNames[mover.id] ?? '起点'}」</small>
                </div>
                {pending && !playback.running ? <button type="button" className="button hub-pending-cta" onClick={() => {
                  setAutoOpenPending(false)
                  openPanel({ kind: 'landing' })
                }}>处理待办</button> : nextMover && !playback.running && <button type="button" className="button button-secondary hub-next-btn" onClick={handleAdvanceTurn}>
                  下位：{nextMover.name} →
                </button>}
              </div>

              <div className="hub-roll-box">
                <div className="hub-roll-head">
                  <span>快捷掷骰步进（无需找格拖拽）</span>
                  <small className="hub-roll-preview">
                    {previewTile ? (
                      <>
                        {previewPassesGo ? '经起点 → ' : '→ '}
                        <strong>{previewTile.name}</strong>
                        {previewTile.kind !== 'event' && (previewOwner ? `（归 ${previewOwner}）` : `（无主 ¤${previewTile.price}）`)}
                      </>
                    ) : '点击桌上两骰之和，或直接拖动棋子'}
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
        </section>

        <aside className="table-rail table-rail-tools" aria-label="结算与银行工具">
          <div className="rail-header">
            <p className="table-rail-title">实时结算与银行</p>
            <span className="status-pill" data-active={lanConnected && !stale}><span />{stale ? '需刷新' : lanConnected ? `已同步 · ${Math.max(1, connectedClients)} 台` : '本机存档'}</span>
          </div>
          <div className="table-projection-desktop">{settlementPanel}</div>
          {pending && !playback.running && <button type="button" className="button table-pending-button" onClick={() => {
            setAutoOpenPending(false)
            openPanel({ kind: 'landing' })
          }}>{pendingText} →</button>}
          <BankCard
            arrow={arrow}
            onAccount={() => openPanel({ kind: 'bank' })}
            onTransfer={transfer}
            onReceive={() => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: pending?.playerId ?? mover.id } })}
            transferDisabled={playback.running || stale}
          />
          {recent && <RecentAction title={recent.title} details={recent.details} playing={playback.running}
            replaying={playback.replaying}
            onReplay={canReplay(session) ? () => { openPanel(null); playback.replay(session) } : undefined}
            onSkip={playback.running ? playback.clear : undefined} />}
          <div className="rail-tools">
            <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}>
              <Icon name="history" size={16} /> 完整交易流水（{session.entries.length}）
            </button>
            <button type="button" className="button button-secondary" onClick={askUndo} disabled={!latestAction || stale}>
              <Icon name="undo" size={16} /> 撤销最近一步
            </button>
          </div>
        </aside>
      </div> : <div className="table-intro">
        <section className="hero">
          <div className="hero-copy">
            <span className="hero-chip"><span />当前规则 · {setupRules.name}</span>
            <h1>实体大富翁的多手机联机银行与规则助手</h1>
            <p>支持同一 Wi-Fi / 热点下多部手机扫码各自管理钱包、步进和地契，不再需要专人当电子银行家；并支持用 DeepSeek 拍照识别适配不同实体版本的规则包。</p>
            <div className="hero-badges">
              <span>📱 多手机扫码实时同步</span>
              <span>✨ DeepSeek 拍照识规</span>
              <span>🃏 实体抽卡快捷记账</span>
            </div>
          </div>
          <div className="hero-actions-card">
            <p className="eyebrow">立即体验</p>
            <h3>想先看实际效果？</h3>
            <p className="muted">可一键进入演示场景、开启 2 人试玩，或直接打开扫码联机与 AI 规则库。</p>
            <div className="hero-card-btns">
              {!loadError && <button type="button" className="button button-primary" onClick={() => switchMode(true)}>
                <Icon name="play" size={15} /> 进入现场演示
              </button>}
              {!loadError && <button type="button" className="button button-secondary" onClick={() => {
                try { start(['玩家甲', '玩家乙'], setupRules.setup.startingBalance, setupRules) }
                catch (error) { setNotice(error instanceof Error ? error.message : '无法开始试玩。') }
              }}>2 人快速试玩</button>}
              <button type="button" className="button button-accent" onClick={() => openPanel({ kind: 'rule-library' })}>
                <Icon name="camera" size={15} /> 打开 DeepSeek 规则库
              </button>
            </div>
          </div>
        </section>

        <div className="content-grid">
          <section className="panel">
            <p className="eyebrow">开始新对局</p>
            <h2>选择规则包并录入玩家</h2>
            {!loadError && setupForm}
          </section>
          <section className="panel">
            <p className="eyebrow">围桌玩法建议</p>
            <h2>手机 + 实体棋盘完美分工</h2>
            <ol className="steps">
              <li><span>01</span><div><strong>每人一部手机扫码加入</strong><p>开局后点击顶栏「扫码联机」，手机扫码认领角色即自动进入竖屏电子钱包与地契卡夹。</p></div></li>
              <li><span>02</span><div><strong>线下实体抽卡 + 快捷记账</strong><p>机会与公益福利默认保留桌面实体抽卡体验，落格后一键点 +50/-50 或全员收付即可入账。</p></div></li>
              <li><span>03</span><div><strong>DeepSeek 拍照适配任意版本</strong><p>拍下实体说明书或地契，AI 按严格 JSON 契约提取金额差异并附原文证据，核对后全员自动同步。</p></div></li>
            </ol>
          </section>
        </div>
      </div>}

      <footer className="footer table-footer">
        <span>大富翁助手 · 实体桌游多手机联机指挥台</span>
        <span>v0.8 · 局域网扫码同步 / 专属手机视图 / 线下抽卡快捷记账 / DeepSeek 规则库</span>
      </footer>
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
