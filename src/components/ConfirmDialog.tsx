import { useEffect, useRef, useState } from 'react'

export type Confirmation = {
  title: string
  description: string
  action: string
  run: () => void
}

export function ConfirmDialog({ confirmation, onClose }: { confirmation: Confirmation; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')

  useEffect(() => { dialog.current?.showModal() }, [])

  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" className="confirm-dialog" onCancel={event => { event.preventDefault(); onClose() }}>
      <p className="eyebrow">确认操作</p>
      <h2 id="dialog-title">{confirmation.title}</h2>
      <p className="muted">{confirmation.description}</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={onClose} autoFocus>取消</button>
        <button type="button" className="button button-primary" onClick={() => {
          try { confirmation.run(); onClose() }
          catch (err) { setError(err instanceof Error ? err.message : '操作失败，请重试。') }
        }}>{confirmation.action}</button>
      </div>
    </dialog>
  )
}
