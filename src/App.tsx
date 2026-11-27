import { useEffect, useState, type ComponentProps } from 'react'
import type { DeckId } from './data/boards/c1009-cards.ts'
import { c1009Profile } from './data/boards/c1009-us-2017.ts'
import { BANK, newSession, type Payment } from './game/ledger.ts'
import {
  addTable, changeBuildings, movePlayerTo, moveToken, payAtTable, settleLanding, undoLabel, undoTable,
  type TableSession,
} from './game/table.ts'
import { loadSession, saveSession, SESSION_STORAGE_KEY } from './storage/session.ts'
import { Icon } from './components/Icon.tsx'
import { ConfirmDialog, type Confirmation } from './components/ConfirmDialog.tsx'
import { SetupForm } from './features/setup/SetupForm.tsx'
import { PaymentForm } from './features/bank/PaymentForm.tsx'
import { accountName, Ledger } from './features/history/Ledger.tsx'
import { RulesView } from './features/rules/RulesView.tsx'
import { BoardView } from './features/table/BoardView.tsx'
import { BankCard, PlayerCards, TransferArrow, useTransferArrow } from './features/table/AccountCards.tsx'
import { FloatingPanel } from './features/table/FloatingPanel.tsx'
import { LandingDetails, PlayerDetails, TileDetails } from './features/table/TableDetails.tsx'
import { CardDecks } from './features/table/CardDecks.tsx'
import { SettlementArrow, useSettlementQueue } from './features/table/SettlementArrow.tsx'

const { rules, board, decks } = c1009Profile
const currency = new Intl.NumberFormat('zh-CN')
type Prefill = ComponentProps<typeof PaymentForm>['initial']
type Panel =
  | { kind: 'bank' | 'history' | 'rules' | 'landing' | 'setup' }
  | { kind: 'account'; id: string }
  | { kind: 'tile'; index: number }
  | { kind: 'payment'; prefill?: Prefill }

function readInitial(): { session: TableSession | null; error: string } {
  try {
    const session = loadSession()
    if (session && (session.rulePack.id !== rules.id || session.rulePack.revision !== rules.revision)) {
      throw new Error('这份存档使用了不同规则版本，请在对应版本中打开。')
    }
    return { session, error: '' }
  } catch (error) {
    return { session: null, error: error instanceof Error ? error.message : '无法读取本机存档。' }
  }
}

