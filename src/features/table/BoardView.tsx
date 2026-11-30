import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { BoardTile, StreetGroup } from '../../data/boards/c1009-board.ts'
import '../../styles/board.css'

const playerColors = ['#2563eb', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2']

export const groupColors: Record<StreetGroup, string> = {
  brown: '#92400e',
  'light-blue': '#38bdf8',
  pink: '#ec4899',
  orange: '#f97316',
  red: '#ef4444',
  yellow: '#eab308',
  green: '#16a34a',
  'dark-blue': '#1d4ed8',
}

const eventSymbols: Record<string, string> = {
  go: 'GO', 'just-visiting': '狱', 'free-parking': 'P', 'go-to-jail': '↪',
  chance: '?', 'community-chest': '◇', 'income-tax': '税', 'luxury-tax': '奢',
}

type Player = { id: string; name: string; balance: number }
type Property = { ownerId: string; buildings: number; mortgaged: boolean }
type Point = { x: number; y: number }
type Drag = {
  source: HTMLButtonElement
  playerId: string
  tileIndex: number
  pointerId: number
  start: Point
  end: Point
  moved: boolean
}
type Arrow = { start: Point; end: Point; target?: number }
type Walk = { id: string; playerId: string; path: readonly number[]; durationMs: number }

type Props = {
  board: readonly BoardTile[]
  players: readonly Player[]
  positions: Readonly<Record<string, number>>
  properties: Readonly<Record<string, Property>>
  activePlayerId: string
  previewIndex?: number
  onTile: (index: number) => void
  onMove: (playerId: string, tileIndex: number) => void
  movementBlocked?: boolean
  blockedMessage?: string
  walk?: Walk
  children?: ReactNode
}

export function playerColor(index: number): string {
  return playerColors[index] ?? '#475569'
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
  if (tile.kind === 'railroad') return '轨'
  if (tile.kind === 'utility') return '电'
  return undefined
}

function tileAt(area: HTMLElement | null, point: Point) {
  const element = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-board-index]')
  if (!element || !area?.contains(element)) return undefined
  return Number(element.dataset.boardIndex)
}

function MovementArrow({ arrow }: { arrow: Arrow }) {
  const id = `piece-arrow-${useId().replace(/:/g, '')}`
  const { start, end, target } = arrow
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lift = Math.min(95, Math.hypot(dx, dy) * 0.22)
  const path = `M ${start.x} ${start.y} C ${start.x + dx * .25} ${start.y + dy * .2 - lift}, ${start.x + dx * .78} ${end.y - lift}, ${end.x} ${end.y}`
  const color = target === undefined ? '#f97316' : '#2563eb'
  return createPortal(<svg className="board-movement-arrow" aria-hidden="true">
    <defs>
      <marker id={id} markerWidth="20" markerHeight="20" refX="17" refY="10" markerUnits="userSpaceOnUse" orient="auto">
        <path d="M0 0L20 10L0 20L5 10Z" fill={color} />
      </marker>
    </defs>
    <circle cx={start.x} cy={start.y} r="6.5" fill={color} />
    <path d={path} stroke="#0f172a" strokeWidth="9" fill="none" strokeLinecap="round" opacity=".32" />
    <path d={path} stroke={color} strokeWidth="4.5" fill="none" strokeLinecap="round" markerEnd={`url(#${id})`} />
  </svg>, document.body)
}

function edgeVelocity(position: number, lower: number, upper: number) {
  const edge = 36
  if (position < lower - edge || position > upper + edge) return 0
  if (position < lower + edge) return -Math.min(12, (lower + edge - position) / 3)
  if (position > upper - edge) return Math.min(12, (position - upper + edge) / 3)
  return 0
}

