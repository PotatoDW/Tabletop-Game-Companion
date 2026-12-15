import { spawn } from 'node:child_process'
import { readFile, access } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { extname, join } from 'node:path'
import { handleRuleExtraction, handleRuleStatus } from './deepseek-rules.mjs'
import { getLanAddresses, handleLanEvents, handleLanInfo, handleLanState } from './lan-sync.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const index = join(root, 'index.html')
const bindHost = '0.0.0.0'
const localHost = '127.0.0.1'
const port = 4386
const url = `http://${localHost}:${port}`
const shouldOpen = process.argv.includes('--open')
const mediaTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }
const identity = 'monopoly-table-companion'

function openApp() {
  if (!shouldOpen) return
  const opener = spawn('open', [url], { stdio: 'ignore' })
  opener.on('error', () => console.log(`Open in a browser ${url}`))
}

try { await access(index) }
catch {
  console.error('Run npm install and npm run build first.')
  process.exit(1)
}

const server = createServer(async (request, response) => {
  const pathname = (request.url ?? '').split('?')[0]
  if (pathname === '/api/rules/status') return handleRuleStatus(request, response)
  if (pathname === '/api/rules/extract') return handleRuleExtraction(request, response)
  if (pathname === '/api/lan/info') return handleLanInfo(request, response)
  if (pathname === '/api/lan/state') return handleLanState(request, response)
  if (pathname === '/api/lan/events') return handleLanEvents(request, response)
  if (pathname === '/.monopoly-companion') {
    response.end(identity)
    return
  }
  const file = pathname === '/' ? index
    : /^\/assets\/[a-zA-Z0-9_-]+\.(js|css|svg)$/.test(pathname) ? join(root, pathname.slice(1))
    : null
  if (!file) {
    response.writeHead(404).end('Page not found')
    return
  }
  try {
    const data = await readFile(file)
    response.writeHead(200, { 'Content-Type': mediaTypes[extname(file)], 'Cache-Control': 'no-cache' }).end(data)
  } catch {
    response.writeHead(404).end('File not found')
  }
})

server.once('error', async (error) => {
  if (error.code === 'EADDRINUSE') {
    try {
      const running = await fetch(`${url}/.monopoly-companion`, { signal: AbortSignal.timeout(1000) })
      if (running.ok && await running.text() === identity) {
        console.log(`Already running at ${url}`)
        openApp()
        return
      }
    } catch { /* 继续显示端口占用信息. */ }
    console.error('Port 4386 is busy. Close the other app first.')
  } else {
    console.error('Cannot open app. ' + error.message)
  }
  process.exitCode = 1
})

server.listen(port, bindHost, () => {
  console.log(`Tabletop Game Companion running at ${url}`)
  const lanList = getLanAddresses(port)
  if (lanList.length) {
    console.log(`Local network ${lanList.map(item => item.url).join(' / ')}`)
  }
  console.log('Scan the code or open the address on the same Wi-Fi network.')
  openApp()
})
