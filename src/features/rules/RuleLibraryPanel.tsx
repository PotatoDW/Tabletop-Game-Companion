import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Icon } from '../../components/Icon.tsx'
import {
  changeKey, createRulePack, describeChange, globalFieldOptions, parseChange, parseDraft, parseRulePack,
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
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取照片。'))
    reader.onerror = () => reject(new Error('无法读取照片。'))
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
  return field === 'deedPrice' || field === 'streetBaseRent' || field === 'buildCost'
}

function ManualAddRow({ onAdd }: { onAdd: (change: RuleChange) => void }) {
  const [field, setField] = useState<AddField>('startingBalance')
  const [tileId, setTileId] = useState(supportedDeeds[0]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [addError, setAddError] = useState('')

  const needsTile = isTileField(field)
  const tileList = field === 'deedPrice' ? supportedDeeds : supportedStreets
  const effectiveTileId = tileList.some(tile => tile.id === tileId) ? tileId : (tileList[0]?.id ?? '')
  const previewChange: RuleChange = needsTile
    ? { field, tileId: effectiveTileId, value: 0 }
    : { field, value: 0 }
  const currentDefault = describeChange(previewChange).before

  function handleAdd() {
    setAddError('')
    const trimmed = amount.trim()
    if (!/^\d+$/.test(trimmed)) {
      setAddError('请输入有效的非负整数金额。')
      return
    }
    try {
      const parsed = parseChange(needsTile
        ? { field, tileId: effectiveTileId, value: Number(trimmed) }
        : { field, value: Number(trimmed) })
      if (parsed.value === currentDefault) {
        setAddError(`该数值与经典版原值（${currentDefault}）相同，无需重复添加。`)
        return
      }
      onAdd(parsed)
      setAmount('')
    } catch (failure) {
      setAddError(failure instanceof Error ? failure.message : '无法添加该项规则。')
    }
  }

  return <div className="rule-manual-add">
    <p className="eyebrow">添加或补充规则项</p>
    <div className="rule-add-grid">
      <label className="field"><span>规则类型</span>
        <select value={field} onChange={event => { setField(event.target.value as AddField); setAddError('') }}>
          <optgroup label="全局规则">
            {globalFieldOptions.map(opt => <option key={opt.field} value={opt.field}>{opt.label}</option>)}
          </optgroup>
          <optgroup label="棋盘地块">
            {tileFieldOptions.map(opt => <option key={opt.field} value={opt.field}>{opt.label}</option>)}
          </optgroup>
        </select>
      </label>
      {needsTile && <label className="field"><span>对应地块</span>
        <select value={effectiveTileId} onChange={event => { setTileId(event.target.value); setAddError('') }}>
          {tileList.map(tile => <option key={tile.id} value={tile.id}>{tile.name}</option>)}
        </select>
      </label>}
      <label className="field"><span>新金额（原值 {currentDefault.toLocaleString('zh-CN')}）</span>
        <input inputMode="numeric" value={amount} placeholder={String(currentDefault)}
          onChange={event => { setAmount(event.target.value); setAddError('') }} />
      </label>
    </div>
    {addError && <p className="form-error" role="alert">{addError}</p>}
    <button type="button" className="button button-secondary" onClick={handleAdd}>
      <Icon name="plus" size={16} /> 加入草稿
    </button>
  </div>
}

export function RuleLibraryPanel({ library, activePackId, onSave, onDelete }: {
  library: readonly SavedRulePack[]
  activePackId?: string
  onSave: (pack: SavedRulePack) => void
  onDelete: (pack: SavedRulePack) => void
}) {
  const [mode, setMode] = useState<Mode>('ai')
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
  const [entries, setEntries] = useState<DraftEntry[] | null>(null)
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
        else setApiStatus({ state: 'unconfigured', message: data.error || '未检测到 .env.local 中的 DEEPSEEK_API_KEY' })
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
      setError('请选择 1–3 张 JPG、PNG 或 WebP 照片，每张不超过 2 MB。')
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
        body: JSON.stringify({ images, deeds: supportedDeeds.map(({ id, name: deedName }) => ({ id, name: deedName })) }),
      })
      const result: unknown = await response.json()
      if (!response.ok) {
        const failure = result as { error?: string }
        throw new Error(failure?.error || '照片识别请求失败。')
      }
      const next = parseDraft(result, photos.length)
      setEdition(next.edition)
      setEditionName(next.editionName)
      setEditionEvidence(next.editionEvidence)
      setNotes(next.notes)
      setUnchangedCount(next.unchangedCount)
      setEntries(next.changes)
      setValues(Object.fromEntries(next.changes.map(change => [changeKey(change), String(change.value)])))
      if (!name) {
        const autoName = [next.edition, next.editionName].filter(Boolean).join(' ')
        setName(autoName ? autoName.slice(0, 40) : '我的桌规')
      }
    } catch (failure) {
      setError(failure instanceof SyntaxError ? '本机识别接口未启动，请重新打开助手。'
        : failure instanceof Error ? failure.message : '照片识别请求失败。')
    } finally { setBusy(false) }
  }

  function addEntryToDraft(change: RuleChange) {
    const id = changeKey(change)
    setEntries(current => {
      const list = current ?? []
      const exists = list.some(item => changeKey(item) === id)
      const entry: DraftEntry = { ...change, evidence: '手工录入' }
      return exists ? list.map(item => changeKey(item) === id ? entry : item) : [...list, entry]
    })
    setValues(current => ({ ...current, [id]: String(change.value) }))
    setError('')
    setSaved('')
  }

  function removeDraftEntry(id: string) {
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
        if (!/^\d+$/.test(amount)) throw new Error('请输入整数金额，留空或移除可跳过该项。')
        const change = parseChange({ ...item, value: Number(amount) })
        return change.value === describeChange(change).before ? [] : [change]
      })
      if (!changes.length) throw new Error('请保留至少一项与经典版不同的实际修改。')
      const pack = createRulePack(name, changes)
      onSave(pack)
      setSaved(`「${pack.name}」已保存（含 ${pack.changes.length} 项改动），可在新开一局时选用。`)
      resetDraft()
      setPhotos([])
      setPhotoInputVersion(version => version + 1)
      setName('')
    } catch (failure) { setError(failure instanceof Error ? failure.message : '规则包无法保存。') }
  }

  async function importPack(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setSaved('')
    try {
      if (file.size > 65_536) throw new Error('规则包文件超过 64 KB。')
      const pack = parseRulePack(JSON.parse(await file.text()))
      onSave(pack)
      setSaved(`「${pack.name}」已导入，可在新开一局时选用。`)
    } catch (failure) {
      setError(failure instanceof SyntaxError ? '这不是有效的 JSON 文件。'
        : failure instanceof Error ? failure.message : '规则包导入失败。')
    }
  }

  const showEditor = mode === 'manual' || entries !== null
  const activeEntries = entries ?? []

  return <div className="rule-library">
    <div className="segmented rule-mode-tabs" role="group" aria-label="创建规则包方式">
      <button type="button" aria-pressed={mode === 'ai'} onClick={() => { setMode('ai'); setError('') }}>
        <Icon name="camera" size={15} /> DeepSeek 拍照识别
      </button>
      <button type="button" aria-pressed={mode === 'manual'} onClick={() => {
        setMode('manual')
        setError('')
        if (entries === null) setEntries([])
      }}>
        <Icon name="plus" size={15} /> 手动新建规则包
      </button>
    </div>

    {mode === 'ai' && <section className="rule-import-section">
      <div className="rule-status-bar" data-state={apiStatus.state}>
        <span className="rule-status-dot" aria-hidden="true" />
        <div>
          {apiStatus.state === 'checking' && <span>正在检测本机 DeepSeek 识别接口…</span>}
          {apiStatus.state === 'ready' && <span><strong>DeepSeek API 已就绪</strong> · 模型 <code>{apiStatus.model}</code></span>}
          {apiStatus.state === 'unconfigured' && <span><strong>尚未配置 API 密钥</strong> · {apiStatus.message}（可先复制 <code>.env.example</code> 为 <code>.env.local</code>，或切换「手动新建」）</span>}
          {apiStatus.state === 'offline' && <span><strong>本机识别接口未连接</strong> · 请通过启动脚本或 <code>npm run dev</code> 打开</span>}
        </div>
      </div>

      <h3>拍照识别规则</h3>
      <p className="muted">上传 1–3 张盒身编号、说明书或地契卡照片（JPG/PNG/WebP，单张 ≤ 2 MB）。AI 会严格按 JSON 契约提取金额并给出原文证据，由你核对后写入规则库。</p>

      <label className="photo-dropzone">
        <input key={photoInputVersion} type="file" multiple disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={choosePhotos} />
        <span className="photo-dropzone-icon"><Icon name="camera" size={22} /></span>
        <strong>点击选择规则照片（最多 3 张）</strong>
        <small>推荐拍：初始资金/起点说明页、地契卡正面、盒身型号</small>
      </label>

      {photos.length > 0 && <ul className="photo-preview-grid">
        {photos.map((file, index) => (
          <li className="photo-preview-card" key={`${file.name}-${file.size}-${index}`}>
            {previews[index] && <img src={previews[index]} alt={`照片 ${index + 1}：${file.name}`} />}
            <div className="photo-preview-meta">
              <span>照片 {index + 1} · {formatSize(file.size)}</span>
              <small title={file.name}>{file.name}</small>
            </div>
            <button type="button" className="photo-remove" aria-label={`移除照片 ${index + 1}`} disabled={busy} onClick={() => removePhoto(index)}>×</button>
          </li>
        ))}
      </ul>}

      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={busy || !photos.length || apiStatus.state !== 'ready'} onClick={recognize}>
          <Icon name="sparkles" size={16} />
          {busy ? 'DeepSeek 正在识图解析…' : '上传并识别规则'}
        </button>
      </div>

      <details className="rule-schema-details">
        <summary>查看 API 支持字段与 JSON 返回契约</summary>
        <p className="muted">支持自动提取 8 类字段：初始资金、起点奖励、所得税、奢侈税、出狱保释金、地产售价、街道基础租金、单栋建房费。所有数值须为非负整数且必须附带照片序号与原文证据，不确定项强制写入 <code>notes</code>。</p>
      </details>
    </section>}

    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p className="notice" role="status">{saved}</p>}

    {showEditor && <form className="rule-import-section" onSubmit={saveDraft}>
      <h3>{mode === 'ai' ? '核对识别结果与写入' : '配置自定义规则包'}</h3>
      {mode === 'ai' && (edition || editionName || editionEvidence) && <div className="rule-edition-card">
        <strong>识别版本：{[edition, editionName].filter(Boolean).join(' · ') || '未标明编号'}</strong>
        {editionEvidence && <small>{editionEvidence}</small>}
      </div>}
      {mode === 'ai' && unchangedCount > 0 && <p className="muted">另有 {unchangedCount} 项识别数值与经典版 C1009 完全一致，已自动隐藏。</p>}
      {notes.length > 0 && <ul className="rule-import-notes">{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}

      {activeEntries.length > 0 ? <div className="rule-candidate-list">
        <p className="muted">请逐项核对金额，可直接微调；留空或移除可跳过该项。</p>
        {activeEntries.map(change => {
          const id = changeKey(change)
          const info = describeChange(change)
          return <div className="rule-candidate" key={id}>
            <div className="rule-candidate-head">
              <strong>{info.label}</strong>
              <span className="rule-diff-pill">原值 ¤ {info.before.toLocaleString('zh-CN')}</span>
              <button type="button" className="rule-candidate-remove" aria-label={`移除${info.label}`} onClick={() => removeDraftEntry(id)}>移除</button>
            </div>
            <input inputMode="numeric" aria-label={`${info.label}新金额`} value={values[id] ?? ''}
              onChange={event => setValues(current => ({ ...current, [id]: event.target.value }))} />
            <small>{change.photo ? `照片 ${change.photo}（${photos[change.photo - 1]?.name ?? '已上传'}） · ` : ''}{change.evidence}</small>
          </div>
        })}
      </div> : <p className="muted">{mode === 'ai' ? '照片中未检测到与 C1009 不同的数值，你可以换一张更清晰的照片，或在下方手动补充规则项。' : '在下方添加至少 1 项与经典版不同的规则修改，即可保存为新规则包。'}</p>}

      <ManualAddRow onAdd={addEntryToDraft} />

      {activeEntries.length > 0 && <>
        <label className="field"><span>规则包名称</span>
          <input value={name} maxLength={40} placeholder="例如：家规双倍起点版 / 2024 中文版" onChange={event => setName(event.target.value)} required />
        </label>
        <label className="rule-base-check"><input type="checkbox" checked={confirmedBase} onChange={event => setConfirmedBase(event.target.checked)} />
          <span>我已核对以上改动，确认其余棋盘格、卡牌与规则沿用美式经典版 C1009。</span></label>
        <button type="submit" className="button button-primary" disabled={!confirmedBase}>写入并保存到本机规则库</button>
      </>}
    </form>}

    <section className="rule-import-section">
      <h3>本机规则库（{library.length}）</h3>
      <p className="muted">开局时可选择任意已保存规则包；同一对局会锁定开局时的版本，互不影响。</p>
      {library.length > 0 ? <ul className="rule-pack-list">{library.map(pack => {
        const inUse = pack.id === activePackId
        return <li className="rule-pack-item" key={pack.id}>
          <div className="rule-pack-info">
            <div className="rule-pack-title">
              <strong>{pack.name}</strong>
              {inUse && <span className="rule-inuse-tag">当前对局</span>}
            </div>
            <small>包含 {pack.changes.length} 项规则改动：{pack.changes.slice(0, 3).map(c => `${describeChange(c).label}→${c.value}`).join('，')}{pack.changes.length > 3 ? '…' : ''}</small>
          </div>
          <div className="rule-pack-actions">
            <button type="button" className="button button-secondary" onClick={() => download(pack)}>
              <Icon name="download" size={14} /> 导出
            </button>
            <button type="button" className="button button-secondary button-danger" disabled={inUse}
              title={inUse ? '当前对局正在使用该规则包，无法删除' : '删除此规则包'}
              onClick={() => onDelete(pack)}>
              <Icon name="trash" size={14} /> 删除
            </button>
          </div>
        </li>
      })}</ul> : <p className="muted">还没有自定义规则包。可以通过上方拍照识别、手动新建或导入组员的 JSON。</p>}
      <label className="field"><span>导入规则包 JSON</span>
        <input type="file" accept=".json,application/json" disabled={busy} onChange={importPack} />
      </label>
    </section>
  </div>
}
