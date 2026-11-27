import type { RulePack } from '../../game/rules/rule-pack.ts'

export function RulesView({ rules }: { rules: RulePack }) {
  return <div className="content-grid">
    <section className="panel">
      <p className="eyebrow">本局规则</p>
      <h2>{rules.name}</h2>
      <p className="muted">以 {rules.source.manual} 为基线。</p>
      <dl className="rule-list">
        <div><dt>玩家人数</dt><dd>{rules.setup.minPlayers}–{rules.setup.maxPlayers} 人</dd></div>
        <div><dt>默认开局资金</dt><dd>¤ {rules.setup.startingBalance.toLocaleString('zh-CN')}</dd></div>
        <div><dt>无主地产拍卖</dt><dd>¤ {rules.auction.openingBid} 起拍，每次至少加 ¤ {rules.auction.minimumRaise}</dd></div>
        <div><dt>铁路租金</dt><dd>{rules.rent.railroadByOwnedCount.join('／')}</dd></div>
        <div><dt>公用事业租金</dt><dd>{rules.rent.utility.roll === 'reroll' ? '重掷' : '落地时的'}点数 × {rules.rent.utility.multiplierByOwnedCount.join(' 或 ')}</dd></div>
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
            : effect.kind === 'draw-card' ? '按实体卡牌处理'
            : effect.kind === 'send-to-jail' ? '棋子移到监狱'
            : '无资金变化'
          }</dd></div>
        ))}
      </dl>
    </section>
  </div>
}
