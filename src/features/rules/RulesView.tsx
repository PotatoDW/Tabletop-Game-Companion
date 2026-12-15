import type { RulePack } from '../../game/rules/rule-pack.ts'
import { changeKey, describeChange, type SavedRulePack } from './ruleLibrary.ts'

export function RulesView({ rules, activePack }: { rules: RulePack; activePack?: SavedRulePack }) {
  return <div className="content-grid">
    {activePack && <section className="panel panel-highlight">
      <p className="eyebrow">Custom rules · {activePack.changes.length} {activePack.changes.length === 1 ? 'change' : 'changes'}</p>
      <h2>{activePack.name}</h2>
      <p className="muted">Other spaces, buildings and cards follow US Classic C1009.</p>
      <dl className="rule-list">
        {activePack.changes.map(change => {
          const info = describeChange(change)
          return <div key={changeKey(change)}>
            <dt>{info.label}</dt>
            <dd>
              <span className="rule-diff-before">¤ {info.before.toLocaleString('en-GB')}</span>
              {' → '}
              <strong className="rule-diff-after">¤ {change.value.toLocaleString('en-GB')}</strong>
            </dd>
          </div>
        })}
      </dl>
    </section>}
    <section className="panel">
      <p className="eyebrow">Game rules</p>
      <h2>{rules.name}</h2>
      <p className="muted">Based on {rules.source.manual}.</p>
      <dl className="rule-list">
        <div><dt>Players</dt><dd>{rules.setup.minPlayers}–{rules.setup.maxPlayers} players</dd></div>
        <div><dt>Starting cash</dt><dd>¤ {rules.setup.startingBalance.toLocaleString('en-GB')}</dd></div>
        <div><dt>Bail</dt><dd>¤ {rules.jail.releaseFee.toLocaleString('en-GB')}</dd></div>
        <div><dt>Auction</dt><dd>¤ {rules.auction.openingBid} minimum bid, raise by at least ¤ {rules.auction.minimumRaise}</dd></div>
        <div><dt>Railroad rent</dt><dd>{rules.rent.railroadByOwnedCount.join(' / ')}</dd></div>
        <div><dt>Utility rent</dt><dd>{rules.rent.utility.roll === 'reroll' ? 'New ' : 'Landing '}roll × {rules.rent.utility.multiplierByOwnedCount.join(' or ')}</dd></div>
        <div><dt>Interest</dt><dd>Mortgage + {rules.mortgage.redemptionInterestPercent}%</dd></div>
        <div><dt>Bank supply</dt><dd>{rules.buildings.housesInBank} houses · {rules.buildings.hotelsInBank} hotels</dd></div>
      </dl>
      <a className="text-button" href={rules.source.url} target="_blank" rel="noreferrer">Official Hasbro rules ↗</a>
    </section>
    <section className="panel">
      <p className="eyebrow">Physical board</p>
      <h2>Board events</h2>
      <dl className="rule-list">
        {rules.boardEvents.map(({ id, name, effect }) => (
          <div key={id}><dt>{name}</dt><dd>{
            effect.kind === 'bank-payment' ? `${effect.direction === 'from-bank' ? 'Collect ' : 'Pay '} ¤ ${effect.amount}`
            : effect.kind === 'draw-card' ? 'Draw and resolve a digital card'
            : effect.kind === 'send-to-jail' ? 'Move to jail'
            : 'No payment'
          }</dd></div>
        ))}
      </dl>
    </section>
  </div>
}
