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
      setError(`Enter player ${empty + 1}’s name.`)
      return
    }
    if (chosenNames.some((name) => name.length > MAX_PLAYER_NAME_LENGTH)) {
      setError(`Names may contain up to ${MAX_PLAYER_NAME_LENGTH} characters.`)
      return
    }
    if (new Set(chosenNames).size !== chosenNames.length) {
      setError('Use a unique name for each player.')
      return
    }
    const amount = Number(balance.trim())
    if (!/^\d+$/.test(balance.trim()) || !Number.isSafeInteger(amount)) {
      setError('Starting cash must be a non-negative integer.')
      return
    }

    try {
      onStart(chosenNames, amount)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start game.')
    }
  }

  return (
    <form className="setup-form" onSubmit={submit} noValidate>
      <div className="field-row">
        <label className="field" htmlFor={`${id}-count`}>
          <span>Players</span>
          <select id={`${id}-count`} value={count} onChange={(event) => {
            setCount(Number(event.target.value))
            setError('')
          }}>
            {Array.from({ length: maxPlayers - minPlayers + 1 }, (_, index) => index + minPlayers).map((value) => (
              <option key={value} value={value}>{value} players</option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor={`${id}-balance`}>
          <span>Starting cash</span>
          <input id={`${id}-balance`} value={balance} inputMode="numeric" onChange={(event) => {
            setBalance(event.target.value)
            setError('')
          }} />
        </label>
      </div>

      <div className="player-inputs">
        {names.slice(0, count).map((name, index) => (
          <label className="field" htmlFor={`${id}-player-${index}`} key={index}>
            <span>Player {index + 1}</span>
            <input
              id={`${id}-player-${index}`}
              value={name}
              placeholder={`Player ${index + 1} name`}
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
        <button className="button button-primary" type="submit">Start game</button>
        {onCancel && <button className="button button-secondary" type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}