function WalkingPiece({ walk, playerIndex }: { walk: Walk; playerIndex: number }) {
  const layer = useRef<HTMLDivElement>(null)
  const piece = useRef<HTMLSpanElement>(null)
  const trail = useRef<SVGPolylineElement>(null)
  const { path, durationMs } = walk

  useLayoutEffect(() => {
    const overlay = layer.current
    const pawn = piece.current
    const board = overlay?.parentElement
    const viewport = board?.parentElement
    if (!overlay || !board || !viewport || !pawn || path.length < 2) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const travelMs = Math.max(1, durationMs - Math.min(380, durationMs * .27))
    let points: Point[] = []
    let frame = 0
    let elapsed = 0
    const startedAt = performance.now()

    function renderPoint() {
      if (!pawn || !viewport || !points.length) return
      const progress = reducedMotion ? 1 : Math.max(0, Math.min(1, elapsed / travelMs))
      const offset = progress * (points.length - 1)
      const index = Math.min(points.length - 2, Math.floor(offset))
      const start = points[index]
      const end = points[index + 1]
      const fraction = offset - index
      const x = start.x + (end.x - start.x) * fraction
      const y = start.y + (end.y - start.y) * fraction
      pawn.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`
      pawn.dataset.landed = String(progress === 1)
      const edge = Math.min(55, viewport.clientWidth * .15)
      if (x < viewport.scrollLeft + edge) viewport.scrollLeft = x - edge
      if (x > viewport.scrollLeft + viewport.clientWidth - edge) viewport.scrollLeft = x - viewport.clientWidth + edge
    }

    function measure() {
      if (!overlay || !board) return
      const bounds = overlay.getBoundingClientRect()
      const measured = path.flatMap(index => {
        const tile = board.querySelector<HTMLElement>(`.board-tile[data-board-index="${index}"]`)
        if (!tile) return []
        const rect = tile.getBoundingClientRect()
        return [{ x: rect.left + rect.width / 2 - bounds.left, y: rect.top + rect.height / 2 - bounds.top }]
      })
      points = measured.length === path.length ? measured : []
      trail.current?.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '))
      renderPoint()
    }

    function tick(now: number) {
      elapsed = now - startedAt
      renderPoint()
      if (elapsed < travelMs) frame = requestAnimationFrame(tick)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(board)
    if (!reducedMotion) frame = requestAnimationFrame(tick)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [path, durationMs])

  return <div className="board-walk-layer" ref={layer} aria-hidden="true">
    <svg className="board-walk-line"><polyline ref={trail} /></svg>
    <span className="board-walking-piece" ref={piece} style={{ background: playerColor(playerIndex) }}>{playerIndex + 1}</span>
  </div>
}

export function BoardView({
  board, players, positions, properties, activePlayerId, previewIndex,
  onTile, onMove, movementBlocked = false, blockedMessage, walk, children,
}: Props) {
  const playerIndices = new Map(players.map((player, index) => [player.id, index]))
  const scrollArea = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const suppressClick = useRef('')
  const [selected, setSelected] = useState<string | null>(null)
  const [arrow, setArrow] = useState<Arrow | null>(null)

  useEffect(() => {
    const area = scrollArea.current
    if (!area) return
    const center = () => { area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2 }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(area)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame.current)
    }
  }, [])

  useEffect(() => {
    if (!movementBlocked) return
    drag.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    setSelected(null)
    setArrow(null)
  }, [movementBlocked])

  function updateArrow(current: Drag) {
    const bounds = current.source.getBoundingClientRect()
    const area = scrollArea.current
    const visible = area?.getBoundingClientRect()
    const start = visible ? {
      x: Math.max(visible.left, Math.min(visible.right, bounds.left + bounds.width / 2)),
      y: Math.max(0, Math.min(window.innerHeight, bounds.top + bounds.height / 2)),
    } : current.start
    const target = tileAt(area, current.end)
    setArrow({ start, end: current.end, target: target === current.tileIndex ? undefined : target })
  }

  function panNearEdge() {
    frame.current = 0
    const current = drag.current
    const area = scrollArea.current
    if (!current?.moved || !area) return
    const visible = area.getBoundingClientRect()
    const { x, y } = current.end
    const dx = edgeVelocity(x, visible.left, visible.right)
    const dy = edgeVelocity(y, 0, window.innerHeight)
    if (!dx && !dy) return

    const previousLeft = area.scrollLeft
    const previousTop = window.scrollY
    if (dx) area.scrollLeft += dx
    if (dy) window.scrollBy(0, dy)
    if (area.scrollLeft !== previousLeft || window.scrollY !== previousTop) {
      updateArrow(current)
      frame.current = requestAnimationFrame(panNearEdge)
    }
  }

  function begin(event: ReactPointerEvent<HTMLButtonElement>, playerId: string, tileIndex: number) {
    if (movementBlocked || event.button !== 0 || drag.current) return
    const source = event.currentTarget
    source.setPointerCapture(event.pointerId)
    const start = { x: event.clientX, y: event.clientY }
    suppressClick.current = ''
    drag.current = { source, playerId, tileIndex, pointerId: event.pointerId, start, end: start, moved: false }
  }

  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointerId) return
    current.end = { x: event.clientX, y: event.clientY }
    if (!current.moved && Math.hypot(current.end.x - current.start.x, current.end.y - current.start.y) < 7) return
    current.moved = true
    updateArrow(current)
    if (!frame.current) frame.current = requestAnimationFrame(panNearEdge)
  }

  function cancel(pointerId?: number) {
    const current = drag.current
    if (!current || (pointerId !== undefined && current.pointerId !== pointerId)) return
    drag.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    setArrow(null)
    if (current.source.hasPointerCapture(current.pointerId)) current.source.releasePointerCapture(current.pointerId)
  }

  function finish(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (!current || event.pointerId !== current.pointerId) return
    const end = { x: event.clientX, y: event.clientY }
    const moved = current.moved || Math.hypot(end.x - current.start.x, end.y - current.start.y) >= 7
    const target = moved ? tileAt(scrollArea.current, end) : undefined
    cancel(event.pointerId)
    if (!moved) return
    suppressClick.current = current.playerId
    setSelected(null)
    if (!movementBlocked && target !== undefined && target !== current.tileIndex) onMove(current.playerId, target)
  }

  function chooseTile(index: number) {
    if (!selected || movementBlocked) {
      onTile(index)
      return
    }
    setSelected(null)
    if (positions[selected] !== index) onMove(selected, index)
  }

  const selectedPlayer = players.find(player => player.id === selected)
  const walkingPlayerIndex = walk ? playerIndices.get(walk.playerId) : undefined
  const walkDestination = walk?.path.at(-1)
  const walkPath = new Set(walk?.path)

  return (
    <section className="monopoly-board-shell" aria-label="游戏棋盘" onKeyDown={event => {
      if (event.key === 'Escape' && (drag.current || selected)) {
        event.stopPropagation()
        cancel()
        setSelected(null)
      }
    }}>
      {(selectedPlayer || blockedMessage || walk) && <p className="board-selection-status" role="status">
        {walk && walkingPlayerIndex !== undefined && walkDestination !== undefined
          ? `正在演示 ${players[walkingPlayerIndex].name} 移动到「${board[walkDestination]?.name ?? '目标格'}」`
          : selectedPlayer
          ? `已选中 ${selectedPlayer.name} 的棋子，点击任意目标格即可移动（Esc 取消）`
          : blockedMessage}
      </p>}
      <div ref={scrollArea} className="monopoly-board-scroll">
        <div className="monopoly-board">
          <div className="board-center">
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
              tile.kind !== 'event' && (owner ? `归 ${owner.name} · ${buildingLabel}` : `无主 · ¤ ${tile.price}`),
              property?.mortgaged && '已抵押',
              occupants.length > 0 && `${occupants.map(player => player.name).join('、')}在此`,
            ].filter(Boolean).join('，')
            const style = {
              ...coordinates(index),
              '--tile-group': tile.kind === 'street' ? groupColors[tile.group] : undefined,
              '--tile-owner': ownerIndex === undefined ? undefined : playerColor(ownerIndex),
            } as CSSProperties

            return (
              <div className="board-tile"
                data-board-index={index}
                data-kind={tile.kind}
                data-event={tile.kind === 'event' ? tile.eventId : undefined}
                data-corner={index % 10 === 0}
                data-owned={!!owner}
                data-active={isActive}
                data-occupied={occupants.length > 0}
                data-mortgaged={property?.mortgaged || undefined}
                data-drop-target={arrow?.target === index || undefined}
                data-preview-target={previewIndex === index || undefined}
                data-walk-trail={walkPath.has(index) || undefined}
                data-walk-destination={walkDestination === index || undefined}
                key={tile.id}
                style={style}
              >
                <button type="button" className="board-tile-inspect"
                  aria-label={description}
                  title={description}
                  onClick={() => chooseTile(index)}
                />
                {tile.kind === 'street' && <span className="board-tile-band" aria-hidden="true" />}
                <span className="board-tile-caption" aria-hidden="true">
                  {symbol && <span className="board-tile-symbol">{symbol}</span>}
                  <span className="board-tile-name">{tile.name}</span>
                </span>
                {tile.kind !== 'event' && (owner ? (
                  <span className="board-tile-property" aria-hidden="true">
                    <span className="board-tile-owner" title={`归 ${owner.name}`}>{(ownerIndex ?? 0) + 1}</span>
                    {property?.mortgaged
                      ? <span className="board-tile-building" data-mortgaged="true">押</span>
                      : property?.buildings
                        ? <span className="board-tile-building" data-hotel={property.buildings === 5}>{property.buildings === 5 ? '酒' : `${property.buildings}屋`}</span>
                        : null}
                  </span>
                ) : <span className="board-tile-price" aria-hidden="true">¤{tile.price}</span>)}
                {occupants.length > 0 && (
                  <span className="board-tokens" data-crowded={occupants.length > 3}>
                    {occupants.map(player => {
                      const playerIndex = playerIndices.get(player.id) ?? 0
                      return <button
                        type="button"
                        key={player.id}
                        style={{ background: playerColor(playerIndex) }}
                        className="board-token"
                        data-piece-id={player.id}
                        data-current={player.id === activePlayerId}
                        data-walking={walk?.playerId === player.id || undefined}
                        aria-label={`${player.name}棋子，当前位置${tile.name}`}
                        aria-pressed={selected === player.id}
                        disabled={movementBlocked}
                        onPointerDown={event => begin(event, player.id, index)}
                        onPointerMove={move}
                        onPointerUp={finish}
                        onPointerCancel={event => cancel(event.pointerId)}
                        onLostPointerCapture={event => cancel(event.pointerId)}
                        onClick={event => {
                          if (event.detail && suppressClick.current === player.id) {
                            suppressClick.current = ''
                            return
                          }
                          setSelected(previous => previous === player.id ? null : player.id)
                        }}
                      >{playerIndex + 1}</button>
                    })}
                  </span>
                )}
              </div>
            )
          })}
          {walk && walk.path.length > 1 && walkingPlayerIndex !== undefined &&
            <WalkingPiece key={walk.id} walk={walk} playerIndex={walkingPlayerIndex} />}
        </div>
      </div>
      <p className="board-pan-hint">向两侧滑动查看整张棋盘</p>
      {arrow && <MovementArrow arrow={arrow} />}
    </section>
  )
}
