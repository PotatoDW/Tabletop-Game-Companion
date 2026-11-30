import type { RulePack } from '../../game/rules/rule-pack.ts'
import { changeKey, describeChange, type SavedRulePack } from './ruleLibrary.ts'

export function RulesView({ rules, activePack }: { rules: RulePack; activePack?: SavedRulePack }) {
  return <div className="content-grid">
    {activePack && <section className="panel panel-highlight">
      <p className="eyebrow">自定义规则差异 · 共 {activePack.changes.length} 项</p>
      <h2>{activePack.name}</h2>
      <p className="muted">其余未列出的棋盘格、建筑与牌组均沿用美式经典版 C1009。</p>
      <dl className="rule-list">
        {activePack.changes.map(change => {
          const info = describeChange(change)
          return <div key={changeKey(change)}>
            <dt>{info.label}</dt>
            <dd>
              <span className="rule-diff-before">¤ {info.before.toLocaleString('zh-CN')}</span>
              {' → '}
              <strong className="rule-diff-after">¤ {change.value.toLocaleString('zh-CN')}</strong>
            </dd>
          </div>
        })}
      </dl>
    </section>}
    <section className="panel">
      <p className="eyebrow">本局规则</p>
      <h2>{rules.name}</h2>
      <p className="muted">以 {rules.source.manual} 为基线。</p>
      <dl className="rule-list">
        <div><dt>玩家人数</dt><dd>{rules.setup.minPlayers}–{rules.setup.maxPlayers} 人</dd></div>
        <div><dt>默认开局资金</dt><dd>¤ {rules.setup.startingBalance.toLocaleString('zh-CN')}</dd></div>
        <div><dt>出狱保释金</dt><dd>¤ {rules.jail.releaseFee.toLocaleString('zh-CN')}</dd></div>
        <div><dt>无主地产拍卖</dt><dd>¤ {rules.auction.openingBid} 起拍，每次至少加 ¤ {rules.auction.minimumRaise}</dd></div>
        <div><dt>铁路租金</dt><dd>{rules.rent.railroadByOwnedCount.join('／')}</dd></div>
        <div><dt>公用事业租金</dt><dd>{rules.rent.utility.roll === 'reroll' ? '重掷' : '落地时的'}点数 × {rules.rent.utility.multiplierByOwnedCount.join(' 或 ')}</dd></div>
        <div><dt>赎回利息</dt><dd>抵押额 +{rules.mortgage.redemptionInterestPercent}%</dd></div>
        <div><dt>银行建筑库存</dt><dd>{rules.buildings.housesInBank} 栋房屋 · {rules.buildings.hotelsInBank} 座酒店</dd></div>
      </dl>
      <a className="text-button" href={rules.source.url} target="_blank" rel="noreferrer">打开 Hasbro 官方规则书 ↗</a>
    </section>
    <section className="panel">
      <p className="eyebrow">实体棋盘</p>
      <h2>棋盘事件</h2>
      <dl className="rule-list">
        {rules.boardEvents.map(({ id, name, effect }) => (
          <div key={id}><dt>{name}</dt><dd>{
            effect.kind === 'bank-payment' ? `${effect.direction === 'from-bank' ? '领' : '付'} ¤ ${effect.amount}`
            : effect.kind === 'draw-card' ? '从数字牌堆自动抽牌结算'
            : effect.kind === 'send-to-jail' ? '棋子移到监狱'
            : '无资金变化'
          }</dd></div>
        ))}
      </dl>
    </section>
  </div>
}
