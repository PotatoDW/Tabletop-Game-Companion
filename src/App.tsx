import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import type { DeckId } from './data/boards/c1009-cards.ts'
import { c1009Profile } from './data/boards/c1009-us-2017.ts'
import { BANK, newSession, type Payment } from './game/ledger.ts'
import {
  addTable, changeBuildings, classifyDrop, movePlayerTo, moveToken, payAtTable, settleLanding, undoLabel, undoTable,
  type TableSession,
} from './game/table.ts'
import { loadSession, saveSession, SESSION_STORAGE_KEY } from './storage/session.ts'
import { Icon } from './components/Icon.tsx'
import { ConfirmDialog, type Confirmation } from './components/ConfirmDialog.tsx'
import { SetupForm } from './features/setup/SetupForm.tsx'
import { PaymentForm } from './features/bank/PaymentForm.tsx'
import { accountName, Ledger } from './features/history/Ledger.tsx'
import { RulesView } from './features/rules/RulesView.tsx'
import { RuleLibraryPanel } from './features/rules/RuleLibraryPanel.tsx'
import { readLibrary, resolveProfile, storeRulePack, profileOf, type SavedRulePack } from './features/rules/ruleLibrary.ts'
import type { RulePack } from './game/rules/rule-pack.ts'
import { BoardView } from './features/table/BoardView.tsx'
import { BankCard, PlayerCards, TransferArrow, useTransferArrow } from './features/table/AccountCards.tsx'
import { FloatingPanel } from './features/table/FloatingPanel.tsx'
import { LandingDetails, PlayerDetails, TileDetails } from './features/table/TableDetails.tsx'
import { CardDecks } from './features/table/CardDecks.tsx'
import { SettlementArrow } from './features/table/SettlementArrow.tsx'
import { canReplay, recentAction, useTurnPlayback } from './features/table/turnPlayback.ts'
import { RecentAction } from './features/table/RecentAction.tsx'
import { createDemoSession, DEMO_STORAGE_KEY } from './features/demo/demoSession.ts'
import { pendingPrompt } from './features/table/actionPrompts.ts'
import { ProjectionSettlement } from './features/table/ProjectionSettlement.tsx'

