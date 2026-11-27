import type { ReactNode } from 'react'

const icons: Record<string, ReactNode> = {
  dice: <><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01" strokeWidth="3"/></>,
  home: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
  bank: <><path d="M3 9h18l-9-5-9 5ZM5 20h14M7 12v5m5-5v5m5-5v5"/></>,
  history: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></>,
  rules: <><path d="M12 6a6 6 0 0 0-5-2H3v15h5a5 5 0 0 1 4 2m0-15a6 6 0 0 1 5-2h4v15h-5a5 5 0 0 0-4 2m0-15v15"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  transfer: <path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  undo: <path d="M8 7h7a5 5 0 0 1 0 10h-4M8 7l4-4M8 7l4 4"/>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="3"/><path d="m4 6 13-3m4 9h-6a2 2 0 0 0 0 4h6"/></>,
}

export function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}
