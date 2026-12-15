import { useEffect, useRef, type ReactNode } from 'react'

export function FloatingPanel({ title, subtitle, onClose, children }: {
  title: string
  subtitle: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return <dialog ref={dialog} className="table-float" aria-labelledby="table-float-title"
    onClick={event => { if (event.target === dialog.current) onClose() }}
    onCancel={event => {
      event.preventDefault()
      onClose()
    }}>
    <header className="float-heading">
      <div><p className="eyebrow">{subtitle}</p><h2 id="table-float-title">{title}</h2></div>
      <button type="button" className="float-close" onClick={onClose} aria-label="Close panel" autoFocus>×</button>
    </header>
    {children}
  </dialog>
}
