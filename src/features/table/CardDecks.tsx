import { useLayoutEffect, useRef } from 'react'

type Deck = 'chance' | 'community-chest'
type RevealedCard = { id?: string; deck: Deck; title: string; description: string; playerName: string }
type Props = {
  remaining: Record<Deck, number>
  physicalMode?: boolean
  revealed?: RevealedCard
  closing?: boolean
  onDismiss?: () => void
  onNext?: () => void
}

const decks = [
  { id: 'chance', label: 'Chance', symbol: '?' },
  { id: 'community-chest', label: 'Community Chest', symbol: '◇' },
] as const

export function CardDecks({ remaining, physicalMode = false, revealed, closing = false, onDismiss, onNext }: Props) {
  const card = useRef<HTMLElement>(null)
  const deck = revealed?.deck
  const cardKey = revealed?.id ?? (revealed ? `${revealed.deck}:${revealed.title}:${revealed.description}` : undefined)

  useLayoutEffect(() => {
    if (cardKey === undefined || deck === undefined) return
    const element = card.current
    if (!element) return
    const host = element.parentElement
    const stack = host?.querySelector<HTMLElement>(`.board-deck[data-deck="${deck}"]`)
    if (host && stack) {
      const center = host.getBoundingClientRect()
      const origin = stack.getBoundingClientRect()
      element.style.setProperty('--card-origin-x', `${origin.left + origin.width / 2 - center.left - center.width / 2}px`)
      element.style.setProperty('--card-origin-y', `${origin.top + origin.height / 2 - center.top - center.height / 2}px`)
    }
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [cardKey, deck])

  return <div className="board-decks">
    <div className="board-deck-pair" aria-label="Decks" data-revealed={!!revealed && !closing || undefined}>
      {decks.map(({ id, label, symbol }) => <div className="board-deck" data-deck={id} key={id}>
        <span className="board-deck-badge" aria-hidden="true">{symbol}</span>
        <div className="board-deck-meta">
          <strong>{label}</strong>
          <small>{physicalMode ? 'Physical' : `Left · ${remaining[id]} cards`}</small>
        </div>
      </div>)}
    </div>
    <span className="board-card-announcement" role="status">{revealed && !closing
      ? `${revealed.playerName} drew ${revealed.title}. ${revealed.description}` : ''}</span>
    {revealed && <article key={cardKey} className="board-card-reveal" data-deck={revealed.deck}
      data-closing={closing || undefined} ref={card} aria-label="Card">
      <p className="board-card-origin"><span aria-hidden="true">{revealed.deck === 'chance' ? '?' : '◇'}</span> {revealed.deck === 'chance' ? 'Chance' : 'Community Chest'} · {revealed.playerName}</p>
      <h2>{revealed.title}</h2>
      <p className="board-card-description">{revealed.description}</p>
      {(onDismiss || onNext) && <div className="board-card-actions">
        {onDismiss && <button type="button" className="button button-secondary" onClick={onDismiss}>{onNext ? 'Close' : 'OK'}</button>}
        {onNext && <button type="button" className="button button-primary" onClick={onNext}>Next card</button>}
      </div>}
    </article>}
  </div>
}
