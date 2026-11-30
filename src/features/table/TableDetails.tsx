import { useState } from 'react'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import { quoteLanding, redemptionPrice, type PhysicalCardEffect, type TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'
import { groupColors } from './BoardView.tsx'

const money = (amount: number) => `¤ ${amount.toLocaleString('zh-CN')}`

function buildingsText(buildings: number) {
  return buildings === 5 ? '1 座酒店' : buildings ? `${buildings} 栋房屋` : '无建筑'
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
    <small>{board[session.table.positions[id]]?.name} · {properties.length} 处地产</small>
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
    <PlayerSummary session={session} board={board} id={id} role={isActive ? '当前回合玩家' : '玩家状态'} />
    <dl className="rule-list">
      <div><dt>资产总估值（现金 + 地产 + 建筑）</dt><dd><strong>{money(netWorth)}</strong></dd></div>
    </dl>
    <div className="form-actions">
      <button type="button" className="button button-primary" disabled={transferDisabled} onClick={onTransfer}>发起转账</button>
      {!isActive && onSetActive && <button type="button" className="button button-secondary" disabled={transferDisabled || !!session.table.pending} onClick={onSetActive}>设为当前回合玩家</button>}
    </div>
    {jailCount > 0 && <div className="float-quote">
      <strong>持有 {jailCount} 张出狱卡</strong>
      {onUseJailCard && <div className="form-actions" style={{ marginTop: 8 }}>
        <button type="button" className="button button-secondary" disabled={transferDisabled} onClick={onUseJailCard}>使用 1 张出狱卡</button>
      </div>}
    </div>}
    <h3>名下地产（{properties.length}）</h3>
    {properties.length ? <ul className="float-properties">{properties.map(({ tile, index }) => {
      const property = session.table.properties[tile.id]
      const swatch = tile.kind === 'street' ? groupColors[tile.group] : '#475569'
      return <li key={tile.id}><button type="button" className="button button-secondary" onClick={() => onTile(index)}>
        <span className="property-btn-name"><span className="property-swatch" style={{ background: swatch }} />{tile.name}</span>
        <small>{property.mortgaged ? '已抵押' : buildingsText(property.buildings)}</small>
      </button></li>
    })}</ul> : <p className="muted">目前没有地产。</p>}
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
  const streetLabels = ['裸地基础租金', '1 栋房屋', '2 栋房屋', '3 栋房屋', '4 栋房屋', '酒店']
  const effectiveTarget = otherPlayers.some(p => p.id === tradeTarget) ? tradeTarget : (otherPlayers[0]?.id ?? '')
  const validTradePrice = /^\d+$/.test(tradePrice.trim())

  return <div className="float-body">
    {tile.kind === 'street' && <div className="tile-color-banner" style={{ background: groupColors[tile.group] }} />}
    {tile.kind !== 'event' && <dl className="rule-list">
      <div><dt>所有人</dt><dd><strong>{property ? accountName(session, property.ownerId) : '无主'}</strong></dd></div>
      <div><dt>购入标价</dt><dd>{money(tile.price)}</dd></div>
      <div><dt>抵押借款额 / 赎回费</dt><dd>{money(tile.mortgage)} / {money(redeemCost)}</dd></div>
      {tile.kind === 'street' && <div><dt>建筑</dt><dd>{buildingsText(property?.buildings ?? 0)}</dd></div>}
      {property && <div><dt>抵押状态</dt><dd>{property.mortgaged ? '已抵押（暂停收租）' : '未抵押'}</dd></div>}
    </dl>}

    {tile.kind === 'street' && <div className="color-group-card" data-complete={groupComplete || undefined}>
      <div className="color-group-head">
        <strong>同色组（共 {groupTiles.length} 块）</strong>
        <span>{groupComplete ? `✓ ${accountName(session, property.ownerId)} 已集齐（裸地租金 ×${rules.rent.completeColorSetMultiplier}）` : property ? `${accountName(session, property.ownerId)} 已占 ${groupOwnedBySame}/${groupTiles.length}` : '尚未集齐'}</span>
      </div>
      <div className="color-group-chips">
        {groupTiles.map(item => {
          const owner = session.table.properties[item.id]?.ownerId
          return <span key={item.id} className="color-group-chip" data-self={item.id === tile.id || undefined}>
            {item.name} · {owner ? accountName(session, owner) : '无主'}
          </span>
        })}
      </div>
    </div>}

    {tile.kind === 'street' && <div className="rent-schedule">
      <p className="eyebrow">租金档位表（集齐同色组裸地 ×{rules.rent.completeColorSetMultiplier}）</p>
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
      <p className="eyebrow">铁路租金表</p>
      <dl className="rule-list compact">
        {rules.rent.railroadByOwnedCount.map((rent, idx) => (
          <div key={idx}><dt>持有 {idx + 1} 条铁路</dt><dd><strong>{money(rent)}</strong></dd></div>
        ))}
      </dl>
    </div>}

    {tile.kind === 'utility' && <p className="float-quote">
      持有 1 家按点数 × {rules.rent.utility.multiplierByOwnedCount[0]}，持有 2 家按点数 × {rules.rent.utility.multiplierByOwnedCount[1]}。
    </p>}

    {event && <p className="float-quote">
      {event.effect.kind === 'bank-payment' ? `${event.effect.direction === 'from-bank' ? '从银行领取' : '支付给银行'} ${money(event.effect.amount)}`
      : event.effect.kind === 'draw-card' ? '落到此格时按当前牌堆模式抽牌（数字牌自动结算，实体牌由玩家手动确认）。'
      : event.effect.kind === 'send-to-jail' ? '棋子移动到监狱格。'
      : '此格没有资金变化。'}
    </p>}

    {tile.kind === 'street' && property && !property.mortgaged && <div className="tile-action-card">
      <h3>房屋与酒店管理</h3>
      <p className="muted">单栋建房费 {money(tile.buildCost)}，出售按半价回收。自动校验同色组、均衡建造与库存。</p>
      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={property.buildings >= 5} onClick={() => onBuild(1)}>{property.buildings === 4 ? '升级酒店' : '建一栋房'}</button>
        <button type="button" className="button button-secondary" disabled={!property.buildings} onClick={() => onBuild(-1)}>{property.buildings === 5 ? '售出酒店' : '售出一栋房'}</button>
      </div>
    </div>}

    {tile.kind !== 'event' && property && <div className="mortgage-box">
      <h3>地产抵押与赎回</h3>
      {property.mortgaged ? <>
        <p className="muted">赎回需向银行支付 {money(redeemCost)}（含 {rules.mortgage.redemptionInterestPercent}% 利息）。</p>
        <button type="button" className="button button-primary" onClick={onMortgage}>支付 {money(redeemCost)} 赎回地产</button>
      </> : <>
        <p className="muted">{groupHasBuildings ? '同色组尚有建筑，需先售出所有房屋/酒店后才可抵押。' : `向银行抵押可立即获得 ${money(tile.mortgage)} 现金，抵押期间不收租金。`}</p>
        <button type="button" className="button button-secondary" disabled={groupHasBuildings} onClick={onMortgage}>抵押给银行（+{money(tile.mortgage)}）</button>
      </>}
    </div>}

    {tile.kind !== 'event' && property && otherPlayers.length > 0 && <div className="tile-action-card">
      <div className="section-heading">
        <h3>玩家间地产过户 / 交易</h3>
        <button type="button" className="text-button" onClick={() => setTradeOpen(open => !open)}>{tradeOpen ? '收起' : '展开交易'}</button>
      </div>
      {tradeOpen ? <>
        <p className="muted">{groupHasBuildings ? '同色组尚有房屋或酒店，需先售出建筑后再办理过户。' : '支持线下换地（金额填 0）或带成交价的地产买卖，余额与地主自动同步。'}</p>
        <div className="field-row">
          <label className="field"><span>接收玩家</span>
            <select value={effectiveTarget} disabled={groupHasBuildings} onChange={event => setTradeTarget(event.target.value)}>
              {otherPlayers.map(p => <option key={p.id} value={p.id}>{p.name}（¤ {p.balance.toLocaleString('zh-CN')}）</option>)}
            </select>
          </label>
          <label className="field"><span>成交金额（0 = 免费过户）</span>
            <input inputMode="numeric" value={tradePrice} disabled={groupHasBuildings} onChange={event => setTradePrice(event.target.value)} placeholder="0" />
          </label>
        </div>
        <button type="button" className="button button-primary" disabled={groupHasBuildings || !effectiveTarget || !validTradePrice}
          onClick={() => onTransferProperty(effectiveTarget, Number(tradePrice.trim()))}>
          确认过户给 {otherPlayers.find(p => p.id === effectiveTarget)?.name}
        </button>
      </> : <p className="muted">线下玩家达成换地或买卖协议时，点右侧「展开交易」即可同步产权归属。</p>}
    </div>}

    <div className="tile-action-card">
      <h3>校正实体棋子位置</h3>
      <p className="muted">仅修正当前玩家所在格子，不触发落地事件。</p>
      <button type="button" className="button button-secondary" onClick={onMove}>把当前玩家放到这里</button>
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
  catch (error) { quoteError = error instanceof Error ? error.message : '无法计算结算金额。' }
  const pending = session.table.pending
  if (!pending) return <p className="muted">当前没有待处理事件。</p>
  const player = session.players.find(person => person.id === pending.playerId)!
  const useAmount = inputMethod === 'amount' && quote?.allowAmountOverride === true
  const amount = useAmount ? typedAmount : quote?.amount
  const showRoll = pending.kind === 'rent' && quote?.allowAmountOverride === true
  const payable = !quoteError && amount !== undefined && (quote?.canPay ?? player.balance >= amount)

  return <div className="float-body">
    <div className="float-player-pair">
      <PlayerSummary session={session} board={board} id={player.id} role={pending.kind === 'rent' ? '到访玩家 · 付款方' : '当前玩家'} />
      {quote?.ownerId && <PlayerSummary session={session} board={board} id={quote.ownerId} role="地产业主 · 收款方" />}
    </div>
    <div className="float-quote"><strong>{quote?.explanation ?? '请核对骰点。'}</strong>
      {amount !== undefined && <p>本次金额 {money(amount)}</p>}
    </div>
    {showRoll && <>
      <div className="segmented rent-input-method" role="group" aria-label="录入租金方式">
        <button type="button" aria-pressed={inputMethod === 'dice'} onClick={() => setInputMethod('dice')}>按实体骰点</button>
        <button type="button" aria-pressed={inputMethod === 'amount'} onClick={() => setInputMethod('amount')}>录入金额</button>
      </div>
      {useAmount ? <label className="field"><span>本次租金金额</span><input inputMode="numeric" value={enteredAmount} onChange={event => setEnteredAmount(event.target.value)} placeholder="填写桌上已算好的金额" /></label>
        : <label className="field"><span>重掷两骰合计</span><input inputMode="numeric" value={roll} onChange={event => setRoll(event.target.value)} placeholder="输入重掷点数" /></label>}
    </>}
    {quoteError && <p className="form-error" role="alert">{quoteError}</p>}
    {pending.kind === 'purchase' && <>
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('buy')}>按标价购买（{amount !== undefined ? money(amount) : ''}）</button>
      <button type="button" className="button button-secondary" onClick={() => setAuction(value => !value)}>录入桌上拍卖结果</button>
      {auction && <>
        <p className="muted">实体桌上按 {money(rules.auction.openingBid)} 起拍，完成后在这里录入得主和成交价。</p>
        <label className="field"><span>拍卖得主</span><select value={buyerId || player.id} onChange={event => setBuyerId(event.target.value)}>
          {session.players.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></label>
        <label className="field"><span>成交金额</span><input inputMode="numeric" value={bid} onChange={event => setBid(event.target.value)} placeholder={String(rules.auction.openingBid)} /></label>
        <div className="form-actions">
          <button type="button" className="button button-primary" disabled={!/^\d+$/.test(bid.trim())} onClick={() => onSettle('buy', { auctionPrice: Number(bid), auctionBuyerId: buyerId || player.id })}>确认拍卖成交</button>
          <button type="button" className="button button-secondary" onClick={() => onSettle('dismiss')}>无人出价</button>
        </div>
      </>}
    </>}
    {(pending.kind === 'rent' || pending.kind === 'tax' || pending.kind === 'card-payment') && <>
      {amount !== undefined && !payable && <p className="form-error">余额不足，可点击棋盘上的自有地产办理抵押/过户筹款，或打开银行操作。</p>}
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('pay', { roll: points, amountOverride: useAmount ? typedAmount : undefined })}>确认支付{amount !== undefined ? ` ${money(amount)}` : ''}</button>
      {pending.kind === 'rent' && <button type="button" className="button button-secondary" onClick={() => onSettle('dismiss')}>记录为未索取租金</button>}
      <button type="button" className="button button-secondary" onClick={onBank}>打开银行操作</button>
    </>}
    {pending.kind === 'card' && onPhysicalCard ? <div className="physical-card-panel">
      <div className="physical-card-group">
        <h3>银行发钱给 {player.name}</h3>
        <div className="physical-quick-row">
          {[50, 100, 150, 200].map(val => (
            <button key={val} type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'cash', amount: val })}>+{val}</button>
          ))}
        </div>
      </div>
      <div className="physical-card-group">
        <h3>{player.name} 付钱给银行</h3>
        <div className="physical-quick-row">
          {[15, 50, 100, 150].map(val => (
            <button key={val} type="button" className="button button-secondary" disabled={player.balance < val} onClick={() => onPhysicalCard({ kind: 'cash', amount: -val })}>−{val}</button>
          ))}
        </div>
      </div>
      <div className="physical-card-group">
        <h3>自定义金额或全员收付</h3>
        <input inputMode="numeric" value={cardAmount} onChange={event => setCardAmount(event.target.value)} placeholder="输入实体卡牌上的金额，例如 25" />
        <input value={cardNote} maxLength={40} onChange={event => setCardNote(event.target.value)} placeholder="选填备注，例如：生日礼金 / 房屋维修费" />
        <div className="form-actions">
          <button type="button" className="button button-primary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'cash', amount: typedCardAmount, note: cardNote })}>银行发给我</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount || player.balance < typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'cash', amount: -typedCardAmount, note: cardNote })}>我付给银行</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'each-player', amount: typedCardAmount, note: cardNote })}>每人付给我</button>
          <button type="button" className="button button-secondary" disabled={!typedCardAmount} onClick={() => typedCardAmount && onPhysicalCard({ kind: 'each-player', amount: -typedCardAmount, note: cardNote })}>我付给每人</button>
        </div>
      </div>
      <div className="physical-card-group">
        <h3>卡牌要求移动位置</h3>
        <div className="form-actions">
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'move', targetIndex: 0, collectGo: true, triggerEvents: true })}>前进到起点 (+¤{rules.boardEvents.find(e => e.id === 'go')?.effect.kind === 'bank-payment' ? (rules.boardEvents.find(e => e.id === 'go')?.effect as { amount: number }).amount : 200})</button>
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'jail' })}>直接入狱</button>
          <button type="button" className="button button-secondary" onClick={() => {
            const backIndex = (pending.tileIndex - 3 + board.length) % board.length
            onPhysicalCard({ kind: 'move', targetIndex: backIndex, collectGo: false, triggerEvents: true })
          }}>后退 3 格</button>
        </div>
        <div className="physical-move-row">
          <select value={cardMoveTarget} onChange={event => setCardMoveTarget(event.target.value)} aria-label="选择目标棋格">
            {board.map((tile, idx) => <option key={tile.id} value={idx}>{idx + 1}. {tile.name}</option>)}
          </select>
          <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({
            kind: 'move', targetIndex: Number(cardMoveTarget), collectGo: cardMoveCollectGo, triggerEvents: true,
          })}>前往该格</button>
        </div>
        <label className="rule-base-check">
          <input type="checkbox" checked={cardMoveCollectGo} onChange={event => setCardMoveCollectGo(event.target.checked)} />
          <span>若经过起点则领取起点奖励</span>
        </label>
      </div>
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={() => onPhysicalCard({ kind: 'keep-jail-card' })}>登记 1 张出狱卡</button>
        <button type="button" className="button button-primary" onClick={() => onPhysicalCard({ kind: 'none' })}>无资金变动 / 已处理</button>
      </div>
    </div> : (pending.kind === 'card' || pending.kind === 'jail') && <div className="form-actions">
      <button type="button" className="button button-primary" onClick={() => onSettle('dismiss')}>已在桌上处理</button>
      <button type="button" className="button button-secondary" onClick={onBank}>打开银行操作</button>
    </div>}
  </div>
}
