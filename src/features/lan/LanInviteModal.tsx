import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { encodeQrMatrix } from './qrSvg.ts'

type LanInfo = {
  port: number
  urls: string[]
  primaryUrl: string
  connectedClients: number
}

function QrSvg({ value }: { value: string }) {
  const matrix = useMemo(() => {
    try { return encodeQrMatrix(value) }
    catch { return null }
  }, [value])
  if (!matrix) return <p className="muted">Cannot generate QR code.</p>
  const size = matrix.length
  const margin = 3
  const viewBox = size + margin * 2
  const paths: string[] = []
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) paths.push(`M${c + margin},${r + margin}h1v1h-1z`)
    }
  }
  return <svg className="lan-qr-svg" viewBox={`0 0 ${viewBox} ${viewBox}`} role="img" aria-label={`Scan to join ${value}`}>
    <rect width={viewBox} height={viewBox} fill="#ffffff" rx="2" />
    <path d={paths.join('')} fill="#0f172a" />
  </svg>
}

export function LanInvitePanel({ connectedClients, isMobileView, onToggleView }: {
  connectedClients: number
  isMobileView: boolean
  onToggleView: () => void
}) {
  const [info, setInfo] = useState<LanInfo | null>(null)
  const [selectedUrl, setSelectedUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    let active = true
    setError('')
    fetch('/api/lan/info')
      .then(async res => {
        if (!res.ok) throw new Error('offline')
        const data = await res.json() as LanInfo
        if (!active) return
        setInfo(data)
        setSelectedUrl(prev => (prev && data.urls.includes(prev)) ? prev : data.primaryUrl)
      })
      .catch(() => { if (active) setError('Start the app with the launcher or npm run dev.') })
    return () => { active = false }
  }, [refreshTick])

  const targetUrl = selectedUrl || info?.primaryUrl || window.location.origin
  const onlyLocalhost = info ? info.urls.length === 0 : false

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(targetUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* 忽略不支持剪贴板的环境 */ }
  }

  return <div className="lan-panel">
    <div className="lan-live-banner">
      <span className="lan-live-dot" />
      <div>
        <strong>Local sync is on</strong>
        <small>Connected devices · {Math.max(1, connectedClients)} · Same Wi-Fi or hotspot</small>
      </div>
    </div>

    {error && <p className="form-error">{error}</p>}
    {onlyLocalhost && <p className="save-warning">Connect the computer to Wi-Fi or a hotspot, then reopen this panel. Phones cannot reach 127.0.0.1.</p>}

    <div className="lan-qr-card">
      <QrSvg value={targetUrl} />
      <p className="lan-qr-url"><code>{targetUrl}</code></p>
      <div className="form-actions">
        <button type="button" className="button button-primary" onClick={copyUrl}>
          <Icon name="copy" size={15} /> {copied ? 'Link copied' : 'Copy invite link'}
        </button>
        <button type="button" className="button button-secondary" onClick={onToggleView}>
          <Icon name={isMobileView ? 'monitor' : 'smartphone'} size={15} />
          {isMobileView ? 'Open board' : 'Preview wallet'}
        </button>
        <button type="button" className="button button-secondary" onClick={() => setRefreshTick(t => t + 1)}>
          Refresh addresses
        </button>
      </div>
    </div>

    {info && info.urls.length > 1 && <label className="field">
      <span>Try another address if the link fails</span>
      <select value={targetUrl} onChange={event => setSelectedUrl(event.target.value)}>
        {info.urls.map(url => <option key={url} value={url}>{url}</option>)}
      </select>
    </label>}

    <ol className="steps lan-steps">
      <li><span>01</span><div><strong>Join the network</strong><p>Connect all devices to the same Wi-Fi or hotspot.</p></div></li>
      <li><span>02</span><div><strong>Scan the code</strong><p>Open the link in your phone browser. No installation required.</p></div></li>
      <li><span>03</span><div><strong>Choose a player</strong><p>Select your player to move, build, mortgage and transfer money. Rules sync automatically.</p></div></li>
    </ol>
  </div>
}
