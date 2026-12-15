import { streetRent } from '../../game/table.ts'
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
  return `¤ ${amount.toLocaleString('en-GB')}`
}

function buildingsBadge(buildings: number, mortgaged: boolean) {
  if (mortgaged) return 'Mortgaged'
  if (buildings === 5) return 'Hotel'
  if (buildings > 0) return `${buildings} ${buildings === 1 ? 'house' : 'houses'}`
  return 'Unbuilt'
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
            <strong>Tabletop Companion</strong>
            <small>{rules.name}</small>
          </div>
        </div>
        <span className="status-pill" data-active={lanConnected}><span />{lanConnected ? `Live · ${Math.max(1, connectedClients)} online` : 'Offline'}</span>
      </header>
      <main className="m-picker-body">
        <p className="eyebrow">Player wallet</p>
        <h1>Choose your player</h1>
        <p className="muted">Pick a player to see your wallet, move and manage deeds.</p>
        <div className="m-picker-grid">
          {session.players.map((player, index) => (
            <button key={player.id} type="button" className="m-pick-card" onClick={() => onClaimPlayer(player.id)}>
              <span className="m-pick-avatar" style={{ background: playerColor(index) }}>{index + 1}</span>
              <div className="m-pick-info">
                <strong>{player.name}</strong>
                <small>{board[session.table.positions[player.id]]?.name ?? 'GO'}</small>
              </div>
              <strong className="m-pick-money">{money(player.balance)}</strong>
            </button>
          ))}
        </div>
        <div className="m-picker-footer">
          <button type="button" className="button button-secondary" onClick={onSwitchToDesktop}>
            <Icon name="home" size={16} /> Open board
          </button>
          <button type="button" className="button button-secondary" onClick={onOpenLan}>
            <Icon name="qr" size={16} /> Show QR code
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
      <button type="button" className="m-identity-btn" onClick={() => onClaimPlayer(null)} title="Choose another player">
        <span className="m-identity-dot" style={{ background: myColor }}>{meIndex + 1}</span>
        <div>
          <strong>{me.name}</strong>
          <small>Switch</small>
        </div>
      </button>
      <div className="m-top-actions">
        <span className="status-pill" data-active={lanConnected}><span />{lanConnected ? `${Math.max(1, connectedClients)} online` : 'Local'}</span>
        <button type="button" className="m-icon-btn m-board-btn" aria-label="Open board" onClick={onSwitchToDesktop}><Icon name="home" size={15} /> Board</button>
        <button type="button" className="m-icon-btn" aria-label="Invite" onClick={onOpenLan}><Icon name="qr" size={18} /></button>
        <button type="button" className="m-icon-btn" aria-label="Undo last action" disabled={!latestAction} onClick={onUndo}><Icon name="undo" size={18} /></button>
      </div>
    </header>

    <main className="m-content">
      {notice && <div role="status" className="notice notice-dismissible m-banner">
        <span>{notice}</span>
        <button type="button" className="notice-close" aria-label="Dismiss" onClick={onClearNotice}>×</button>
      </div>}
      {errorMessage && <p role="alert" className="save-warning m-banner">{errorMessage}</p>}

      {tab === 'me' && <>
        <section className="m-wallet-card" style={{ '--wallet-accent': myColor } as React.CSSProperties}>
          <div className="m-wallet-top">
            <span className="m-wallet-loc"><Icon name="pin" size={13} /> {myTile?.name ?? 'GO'} (#{myPos + 1})</span>
            <span className="m-turn-badge" data-mine={isMyTurn}>{isMyTurn ? 'Your turn' : `Turn · ${activePlayer?.name}`}</span>
          </div>
          <div className="m-wallet-balance">
            <small>Cash</small>
            <strong>{money(me.balance)}</strong>
          </div>
          <div className="m-wallet-bottom">
            <span>Net worth <strong>{money(myNetWorth)}</strong> · {myProperties.length} {myProperties.length === 1 ? 'deed' : 'deeds'}</span>
            {myJailCards > 0 && <button type="button" className="m-jail-btn" onClick={() => onUseJailCard(me.id)}>
              Jail cards × {myJailCards} · Use
            </button>}
          </div>
        </section>

        {pending && <button type="button" className="m-pending-banner" onClick={onOpenLanding}>
          <div>
            <strong>{pending.playerId === me.id ? 'Resolve your landing' : 'Pending action'}</strong>
            <small>{pendingText}</small>
          </div>
          <span className="m-pending-go">Resolve →</span>
        </button>}

        <section className="m-card">
          <div className="m-card-head">
            <h2>{isMyTurn ? 'Enter your roll' : `Turn · ${activePlayer?.name ?? ''}`}</h2>
            {!isMyTurn && !pending && <button type="button" className="text-button" onClick={() => onSwitchTurn(me.id)}>Take turn</button>}
            {isMyTurn && !pending && <button type="button" className="text-button" onClick={() => setMoveOpen(v => !v)}>{moveOpen ? 'Close' : 'Special move'}</button>}
          </div>
          {isMyTurn ? <>
            <p className="m-roll-hint">
              {previewTile
                ? `Move ${rollPreview} spaces → ${previewTile.name}${myPos + (rollPreview ?? 0) >= board.length ? ' (via GO)' : ''}`
                : 'Roll both dice and tap the total.'}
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
                <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, 0, { collectGo: true, triggerEvents: false }) }}>Go to GO</button>
                {jailIndex >= 0 && <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, jailIndex, { collectGo: false, triggerEvents: false }) }}>Straight to jail</button>}
                <button type="button" className="button button-secondary" onClick={() => { setMoveOpen(false); onSpecialMove(me.id, (myPos - 3 + board.length) % board.length, { collectGo: false, triggerEvents: true }) }}>Back 3</button>
              </div>
              <div className="physical-move-row">
                <select value={moveTarget} onChange={event => setMoveTarget(event.target.value)} aria-label="Destination">
                  {board.map((tile, idx) => <option key={tile.id} value={idx}>{idx}. {tile.name}</option>)}
                </select>
                <button type="button" className="button button-primary" onClick={() => {
                  setMoveOpen(false)
                  onSpecialMove(me.id, Number(moveTarget), { collectGo: moveCollectGo, triggerEvents: moveTrigger })
                }}>Move</button>
              </div>
              <div className="m-move-checks">
                <label className="rule-base-check"><input type="checkbox" checked={moveCollectGo} onChange={e => setMoveCollectGo(e.target.checked)} /><span>Collect GO reward</span></label>
                <label className="rule-base-check"><input type="checkbox" checked={moveTrigger} onChange={e => setMoveTrigger(e.target.checked)} /><span>Apply landing action</span></label>
              </div>
            </div>}

            {nextPlayer && !pending && <button type="button" className="button m-handoff-btn" onClick={onAdvanceTurn}>
              End turn → {nextPlayer.name}
            </button>}
          </> : <p className="muted">Review deeds, make a payment or tap Take turn.</p>}

          <div className="m-quick-money">
            <button type="button" className="button button-primary" onClick={() => onOpenTransfer(me.id)}>
              <Icon name="transfer" size={15} /> Transfer
            </button>
            <button type="button" className="button button-secondary" onClick={() => onOpenBankExpense(me.id)}>
              Pay bank
            </button>
            <button type="button" className="button button-secondary" onClick={() => onOpenBankIncome(me.id)}>
              Collect
            </button>
          </div>
        </section>

        {lastEntry && <section className="m-last-strip" onClick={() => setTab('ledger')}>
          <span className="m-last-tag">Latest</span>
          <span className="m-last-text">
            {accountName(session, lastEntry.from)} → {accountName(session, lastEntry.to)} · {lastEntry.note || 'Transfer'}
          </span>
          <strong>{money(lastEntry.amount)}</strong>
        </section>}

        <section className="m-card">
          <div className="m-card-head">
            <h2>My deeds ({myProperties.length})</h2>
            <small className="muted">Tap to build, mortgage or trade</small>
          </div>
          {myProperties.length ? <div className="m-deed-list">
            {myProperties.map(({ tile, index, prop }) => {
              const color = tile.kind === 'street' ? groupColors[tile.group] : tile.kind === 'railroad' ? '#334155' : '#0284c7'
              const rentHint = tile.kind === 'street'
                ? `Rent ${money(streetRent(tile, prop.buildings,
                  board.every(t => t.kind !== 'street' || t.group !== tile.group || session.table.properties[t.id]?.ownerId === me.id), rules))}`
                : tile.kind === 'railroad' ? 'Railroad' : 'Utility'
              return <button key={tile.id} type="button" className="m-deed-card" data-mortgaged={prop.mortgaged || undefined} onClick={() => onOpenTile(index)}>
                <span className="m-deed-bar" style={{ background: color }} />
                <div className="m-deed-body">
                  <strong>{tile.name}</strong>
                  <small>{prop.mortgaged ? 'Mortgaged · No rent' : rentHint}</small>
                </div>
                <span className="m-deed-badge" data-hotel={prop.buildings === 5 || undefined}>{buildingsBadge(prop.buildings, prop.mortgaged)}</span>
              </button>
            })}
          </div> : <p className="muted">No deeds yet. Buy an unowned property when you land on it.</p>}
        </section>
      </>}

      {tab === 'players' && <section className="m-card">
        <div className="m-card-head">
          <h2>Players ({session.players.length})</h2>
          <small className="muted">Tap a deed to see rent or trade.</small>
        </div>
        <div className="m-players-list">
          {session.players.map((player, index) => {
            const owned = board.flatMap((tile, tileIdx) => tile.kind !== 'event' && session.table.properties[tile.id]?.ownerId === player.id ? [{ tile, tileIdx, prop: session.table.properties[tile.id] }] : [])
            const worth = calcNetWorth(session, board, player.id)
            return <div className="m-player-row" key={player.id} data-me={player.id === me.id || undefined}>
              <div className="m-player-top">
                <span className="m-pick-avatar" style={{ background: playerColor(index) }}>{index + 1}</span>
                <div className="m-player-meta">
                  <strong>{player.name}{player.id === me.id ? ' (you)' : ''}{player.id === session.table.activePlayerId ? ' · Active' : ''}</strong>
                  <small><Icon name="pin" size={11} /> {board[session.table.positions[player.id]]?.name ?? 'GO'} · {owned.length} {owned.length === 1 ? 'deed' : 'deeds'}</small>
                </div>
                <div className="m-player-funds">
                  <strong>{money(player.balance)}</strong>
                  <small>Net worth {money(worth)}</small>
                </div>
              </div>
              {owned.length > 0 && <div className="m-player-deed-chips">
                {owned.map(({ tile, tileIdx, prop }) => (
                  <button key={tile.id} type="button" className="m-mini-deed-chip" data-mortgaged={prop.mortgaged || undefined} onClick={() => onOpenTile(tileIdx)}>
                    <span className="deed-dot" style={{ background: tile.kind === 'street' ? groupColors[tile.group] : '#475569' }} />
                    <span>{tile.name}</span>
                    {prop.buildings > 0 && <small>{prop.buildings === 5 ? 'Hotel' : `${prop.buildings} ${prop.buildings === 1 ? 'house' : 'houses'}`}</small>}
                  </button>
                ))}
              </div>}
              {player.id !== me.id && <div className="m-player-btns">
                <button type="button" className="button button-secondary" onClick={() => onOpenTransfer(me.id, player.id)}>Transfer</button>
                <button type="button" className="button button-secondary" onClick={() => onOpenTransfer(BANK, player.id)}>Bank payout</button>
              </div>}
            </div>
          })}
        </div>
      </section>}

      {tab === 'ledger' && <section className="m-card">
        <div className="m-card-head">
          <h2>History ({session.entries.length})</h2>
          <button type="button" className="button button-secondary" disabled={!latestAction} onClick={onUndo}>
            <Icon name="undo" size={14} /> Undo
          </button>
        </div>
        <Ledger session={session} />
      </section>}

      {tab === 'more' && <div className="m-more-stack">
        <section className="m-card">
          <h2>Game settings</h2>
          <div className="m-more-actions">
            <button type="button" className="button button-primary" onClick={onOpenLan}><Icon name="qr" size={16} /> Invite players</button>
            <button type="button" className="button button-accent" onClick={onOpenRuleLibrary}><Icon name="sparkles" size={16} /> Rule Library</button>
            <button type="button" className="button button-secondary" onClick={onTogglePhysical}><Icon name="layers" size={16} /> Decks · {physicalDecks ? 'Physical cards' : 'Digital decks'}</button>
            <button type="button" className="button button-secondary" onClick={onToggleFast}><Icon name="zap" size={16} /> Speed · {fastMode ? 'Fast' : 'Normal'}</button>
            <button type="button" className="button button-secondary" onClick={onOpenSetup}><Icon name="plus" size={16} /> New game</button>
          </div>
        </section>
        <RulesView rules={rules} activePack={activeCustomPack} />
      </div>}
    </main>

    <nav className="m-tabbar" aria-label="Navigation">
      <button type="button" aria-current={tab === 'me' ? 'page' : undefined} onClick={() => setTab('me')}>
        <Icon name="wallet" size={19} /><span>Wallet</span>
      </button>
      <button type="button" aria-current={tab === 'players' ? 'page' : undefined} onClick={() => setTab('players')}>
        <Icon name="users" size={19} /><span>Players</span>
      </button>
      <button type="button" aria-current={tab === 'ledger' ? 'page' : undefined} onClick={() => setTab('ledger')}>
        <Icon name="history" size={19} /><span>History</span>
      </button>
      <button type="button" aria-current={tab === 'more' ? 'page' : undefined} onClick={() => setTab('more')}>
        <Icon name="rules" size={19} /><span>More</span>
      </button>
    </nav>
  </div>
}
