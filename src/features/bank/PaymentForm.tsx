import { useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { BANK, MAX_PAYMENT_NOTE_LENGTH } from '../../game/ledger.ts'
import type { Payment, Session } from '../../game/ledger.ts'

type Mode = 'transfer' | 'income' | 'expense'

type PaymentFormProps = {
  session: Session
  onPay: (payment: Payment) => void
  initial?: { mode: Mode; playerId?: string; recipientId?: string; amount?: number; note?: string }
}

const MODES: ReadonlyArray<{ value: Mode; label: string }> = [
  { value: 'transfer', label: 'Transfer' },
  { value: 'income', label: 'Bank payout' },
  { value: 'expense', label: 'Pay bank' },
]

const QUICK_AMOUNTS = [20, 50, 100, 200, 500]
const formatAmount = new Intl.NumberFormat('en-GB')

export function PaymentForm({ session, onPay, initial }: PaymentFormProps) {
  const id = useId()
  const { players } = session
  const [mode, setMode] = useState<Mode>(initial?.mode ?? 'transfer')
  const [fromId, setFromId] = useState(initial?.mode !== 'income' ? initial?.playerId ?? '' : '')
  const [toId, setToId] = useState(initial?.mode === 'income' ? initial.playerId ?? '' : initial?.recipientId ?? '')
  const [amount, setAmount] = useState(initial?.amount === undefined ? '' : String(initial.amount))
  const [note, setNote] = useState(initial?.note ?? '')
  const [error, setError] = useState('')
  const submitted = useRef(false)

  const payer = players.find((player) => player.id === fromId) ?? players[0]
  const payees = mode === 'transfer' ? players.filter((player) => player.id !== payer?.id) : players
  const payee = payees.find((player) => player.id === toId) ?? payees[0]
  const payerName = mode === 'income' ? 'Bank' : payer?.name
  const payeeName = mode === 'expense' ? 'Bank' : payee?.name
  const amountText = amount.trim()
  const value = Number(amountText)
  const validAmount = /^\d+$/.test(amountText) && Number.isSafeInteger(value) && value > 0
  const insufficient = validAmount && mode !== 'income' && payer && payer.balance < value

  function edit() {
    submitted.current = false
    setError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitted.current) return

    const from = mode === 'income' ? BANK : payer?.id
    const to = mode === 'expense' ? BANK : payee?.id
    if (!from || !to || from === to) {
      setError('Choose different accounts.')
      return
    }
    if (!validAmount) {
      setError('Enter a positive whole number.')
      return
    }
    if (insufficient) {
      setError(`${payer.name} has insufficient funds.`)
      return
    }

    // 同一份付款表单只提交一次，用户编辑后可以发起新的付款。
    submitted.current = true
    try {
      onPay({ from, to, amount: value, note: note.trim() })
      setAmount('')
      setNote('')
    } catch (cause) {
      submitted.current = false
      setError(cause instanceof Error ? cause.message : 'Payment failed. Try again.')
    }
  }

  return (
    <form className="payment-form" onSubmit={submit} noValidate>
      <div className="segmented" role="group" aria-label="Payment type">
        {MODES.map(({ value: nextMode, label }) => (
          <button key={nextMode} type="button" aria-pressed={mode === nextMode} onClick={() => {
            if (mode === nextMode) return
            setMode(nextMode)
            edit()
          }}>{label}</button>
        ))}
      </div>

      <div className="field-row">
        <label className="field" htmlFor={`${id}-payer`}>
          <span>From</span>
          {mode === 'income'
            ? <input id={`${id}-payer`} value="Bank" readOnly />
            : <select id={`${id}-payer`} value={payer?.id ?? ''} onChange={(event) => {
              setFromId(event.target.value)
              edit()
            }}>
              {players.map((player) => (
                <option key={player.id} value={player.id}>{player.name} · {formatAmount.format(player.balance)}</option>
              ))}
            </select>}
        </label>
        <label className="field" htmlFor={`${id}-payee`}>
          <span>To</span>
          {mode === 'expense'
            ? <input id={`${id}-payee`} value="Bank" readOnly />
            : <select id={`${id}-payee`} value={payee?.id ?? ''} onChange={(event) => {
              setToId(event.target.value)
              edit()
            }}>
              {payees.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>}
        </label>
      </div>

      <label className="field" htmlFor={`${id}-amount`}>
        <span>Amount</span>
        <input id={`${id}-amount`} inputMode="numeric" placeholder="Enter amount" value={amount} onChange={(event) => {
          setAmount(event.target.value)
          edit()
        }} />
      </label>
      <div className="quick-amounts" role="group" aria-label="Quick amounts">
        {QUICK_AMOUNTS.map((preset) => (
          <button key={preset} type="button" className="button button-secondary" aria-pressed={validAmount && preset === value} onClick={() => {
            setAmount(String(preset))
            edit()
          }}>{preset}</button>
        ))}
        {mode !== 'income' && payer && payer.balance > 0 && (
          <button type="button" className="button button-secondary" aria-pressed={validAmount && value === payer.balance} onClick={() => {
            setAmount(String(payer.balance))
            edit()
          }}>All ({formatAmount.format(payer.balance)})</button>
        )}
      </div>

      <label className="field" htmlFor={`${id}-note`}>
        <span>Note <span className="muted">Optional</span></span>
        <input id={`${id}-note`} maxLength={MAX_PAYMENT_NOTE_LENGTH} value={note} placeholder="Rent, tax, etc." onChange={(event) => {
          setNote(event.target.value)
          edit()
        }} />
      </label>

      <div className="form-summary" aria-live="polite">
        <span className="eyebrow">Payment preview</span>
        {validAmount && payerName && payeeName
          ? <strong>{payerName} → {payeeName} · {formatAmount.format(value)} credits</strong>
          : <span className="muted">Select accounts and enter the amount.</span>}
      </div>
      {error ? <p className="form-error" role="alert">{error}</p>
        : insufficient && <p className="form-error" role="status">{payer.name} has {formatAmount.format(payer.balance)} and cannot cover this payment.</p>}
      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={submitted.current}>Confirm payment</button>
      </div>
    </form>
  )
}
