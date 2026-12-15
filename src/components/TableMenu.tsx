import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon.tsx'

export function TableMenu({ children }: { children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)

  useEffect(() => {
    function closeOnOutsideClick(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) {
        menu.current.open = false
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [])

  function closeMenu() {
    if (menu.current) menu.current.open = false
    trigger.current?.focus()
  }

  return <details className="table-menu" ref={menu} onKeyDown={event => {
    if (event.key === 'Escape' && menu.current?.open) {
      event.stopPropagation()
      closeMenu()
    }
  }} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
  }}>
    <summary ref={trigger} className="button button-secondary table-menu-trigger"><Icon name="more" size={17} /> More</summary>
    <div className="table-menu-panel" onClick={event => {
      if (event.target instanceof Element && event.target.closest('button:not([aria-pressed])')) closeMenu()
    }}>
      {children}
    </div>
  </details>
}
