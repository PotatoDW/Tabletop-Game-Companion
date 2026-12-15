import { useId } from 'react'
import { Icon } from '../../components/Icon.tsx'
import '../../styles/recent.css'

type Props = {
  title: string
  details: readonly string[]
  playing?: boolean
  replaying?: boolean
  onReplay?: () => void
  onSkip?: () => void
}

export function RecentAction({ title, details, playing = false, replaying = false, onReplay, onSkip }: Props) {
  const headingId = useId()
  const visible = details.slice(0, 3)
  const extra = details.slice(3)

  return <section className="recent-action" aria-labelledby={headingId} data-playing={playing}>
    <header className="recent-action-heading">
      <span className="recent-action-icon"><Icon name="history" size={16} /></span>
      <h2 id={headingId}>Last action</h2>
      {playing && <span className="recent-action-playing">{replaying ? 'Replaying' : 'Playing'}</span>}
    </header>
    <div className="recent-action-content" aria-live="polite" aria-atomic="true">
      <p className="recent-action-title">{title}</p>
      {visible.length > 0 && <ul className="recent-action-details">
        {visible.map((line, index) => <li key={index}>{line}</li>)}
      </ul>}
      {extra.length > 0 && <details className="recent-action-extra" key={title}>
        <summary>Show more {extra.length} changes</summary>
        <ul className="recent-action-details">
          {extra.map((line, index) => <li key={index}>{line}</li>)}
        </ul>
      </details>}
    </div>
    {(onReplay || onSkip) && <div className="recent-action-controls">
      {playing
        ? <button type="button" className="button button-secondary" onClick={onSkip}>Skip</button>
        : <button type="button" className="button button-secondary" onClick={onReplay}>Replay move</button>}
    </div>}
  </section>
}
