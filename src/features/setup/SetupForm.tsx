import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { MAX_PLAYER_NAME_LENGTH } from '../../game/ledger.ts'
import type { RulePack } from '../../game/rules/rule-pack.ts'

type SetupFormProps = {
  rules: RulePack
  onStart: (names: string[], balance: number) => void
  onCancel?: () => void
}

export function SetupForm({ rules, onStart, onCancel }: SetupFormProps) {
  const id = useId()
  const { minPlayers, maxPlayers, startingBalance } = rules.setup
  const [count, setCount] = useState(minPlayers)
  const [names, setNames] = useState(() => Array<string>(maxPlayers).fill(''))
  const [balance, setBalance] = useState(String(startingBalance))
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const chosenNames = names.slice(0, count).map((name) => name.trim())
    const empty = chosenNames.findIndex((name) => name.length === 0)
    if (empty !== -1) {
      setError(`请输入玩家 ${empty + 1} 的姓名。`)
      return
    }
    if (chosenNames.some((name) => name.length > MAX_PLAYER_NAME_LENGTH)) {
      setError(`每位玩家的姓名最多 ${MAX_PLAYER_NAME_LENGTH} 个字符。`)
      return
    }
    if (new Set(chosenNames).size !== chosenNames.length) {
      setError('请为每位玩家填写不同的姓名。')
      return
    }
    const amount = Number(balance.trim())
    if (!/^\d+$/.test(balance.trim()) || !Number.isSafeInteger(amount)) {
      setError('初始资金必须是有效的非负整数。')
      return
    }

    try {
      onStart(chosenNames, amount)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '开局失败，请重试。')
    }
  }

  return (
    <form className="setup-form" onSubmit={submit} noValidate>
      <div className="field-row">
        <label className="field" htmlFor={`${id}-count`}>
          <span>玩家人数</span>
          <select id={`${id}-count`} value={count} onChange={(event) => {
            setCount(Number(event.target.value))
            setError('')
          }}>
            {Array.from({ length: maxPlayers - minPlayers + 1 }, (_, index) => index + minPlayers).map((value) => (
              <option key={value} value={value}>{value} 人</option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor={`${id}-balance`}>
          <span>初始资金</span>
          <input id={`${id}-balance`} value={balance} inputMode="numeric" onChange={(event) => {
            setBalance(event.target.value)
            setError('')
          }} />
        </label>
      </div>

      <div className="player-inputs">
        {names.slice(0, count).map((name, index) => (
          <label className="field" htmlFor={`${id}-player-${index}`} key={index}>
            <span>玩家 {index + 1} 姓名</span>
            <input
              id={`${id}-player-${index}`}
              value={name}
              placeholder={`输入玩家 ${index + 1} 的姓名`}
              autoComplete="off"
              maxLength={MAX_PLAYER_NAME_LENGTH}
              onChange={(event) => {
                const nextName = event.target.value
                setNames((previous) => previous.map((value, position) => position === index ? nextName : value))
                setError('')
              }}
            />
          </label>
        ))}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="button button-primary" type="submit">开始对局</button>
        {onCancel && <button className="button button-secondary" type="button" onClick={onCancel}>取消</button>}
      </div>
    </form>
  )
}