const defaultRules = c1009Profile.rules
type Prefill = ComponentProps<typeof PaymentForm>['initial']
type Panel =
  | { kind: 'bank' | 'history' | 'rules' | 'landing' | 'setup' | 'rule-library' }
  | { kind: 'account'; id: string }
  | { kind: 'tile'; index: number }
  | { kind: 'unusual-move'; index: number; playerId: string; distance: number }
  | { kind: 'payment'; prefill?: Prefill }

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
  const [library, setLibrary] = useState<SavedRulePack[]>(() => {
    try { return readLibrary() } catch { return [] }
  })
  const [selectedPack, setSelectedPack] = useState(initial.session?.rulePack.id ?? defaultRules.id)
  const activeId = session?.rulePack.id ?? defaultRules.id
  const activeRevision = session?.rulePack.revision ?? defaultRules.revision
  const profile = useMemo(() => resolveProfile(library, activeId, activeRevision), [library, activeId, activeRevision])
  const { rules, board, decks } = profile ?? c1009Profile
  const setupRules = profileOf(library.find(item => item.id === selectedPack)).rules
  const loadError = initial.error || (!profile ? '这局使用的规则包缺失。请打开规则库，导入当时导出的 JSON。' : '')
  const [panel, setPanel] = useState<Panel | null>(initial.session?.table.pending ? { kind: 'landing' } : null)
  const [panelError, setPanelError] = useState('')
  const [moveError, setMoveError] = useState('')
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const [autoOpenPending, setAutoOpenPending] = useState(false)
  const playback = useTurnPlayback(decks)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== storageKey) return
      try {
        const stored = loadSession(storageKey)
        if (stored?.id !== session?.id || stored?.revision !== session?.revision) setStale(true)
      } catch { setStale(true) }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [session, storageKey])

  function openPanel(next: Panel | null) {
    setPanelError('')
    setPanel(next)
  }

  function commit(next: TableSession, automatic = false) {
    if (stale) throw new Error('本局已在其他标签页更新，请刷新后继续。')
    // 先保存完整对局。播放只负责展示，刷新不会重复入账。
    saveSession(next, session, storageKey)
    setSession(next)
    if (session?.id === next.id) playback.begin(session, next, automatic)
    else playback.clear()
  }

  function start(names: string[], balance: number, openingRules: RulePack = setupRules) {
    const next = addTable(newSession(openingRules, names, balance))
    function finish() {
      commit(next)
      setAutoOpenPending(false)
      setMoveError('')
      setNotice('')
      openPanel(null)
    }
    if (!session) return finish()
    setConfirmation({ title: '开始新对局？', description: '新对局会替换本机的棋盘、玩家和交易流水。', action: '替换并开始', run: finish })
  }

  function savePack(pack: SavedRulePack) {
    setLibrary(storeRulePack(pack))
    setSelectedPack(pack.id)
    if (session?.table.pending && pack.id === session.rulePack.id && !profile) setAutoOpenPending(true)
  }

  const setupForm = <>
    <label className="field rule-pack-select"><span>对局规则包</span>
      <select value={setupRules.id} onChange={event => setSelectedPack(event.target.value)}>
        <option value={defaultRules.id}>{defaultRules.name}</option>
        {library.map(pack => <option key={pack.id} value={pack.id}>{pack.name}</option>)}
      </select>
    </label>
    <SetupForm key={setupRules.id} rules={setupRules} onStart={start} />
  </>

  function resetDemo() {
    try {
      const next = createDemoSession()
      commit(next)
      setAutoOpenPending(false)
      setMoveError('')
      setNotice('')
      openPanel(null)
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : '无法重置演示。')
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
  const mover = profile && session?.players.find(player => player.id === session.table.activePlayerId)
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
      finishMove(movePlayerTo(session, rules, board, decks, playerId, targetIndex))
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法记录移动。') }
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
    floating = { title: '规则详情', subtitle: '版本规则包', body: <div className="rules-in-float"><RulesView rules={rules} /></div> }
  }
  if (panel?.kind === 'rule-library') {
    floating = { title: '规则库', subtitle: '拍照识别与规则包', body: <RuleLibraryPanel library={library} onSave={savePack} /> }
  }
  if (profile && session && panel) {
    if (panel.kind === 'setup') {
      floating = { title: '设置新对局', subtitle: '重新开局', body: setupForm }
    }
    if (panel.kind === 'account') {
      const id = panel.id
      floating = {
        title: accountName(session, id), subtitle: '玩家详情',
        body: <PlayerDetails session={session} board={board} id={id} transferDisabled={playback.running || stale} onTransfer={() => transfer(id)} onTile={index => openPanel({ kind: 'tile', index })} />,
      }
    }
    if (panel.kind === 'bank') {
      floating = { title: '银行操作', subtitle: '选择要记的款项', body: <div className="float-body">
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
          } })}>出狱费用<strong>¤ {rules.jail.releaseFee}</strong></button>
        </div>
        <p className="muted">起点奖励、固定租金和税费会随走棋结算。补记选项用于更正漏记。</p>
        {pending && !playback.running && <button className="text-button" type="button" onClick={() => openPanel({ kind: 'landing' })}>返回待结算事件</button>}
      </div> }
    }
    if (panel.kind === 'payment') {
      floating = { title: '核对付款', subtitle: '桌面银行', body: <PaymentForm session={session} initial={panel.prefill} onPay={pay} /> }
    }
    if (panel.kind === 'history') {
      floating = { title: '交易流水', subtitle: '本局记录', body: <Ledger session={session} /> }
    }
    if (panel.kind === 'unusual-move') {
      const { playerId, index, distance } = panel
      const player = accountName(session, playerId)
      const destination = board[index].name
      function confirmDrop(triggerEvents: boolean) {
        try {
          if (!session) return
          finishMove(triggerEvents
            ? movePlayerTo(session, rules, board, decks, playerId, index)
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
      floating = { title: tile.name, subtitle: `棋盘第 ${index + 1} 格`, body: <TileDetails session={session} rules={rules} tile={tile}
        onMove={() => mover && panelAction(() => moveToken(session, board, mover.id, index), `已把${mover.name}放到${tile.name}。`, null)}
        onBuild={delta => panelAction(() => changeBuildings(session, rules, board, tile.id, delta), `${tile.name}的建筑和余额已更新。`)} /> }
    }
    if (panel.kind === 'landing' && pending) {
      floating = { title: board[pending.tileIndex].name, subtitle: pendingText ?? '到达棋格 · 待结算',
        body: <LandingDetails session={session} rules={rules} board={board}
          onSettle={(choice, options) => panelAction(() => settleLanding(session, rules, board, choice, options), '本次落地事件已处理。', null)}
          onBank={() => openPanel({ kind: 'bank' })} /> }
    }
  }

  const shownPositions = playback.positions ?? session?.table.positions ?? {}
  const recent = session ? recentAction(session, decks, playback.replaying ? undefined : playback.operationId) : undefined
  const playbackPhase = playback.phase === 'move' ? '棋子移动中'
    : playback.shownCard ? '展示卡牌'
    : pendingText ?? '等待走棋'
  const demoPositions = playback.running ? session?.operations[0]?.before.table.positions : session?.table.positions
  const demoTile = demoPositions ? board[demoPositions['player-2']] : undefined
  const demoHint = demoTile?.id === 'boardwalk' ? '把玩家乙拖到波罗的海大道，展示经过起点和自动付租。'
    : demoTile?.id === 'baltic' ? '把玩家乙拖到前方的机会格，展示抽牌和银行奖励。'
    : '可继续试玩，或重置演示回到开场。'
  const settlementPanel = <ProjectionSettlement payment={playback.payment} arrived={!!playback.posted} phase={playbackPhase} />
  const positionNames = Object.fromEntries(Object.entries(shownPositions).map(([id, index]) => [id, board[index]?.name ?? '起点']))
  const propertyCounts: Record<string, number> = {}
  for (const property of Object.values(session?.table.properties ?? {})) {
    propertyCounts[property.ownerId] = (propertyCounts[property.ownerId] ?? 0) + 1
  }

  return <div className="table-app">
    <a className="skip-link" href="#main">跳到主要内容</a>
    <header className="table-topbar"><div className="table-header-inner">
      <div className="table-brand"><span className="table-brand-mark"><Icon name="dice" size={23} /></span><div><strong>大富翁助手</strong><small className="active-rule-name" title={rules.name}>{session && profile ? rules.name : '游玩工作台'}</small></div></div>
      <nav className="table-actions" aria-label="工作台操作">
        {demo && <span className="table-mode-tag">演示模式</span>}
        <span className="status-pill" data-active={!!session && !stale}><span />{loadError || stale ? '请检查存档' : session ? '已保存在本机' : '本机模式'}</span>
        <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'rules' })}><Icon name="rules" size={16} />规则</button>
        {!demo && <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'rule-library' })}>规则库</button>}
        {demo ? <>
          {session && <button type="button" className="button button-secondary" onClick={resetDemo}>重置演示</button>}
          <button type="button" className="button button-secondary" onClick={() => switchMode(false)}>返回正式对局</button>
        </> : <button type="button" className="button button-secondary" onClick={() => switchMode(true)}>进入演示</button>}
        {session && <>
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}><Icon name="history" size={16} />流水</button>
          {!demo && <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'setup' })}><Icon name="plus" size={16} />新开一局</button>}
        </>}
      </nav>
    </div></header>
    <main id="main" className="table-frame">
      {notice && <p role="status" className="notice">{notice}</p>}
      {moveError && <p role="alert" className="save-warning">{moveError}</p>}
      {loadError && <p role="alert" className="save-warning">{loadError}</p>}
      {stale && <div className="save-warning" role="alert">此对局已在其他标签页更新。<button type="button" className="text-button" onClick={() => window.location.reload()}>刷新并读取最新存档</button></div>}
      {session && mover ? <div className="table-layout">
        <aside className="table-rail" aria-label="玩家状态">
          <p className="table-rail-title">本局玩家 · {session.players.length} 人</p>
          <PlayerCards players={session.players} namesOfPositions={positionNames} propertyCounts={propertyCounts} activeId={mover.id}
            arrow={arrow} onAccount={id => openPanel({ kind: 'account', id })} onTransfer={transfer}
            shownBalance={playback.displayedBalance} posted={playback.posted} transferDisabled={playback.running || stale} />
        </aside>
        <section className="table-board-wrap" aria-label="游玩棋盘">
          <div className="table-projection-mobile">{settlementPanel}</div>
          <BoardView board={board} players={session.players} positions={shownPositions} properties={session.table.properties}
            activePlayerId={mover.id} onTile={index => openPanel({ kind: 'tile', index })} onMove={recordMove}
            walk={playback.walk} movementBlocked={!!pending || stale || playback.running}
            blockedMessage={stale ? '请刷新后继续走棋。' : playback.running ? '正在展示本步结果。' : pendingText}>
            <CardDecks
              remaining={{
                chance: availableCards('chance'),
                'community-chest': availableCards('community-chest'),
              }}
              revealed={reveal && revealedCard ? {
                id: reveal.id, deck: reveal.deck, title: revealedCard.title, description: revealedCard.description,
                playerName: accountName(session, reveal.playerId),
              } : undefined}
              closing={playback.closingCard}
            />
          </BoardView>
        </section>
        <aside className="table-rail table-rail-tools" aria-label="银行与快捷操作">
          <p className="table-rail-title">桌边工具</p>
          <div className="table-projection-desktop">{settlementPanel}</div>
          <BankCard arrow={arrow} onAccount={() => openPanel({ kind: 'bank' })} onTransfer={transfer} transferDisabled={playback.running || stale} />
          {demo && <p className="demo-instruction">{demoHint}</p>}
          {recent && <RecentAction title={recent.title} details={recent.details} playing={playback.running}
            replaying={playback.replaying}
            onReplay={canReplay(session) ? () => { openPanel(null); playback.replay(session) } : undefined}
            onSkip={playback.running ? playback.clear : undefined} />}
          <div className="rail-tools">
            {pending && !playback.running && <button type="button" className="button table-pending-button" onClick={() => {
              setAutoOpenPending(false)
              openPanel({ kind: 'landing' })
            }}>{pendingText}</button>}
            <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}><Icon name="history" size={16} />查看流水</button>
            <button type="button" className="button button-secondary" onClick={askUndo} disabled={!latestAction || stale}><Icon name="undo" size={16} />撤销最近一步</button>
          </div>
          <p className="table-context"><strong>拖动棋子</strong><br />把编号棋子拖到实体走棋的目标格，也可点选棋子再点目标格。</p>
          <p className="rail-help">私下交易可拖动付款方卡片上的箭头，放到收款方卡片。</p>
        </aside>
      </div> : <div className="table-intro">
        <section className="hero">
          <div className="hero-copy"><span className="hero-chip"><span />实体桌游 · C1009</span><h1>围桌开局</h1><p>把棋盘、玩家和银行放在同一张桌上。<br />拖动棋子，助手记录位置并结算。</p></div>
          <div className="hero-art" aria-hidden="true"><div className="art-orbit" /><div className="art-board"><span/><span/><span/><span/><span/><span/><span/><span/><div className="art-board-center"><Icon name="bank" size={54} /></div></div><div className="art-die"><Icon name="dice" size={50} /></div><div className="art-coin">¤</div></div>
        </section>
        <div className="content-grid">
          <section className="panel"><p className="eyebrow">新对局</p><h2>设置这局游戏</h2>
            {!loadError && setupForm}
          </section>
          <section className="panel"><p className="eyebrow">快速试玩</p><h2>先走一圈看看</h2>
            <ol className="steps"><li><span>01</span><div><strong>拖动棋子</strong><p>在桌上掷骰，将对应棋子拖到目标格。</p></div></li>
              <li><span>02</span><div><strong>处理落地</strong><p>确定的款项自动入账，购地和骰点租金仍会弹出浮板。</p></div></li>
              <li><span>03</span><div><strong>拖出箭头</strong><p>从玩家或银行拖向收款方，再确认金额。</p></div></li></ol>
            {!loadError && <button type="button" className="button button-primary" onClick={() => {
              try { start(['玩家甲', '玩家乙'], defaultRules.setup.startingBalance, defaultRules) }
              catch (error) { setNotice(error instanceof Error ? error.message : '无法开始试玩。') }
            }}>用两位示例玩家试玩 <Icon name="arrow" size={17} /></button>}
          </section>
        </div>
      </div>}
      <footer className="footer table-footer"><span>大富翁助手 · 实体桌游工作台</span><span>v0.6</span></footer>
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
