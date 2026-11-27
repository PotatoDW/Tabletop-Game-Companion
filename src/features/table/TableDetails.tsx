import { useState } from 'react'
import type { BoardTile } from '../../data/boards/c1009-board.ts'
import { BANK } from '../../game/ledger.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'
import { quoteLanding, type TableSession } from '../../game/table.ts'
import { accountName } from '../history/Ledger.tsx'

const money = (amount: number) => `¤ ${amount.toLocaleString('zh-CN')}`

function buildingsText(buildings: number) {
  return buildings === 5 ? '1 座酒店' : buildings ? `${buildings} 栋房屋` : '无建筑'
}

export function PlayerSummary({ session, board, id, role }: {
  session: TableSession; board: readonly BoardTile[]; id: string; role: string
}) {
  const player = session.players.find(candidate => candidate.id === id)
  if (!player) return null
  const properties = Object.values(session.table.properties).filter(property => property.ownerId === id)
  return <div className="float-player-card">
    <small>{role}</small><strong>{player.name}</strong>
    <strong>{money(player.balance)}</strong>
    <small>{board[session.table.positions[id]]?.name} · {properties.length} 处地产</small>
  </div>
}

export function PlayerDetails({ session, board, id, onTransfer, onTile, transferDisabled }: {
  session: TableSession; board: readonly BoardTile[]; id: string; onTransfer: () => void; onTile: (index: number) => void; transferDisabled?: boolean
}) {
  const properties = board.flatMap((tile, index) => session.table.properties[tile.id]?.ownerId === id ? [{ tile, index }] : [])
  return <div className="float-body">
    <PlayerSummary session={session} board={board} id={id} role="玩家状态" />
    <div className="form-actions"><button type="button" className="button button-primary" disabled={transferDisabled} onClick={onTransfer}>发起转账</button></div>
    {!!session.table.heldCards[id]?.length && <p className="float-quote">持有 {session.table.heldCards[id].length} 张出狱卡</p>}
    <h3>名下地产</h3>
    {properties.length ? <ul className="float-properties">{properties.map(({ tile, index }) => {
      const property = session.table.properties[tile.id]
      return <li key={tile.id}><button type="button" className="button button-secondary" onClick={() => onTile(index)}>
        {tile.name} · {property.mortgaged ? '已抵押' : buildingsText(property.buildings)}
      </button></li>
    })}</ul> : <p className="muted">目前没有地产。</p>}
  </div>
}

export function TileDetails({ session, rules, tile, onMove, onBuild }: {
  session: TableSession; rules: RulePack; tile: BoardTile; onMove: () => void; onBuild: (delta: 1 | -1) => void
}) {
  const property = session.table.properties[tile.id]
  const event = tile.kind === 'event' ? rules.boardEvents.find(item => item.id === tile.eventId) : undefined
  return <div className="float-body">
    {tile.kind !== 'event' && <dl className="rule-list">
      <div><dt>所有人</dt><dd>{property ? accountName(session, property.ownerId) : '无主'}</dd></div>
      <div><dt>购入标价</dt><dd>{money(tile.price)}</dd></div>
      <div><dt>建筑</dt><dd>{buildingsText(property?.buildings ?? 0)}</dd></div>
      {property && <div><dt>抵押状态</dt><dd>{property.mortgaged ? '已抵押' : '未抵押'}</dd></div>}
    </dl>}
    {event && <p className="float-quote">
      {event.effect.kind === 'bank-payment' ? `${event.effect.direction === 'from-bank' ? '从银行领取' : '支付给银行'} ${money(event.effect.amount)}`
      : event.effect.kind === 'draw-card' ? '将棋子移动到此格时，助手会从对应数字牌堆抽牌。'
      : event.effect.kind === 'send-to-jail' ? '棋子移动到监狱格。'
      : '此格没有资金变化。'}
    </p>}
    {tile.kind === 'street' && property && <>
      <p className="muted">建房费 {money(tile.buildCost)}。助手会检查同色组、均衡建造和银行库存。</p>
      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={property.buildings >= 5} onClick={() => onBuild(1)}>{property.buildings === 4 ? '升级酒店' : '建一栋房'}</button>
        <button type="button" className="button button-secondary" disabled={!property.buildings} onClick={() => onBuild(-1)}>{property.buildings === 5 ? '售出酒店' : '售出一栋房'}</button>
      </div>
    </>}
    <h3>校正实体棋子位置</h3>
    <p className="muted">将当前玩家直接放到此格。位置校正仅记录位置，正常走棋请直接拖动棋子。</p>
    <button type="button" className="button button-secondary" onClick={onMove}>把当前玩家放到这里</button>
  </div>
}

export function LandingDetails({ session, rules, board, onSettle, onBank }: {
  session: TableSession; rules: RulePack; board: readonly BoardTile[];
  onSettle: (choice: 'buy' | 'pay' | 'dismiss', options?: { roll?: number; amountOverride?: number; auctionPrice?: number; auctionBuyerId?: string }) => void
  onBank: () => void
}) {
  const [roll, setRoll] = useState('')
  const [enteredAmount, setEnteredAmount] = useState('')
  const [inputMethod, setInputMethod] = useState<'dice' | 'amount'>('dice')
  const [auction, setAuction] = useState(false)
  const [buyerId, setBuyerId] = useState('')
  const [bid, setBid] = useState('')
  const points = inputMethod === 'dice' && /^\d+$/.test(roll.trim()) ? Number(roll) : undefined
  const typedAmount = /^\d+$/.test(enteredAmount.trim()) && Number.isSafeInteger(Number(enteredAmount)) && Number(enteredAmount) > 0
    ? Number(enteredAmount) : undefined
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
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('buy')}>按标价购买</button>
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
      {amount !== undefined && !payable && <p className="form-error">余额不足，请先在实体桌上处理筹款。</p>}
      <button type="button" className="button button-primary" disabled={!payable} onClick={() => onSettle('pay', { roll: points, amountOverride: useAmount ? typedAmount : undefined })}>确认支付{amount !== undefined ? ` ${money(amount)}` : ''}</button>
      {pending.kind === 'rent' && <button type="button" className="button button-secondary" onClick={() => onSettle('dismiss')}>记录为未索取租金</button>}
      <button type="button" className="button button-secondary" onClick={onBank}>打开银行操作</button>
    </>}
    {(pending.kind === 'card' || pending.kind === 'jail') && <div className="form-actions">
      <button type="button" className="button button-primary" onClick={() => onSettle('dismiss')}>已在桌上处理</button>
      <button type="button" className="button button-secondary" onClick={onBank}>打开银行操作</button>
    </div>}
  </div>
}