export function App() {
  const [initial] = useState(readInitial)
  const [session, setSession] = useState(initial.session)
  const [panel, setPanel] = useState<Panel | null>(initial.session?.table.pending ? { kind: 'landing' } : null)
  const [panelError, setPanelError] = useState('')
  const [moveError, setMoveError] = useState('')
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const [reveals, setReveals] = useState<TableSession['table']['draws']>([])
  const [autoOpenPending, setAutoOpenPending] = useState(false)
  const settlements = useSettlementQueue()
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== SESSION_STORAGE_KEY) return
      try {
        const stored = loadSession()
        if (stored?.id !== session?.id || stored?.revision !== session?.revision) setStale(true)
      } catch { setStale(true) }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [session])

  function openPanel(next: Panel | null) {
    setPanelError('')
    setPanel(next)
  }

  function commit(next: TableSession, effects?: { automatic?: boolean; cardRevealed?: boolean }) {
    if (stale) throw new Error('本局已在其他标签页更新，请刷新后继续。')
    // 先保存完整对局，再更新棋盘和余额。
    saveSession(next, session)
    setSession(next)
    if (next.id !== session?.id) {
      settlements.clear()
      return
    }
    const entries = next.entries.slice(0, next.entries.length - session.entries.length).reverse()
    settlements.enqueue(entries.map((entry, index) => ({
      entry,
      fromName: accountName(next, entry.from),
      toName: accountName(next, entry.to),
      automatic: effects?.automatic ?? false,
      delay: index === 0 && effects?.cardRevealed ? 520 : 0,
    })))
  }

  function start(names: string[], balance: number) {
    const next = addTable(newSession(rules, names, balance))
    function finish() {
      commit(next)
      setReveals([])
      setAutoOpenPending(false)
      setMoveError('')
      setNotice('新对局已开始。')
      openPanel(null)
    }
    if (!session) return finish()
    setConfirmation({ title: '开始新对局？', description: '新对局会替换本机的棋盘、玩家和交易流水。', action: '替换并开始', run: finish })
  }

  function transfer(from: string, to?: string) {
    let prefill: Prefill
    if (from === BANK) prefill = { mode: 'income', playerId: to }
    else if (to === BANK) prefill = { mode: 'expense', playerId: from }
    else prefill = { mode: 'transfer', playerId: from, recipientId: to }
    openPanel({ kind: 'payment', prefill })
  }

  const arrow = useTransferArrow(transfer)
  const mover = session?.players.find(player => player.id === session.table.activePlayerId)
  const pending = session?.table.pending
  const reveal = reveals[0]
  const revealedCard = reveal ? decks[reveal.deck].find(card => card.id === reveal.cardId) : undefined

  function availableCards(deck: DeckId) {
    const queue = session?.table.deckQueues[deck]
    if (queue?.length) return queue.length
    const held = Object.values(session?.table.heldCards ?? {}).flat().filter(card => card.deck === deck).length
    return decks[deck].length - held
  }

  useEffect(() => {
    if (!autoOpenPending || reveals.length || settlements.queued) return
    setAutoOpenPending(false)
    if (pending) setPanel(current => current ?? { kind: 'landing' })
  }, [autoOpenPending, reveals.length, settlements.queued, pending])

  function recordMove(playerId: string, targetIndex: number) {
    if (!session || settlements.queued || reveals.length) return
    try {
      const next = movePlayerTo(session, rules, board, decks, playerId, targetIndex)
      if (next === session) return
      const newDraws = next.table.draws
      commit(next, { automatic: true, cardRevealed: newDraws.length > 0 })
      setReveals(newDraws)
      setMoveError('')
      const location = board[next.table.positions[playerId]].name
      const payments = next.entries.length - session.entries.length
      setNotice(`${accountName(next, playerId)} 到达${location}${payments ? `，自动入账 ${payments} 笔` : ''}。`)
      setAutoOpenPending(!!next.table.pending)
    } catch (error) { setMoveError(error instanceof Error ? error.message : '无法记录移动。') }
  }

  function pay(payment: Payment) {
    if (!session) return
    const next = payAtTable(session, payment)
    commit(next)
    setNotice(`${accountName(session, payment.from)} → ${accountName(session, payment.to)} · ¤ ${currency.format(payment.amount)} 已入账。`)
    openPanel(next.table.pending ? { kind: 'landing' } : null)
  }

  function panelAction(run: () => TableSession, message: string, nextPanel?: Panel | null) {
    try {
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
        settlements.clear()
        setReveals([])
        setAutoOpenPending(false)
        setMoveError('')
        setNotice('已撤销最近一步。')
        openPanel(next.table.pending ? { kind: 'landing' } : null)
      },
    })
  }

  let floating: { title: string; subtitle: string; body: React.ReactNode } | undefined
  if (panel?.kind === 'rules') {
    floating = { title: 'C1009 规则', subtitle: '版本规则包', body: <div className="rules-in-float"><RulesView rules={rules} /></div> }
  }
  if (session && panel) {
    if (panel.kind === 'setup') {
      floating = { title: '设置新对局', subtitle: '重新开局', body: <SetupForm rules={rules} onStart={start} /> }
    }
    if (panel.kind === 'account') {
      const id = panel.id
      floating = {
        title: accountName(session, id), subtitle: '玩家详情',
        body: <PlayerDetails session={session} board={board} id={id} onTransfer={() => transfer(id)} onTile={index => openPanel({ kind: 'tile', index })} />,
      }
    }
    if (panel.kind === 'bank') {
      floating = { title: '银行操作', subtitle: '选择要记的款项', body: <div className="float-body">
        <div className="float-actions">
          <button type="button" className="button button-primary" onClick={() => transfer(BANK, pending?.playerId ?? mover?.id)}>向玩家发放 <Icon name="arrow" size={17} /></button>
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'payment', prefill: { mode: 'expense', playerId: pending?.playerId ?? mover?.id } })}>向玩家收款 <Icon name="arrow" size={17} /></button>
          {rules.boardEvents.map(event => {
            const effect = event.effect
            if (effect.kind !== 'bank-payment') return null
            return <button type="button" className="button button-secondary" key={event.id} onClick={() => openPanel({ kind: 'payment', prefill: {
              mode: effect.direction === 'from-bank' ? 'income' : 'expense',
              playerId: mover?.id, amount: effect.amount, note: `补记${event.name}`,
            } })}>补记{event.name}<strong>¤ {effect.amount}</strong></button>
          })}
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'payment', prefill: {
            mode: 'expense', playerId: pending?.playerId ?? mover?.id, amount: rules.jail.releaseFee, note: '出狱费用',
          } })}>出狱费用<strong>¤ {rules.jail.releaseFee}</strong></button>
        </div>
        <p className="muted">起点奖励、固定租金和税费会随走棋结算。补记选项用于更正漏记。</p>
        {pending && <button className="text-button" type="button" onClick={() => openPanel({ kind: 'landing' })}>返回待结算事件</button>}
      </div> }
    }
    if (panel.kind === 'payment') {
      floating = { title: '核对付款', subtitle: '桌面银行', body: <PaymentForm session={session} initial={panel.prefill} onPay={pay} /> }
    }
    if (panel.kind === 'history') {
      floating = { title: '交易流水', subtitle: '本局记录', body: <Ledger session={session} /> }
    }
    if (panel.kind === 'tile') {
      const index = panel.index
      const tile = board[index]
      floating = { title: tile.name, subtitle: `棋盘第 ${index + 1} 格`, body: <TileDetails session={session} rules={rules} tile={tile}
        onMove={() => mover && panelAction(() => moveToken(session, board, mover.id, index), `已把${mover.name}放到${tile.name}。`, null)}
        onBuild={delta => panelAction(() => changeBuildings(session, rules, board, tile.id, delta), `${tile.name}的建筑和余额已更新。`)} /> }
    }
    if (panel.kind === 'landing' && pending) {
      floating = { title: board[pending.tileIndex].name, subtitle: '到达棋格 · 待结算',
        body: <LandingDetails session={session} rules={rules} board={board}
          onSettle={(choice, options) => panelAction(() => settleLanding(session, rules, board, choice, options), '本次落地事件已处理。', null)}
          onBank={() => openPanel({ kind: 'bank' })} /> }
    }
  }

  const positionNames = Object.fromEntries(Object.entries(session?.table.positions ?? {}).map(([id, index]) => [id, board[index]?.name ?? '起点']))
  const propertyCounts: Record<string, number> = {}
  for (const property of Object.values(session?.table.properties ?? {})) {
    propertyCounts[property.ownerId] = (propertyCounts[property.ownerId] ?? 0) + 1
  }

  return <div className="table-app">
    <a className="skip-link" href="#main">跳到主要内容</a>
    <header className="table-topbar"><div className="table-header-inner">
      <div className="table-brand"><span className="table-brand-mark"><Icon name="dice" size={23} /></span><div><strong>大富翁助手</strong><small>游玩工作台 · C1009</small></div></div>
      <nav className="table-actions" aria-label="工作台操作">
        <span className="status-pill" data-active={!!session && !stale}><span />{initial.error || stale ? '请检查存档' : session ? '已保存在本机' : '本机模式'}</span>
        <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'rules' })}><Icon name="rules" size={16} />规则</button>
        {session && <>
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'history' })}><Icon name="history" size={16} />流水</button>
          <button type="button" className="button button-secondary" onClick={() => openPanel({ kind: 'setup' })}><Icon name="plus" size={16} />新开一局</button>
        </>}
      </nav>
    </div></header>
    <main id="main" className="table-frame">
      {notice && <p role="status" className="notice">{notice}</p>}
      {moveError && <p role="alert" className="save-warning">{moveError}</p>}
      {initial.error && <p role="alert" className="save-warning">{initial.error}</p>}
      {stale && <div className="save-warning" role="alert">此对局已在其他标签页更新。<button type="button" className="text-button" onClick={() => window.location.reload()}>刷新并读取最新存档</button></div>}
      {session && mover ? <div className="table-layout">
        <aside className="table-rail" aria-label="玩家状态">
          <p className="table-rail-title">本局玩家 · {session.players.length} 人</p>
          <PlayerCards players={session.players} namesOfPositions={positionNames} propertyCounts={propertyCounts} activeId={mover.id}
            arrow={arrow} onAccount={id => openPanel({ kind: 'account', id })} onTransfer={transfer}
            shownBalance={settlements.displayedBalance} posted={settlements.posted} />
        </aside>
        <section className="table-board-wrap" aria-label="游玩棋盘">
          <BoardView board={board} players={session.players} positions={session.table.positions} properties={session.table.properties}
            activePlayerId={mover.id} onTile={index => openPanel({ kind: 'tile', index })} onMove={recordMove}
            movementBlocked={!!pending || stale || settlements.queued || reveals.length > 0}>
            <CardDecks
              remaining={{
                chance: availableCards('chance'),
                'community-chest': availableCards('community-chest'),
              }}
              revealed={reveal && revealedCard ? {
                deck: reveal.deck, title: revealedCard.title, description: revealedCard.description,
                playerName: accountName(session, reveal.playerId),
              } : undefined}
              onDismiss={() => setReveals([])}
              onNext={reveals.length > 1 ? () => setReveals(items => items.slice(1)) : undefined}
            />
          </BoardView>
        </section>
        <aside className="table-rail table-rail-tools" aria-label="银行与快捷操作">
          <p className="table-rail-title">桌边工具</p>
          <BankCard arrow={arrow} onAccount={() => openPanel({ kind: 'bank' })} onTransfer={transfer} />
          <div className="rail-tools">
            {pending && <button type="button" className="button table-pending-button" onClick={() => {
              setAutoOpenPending(false)
              openPanel({ kind: 'landing' })
            }}>处理待结算事项</button>}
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
            {!initial.error && <SetupForm rules={rules} onStart={start} />}
          </section>
          <section className="panel"><p className="eyebrow">快速试玩</p><h2>先走一圈看看</h2>
            <ol className="steps"><li><span>01</span><div><strong>拖动棋子</strong><p>在桌上掷骰，将对应棋子拖到目标格。</p></div></li>
              <li><span>02</span><div><strong>处理落地</strong><p>确定的款项自动入账，购地和骰点租金仍会弹出浮板。</p></div></li>
              <li><span>03</span><div><strong>拖出箭头</strong><p>从玩家或银行拖向收款方，再确认金额。</p></div></li></ol>
            {!initial.error && <button type="button" className="button button-primary" onClick={() => {
              try { start(['玩家甲', '玩家乙'], rules.setup.startingBalance) }
              catch (error) { setNotice(error instanceof Error ? error.message : '无法开始试玩。') }
            }}>用两位示例玩家试玩 <Icon name="arrow" size={17} /></button>}
          </section>
        </div>
      </div>}
      <footer className="footer table-footer"><span>大富翁助手 · 实体桌游工作台</span><span>v0.3 · C1009</span></footer>
    </main>
    {arrow.drag && <TransferArrow drag={arrow.drag} />}
    {settlements.current && <SettlementArrow key={settlements.current.entry.id} settlement={settlements.current} />}
    {floating && <FloatingPanel key={panel?.kind} title={floating.title} subtitle={floating.subtitle} onClose={() => openPanel(null)}>
      {panelError && <p className="form-error" role="alert">{panelError}</p>}
      {floating.body}
    </FloatingPanel>}
    {confirmation && <ConfirmDialog confirmation={confirmation} onClose={() => setConfirmation(null)} />}
  </div>
}
