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
  if (!matrix) return <p className="muted">无法为此地址生成二维码。</p>
  const size = matrix.length
  const margin = 3
  const viewBox = size + margin * 2
  const paths: string[] = []
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) paths.push(`M${c + margin},${r + margin}h1v1h-1z`)
    }
  }
  return <svg className="lan-qr-svg" viewBox={`0 0 ${viewBox} ${viewBox}`} role="img" aria-label={`扫码加入：${value}`}>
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
      .catch(() => { if (active) setError('未检测到本机联机服务，请通过启动脚本或 npm run dev 启动。') })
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
        <strong>局域网多手机实时同步已开启</strong>
        <small>当前在线设备：{Math.max(1, connectedClients)} 台 · 同一 Wi-Fi 或热点下零延迟同步</small>
      </div>
    </div>

    {error && <p className="form-error">{error}</p>}
    {onlyLocalhost && <p className="save-warning">当前未检测到局域网 Wi-Fi IP，手机暂时无法访问 127.0.0.1。请让电脑连接 Wi-Fi 或连上手机热点后再重新打开此弹窗。</p>}

    <div className="lan-qr-card">
      <QrSvg value={targetUrl} />
      <p className="lan-qr-url"><code>{targetUrl}</code></p>
      <div className="form-actions">
        <button type="button" className="button button-primary" onClick={copyUrl}>
          <Icon name="copy" size={15} /> {copied ? '已复制链接' : '复制联机链接'}
        </button>
        <button type="button" className="button button-secondary" onClick={onToggleView}>
          <Icon name={isMobileView ? 'monitor' : 'smartphone'} size={15} />
          {isMobileView ? '切换为桌面全景看板' : '本机预览手机端视图'}
        </button>
        <button type="button" className="button button-secondary" onClick={() => setRefreshTick(t => t + 1)}>
          刷新局域网 IP
        </button>
      </div>
    </div>

    {info && info.urls.length > 1 && <label className="field">
      <span>切换网卡地址（如扫码打不开可换一个）</span>
      <select value={targetUrl} onChange={event => setSelectedUrl(event.target.value)}>
        {info.urls.map(url => <option key={url} value={url}>{url}</option>)}
      </select>
    </label>}

    <ol className="steps lan-steps">
      <li><span>01</span><div><strong>连入同一网络</strong><p>所有玩家手机与这台主机连接同一个 Wi-Fi，或者用一台手机开热点大家连进来。</p></div></li>
      <li><span>02</span><div><strong>微信/相机扫码直达</strong><p>手机扫码后自动进入专属「电子钱包 + 步进 + 地契卡夹」竖屏界面，无需下载 App。</p></div></li>
      <li><span>03</span><div><strong>各自认领角色</strong><p>每人点选自己对应的玩家编号，各自操作自己的回合、建房、抵押与转账，本局自定义规则包也会自动同步。</p></div></li>
    </ol>
  </div>
}
