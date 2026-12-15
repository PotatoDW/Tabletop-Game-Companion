import { networkInterfaces } from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'

const STATE_FILE = new URL('../.monopoly-lan-state.json', import.meta.url)
const MAX_STATE_BYTES = 2 * 1024 * 1024

let state = {
  version: 0,
  session: null,
  customPack: null,
  updatedAt: null,
}

const clients = new Set()
let loaded = false

async function ensureLoaded() {
  if (loaded) return
  loaded = true
  try {
    const raw = await readFile(STATE_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && typeof parsed.version === 'number') {
      state = {
        version: parsed.version,
        session: parsed.session ?? null,
        customPack: parsed.customPack ?? null,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      }
    }
  } catch { /* 首次启动尚无持久化文件, 忽略. */ }
}

async function persistState() {
  try {
    await writeFile(STATE_FILE, JSON.stringify(state), 'utf8')
  } catch { /* 写入失败不影响内存同步. */ }
}

export function getLanAddresses(port = 4386) {
  const nets = networkInterfaces()
  const found = []
  for (const [name, list] of Object.entries(nets)) {
    for (const item of list ?? []) {
      if (item.family !== 'IPv4' || item.internal) continue
      const addr = item.address
      const priority = addr.startsWith('192.168.') ? 0
        : addr.startsWith('10.') ? 1
        : /^172\.(1[6-9]|2\d|3[01])\./.test(addr) ? 2 : 3
      found.push({ name, address: addr, url: `http://${addr}:${port}`, priority })
    }
  }
  found.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
  return found
}

export function isAllowedLocalHost(host) {
  if (!host) return false
  const hostname = host.replace(/:\d+$/, '')
  return hostname === '127.0.0.1'
    || hostname === 'localhost'
    || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)
    || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
    || /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)
    || /^[a-z0-9-]+\.local$/i.test(hostname)
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

function broadcast(event, payload) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
  for (const client of clients) {
    try { client.write(frame) }
    catch { clients.delete(client) }
  }
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > MAX_STATE_BYTES) return undefined
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function handleLanInfo(request, response) {
  await ensureLoaded()
  if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method Not Allowed' })
  const hostHeader = request.headers.host ?? '127.0.0.1:4386'
  const portMatch = hostHeader.match(/:(\d+)$/)
  const port = portMatch ? Number(portMatch[1]) : 4386
  const addresses = getLanAddresses(port)
  const urls = addresses.map(item => item.url)
  return sendJson(response, 200, {
    port,
    urls,
    primaryUrl: urls[0] ?? `http://127.0.0.1:${port}`,
    connectedClients: clients.size,
    hasSession: Boolean(state.session),
    version: state.version,
  })
}

export async function handleLanState(request, response) {
  await ensureLoaded()
  if (request.method === 'GET') {
    return sendJson(response, 200, { ...state, connectedClients: clients.size })
  }
  if (request.method !== 'POST') {
    return sendJson(response, 405, { error: 'Use GET or POST to sync.' })
  }
  let body
  try { body = await readJsonBody(request) }
  catch { return sendJson(response, 400, { error: 'Invalid sync request.' }) }
  if (body === undefined || !body || typeof body !== 'object') {
    return sendJson(response, 413, { error: 'Sync request too large.' })
  }

  const { session, customPack = null, expectedVersion, force = false } = body
  if (!force && typeof expectedVersion === 'number' && expectedVersion !== state.version) {
    return sendJson(response, 409, {
      error: 'Another device updated the game. Latest changes loaded.',
      state: { ...state, connectedClients: clients.size },
    })
  }
  if (session !== null && (typeof session !== 'object' || typeof session.id !== 'string')) {
    return sendJson(response, 400, { error: 'Incomplete game data.' })
  }

  state = {
    version: state.version + 1,
    session: session ?? null,
    customPack: customPack ?? null,
    updatedAt: new Date().toISOString(),
  }
  await persistState()
  const payload = { ...state, connectedClients: clients.size }
  broadcast('state', payload)
  return sendJson(response, 200, payload)
}

export async function handleLanEvents(request, response) {
  await ensureLoaded()
  if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method Not Allowed' })
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })
  clients.add(response)
  const snapshot = { ...state, connectedClients: clients.size }
  response.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`)
  broadcast('clients', { connectedClients: clients.size })

  const heartbeat = setInterval(() => {
    try { response.write(': ping\n\n') }
    catch {
      clearInterval(heartbeat)
      clients.delete(response)
    }
  }, 20000)

  request.on('close', () => {
    clearInterval(heartbeat)
    clients.delete(response)
    broadcast('clients', { connectedClients: clients.size })
  })
}
