import { useId } from 'react'
import { Icon } from '../../components/Icon.tsx'
import '../../styles/recent.css'

type Props = {
  title: string
  details: readonly string[]
  playing?: boolean
}

export function RecentAction({ title, details, playing = false }: Props) {
  const headingId = useId()
  const visible = details.slice(0, 3)
  const extra = details.slice(3)

  return <section className="recent-action" aria-labelledby={headingId} data-playing={playing}>
    <header className="recent-action-heading">
      <span className="recent-action-icon"><Icon name="history" size={16} /></span>
      <h2 id={headingId}>刚刚发生</h2>
      {playing && <span className="recent-action-playing">播放中</span>}
    </header>
    <div className="recent-action-content" aria-live="polite" aria-atomic="true">
      <p className="recent-action-title">{title}</p>
      {visible.length > 0 && <ul className="recent-action-details">
        {visible.map((line, index) => <li key={index}>{line}</li>)}
      </ul>}
      {extra.length > 0 && <details className="recent-action-extra" key={title}>
        <summary>查看其余 {extra.length} 项</summary>
        <ul className="recent-action-details">
          {extra.map((line, index) => <li key={index}>{line}</li>)}
        </ul>
      </details>}
    </div>
  </section>
}
