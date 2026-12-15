import { c1009Profile } from '../../data/boards/c1009-us-2017.ts'
import type { RulesProfile, SavedRulePack } from '../rules/ruleLibrary.ts'
import { getDemoScenarios, type DemoScenarioId } from './demoSession.ts'

export function DemoScenarios({ profile, packs, activeScenario, playing, onSelectPack, onPlay }: {
  profile: RulesProfile
  packs: readonly SavedRulePack[]
  activeScenario: DemoScenarioId | null
  playing: boolean
  onSelectPack: (id: string) => void
  onPlay: (id: DemoScenarioId) => void
}) {
  return <section className="demo-scenarios" aria-labelledby="demo-scenarios-title">
    <div className="demo-scenarios-head">
      <h2 id="demo-scenarios-title">Rule demos</h2>
      <label className="field">
        <span>Practice rules</span>
        <select value={profile.rules.id} disabled={playing} onChange={event => onSelectPack(event.target.value)}>
          <option value={c1009Profile.rules.id}>{c1009Profile.rules.name}</option>
          {packs.map(pack => <option key={pack.id} value={pack.id}>{pack.name}</option>)}
        </select>
      </label>
    </div>
    <ul className="demo-scenario-list">
      {getDemoScenarios(profile).map(({ id, title, description }) => {
        const current = id === activeScenario
        const label = current && playing ? 'Playing' : current ? 'Replay' : 'Play'
        return <li key={id} data-active={current || undefined}>
          <div className="demo-scenario-copy">
            <strong>{title}</strong>
            <p>{description}</p>
          </div>
          <button type="button" className={`button ${current ? 'button-primary' : 'button-secondary'}`}
            aria-label={`${label} ${title} demo`} disabled={playing} onClick={() => onPlay(id)}>
            {label}
          </button>
        </li>
      })}
    </ul>
  </section>
}
