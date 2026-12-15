import { useState } from 'react'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import { streetRent, quoteLanding, redemptionPrice, type PhysicalCardEffect, type TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'
import { groupColors } from './BoardView.tsx'

const money = (amount: number) => `¤ ${amount.toLocaleString('en-GB')}`

function buildingsText(buildings: number) {
  return buildings === 5 ? '1 hotel' : buildings ? `${buildings} ${buildings === 1 ? 'house' : 'houses'}` : 'No buildings'
}

function estimateNetWorth(session: TableSession, board: readonly BoardTile[], id: string) {
  const player = session.players.find(candidate => candidate.id === id)
  if (!player) return 0
  let assets = player.balance
  for (const tile of board) {
    if (tile.kind === 'event') continue
    const property = session.table.properties[tile.id]
    if (property?.ownerId !== id) continue
    assets += property.mortgaged ? tile.mortgage : tile.price
    if (tile.kind === 'street' && property.buildings > 0) {
      assets += property.buildings * tile.buildCost
    }
  }
  return assets
}

export function PlayerSummary({ session, board, id, role }: {
  session: TableSession; board: readonly BoardTile[]; id: string; role: string
}) {
  const player = session.players.find(candidate => candidate.id === id)
  if (!player) return null
  const properties = Object.values(session.table.properties).filter(property => property.ownerId === id)
  return <div className="float-player-card">
    <small>{role}</small><strong>{player.name}</strong>
    <strong className="float-player-balance">{money(player.balance)}</strong>
    <small>{board[session.table.positions[id]]?.name} · {properties.length} {properties.length === 1 ? 'deed' : 'deeds'}</small>
  </div>
}

export function PlayerDetails({ session, board, id, onTransfer, onTile, onSetActive, onUseJailCard, transferDisabled }: {
  session: TableSession; board: readonly BoardTile[]; id: string
  onTransfer: () => void; onTile: (index: number) => void; onSetActive?: () => void; onUseJailCard?: () => void; transferDisabled?: boolean
}) {
  const properties = board.flatMap((tile, index) => session.table.properties[tile.id]?.ownerId === id ? [{ tile, index }] : [])
  const netWorth = estimateNetWorth(session, board, id)
  const isActive = session.table.activePlayerId === id
  const jailCount = session.table.heldCards[id]?.length ?? 0
  return <div className="float-body">
    <PlayerSummary session={session} board={board} id={id} role={isActive ? 'Active player' : 'Player status'} />
    <dl className="rule-list">
      <div><dt>Net worth (cash, deeds and buildings)</dt><dd><strong>{money(netWorth)}</strong></dd></div>
    </dl>
    <div className="form-actions">
      <button type="button" className="button button-primary" disabled={transferDisabled} onClick={onTransfer}>Transfer</button>
      {!isActive && onSetActive && <button type="button" className="button button-secondary" disabled={transferDisabled || !!session.table.pending} onClick={onSetActive}>Make active</button>}
    </div>
    {jailCount > 0 && <div className="float-quote">
      <strong>Owns {jailCount} {jailCount === 1 ? 'jail card' : 'jail cards'}</strong>
      {onUseJailCard && <div className="form-actions" style={{ marginTop: 8 }}>
        <button type="button" className="button button-secondary" disabled={transferDisabled} onClick={onUseJailCard}>Use jail card</button>
      </div>}
    </div>}
    <h3>Properties ({properties.length})</h3>
    {properties.length ? <ul className="float-properties">{properties.map(({ tile, index }) => {
      const property = session.table.properties[tile.id]
      const swatch = tile.kind === 'street' ? groupColors[tile.group] : '#475569'
      return <li key={tile.id}><button type="button" className="button button-secondary" onClick={() => onTile(index)}>
        <span className="property-btn-name"><span className="property-swatch" style={{ background: swatch }} />{tile.name}</span>
        <small>{property.mortgaged ? 'Mortgaged' : buildingsText(property.buildings)}</small>
      </button></li>
    })}</ul> : <p className="muted">No properties yet.</p>}
  </div>
}

export function TileDetails({ session, rules, board, tile, onMove, onBuild, onMortgage, onTransferProperty }: {
  session: TableSession; rules: RulePack; board: readonly BoardTile[]; tile: BoardTile
  onMove: () => void; onBuild: (delta: 1 | -1) => void; onMortgage: () => void
  onTransferProperty: (newOwnerId: string, price: number) => void
}) {
  const property = session.table.properties[tile.id]
  const otherPlayers = property ? session.players.filter(p => p.id !== property.ownerId) : []
  const [tradeTarget, setTradeTarget] = useState('')
  const [tradePrice, setTradePrice] = useState('0')
  const [tradeOpen, setTradeOpen] = useState(false)
  const event = tile.kind === 'event' ? rules.boardEvents.find(item => item.id === tile.eventId) : undefined
  const groupTiles = tile.kind === 'street'
    ? board.filter((item): item is Extract<BoardTile, { kind: 'street' }> => item.kind === 'street' && item.group === tile.group)
    : []
  const groupOwnedBySame = property && groupTiles.length > 0
    ? groupTiles.filter(item => session.table.properties[item.id]?.ownerId === property.ownerId).length
    : 0
  const groupComplete = property && groupTiles.length > 0 && groupOwnedBySame === groupTiles.length
  const groupHasBuildings = tile.kind === 'street' && property
    ? groupTiles.some(item => (session.table.properties[item.id]?.buildings ?? 0) > 0)
    : false
  const redeemCost = tile.kind !== 'event' ? redemptionPrice(tile, rules) : 0
  const setPrice = tile.kind === 'street' ? streetRent(tile, 0, true, rules) : 0
  const streetLabels = ['Base rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel']
  const effectiveTarget = otherPlayers.some(p => p.id === tradeTarget) ? tradeTarget : (otherPlayers[0]?.id ?? '')
  const validTradePrice = /^\d+$/.test(tradePrice.trim())

  return <div className="float-body">
    {tile.kind === 'street' && <div className="tile-color-banner" style={{ background: groupColors[tile.group] }} />}
    {tile.kind !== 'event' && <dl className="rule-list">
      <div><dt>Owner</dt><dd><strong>{property ? accountName(session, property.ownerId) : 'Unowned'}</strong></dd></div>
      <div><dt>List price</dt><dd>{money(tile.price)}</dd></div>
      <div><dt>Mortgage / redemption</dt><dd>{money(tile.mortgage)} / {money(redeemCost)}</dd></div>
      {tile.kind === 'street' && <div><dt>Buildings</dt><dd>{buildingsText(property?.buildings ?? 0)}</dd></div>}
      {property && <div><dt>Mortgage status</dt><dd>{property.mortgaged ? 'Mortgaged · No rent' : 'Clear'}</dd></div>}
    </dl>}

    {tile.kind === 'street' && <div className="color-group-card" data-complete={groupComplete || undefined}>
      <div className="color-group-head">
        <strong>Colour group ({groupTiles.length} spaces)</strong>
        <span>{groupComplete ? `✓ ${accountName(session, property.ownerId)} · Complete set · ${money(setPrice)}` : property ? `${accountName(session, property.ownerId)} owns ${groupOwnedBySame}/${groupTiles.length}` : 'Incomplete set'}</span>
      </div>
      <div className="color-group-chips">
        {groupTiles.map(item => {
          const owner = session.table.properties[item.id]?.ownerId
          return <span key={item.id} className="color-group-chip" data-self={item.id === tile.id || undefined}>
            {item.name} · {owner ? accountName(session, owner) : 'Unowned'}
          </span>
        })}
      </div>
    </div>}

    {tile.kind === 'street' && <div className="rent-schedule">
      <p className="eyebrow">Rent · Full set {money(setPrice)}</p>
      <dl className="rule-list compact">
        {tile.rents.map((rent, tier) => (
          <div key={tier} data-current={property && !property.mortgaged && property.buildings === tier || undefined}>
            <dt>{streetLabels[tier]}</dt>
            <dd><strong>{money(rent)}</strong></dd>
          </div>
        ))}
      </dl>
    </div>}

    {tile.kind === 'railroad' && <div className="rent-schedule">
      <p className="eyebrow">Railroad rent</p>
      <dl className="rule-list compact">
        {rules.rent.railroadByOwnedCount.map((rent, idx) => (
          <div key={idx}><dt>{idx + 1} {idx === 0 ? 'railroad' : 'railroads'}</dt><dd><strong>{money(rent)}</strong></dd></div>
        ))}
      </dl>
    </div>}

    {tile.kind === 'utility' && <p className="float-quote">
      One utility · roll × {rules.rent.utility.multiplierByOwnedCount[0]}, two utilities · roll × {rules.rent.utility.multiplierByOwnedCount[1]}.
    </p>}

    {event && <p className="float-quote">
      {event.effect.kind === 'bank-payment' ? `${event.effect.direction === 'from-bank' ? 'Collect from bank ' : 'Pay bank '} ${money(event.effect.amount)}`
      : event.effect.kind === 'draw-card' ? 'Draw a card. Confirm physical cards manually. Digital cards resolve automatically.'
      : event.effect.kind === 'send-to-jail' ? 'Move to jail.'
      : 'No payment due.'}
    </p>}

    {tile.kind === 'street' && property && !property.mortgaged && <div className="tile-action-card">
      <h3>Houses and hotels</h3>
      <p className="muted">Cost per house {money(tile.buildCost)}. Sell for half price. The app checks the set, even building and stock.</p>
      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={property.buildings >= 5} onClick={() => onBuild(1)}>{property.buildings === 4 ? 'Build hotel' : 'Build house'}</button>
        <button type="button" className="button button-secondary" disabled={!property.buildings} onClick={() => onBuild(-1)}>{property.buildings === 5 ? 'Sell hotel' : 'Sell house'}</button>
      </div>
    </div>}

    {tile.kind !== 'event' && property && <div className="mortgage-box">
      <h3>Mortgage and redemption</h3>
      {property.mortgaged ? <>
        <p className="muted">Redemption costs {money(redeemCost)} (includes {rules.mortgage.redemptionInterestPercent}% interest).</p>
        <button type="button" className="button button-primary" onClick={onMortgage}>Redeem for {money(redeemCost)}</button>
      </> : <>
        <p className="muted">{groupHasBuildings ? 'Sell all buildings in this set first.' : `Mortgage for ${money(tile.mortgage)}. No rent while mortgaged.`}</p>
        <button type="button" className="button button-secondary" disabled={groupHasBuildings} onClick={onMortgage}>Mortgage (+{money(tile.mortgage)})</button>
      </>}
    </div>}

    {tile.kind !== 'event' && property && otherPlayers.length > 0 && <div className="tile-action-card">
      <div className="section-heading">
        <h3>Trade property</h3>
        <button type="button" className="text-button" onClick={() => setTradeOpen(open => !open)}>{tradeOpen ? 'Close' : 'Trade'}</button>
      </div>
      {tradeOpen ? <>
        <p className="muted">{groupHasBuildings ? 'Sell buildings in the set before trading.' : 'Enter zero for a swap or enter the agreed price. Cash and ownership update together.'}</p>
        <div className="field-row">
          <label className="field"><span>Buyer</span>
            <select value={effectiveTarget} disabled={groupHasBuildings} onChange={event => setTradeTarget(event.target.value)}>
              {otherPlayers.map(p => <option key={p.id} value={p.id}>{p.name} (¤ {p.balance.toLocaleString('en-GB')})</option>)}
            </select>
          </label>
          <label className="field"><span>Price (0 for free transfer)</span>
            <input inputMode="numeric" value={tradePrice} disabled={groupHasBuildings} onChange={event => setTradePrice(event.target.value)} placeholder="0" />
          </label>
        </div>
        <button type="button" className="button button-primary" disabled={groupHasBuildings || !effectiveTarget || !validTradePrice}
          onClick={() => onTransferProperty(effectiveTarget, Number(tradePrice.trim()))}>
          Transfer to {otherPlayers.find(p => p.id === effectiveTarget)?.name}
        </button>
      </> : <p className="muted">Open Trade to record an agreed deal.</p>}
    </div>}

    <div className="tile-action-card">
      <h3>Correct position</h3>
      <p className="muted">Move the token without triggering an action.</p>
      <button type="button" className="button button-secondary" onClick={onMove}>Place current player here</button>
    </div>
  </div>
}

export function LandingDetails({ session, rules, board, onSettle, onPhysicalCard, onBank }: {
  session: TableSession; rules: RulePack; board: readonly BoardTile[];
  onSettle: (choice: 'buy' | 'pay' | 'dismiss', options?: { roll?: number; amountOverride?: number; auctionPrice?: number; auctionBuyerId?: string }) => void
  onPhysicalCard?: (effect: PhysicalCardEffect) => void
  onBank: () => void
}) {
  const [roll, setRoll] = useState('')
  const [enteredAmount, setEnteredAmount] = useState('')
  const [inputMethod, setInputMethod] = useState<'dice' | 'amount'>('dice')
  const [auction, setAuction] = useState(false)
  const [buyerId, setBuyerId] = useState('')
  const [bid, setBid] = useState('')
  const [cardAmount, setCardAmount] = useState('')
  const [cardNote, setCardNote] = useState('')
  const [cardMoveTarget, setCardMoveTarget] = useState('0')
  const [cardMoveCollectGo, setCardMoveCollectGo] = useState(true)
  const points = inputMethod === 'dice' && /^\d+$/.test(roll.trim()) ? Number(roll) : undefined
  const typedAmount = /^\d+$/.test(enteredAmount.trim()) && Number.isSafeInteger(Number(enteredAmount)) && Number(enteredAmount) > 0
    ? Number(enteredAmount) : undefined
  const typedCardAmount = /^\d+$/.test(cardAmount.trim()) && Number.isSafeInteger(Number(cardAmount)) && Number(cardAmount) > 0
    ? Number(cardAmount) : undefined
  let quote = null
  let quoteError = ''
  try { quote = quoteLanding(session, rules, board, points) }
  catch (error) { quoteError = error instanceof Error ? error.message : 'Cannot calculate total.' }
  const pending = session.table.pending
  if (!pending) return <p className="muted">Nothing pending.</p>
  const player = session.players.find(person => person.id === pending.playerId)!
  const useAmount = inputMethod === 'amount' && quote?.allowAmountOverride === true
  const amount = useAmount ? typedAmount : quote?.amount
  const showRoll = pending.kind === 'rent' && quote?.allowAmountOverride === true
  const payable = !quoteError && amount !== undefined && (quote?.canPay ?? player.balance >= amount)

  return <div className="float-body">
    <div className="float-player-pair">
      <PlayerSummary session={session} board={board} id={player.id} role={pending.kind === 'rent' ? 'Visitor · Payer' : 'Active player'} />
      {quote?.ownerId && <PlayerSummary session={session} board={board} id={quote.ownerId} role="Owner · Payee" />}
    </div>
    <div className="float-quote"><strong>{quote?.explanation ?? 'Check dice total.'}</strong>
      {amount !== undefined && <p>Amount due {money(amount)}</p>}
    </div>
    {showRoll && <>
      <div className="segmented rent-input-method" role="group" aria-label="Rent method">
        <button type="button" aria-pressed={inputMethod === 'dice'} onClick={() => setInputMethod('dice')}>Dice roll</button>
        <button type="button" aria-pressed={inputMethod === 'amount'} onClick={() => setInputMethod('amount')}>Enter amount</button>
      </div>
      {useAmount ? <label className="field"><span>Rent due</span><input inputMode="numeric" value={enteredAmount} onChange={event => setEnteredAmount(event.target.value)} placeholder="Amount agreed at the table" /></label>
        : <label className="field"><span>New dice total</span><input inputMode="numeric" value={roll} onChange={event => setRoll(event.target.value)} placeholder="Enter total" /></label>}
    </>}
    {quoteError && <p className="form-error" role="alert">{quoteError}</p>}
    {pending.kind === 'purchase' && <>
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('buy')}>Buy for {amount !== undefined ? money(amount) : ''}</button>
      <button type="button" className="button button-secondary" onClick={() => setAuction(value => !value)}>Record auction</button>
      {auction && <>
        <p className="muted">Start bidding at {money(rules.auction.openingBid)}. Enter the winner and final bid.</p>
        <label className="field"><span>Winner</span><select value={buyerId || player.id} onChange={event => setBuyerId(event.target.value)}>
          {session.players.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></label>
        <label className="field"><span>Final bid</span><input inputMode="numeric" value={bid} onChange={event => setBid(event.target.value)} placeholder={String(rules.auction.openingBid)} /></label>
        <div className="form-actions">
          <button type="button" className="button button-primary" disabled={!/^\d+$/.test(bid.trim())} onClick={() => onSettle('buy', { auctionPrice: Number(bid), auctionBuyerId: buyerId || player.id })}>Confirm sale</button>
          <button type="button" className="button button-secondary" onClick={() => onSettle('dismiss')}>No bids</button>
        </div>
      </>}
    </>}
    {(pending.kind === 'rent' || pending.kind === 'tax' || pending.kind === 'card-payment') && <>
      {amount !== undefined && !payable && <p className="form-error">Insufficient cash. Mortgage or trade property, or open the bank.</p>}
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('pay', { roll: points, amountOverride: useAmount ? typedAmount : undefined })}>Pay now{amount !== undefined ? ` ${money(amount)}` : ''}</button>
      {pending.kind === 'rent' && <button type="button" className="button button-secondary" onClick={() => onSettle('dismiss')}>Rent unclaimed</button>}
      <button type="button" className="button button-secondary" onClick={onBank}>Bank options</button>
    </>}
    {pending.kind === 'card' && onPhysicalCard ? <div className="physical-card-panel">
      <div className="physical-card-group">
        <h3>Bank pays {player.name}</h3>
        <div className="physical-quick-row">
          {[50, 100, 150, 200].map(val => (
            <button key={val} type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'cash', amount: val })}>+{val}</button>
          ))}
        </div>
      </div>
      <div className="physical-card-group">
        <h3>{player.name} Pay the bank</h3>
        <div className="physical-quick-row">
          {[15, 50, 100, 150].map(val => (
            <button key={val} type="button" className="button button-secondary" disabled={player.balance < val} onClick={() => onPhysicalCard({ kind: 'cash', amount: -val })}>−{val}</button>
          ))}
        </div>
      </div>
      <div className="physical-card-group">
        <h3>Other amounts and group payments</h3>
        <input inputMode="numeric" value={cardAmount} onChange={event => setCardAmount(event.target.value)} placeholder="Card amount, e.g. 25" />
        <input value={cardNote} maxLength={40} onChange={event => setCardNote(event.target.value)} placeholder="Optional note, e.g. Birthday" />
        <div className="form-actions">
          <button type="button" className="button button-primary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'cash', amount: typedCardAmount, note: cardNote })}>Collect</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount || player.balance < typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'cash', amount: -typedCardAmount, note: cardNote })}>Pay bank</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'each-player', amount: typedCardAmount, note: cardNote })}>Collect from all</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'each-player', amount: -typedCardAmount, note: cardNote })}>Pay all</button>
        </div>
      </div>
      <div className="physical-card-group">
        <h3>Card movement</h3>
        <div className="form-actions">
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'move', targetIndex: 0, collectGo: true, triggerEvents: true })}>Advance to GO (+¤ {rules.boardEvents.find(e => e.id === 'go')?.effect.kind === 'bank-payment' ? (rules.boardEvents.find(e => e.id === 'go')?.effect as { amount: number }).amount : 200})</button>
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'jail' })}>Straight to jail</button>
          <button type="button" className="button button-secondary" onClick={() => {
            const backIndex = (pending.tileIndex - 3 + board.length) % board.length
            onPhysicalCard({ kind: 'move', targetIndex: backIndex, collectGo: false, triggerEvents: true })
          }}>Back 3</button>
        </div>
        <div className="physical-move-row">
          <select value={cardMoveTarget} onChange={event => setCardMoveTarget(event.target.value)} aria-label="Destination">
            {board.map((tile, idx) => <option key={tile.id} value={idx}>{idx}. {tile.name}</option>)}
          </select>
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({
            kind: 'move', targetIndex: Number(cardMoveTarget), collectGo: cardMoveCollectGo, triggerEvents: true,
          })}>Move here</button>
        </div>
        <label className="rule-base-check">
          <input type="checkbox" checked={cardMoveCollectGo} onChange={event => setCardMoveCollectGo(event.target.checked)} />
          <span>Collect if passing GO</span>
        </label>
      </div>
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'keep-jail-card' })}>Add jail card</button>
        <button type="button" className="button button-primary" onClick={() => onPhysicalCard({ kind: 'none' })}>No payment / resolved</button>
      </div>
    </div> : (pending.kind === 'card' || pending.kind === 'jail') && <div className="form-actions">
      <button type="button" className="button button-primary" onClick={() => onSettle('dismiss')}>Settled at the table</button>
      <button type="button" className="button button-secondary" onClick={onBank}>Bank options</button>
    </div>}
  </div>
}
