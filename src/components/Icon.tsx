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
  camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/></>,
  sparkles: <><path d="m12 3 1.7 4.6L18.3 9.3l-4.6 1.7L12 15.6l-1.7-4.6L5.7 9.3l4.6-1.7z"/><path d="m18.5 15.5.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></>,
  download: <><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14"/></>,
  upload: <><path d="M12 15V4m0 0L8 8m4-4 4 4M5 19h14"/></>,
  zap: <path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12z"/>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></>,
  play: <path d="M7 5.5v13l11-6.5z"/>,
  pin: <><path d="M12 21s6-5.2 6-10.5a6 6 0 1 0-12 0C6 15.8 12 21 12 21z"/><circle cx="12" cy="10.5" r="2"/></>,
  qr: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2M14 19h2v2M19 19h2v2"/></>,
  smartphone: <><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18h3"/></>,
  monitor: <><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3"/>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 0 1 5 5"/></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></>,
}

export function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}
