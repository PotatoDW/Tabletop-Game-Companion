import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { BoardTile, StreetGroup } from '../../data/boards/c1009-board.ts'
import '../../styles/board.css'

const playerColors = ['#f4bf72', '#80c7c8', '#f2a0a1', '#bdb4ef', '#c4dc89', '#f4a8d6']

const groupColors: Record<StreetGroup, string> = {
  brown: '#9a603d', 'light-blue': '#77b9d9', pink: '#cf77a6', orange: '#df9254',
  red: '#cb5e62', yellow: '#d6ac3b', green: '#5d9b71', 'dark-blue': '#5577aa',
}

const eventSymbols: Record<string, string> = {
  go: '↰', 'just-visiting': '▤', 'free-parking': 'P', 'go-to-jail': '↪',
  chance: '?', 'community-chest': '◇', 'income-tax': '¤', 'luxury-tax': '¤',
}

type Player = { id: string; name: string; balance: number }
type Property = { ownerId: string; buildings: number; mortgaged: boolean }

type Props = {
  board: readonly BoardTile[]
  players: readonly Player[]
  positions: Readonly<Record<string, number>>
  properties: Readonly<Record<string, Property>>
  activePlayerId: string
  onTile: (index: number) => void
  children?: ReactNode
}

export function playerColor(index: number): string {
  return playerColors[index] ?? '#d6d8c9'
}

// 起点在右下角，从底边向左依次排列 40 格。
function coordinates(index: number): CSSProperties {
  if (index <= 10) return { gridRow: 11, gridColumn: 11 - index }
  if (index <= 20) return { gridRow: 21 - index, gridColumn: 1 }
  if (index <= 30) return { gridRow: 1, gridColumn: index - 19 }
  return { gridRow: index - 29, gridColumn: 11 }
}

function eventSymbol(tile: BoardTile) {
  if (tile.kind === 'event') return eventSymbols[tile.eventId] ?? '·'
  if (tile.kind === 'railroad') return '═'
  if (tile.kind === 'utility') return 'ϟ'
  return undefined
}

export function BoardView({ board, players, positions, properties, activePlayerId, onTile, children }: Props) {
  const playerIndices = new Map(players.map((player, index) => [player.id, index]))
  const scrollArea = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const area = scrollArea.current
    if (!area) return
    const center = () => { area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2 }
    center()
    // 屏幕旋转或窗口缩放后，让中央回合区回到可见范围。
    const observer = new ResizeObserver(center)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  return (
    <section className="monopoly-board-shell" aria-label="游戏棋盘">
      <div ref={scrollArea} className="monopoly-board-scroll">
        <div className="monopoly-board">
          <div className="board-center">
            <div className="board-center-lines" aria-hidden="true" />
            <div className="board-center-content">{children}</div>
          </div>
          {board.map((tile, index) => {
            const property = properties[tile.id]
            const ownerIndex = property ? playerIndices.get(property.ownerId) : undefined
            const owner = ownerIndex === undefined ? undefined : players[ownerIndex]
            const occupants = players.filter(player => positions[player.id] === index)
            const isActive = occupants.some(player => player.id === activePlayerId)
            const symbol = eventSymbol(tile)
            const buildingLabel = property?.buildings === 5 ? '酒店'
              : property?.buildings ? `${property.buildings} 栋房屋` : '无建筑'
            const description = [
              `第 ${index + 1} 格 ${tile.name}`,
              tile.kind !== 'event' && (owner ? `归 ${owner.name} · ${buildingLabel}` : `无主 · ${tile.price} 游戏币`),
              property?.mortgaged && '已抵押',
              occupants.length > 0 && `${occupants.map(player => player.name).join('、')}在此`,
            ].filter(Boolean).join('，')
            const style = {
              ...coordinates(index),
              '--tile-group': tile.kind === 'street' ? groupColors[tile.group] : undefined,
              '--tile-owner': ownerIndex === undefined ? undefined : playerColor(ownerIndex),
            } as CSSProperties

            return (
              <button
                type="button"
                className="board-tile"
                data-kind={tile.kind}
                data-event={tile.kind === 'event' ? tile.eventId : undefined}
                data-corner={index % 10 === 0}
                data-owned={!!owner}
                data-active={isActive}
                data-occupied={occupants.length > 0}
                data-mortgaged={property?.mortgaged || undefined}
                key={tile.id}
                style={style}
                title={description}
                aria-label={description}
                onClick={() => onTile(index)}
              >
                {tile.kind === 'street' && <span className="board-tile-band" aria-hidden="true" />}
                <span className="board-tile-caption" aria-hidden="true">
                  {symbol && <span className="board-tile-symbol">{symbol}</span>}
                  <span className="board-tile-name">{tile.name}</span>
                </span>
                {tile.kind !== 'event' && (owner ? (
                  <span className="board-tile-property" aria-hidden="true">
                    <span className="board-tile-owner"><span>{(ownerIndex ?? 0) + 1}</span><b>{owner.name}</b></span>
                    {property?.mortgaged
                      ? <span className="board-tile-building">抵押</span>
                      : property?.buildings ? <span className="board-tile-building" data-hotel={property.buildings === 5}>{property.buildings === 5 ? '酒店' : `${property.buildings}屋`}</span> : null}
                  </span>
                ) : <span className="board-tile-price" aria-hidden="true">¤ {tile.price}</span>)}
                {occupants.length > 0 && (
                  <span className="board-tokens" data-crowded={occupants.length > 4} aria-hidden="true">
                    {occupants.map(player => {
                      const playerIndex = playerIndices.get(player.id) ?? 0
                      return <span key={player.id} style={{ background: playerColor(playerIndex) }} className="board-token" data-current={player.id === activePlayerId}>{playerIndex + 1}</span>
                    })}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
      <p className="board-pan-hint">向两侧滑动查看整张棋盘</p>
    </section>
  )
}
