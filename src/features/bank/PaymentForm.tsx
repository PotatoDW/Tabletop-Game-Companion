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
  { value: 'transfer', label: '玩家转账' },
  { value: 'income', label: '银行发放' },
  { value: 'expense', label: '向银行付款' },
]

const QUICK_AMOUNTS = [20, 50, 100, 200, 500]
const formatAmount = new Intl.NumberFormat('zh-CN')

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
  const payerName = mode === 'income' ? '银行' : payer?.name
  const payeeName = mode === 'expense' ? '银行' : payee?.name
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
      setError('请选择不同的付款人和收款人。')
      return
    }
    if (!validAmount) {
      setError('金额必须是大于零的整数。')
      return
    }
    if (insufficient) {
      setError(`${payer.name} 的余额不足。`)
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
      setError(cause instanceof Error ? cause.message : '付款未成功，请重试。')
    }
  }

  return (
    <form className="payment-form" onSubmit={submit} noValidate>
      <div className="segmented" role="group" aria-label="付款类型">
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
          <span>付款人</span>
          {mode === 'income'
            ? <input id={`${id}-payer`} value="银行" readOnly />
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
          <span>收款人</span>
          {mode === 'expense'
            ? <input id={`${id}-payee`} value="银行" readOnly />
            : <select id={`${id}-payee`} value={payee?.id ?? ''} onChange={(event) => {
              setToId(event.target.value)
              edit()
            }}>
              {payees.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>}
        </label>
      </div>

      <label className="field" htmlFor={`${id}-amount`}>
        <span>金额</span>
        <input id={`${id}-amount`} inputMode="numeric" placeholder="输入游戏币金额" value={amount} onChange={(event) => {
          setAmount(event.target.value)
          edit()
        }} />
      </label>
      <div className="quick-amounts" role="group" aria-label="快捷金额">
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
          }}>全部余额 ({formatAmount.format(payer.balance)})</button>
        )}
      </div>

      <label className="field" htmlFor={`${id}-note`}>
        <span>备注 <span className="muted">选填</span></span>
        <input id={`${id}-note`} maxLength={MAX_PAYMENT_NOTE_LENGTH} value={note} placeholder="例如：地租、税费" onChange={(event) => {
          setNote(event.target.value)
          edit()
        }} />
      </label>

      <div className="form-summary" aria-live="polite">
        <span className="eyebrow">付款预览</span>
        {validAmount && payerName && payeeName
          ? <strong>{payerName} → {payeeName} · {formatAmount.format(value)} 游戏币</strong>
          : <span className="muted">选择账户并输入金额，即可核对付款。</span>}
      </div>
      {error ? <p className="form-error" role="alert">{error}</p>
        : insufficient && <p className="form-error" role="status">{payer.name} 的余额为 {formatAmount.format(payer.balance)}，不足以支付这笔款项。</p>}
      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={submitted.current}>确认付款</button>
      </div>
    </form>
  )
}
