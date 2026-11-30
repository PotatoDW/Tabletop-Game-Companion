import { useState } from 'react'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import type { TableSession } from '../../game/table.ts'
import { BANK } from '../../game/ledger.ts'
import { Icon } from '../../components/Icon.tsx'
import { accountName, Ledger } from '../history/Ledger.tsx'
import { RulesView } from '../rules/RulesView.tsx'
import type { SavedRulePack } from '../rules/ruleLibrary.ts'
import { groupColors, playerColor } from '../table/BoardView.tsx'
import { pendingPrompt } from '../table/actionPrompts.ts'
import '../../styles/mobile.css'

type MobileTab = 'me' | 'players' | 'ledger' | 'more'

function money(amount: number) {
  return `¤ ${amount.toLocaleString('zh-CN')}`
}

function buildingsBadge(buildings: number, mortgaged: boolean) {
  if (mortgaged) return '已抵押'
  if (buildings === 5) return '1 酒店'
  if (buildings > 0) return `${buildings} 栋房`
  return '裸地'
}

function calcNetWorth(session: TableSession, board: readonly BoardTile[], id: string) {
  const player = session.players.find(p => p.id === id)
  if (!player) return 0
  return board.reduce((sum, tile) => {
    if (tile.kind === 'event') return sum
    const prop = session.table.properties[tile.id]
    if (prop?.ownerId !== id) return sum
    return sum + (prop.mortgaged ? tile.mortgage : tile.price) + (tile.kind === 'street' ? prop.buildings * tile.buildCost : 0)
  }, player.balance)
}

