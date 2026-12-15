import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Icon } from '../../components/Icon.tsx'
import {
  chinaCityChanges, formatRuleValue, changeKey, createRulePack, describeChange, globalFieldOptions, parseChange, parseDraft, parseRulePack,
  supportedDeeds, supportedStreets, tileFieldOptions,
  type NumberField, type RuleChange, type SavedRulePack, type TileField,
} from './ruleLibrary.ts'
import '../../styles/rule-library.css'

const maxPhotoSize = 2 * 1024 * 1024
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

type ApiStatus = { state: 'checking' } | { state: 'ready'; model: string } | { state: 'unconfigured'; message: string } | { state: 'offline' }
type DraftEntry = RuleChange & { photo?: number; evidence: string }
type Mode = 'ai' | 'manual'
type AddField = NumberField | TileField

function toDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Cannot read photo.'))
    reader.onerror = () => reject(new Error('Cannot read photo.'))
    reader.readAsDataURL(file)
  })
}

function download(pack: SavedRulePack) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = pack.name.replace(/[\\/:*?"<>|]/g, '-') + '.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function isTileField(field: AddField): field is TileField {
  return tileFieldOptions.some(o => o.field === field)
}

function ManualAddRow({ onAdd, values }: { values: Record<string, string>; onAdd: (change: RuleChange) => void }) {
  const [field, setField] = useState<AddField>('startingBalance')
  const [tileId, setTileId] = useState(supportedDeeds[0]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [addError, setAddError] = useState('')

  const needsTile = isTileField(field)
  const tileList = tileFieldOptions.find(o => o.field === field)?.streetOnly ? supportedStreets : supportedDeeds
  const effectiveTileId = tileList.some(tile => tile.id === tileId) ? tileId : (tileList[0]?.id ?? '')
  const previewChange: RuleChange = field === 'deedName'
    ? { field, tileId: effectiveTileId, value: '' }
    : isTileField(field) ? { field, tileId: effectiveTileId, value: 0 } : { field, value: 0 }
  const currentDefault = describeChange(previewChange).before

  function handleAdd() {
    setAddError('')
    const trimmed = amount.trim()
    if (field !== 'deedName' && !/^\d+$/.test(trimmed)) {
      setAddError('Enter a non-negative whole number.')
      return
    }
    try {
      const parsed = parseChange(needsTile
        ? { field, tileId: effectiveTileId, value: field === 'deedName' ? trimmed : Number(trimmed) }
        : { field, value: Number(trimmed) })
      if (parsed.value === currentDefault && parsed.field !== 'setRent') {
        setAddError(`Already matches the classic value (${currentDefault}).`)
        return
      }
      onAdd(parsed)
      setAmount('')
    } catch (failure) {
      setAddError(failure instanceof Error ? failure.message : 'Cannot add rule.')
    }
  }

  return <div className="rule-manual-add">
    <p className="eyebrow">Add a rule</p>
    <div className="rule-add-grid">
      <label className="field"><span>Rule type</span>
        <select value={field} onChange={event => { setField(event.target.value as AddField); setAmount(''); setAddError('') }}>
          <optgroup label="General">
            {globalFieldOptions.map(opt => <option key={opt.field} value={opt.field}>{opt.label}</option>)}
          </optgroup>
          <optgroup label="Properties">
            {tileFieldOptions.map(opt => <option key={opt.field} value={opt.field}>{opt.label}</option>)}
          </optgroup>
        </select>
      </label>
      {needsTile && <label className="field"><span>Property · count from GO (0)</span>
        <select value={effectiveTileId} onChange={event => { setTileId(event.target.value); setAmount(''); setAddError('') }}>
          {tileList.map(tile => <option key={tile.id} value={tile.id}>#{tile.position} · {values['deedName:' + tile.id]?.trim() || tile.name}</option>)}
        </select>
      </label>}
      <label className="field"><span>{field === 'deedName' ? 'New name' : 'New amount'} (original {currentDefault.toLocaleString('en-GB')})</span>
        <input inputMode={field === 'deedName' ? 'text' : 'numeric'} maxLength={field === 'deedName' ? 40 : 7} value={amount} placeholder={String(currentDefault)}
          onChange={event => { setAmount(event.target.value); setAddError('') }} />
      </label>
    </div>
    {addError && <p className="form-error" role="alert">{addError}</p>}
    <button type="button" className="button button-secondary" onClick={handleAdd}>
      <Icon name="plus" size={16} /> Add to draft
    </button>
  </div>
}

export function RuleLibraryPanel({ library, activePackId, onSave, onDelete, manualStart }: {
  manualStart?: boolean
  library: readonly SavedRulePack[]
  activePackId?: string
  onSave: (pack: SavedRulePack) => void
  onDelete: (pack: SavedRulePack) => void
}) {
  const [mode, setMode] = useState<Mode>(manualStart ? 'manual' : 'ai')
  const [apiStatus, setApiStatus] = useState<ApiStatus>({ state: 'checking' })
  const [photos, setPhotos] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [photoInputVersion, setPhotoInputVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [edition, setEdition] = useState('')
  const [editionName, setEditionName] = useState('')
  const [editionEvidence, setEditionEvidence] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const [unchangedCount, setUnchangedCount] = useState(0)
  const [entries, setEntries] = useState<DraftEntry[] | null>(manualStart ? [] : null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [confirmedBase, setConfirmedBase] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/rules/status')
      .then(async response => {
        if (!response.ok) throw new Error('offline')
        const data = await response.json() as { configured?: boolean; model?: string; error?: string }
        if (!active) return
        if (data.configured) setApiStatus({ state: 'ready', model: data.model ?? 'deepseek-flash' })
        else setApiStatus({ state: 'unconfigured', message: data.error || 'Missing DEEPSEEK_API_KEY in .env.local' })
      })
      .catch(() => { if (active) setApiStatus({ state: 'offline' }) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const urls = photos.map(file => URL.createObjectURL(file))
    setPreviews(urls)
    return () => { urls.forEach(url => URL.revokeObjectURL(url)) }
  }, [photos])

  function resetDraft() {
    setEdition('')
    setEditionName('')
    setEditionEvidence('')
    setNotes([])
    setUnchangedCount(0)
    setEntries(null)
    setValues({})
    setConfirmedBase(false)
  }

  function choosePhotos(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? [])
    resetDraft()
    setSaved('')
    setError('')
    if (picked.length > 3 || picked.some(file => !imageTypes.includes(file.type) || file.size > maxPhotoSize)) {
      setPhotos([])
      event.target.value = ''
      setError('Select 1–3 JPG, PNG or WebP files up to 2 MB each.')
      return
    }
    setPhotos(picked)
  }

  function removePhoto(index: number) {
    setPhotos(current => current.filter((_, i) => i !== index))
    resetDraft()
    setPhotoInputVersion(v => v + 1)
  }

  async function recognize() {
    if (busy || !photos.length) return
    setBusy(true)
    setError('')
    setSaved('')
    resetDraft()
    try {
      const images = await Promise.all(photos.map(toDataUrl))
      const response = await fetch('/api/rules/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images, deeds: supportedDeeds }),
      })
      const result: unknown = await response.json()
      if (!response.ok) {
        const failure = result as { error?: string }
        throw new Error(failure?.error || 'Photo import failed.')
      }
      const next = parseDraft(result, photos.length)
      setEdition(next.edition)
      setEditionName(next.editionName)
      setEditionEvidence(next.editionEvidence)
      setNotes(next.notes)
      setUnchangedCount(next.unchangedCount)
      setEntries(next.changes)
      setValues(Object.fromEntries(next.changes.map(change => [changeKey(change), String(change.value)])))
      setConfirmedBase(false)
      if (!name) {
        const autoName = [next.edition, next.editionName].filter(Boolean).join(' ')
        setName(autoName ? autoName.slice(0, 40) : 'House rules')
      }
    } catch (failure) {
      setError(failure instanceof SyntaxError ? 'Restart the app to connect to photo import.'
        : failure instanceof Error ? failure.message : 'Photo import failed.')
    } finally { setBusy(false) }
  }

  function addEntryToDraft(change: RuleChange) {
    const id = changeKey(change)
    setConfirmedBase(false)
    setEntries(current => {
      const list = current ?? []
      const exists = list.some(item => changeKey(item) === id)
      const entry: DraftEntry = { ...change, evidence: 'Manual entry' }
      return exists ? list.map(item => changeKey(item) === id ? entry : item) : [...list, entry]
    })
    setValues(current => ({ ...current, [id]: String(change.value) }))
    setError('')
    setSaved('')
  }

  function removeDraftEntry(id: string) {
    setConfirmedBase(false)
    setEntries(current => current ? current.filter(item => changeKey(item) !== id) : current)
    setValues(current => {
      const next = { ...current }
      delete next[id]
      return next
    })
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!entries || !confirmedBase) return
    try {
      const changes = entries.flatMap(item => {
        const amount = values[changeKey(item)]?.trim()
        if (!amount) return []
        if (item.field !== 'deedName' && !/^\d+$/.test(amount)) throw new Error('Enter whole numbers. Remove or clear values to skip them.')
        const change = parseChange({ ...item, value: item.field === 'deedName' ? amount : Number(amount) })
        return change.field !== 'setRent' && change.value === describeChange(change).before ? [] : [change]
      })
      if (!changes.length) throw new Error('Change at least one classic value.')
      const pack = createRulePack(name, changes)
      onSave(pack)
      setSaved(`“${pack.name}” saved (${pack.changes.length} ${pack.changes.length === 1 ? 'change' : 'changes'}). Ready for a new game.`)
      resetDraft()
      setPhotos([])
      setPhotoInputVersion(version => version + 1)
      setName('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot save rule pack.') }
  }

  async function importPack(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setSaved('')
    try {
      if (file.size > 65_536) throw new Error('File exceeds 64 KB.')
      const pack = parseRulePack(JSON.parse(await file.text()))
      onSave(pack)
      setSaved(`“${pack.name}” imported. Ready for a new game.`)
    } catch (failure) {
      setError(failure instanceof SyntaxError ? 'Invalid JSON.'
        : failure instanceof Error ? failure.message : 'Import failed.')
    }
  }

  const showEditor = mode === 'manual' || entries !== null
  const activeEntries = entries ?? []

  return <div className="rule-library">
    <div className="segmented rule-mode-tabs" role="group" aria-label="Create a pack">
      <button type="button" disabled={busy} aria-pressed={mode === 'ai'} onClick={() => { setMode('ai'); setError('') }}>
        <Icon name="camera" size={15} /> Photo import
      </button>
      <button type="button" disabled={busy} aria-pressed={mode === 'manual'} onClick={() => {
        setMode('manual')
        setError('')
        if (entries === null) setEntries([])
      }}>
        <Icon name="plus" size={15} /> Manual setup
      </button>
    </div>

    {mode === 'ai' && <section className="rule-import-section">
      <div className="rule-status-bar" data-state={apiStatus.state}>
        <span className="rule-status-dot" aria-hidden="true" />
        <div>
          {apiStatus.state === 'checking' && <span>Checking DeepSeek…</span>}
          {apiStatus.state === 'ready' && <span><strong>DeepSeek key configured</strong> · Model <code>{apiStatus.model}</code></span>}
          {apiStatus.state === 'unconfigured' && <span><strong>API key missing</strong> · {apiStatus.message} (copy <code>.env.example</code> to <code>.env.local</code> or use Manual setup)</span>}
          {apiStatus.state === 'offline' && <span><strong>Photo service unavailable</strong> · Use the launcher or <code>npm run dev</code> to start</span>}
        </div>
      </div>

      <h3>Import from photos</h3>
      <p className="muted">Upload 1–3 photos of the board, rules or deeds (JPG, PNG or WebP, up to 2 MB each). Check each suggested value against the printed text before saving.</p>

      <label className="photo-dropzone">
        <input key={photoInputVersion} type="file" multiple disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={choosePhotos} />
        <span className="photo-dropzone-icon"><Icon name="camera" size={22} /></span>
        <strong>Select up to 3 photos</strong>
        <small>For renamed streets, include the board and matching deeds.</small>
      </label>

      {photos.length > 0 && <ul className="photo-preview-grid">
        {photos.map((file, index) => (
          <li className="photo-preview-card" key={`${file.name}-${file.size}-${index}`}>
            {previews[index] && <img src={previews[index]} alt={`Photo ${index + 1} · ${file.name}`} />}
            <div className="photo-preview-meta">
              <span>Photo {index + 1} · {formatSize(file.size)}</span>
              <small title={file.name}>{file.name}</small>
            </div>
            <button type="button" className="photo-remove" aria-label={`Remove photo ${index + 1}`} disabled={busy} onClick={() => removePhoto(index)}>×</button>
          </li>
        ))}
      </ul>}

      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={busy || !photos.length || apiStatus.state !== 'ready'} onClick={recognize}>
          <Icon name="sparkles" size={16} />
          {busy ? 'Reading photos…' : 'Upload and analyse'}
        </button>
      </div>

      <details className="rule-schema-details">
        <summary>Supported fields and JSON format</summary>
        <p className="muted">Start at GO (0) and follow the arrow. Check each position, printed name, price, building cost and rent tier. General rules include starting cash, GO reward, taxes and bail. Unclear items go in <code>notes</code>.</p>
      </details>
    </section>}

    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p className="notice" role="status">{saved}</p>}

    {showEditor && <form className="rule-import-section" onSubmit={saveDraft}>
      <h3>{mode === 'ai' ? 'Review suggestions' : 'Custom rule pack'}</h3>
      {mode === 'ai' && (edition || editionName || editionEvidence) && <div className="rule-edition-card">
        <strong>Edition · {[edition, editionName].filter(Boolean).join(' · ') || 'No edition code'}</strong>
        {editionEvidence && <small>{editionEvidence}</small>}
      </div>}
      {mode === 'ai' && unchangedCount > 0 && <p className="muted">Hidden · {unchangedCount} values match C1009.</p>}
      {notes.length > 0 && <ul className="rule-import-notes">{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}

      {activeEntries.length > 0 ? <div className="rule-candidate-list">
        <p className="muted">Check positions from GO (0). Edit, clear or remove changes.</p>
        {activeEntries.map(change => {
          const id = changeKey(change)
          const info = describeChange(change)
          return <div className="rule-candidate" key={id}>
            <div className="rule-candidate-head">
              <strong>{info.label}</strong>
              <span className="rule-diff-pill">Original {formatRuleValue(info.before)}</span>
              <button type="button" className="rule-candidate-remove" aria-label={`Remove${info.label}`} onClick={() => removeDraftEntry(id)}>Remove</button>
            </div>
            <input inputMode={change.field === 'deedName' ? 'text' : 'numeric'} maxLength={change.field === 'deedName' ? 40 : 7} aria-label={info.label + (change.field === 'deedName' ? ' new name' : ' new amount')} value={values[id] ?? ''}
              onChange={event => { setConfirmedBase(false); setValues(current => ({ ...current, [id]: event.target.value })) }} />
            <small>{change.photo ? `Photo ${change.photo} (${photos[change.photo - 1]?.name ?? 'Uploaded '}) · ` : ''}{change.evidence}</small>
          </div>
        })}
      </div> : <p className="muted">{mode === 'ai' ? 'No differences from C1009 found. Try a clearer photo or add a rule below.' : 'Change at least one classic value to create a new pack.'}</p>}

      <ManualAddRow values={values} onAdd={addEntryToDraft} />
      {mode === 'manual' && !activeEntries.length && <button type="button" className="button button-secondary"
        onClick={() => {
          setEntries(chinaCityChanges.map(change => ({ ...change, evidence: 'China Cities template · classic prices and rents' })))
          setValues(Object.fromEntries(chinaCityChanges.map(change => [changeKey(change), String(change.value)])))
          setName('China Cities')
          setConfirmedBase(false)
          setSaved('')
          setError('')
        }}>Use China Cities template</button>}

      {activeEntries.length > 0 && <>
        <label className="field"><span>Pack name</span>
          <input value={name} maxLength={40} placeholder="Example · GO 300" onChange={event => setName(event.target.value)} required />
        </label>
        <label className="rule-base-check"><input type="checkbox" checked={confirmedBase} onChange={event => setConfirmedBase(event.target.checked)} />
          <span>I have checked the changes. Other spaces, cards and rules follow US Classic C1009.</span></label>
        <button type="submit" className="button button-primary" disabled={!confirmedBase}>Save to library</button>
      </>}
    </form>}

    <section className="rule-import-section">
      <h3>Saved packs ({library.length})</h3>
      <p className="muted">Select a pack when starting a game. Existing games keep their rules.</p>
      {library.length > 0 ? <ul className="rule-pack-list">{library.map(pack => {
        const inUse = pack.id === activePackId
        return <li className="rule-pack-item" key={pack.id}>
          <div className="rule-pack-info">
            <div className="rule-pack-title">
              <strong>{pack.name}</strong>
              {inUse && <span className="rule-inuse-tag">In use</span>}
            </div>
            <small>Includes {pack.changes.length} {pack.changes.length === 1 ? 'change' : 'changes'} · {pack.changes.slice(0, 3).map(c => `${describeChange(c).label}→${c.value}`).join(', ')}{pack.changes.length > 3 ? '…' : ''}</small>
          </div>
          <div className="rule-pack-actions">
            <button type="button" className="button button-secondary" onClick={() => download(pack)}>
              <Icon name="download" size={14} /> Export
            </button>
            <button type="button" className="button button-secondary button-danger" disabled={inUse}
              title={inUse ? 'Cannot delete the active pack' : 'Delete pack'}
              onClick={() => onDelete(pack)}>
              <Icon name="trash" size={14} /> Delete
            </button>
          </div>
        </li>
      })}</ul> : <p className="muted">No custom packs yet. Add one using photos, manual entry or a JSON file.</p>}
      <label className="field"><span>Import JSON</span>
        <input type="file" accept=".json,application/json" disabled={busy} onChange={importPack} />
      </label>
    </section>
  </div>
}
