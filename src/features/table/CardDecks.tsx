import { useLayoutEffect, useRef } from 'react'

type Deck = 'chance' | 'community-chest'
type RevealedCard = { id?: string; deck: Deck; title: string; description: string; playerName: string }
type Props = {
  remaining: Record<Deck, number>
  revealed?: RevealedCard
  closing?: boolean
  onDismiss?: () => void
  onNext?: () => void
}

const decks = [
  { id: 'chance', label: '机会', symbol: '?' },
  { id: 'community-chest', label: '公益福利', symbol: '◇' },
] as const

export function CardDecks({ remaining, revealed, closing = false, onDismiss, onNext }: Props) {
  const card = useRef<HTMLElement>(null)
  const deck = revealed?.deck
  const cardKey = revealed?.id ?? (revealed ? `${revealed.deck}:${revealed.title}:${revealed.description}` : undefined)

  useLayoutEffect(() => {
    if (cardKey === undefined || deck === undefined) return
    const element = card.current
    if (!element) return
    const host = element.parentElement
    const stack = host?.querySelector<HTMLElement>(`.board-deck[data-deck="${deck}"] .board-deck-stack`)
    if (host && stack) {
      const center = host.getBoundingClientRect()
      const origin = stack.getBoundingClientRect()
      element.style.setProperty('--card-origin-x', `${origin.left + origin.width / 2 - center.left - center.width / 2}px`)
      element.style.setProperty('--card-origin-y', `${origin.top + origin.height / 2 - center.top - center.height / 2}px`)
    }
    // 从窄屏边缘抽牌时，把悬浮卡片移回可见的中央区域。
    const area = element.closest<HTMLElement>('.monopoly-board-scroll')
    if (area) area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [cardKey, deck])

  return <div className="board-decks">
    <div className="board-deck-pair" aria-label="棋盘牌堆" data-revealed={!!revealed && !closing || undefined}>
      {decks.map(({ id, label, symbol }) => <div className="board-deck" data-deck={id} key={id}>
        <div className="board-deck-stack" aria-hidden="true">
          <div className="board-deck-back"><span className="board-deck-symbol">{symbol}</span></div>
        </div>
        <strong>{label}</strong><small>牌堆 {remaining[id]} 张</small>
      </div>)}
    </div>
    <span className="board-card-announcement" role="status">{revealed && !closing
      ? `${revealed.playerName}抽到${revealed.title}。${revealed.description}` : ''}</span>
    {revealed && <article key={cardKey} className="board-card-reveal" data-deck={revealed.deck}
      data-closing={closing || undefined} ref={card} aria-label="抽到的卡牌">
      <p className="board-card-origin"><span aria-hidden="true">{revealed.deck === 'chance' ? '?' : '◇'}</span> {revealed.deck === 'chance' ? '机会' : '公益福利'} · {revealed.playerName}</p>
      <h2>{revealed.title}</h2>
      <p className="board-card-description">{revealed.description}</p>
      {(onDismiss || onNext) && <div className="board-card-actions">
        {onDismiss && <button type="button" className="button button-secondary" onClick={onDismiss}>{onNext ? '关闭' : '知道了'}</button>}
        {onNext && <button type="button" className="button button-primary" onClick={onNext}>下一张</button>}
      </div>}
    </article>}
  </div>
}
