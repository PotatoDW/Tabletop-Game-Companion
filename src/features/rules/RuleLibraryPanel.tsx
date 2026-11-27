import { useState, type ChangeEvent, type FormEvent } from 'react'
import {
  changeKey, createRulePack, describeChange, parseChange, parseDraft, parseRulePack, supportedDeeds,
  type SavedRulePack,
} from './ruleLibrary.ts'
import '../../styles/rule-library.css'

const maxPhotoSize = 2 * 1024 * 1024
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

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

export function RuleLibraryPanel({ library, onSave }: {
  library: readonly SavedRulePack[]
  onSave: (pack: SavedRulePack) => void
}) {
  const [photos, setPhotos] = useState<File[]>([])
  const [photoInputVersion, setPhotoInputVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<ReturnType<typeof parseDraft>>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [confirmedBase, setConfirmedBase] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')

  function choosePhotos(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? [])
    setDraft(undefined)
    setValues({})
    setConfirmedBase(false)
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

  async function recognize() {
    if (busy || !photos.length) return
    setBusy(true)
    setError('')
    setSaved('')
    setDraft(undefined)
    setConfirmedBase(false)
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
        throw new Error(failure?.error || '照片识别请求失败。')
      }
      const next = parseDraft(result, photos.length)
      setDraft(next)
      setValues(Object.fromEntries(next.changes.map(change => [changeKey(change), String(change.value)])))
      if (!name) setName(next.edition ? next.edition + ' 实物版' : '我的桌规')
    } catch (failure) {
      setError(failure instanceof SyntaxError ? '本机识别接口未启动，请重新打开助手。'
        : failure instanceof Error ? failure.message : '照片识别请求失败。')
    } finally { setBusy(false) }
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!draft || !confirmedBase) return
    try {
      const changes = draft.changes.flatMap(item => {
        const amount = values[changeKey(item)]?.trim()
        if (!amount) return []
        if (!/^\d+$/.test(amount)) throw new Error('请输入整数金额，留空可跳过该项。')
        const change = parseChange({ ...item, value: Number(amount) })
        return change.value === describeChange(change).before ? [] : [change]
      })
      if (!changes.length) throw new Error('请保留至少一项实际修改。')
      const pack = createRulePack(name, changes)
      onSave(pack)
      setSaved(pack.name + '已保存。可在新开一局时选择。')
      setDraft(undefined)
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
      setSaved(pack.name + '已导入。可在新开一局时选择。')
    } catch (failure) {
      setError(failure instanceof SyntaxError ? '这不是有效的 JSON 文件。'
        : failure instanceof Error ? failure.message : '规则包导入失败。')
    }
  }

  return <div className="rule-library">
    <section className="rule-import-section">
      <h3>拍照识别规则</h3>
      <p className="muted">上传盒身编号、说明书或产权卡的清晰照片。识别会把选中的照片发给 DeepSeek。</p>
      <label className="field"><span>规则照片</span><input key={photoInputVersion} type="file" multiple disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={choosePhotos} /></label>
      <button type="button" className="button button-primary" disabled={busy || !photos.length} onClick={recognize}>
        {busy ? '正在识别照片…' : '上传并识别'}
      </button>
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p className="notice" role="status">{saved}</p>}
    {draft && <form className="rule-import-section" onSubmit={saveDraft}>
      <h3>核对识别结果</h3>
      <p>产品编号 · {draft.edition || '未识别'}</p>
      {draft.editionEvidence && <p className="muted">{draft.editionEvidence}</p>}
      {draft.notes.length > 0 && <ul className="rule-import-notes">{draft.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
      {draft.changes.length > 0 ? <>
        <p className="muted">对照照片检查金额。留空可跳过某项。</p>
        {draft.changes.map(change => {
          const id = changeKey(change)
          const info = describeChange(change)
          return <div className="rule-candidate" key={id}>
            <label className="field"><span>{info.label} · 原值 {info.before.toLocaleString('zh-CN')}</span>
              <input inputMode="numeric" value={values[id] ?? ''} onChange={event => setValues(current => ({ ...current, [id]: event.target.value }))} />
            </label>
            <small>照片 {change.photo}（{photos[change.photo - 1]?.name}） · {change.evidence}</small>
          </div>
        })}
        <label className="field"><span>规则包名称</span><input value={name} maxLength={40} onChange={event => setName(event.target.value)} required /></label>
        <label className="rule-base-check"><input type="checkbox" checked={confirmedBase} onChange={event => setConfirmedBase(event.target.checked)} />
          <span>我已核对这些差异，同意其他棋盘格、卡牌和规则沿用美式经典版 C1009。</span></label>
        <button type="submit" className="button button-primary" disabled={!confirmedBase}>保存规则包</button>
      </> : <p className="muted">目前没有可保存的差异。可换一张包含规则金额的照片。</p>}
    </form>}
    <section className="rule-import-section">
      <h3>本机规则库</h3>
      <p className="muted">开局时可选择已保存的规则包。同一局会沿用开局时的版本。</p>
      {library.length > 0 && <ul className="rule-pack-list">{library.map(pack => <li key={pack.id}>
        <span>{pack.name}</span><button type="button" className="button button-secondary" onClick={() => download(pack)}>导出 JSON</button>
      </li>)}</ul>}
      <label className="field"><span>导入规则包 JSON</span><input type="file" accept=".json,application/json" disabled={busy} onChange={importPack} /></label>
    </section>
  </div>
}