export function MobileCompanion({
  session, rules, board, activeCustomPack, myPlayerId, connectedClients, lanConnected,
  fastMode, physicalDecks, latestAction, notice, errorMessage,
  onClearNotice, onClaimPlayer, onSwitchToDesktop, onQuickRoll, onSpecialMove,
  onSwitchTurn, onAdvanceTurn, onOpenLanding, onOpenTile, onOpenTransfer,
  onOpenBankExpense, onOpenBankIncome, onUseJailCard, onUndo, onOpenLan,
  onOpenRuleLibrary, onOpenSetup, onToggleFast, onTogglePhysical,
}: {
  session: TableSession
  rules: RulePack
  board: readonly BoardTile[]
  activeCustomPack?: SavedRulePack
  myPlayerId: string | null
  connectedClients: number
  lanConnected: boolean
  fastMode: boolean
  physicalDecks: boolean
  latestAction?: string
  notice?: string
  errorMessage?: string
  onClearNotice: () => void
  onClaimPlayer: (id: string | null) => void
  onSwitchToDesktop: () => void
  onQuickRoll: (playerId: string, steps: number) => void
  onSpecialMove: (playerId: string, targetIndex: number, options: { collectGo: boolean; triggerEvents: boolean }) => void
  onSwitchTurn: (playerId: string) => void
  onAdvanceTurn: () => void
  onOpenLanding: () => void
  onOpenTile: (index: number) => void
  onOpenTransfer: (from: string, to?: string) => void
  onOpenBankExpense: (playerId: string) => void
  onOpenBankIncome: (playerId: string) => void
  onUseJailCard: (playerId: string) => void
  onUndo: () => void
  onOpenLan: () => void
  onOpenRuleLibrary: () => void
  onOpenSetup: () => void
  onToggleFast: () => void
  onTogglePhysical: () => void
}) {
  const [tab, setTab] = useState<MobileTab>('me')
  const [rollPreview, setRollPreview] = useState<number | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveTarget, setMoveTarget] = useState('0')
  const [moveCollectGo, setMoveCollectGo] = useState(false)
  const [moveTrigger, setMoveTrigger] = useState(false)

  const meIndex = myPlayerId ? session.players.findIndex(p => p.id === myPlayerId) : -1
  const me = meIndex >= 0 ? session.players[meIndex] : undefined
  const activeIndex = session.players.findIndex(p => p.id === session.table.activePlayerId)
  const activePlayer = activeIndex >= 0 ? session.players[activeIndex] : undefined
  const nextPlayer = session.players.length > 1
    ? session.players[(Math.max(0, activeIndex) + 1) % session.players.length]
    : undefined
  const pending = session.table.pending
  const pendingText = pendingPrompt(session, board)

  if (!me) {
    return <div className="m-shell m-picker-shell">
      <header className="m-topbar">
        <div className="m-brand">
          <span className="m-brand-mark"><Icon name="dice" size={18} /></span>
          <div>
            <strong>大富翁助手</strong>
            <small>{rules.name}</small>
          </div>
        </div>
        <span className="status-pill" data-active={lanConnected}><span />{lanConnected ? `已联机 · ${Math.max(1, connectedClients)} 台` : '本机模式'}</span>
      </header>
      <main className="m-picker-body">
        <p className="eyebrow">手机专属玩家视角</p>
        <h1>请选择你的角色</h1>
        <p className="muted">认领后，手机只显示你的电子钱包、快捷步进和地契卡夹，不用在小屏幕上挤 40 格棋盘。</p>
        <div className="m-picker-grid">
          {session.players.map((player, index) => (
            <button key={player.id} type="button" className="m-pick-card" onClick={() => onClaimPlayer(player.id)}>
              <span className="m-pick-avatar" style={{ background: playerColor(index) }}>{index + 1}</span>
              <div className="m-pick-info">
                <strong>{player.name}</strong>
                <small>{board[session.table.positions[player.id]]?.name ?? '起点'}</small>
              </div>
              <strong className="m-pick-money">{money(player.balance)}</strong>
            </button>
          ))}
        </div>
        <div className="m-picker-footer">
          <button type="button" className="button button-secondary" onClick={onSwitchToDesktop}>
            <Icon name="monitor" size={16} /> 切换到桌面全景棋盘
          </button>
          <button type="button" className="button button-secondary" onClick={onOpenLan}>
            <Icon name="qr" size={16} /> 显示联机二维码
          </button>
        </div>
      </main>
    </div>
  }

  const myColor = playerColor(meIndex)
  const myPos = session.table.positions[me.id] ?? 0
  const myTile = board[myPos]
  const isMyTurn = session.table.activePlayerId === me.id
  const myNetWorth = calcNetWorth(session, board, me.id)
  const myProperties = board.flatMap((tile, index) => session.table.properties[tile.id]?.ownerId === me.id ? [{ tile, index, prop: session.table.properties[tile.id] }] : [])
  const myJailCards = session.table.heldCards[me.id]?.length ?? 0
  const lastEntry = session.entries.find(e => !e.undoneAt)
  const jailIndex = board.findIndex(t => t.kind === 'event' && t.eventId === 'just-visiting')
  const minRoll = rules.turn.diceCount
  const maxRoll = rules.turn.diceCount * rules.turn.diceSides
  const rollNumbers = Array.from({ length: maxRoll - minRoll + 1 }, (_, i) => minRoll + i)
  const previewTile = rollPreview !== null ? board[(myPos + rollPreview) % board.length] : undefined

  return <div className="m-shell">
    <header className="m-topbar">
      <button type="button" className="m-identity-btn" onClick={() => onClaimPlayer(null)} title="点击切换认领的玩家">
        <span className="m-identity-dot" style={{ background: myColor }}>{meIndex + 1}</span>
        <div>
          <strong>{me.name}</strong>
          <small>点击切换角色</small>
        </div>
      </button>
      <div className="m-top-actions">
        <span className="status-pill" data-active={lanConnected}><span />{lanConnected ? `${Math.max(1, connectedClients)} 台在线` : '本机'}</span>
        <button type="button" className="m-icon-btn" aria-label="扫码邀请" onClick={onOpenLan}><Icon name="qr" size={18} /></button>
        <button type="button" className="m-icon-btn" aria-label="撤销最近一步" disabled={!latestAction} onClick={onUndo}><Icon name="undo" size={18} /></button>
      </div>
    </header>

    <main className="m-content">
      {notice && <div role="status" className="notice notice-dismissible m-banner">
        <span>{notice}</span>
        <button type="button" className="notice-close" aria-label="关闭提示" onClick={onClearNotice}>×</button>
      </div>}
      {errorMessage && <p role="alert" className="save-warning m-banner">{errorMessage}</p>}

      {tab === 'me' && <>
        <section className="m-wallet-card" style={{ '--wallet-accent': myColor } as React.CSSProperties}>
          <div className="m-wallet-top">
            <span className="m-wallet-loc"><Icon name="pin" size={13} /> {myTile?.name ?? '起点'}（第 {myPos + 1} 格）</span>
            <span className="m-turn-badge" data-mine={isMyTurn}>{isMyTurn ? '轮到你走棋' : `当前：${activePlayer?.name}`}</span>
          </div>
          <div className="m-wallet-balance">
            <small>可用现金</small>
            <strong>{money(me.balance)}</strong>
          </div>
          <div className="m-wallet-bottom">
            <span>总资产 <strong>{money(myNetWorth)}</strong> · {myProperties.length} 处地产</span>
            {myJailCards > 0 && <button type="button" className="m-jail-btn" onClick={() => onUseJailCard(me.id)}>
              出狱卡 ×{myJailCards} · 点此使用
            </button>}
          </div>
        </section>

        {pending && <button type="button" className="m-pending-banner" onClick={onOpenLanding}>
          <div>
            <strong>{pending.playerId === me.id ? '需要你处理当前落点' : '全场待办事件'}</strong>
            <small>{pendingText}</small>
          </div>
          <span className="m-pending-go">去处理 →</span>
        </button>}

        <section className="m-card">
          <div className="m-card-head">
            <h2>{isMyTurn ? '记录你的掷骰点数' : `当前轮到 ${activePlayer?.name ?? ''}`}</h2>
            {!isMyTurn && !pending && <button type="button" className="text-button" onClick={() => onSwitchTurn(me.id)}>轮到我了</button>}
            {isMyTurn && !pending && <button type="button" className="text-button" onClick={() => setMoveOpen(v => !v)}>{moveOpen ? '收起选格' : '特殊移动'}</button>}
          </div>
          {isMyTurn ? <>
            <p className="m-roll-hint">
              {previewTile
                ? `前进 ${rollPreview} 格 → ${previewTile.name}${myPos + (rollPreview ?? 0) >= board.length ? '（经起点）' : ''}`
                : '在实体桌上掷两颗骰子后，直接点对应总点数前进：'}
            </p>
            <div className="m-roll-grid" onMouseLeave={() => setRollPreview(null)}>
              {rollNumbers.map(steps => (
                <button
                  key={steps}
                  type="button"
                  className="m-roll-btn"
                  disabled={!!pending}
                  onMouseEnter={() => setRollPreview(steps)}
                  onClick={() => { setRollPreview(null); onQuickRoll(me.id, steps) }}
                >{steps}</button>
              ))}
            </div>

            {moveOpen && !pending && <div className="m-special-move">
              <div className="form-actions">
                <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, 0, { collectGo: true, triggerEvents: false }) }}>回起点领奖</button>
                {jailIndex >= 0 && <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, jailIndex, { collectGo: false, triggerEvents: false }) }}>直接入狱</button>}
                <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, (myPos - 3 + board.length) % board.length, { collectGo: false, triggerEvents: true }) }}>后退 3 格</button>
              </div>
              <div className="physical-move-row">
                <select value={moveTarget} onChange={event => setMoveTarget(event.target.value)} aria-label="选择目标格">
                  {board.map((tile, idx) => <option key={tile.id} value={idx}>{idx + 1}. {tile.name}</option>)}
                </select>
                <button type="button" className="button button-primary" onClick={() => {
                  setMoveOpen(false)
                  onSpecialMove(me.id, Number(moveTarget), { collectGo: moveCollectGo, triggerEvents: moveTrigger })
                }}>移动</button>
              </div>
              <div className="m-move-checks">
                <label className="rule-base-check"><input type="checkbox" checked={moveCollectGo} onChange={e => setMoveCollectGo(e.target.checked)} /><span>经起点领奖</span></label>
                <label className="rule-base-check"><input type="checkbox" checked={moveTrigger} onChange={e => setMoveTrigger(e.target.checked)} /><span>触发落点事件</span></label>
              </div>
            </div>}

            {nextPlayer && !pending && <button type="button" className="button m-handoff-btn" onClick={onAdvanceTurn}>
              结束本回合 → 交棒给 {nextPlayer.name} <Icon name="arrow" size={16} />
            </button>}
          </> : <p className="muted">你可以趁等待时查看下方地契、发起转账，或点击右上角「轮到我了」直接走棋。</p>}

          <div className="m-quick-money">
            <button type="button" className="button button-primary" onClick={() => onOpenTransfer(me.id)}>
              <Icon name="transfer" size={15} /> 转账给玩家
            </button>
            <button type="button" className="button button-secondary" onClick={() => onOpenBankExpense(me.id)}>
              付给银行
            </button>
            <button type="button" className="button button-secondary" onClick={() => onOpenBankIncome(me.id)}>
              向银行领钱
            </button>
          </div>
        </section>

        {lastEntry && <section className="m-last-strip" onClick={() => setTab('ledger')}>
          <span className="m-last-tag">最新一笔</span>
          <span className="m-last-text">
            {accountName(session, lastEntry.from)} → {accountName(session, lastEntry.to)} · {lastEntry.note || '转账'}
          </span>
          <strong>{money(lastEntry.amount)}</strong>
        </section>}

        <section className="m-card">
          <div className="m-card-head">
            <h2>我的地契卡夹（{myProperties.length}）</h2>
            <small className="muted">点卡片建房 / 抵押 / 过户</small>
          </div>
          {myProperties.length ? <div className="m-deed-list">
            {myProperties.map(({ tile, index, prop }) => {
              const color = tile.kind === 'street' ? groupColors[tile.group] : tile.kind === 'railroad' ? '#334155' : '#0284c7'
              const rentHint = tile.kind === 'street'
                ? `当前租金 ${money(tile.rents[prop.buildings])}`
                : tile.kind === 'railroad' ? '铁路地产' : '公用事业'
              return <button key={tile.id} type="button" className="m-deed-card" data-mortgaged={prop.mortgaged || undefined} onClick={() => onOpenTile(index)}>
                <span className="m-deed-bar" style={{ background: color }} />
                <div className="m-deed-body">
                  <strong>{tile.name}</strong>
                  <small>{prop.mortgaged ? '已抵押（暂停收租）' : rentHint}</small>
                </div>
                <span className="m-deed-badge" data-hotel={prop.buildings === 5 || undefined}>{buildingsBadge(prop.buildings, prop.mortgaged)}</span>
              </button>
            })}
          </div> : <p className="muted">你目前还没有买下任何地产。走到无主地块时即可购入并收入卡夹。</p>}
        </section>
      </>}

      {tab === 'players' && <section className="m-card">
        <div className="m-card-head">
          <h2>全场玩家状态（{session.players.length} 人）</h2>
          <small className="muted">点击任意地契可查看租金与过户</small>
        </div>
        <div className="m-players-list">
          {session.players.map((player, index) => {
            const owned = board.flatMap((tile, tileIdx) => tile.kind !== 'event' && session.table.properties[tile.id]?.ownerId === player.id ? [{ tile, tileIdx, prop: session.table.properties[tile.id] }] : [])
            const worth = calcNetWorth(session, board, player.id)
            return <div className="m-player-row" key={player.id} data-me={player.id === me.id || undefined}>
              <div className="m-player-top">
                <span className="m-pick-avatar" style={{ background: playerColor(index) }}>{index + 1}</span>
                <div className="m-player-meta">
                  <strong>{player.name}{player.id === me.id ? '（我）' : ''}{player.id === session.table.activePlayerId ? ' · 当前' : ''}</strong>
                  <small><Icon name="pin" size={11} /> {board[session.table.positions[player.id]]?.name ?? '起点'} · {owned.length} 地</small>
                </div>
                <div className="m-player-funds">
                  <strong>{money(player.balance)}</strong>
                  <small>总资产 {money(worth)}</small>
                </div>
              </div>
              {owned.length > 0 && <div className="m-player-deed-chips">
                {owned.map(({ tile, tileIdx, prop }) => (
                  <button key={tile.id} type="button" className="m-mini-deed-chip" data-mortgaged={prop.mortgaged || undefined} onClick={() => onOpenTile(tileIdx)}>
                    <span className="deed-dot" style={{ background: tile.kind === 'street' ? groupColors[tile.group] : '#475569' }} />
                    <span>{tile.name}</span>
                    {prop.buildings > 0 && <small>{prop.buildings === 5 ? '酒' : `${prop.buildings}屋`}</small>}
                  </button>
                ))}
              </div>}
              {player.id !== me.id && <div className="m-player-btns">
                <button type="button" className="button button-secondary" onClick={() => onOpenTransfer(me.id, player.id)}>给 TA 转账</button>
                <button type="button" className="button button-secondary" onClick={() => onOpenTransfer(BANK, player.id)}>银行发钱</button>
              </div>}
            </div>
          })}
        </div>
      </section>}

      {tab === 'ledger' && <section className="m-card">
        <div className="m-card-head">
          <h2>交易流水（{session.entries.length}）</h2>
          <button type="button" className="button button-secondary" disabled={!latestAction} onClick={onUndo}>
            <Icon name="undo" size={14} /> 撤销上一步
          </button>
        </div>
        <Ledger session={session} />
      </section>}

      {tab === 'more' && <div className="m-more-stack">
        <section className="m-card">
          <h2>快捷功能与视图</h2>
          <div className="m-more-actions">
            <button type="button" className="button button-primary" onClick={onOpenLan}><Icon name="qr" size={16} /> 邀请更多手机扫码联机</button>
            <button type="button" className="button button-accent" onClick={onOpenRuleLibrary}><Icon name="sparkles" size={16} /> DeepSeek AI 拍照规则库</button>
            <button type="button" className="button button-secondary" onClick={onSwitchToDesktop}><Icon name="monitor" size={16} /> 切换为桌面全景棋盘视图</button>
            <button type="button" className="button button-secondary" onClick={onTogglePhysical}><Icon name="layers" size={16} /> 机会/福利：{physicalDecks ? '实体抽卡快捷记账（推荐）' : '自动数字牌堆'}</button>
            <button type="button" className="button button-secondary" onClick={onToggleFast}><Icon name="zap" size={16} /> 结算速度：{fastMode ? '极速入账' : '标准动画'}</button>
            <button type="button" className="button button-secondary" onClick={onOpenSetup}><Icon name="plus" size={16} /> 重新开一局</button>
          </div>
        </section>
        <RulesView rules={rules} activePack={activeCustomPack} />
      </div>}
    </main>

    <nav className="m-tabbar" aria-label="底部导航">
      <button type="button" aria-current={tab === 'me' ? 'page' : undefined} onClick={() => setTab('me')}>
        <Icon name="wallet" size={19} /><span>我的</span>
      </button>
      <button type="button" aria-current={tab === 'players' ? 'page' : undefined} onClick={() => setTab('players')}>
        <Icon name="users" size={19} /><span>全场</span>
      </button>
      <button type="button" aria-current={tab === 'ledger' ? 'page' : undefined} onClick={() => setTab('ledger')}>
        <Icon name="history" size={19} /><span>流水</span>
      </button>
      <button type="button" aria-current={tab === 'more' ? 'page' : undefined} onClick={() => setTab('more')}>
        <Icon name="rules" size={19} /><span>规则/更多</span>
      </button>
    </nav>
  </div>
}
