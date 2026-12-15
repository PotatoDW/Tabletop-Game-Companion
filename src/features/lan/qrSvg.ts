// 零依赖 ISO/IEC 18004 二维码编码器（Byte 模式，ECC Level L，Version 1–4，支持最多 78 字节局域网地址）。
const VERSIONS = [
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] as number[] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
] as const

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255]
}

function gfMul(a: number, b: number) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGenerator(degree: number) {
  let poly = [1]
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function rsRemainder(data: readonly number[], ecBytes: number) {
  const gen = rsGenerator(ecBytes)
  const rem = new Array<number>(ecBytes).fill(0)
  for (const byte of data) {
    const factor = byte ^ rem[0]
    rem.shift()
    rem.push(0)
    for (let j = 0; j < ecBytes; j += 1) {
      rem[j] ^= gfMul(gen[j + 1], factor)
    }
  }
  return rem
}

export function qrFormatBits(mask: number) {
  // ECC Level L = 01 (binary)
  const data = (0b01 << 3) | (mask & 0b111)
  let rem = data << 10
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >> bit) & 1) rem ^= 0x537 << (bit - 10)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function maskBit(mask: number, r: number, c: number) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0
    case 1: return r % 2 === 0
    case 2: return c % 3 === 0
    case 3: return (r + c) % 3 === 0
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  }
}

function penalty(grid: boolean[][]) {
  const n = grid.length
  let score = 0
  // Rule 1: adjacent modules in row/col
  for (let i = 0; i < n; i += 1) {
    let runRow = 1
    let runCol = 1
    for (let j = 1; j < n; j += 1) {
      if (grid[i][j] === grid[i][j - 1]) runRow += 1
      else { if (runRow >= 5) score += 3 + (runRow - 5); runRow = 1 }
      if (grid[j][i] === grid[j - 1][i]) runCol += 1
      else { if (runCol >= 5) score += 3 + (runCol - 5); runCol = 1 }
    }
    if (runRow >= 5) score += 3 + (runRow - 5)
    if (runCol >= 5) score += 3 + (runCol - 5)
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r][c]
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0
  for (const row of grid) for (const cell of row) if (cell) dark += 1
  const pct = (dark * 100) / (n * n)
  score += Math.floor(Math.abs(pct - 50) / 5) * 10
  return score
}

function writeFormat(grid: boolean[][], bits: number) {
  const n = grid.length
  const get = (i: number) => ((bits >> i) & 1) === 1
  // Top-left horizontal & vertical
  for (let i = 0; i <= 5; i += 1) grid[8][i] = get(14 - i)
  grid[8][7] = get(8)
  grid[8][8] = get(7)
  grid[7][8] = get(6)
  for (let i = 0; i <= 5; i += 1) grid[5 - i][8] = get(5 - i)
  // Bottom-left vertical & top-right horizontal
  for (let i = 0; i <= 6; i += 1) grid[n - 1 - i][8] = get(14 - i)
  for (let i = 0; i <= 7; i += 1) grid[8][n - 8 + i] = get(7 - i)
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const spec = VERSIONS.find(v => bytes.length + 2 <= v.dataBytes)
  if (!spec) throw new Error('Link too long for QR code.')

  const bits: number[] = []
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1)
  }
  push(0b0100, 4) // Byte mode
  push(bytes.length, 8)
  for (const b of bytes) push(b, 8)
  const capBits = spec.dataBytes * 8
  push(0, Math.min(4, capBits - bits.length))
  while (bits.length % 8 !== 0) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j]
    data.push(byte)
  }
  let padToggle = true
  while (data.length < spec.dataBytes) {
    data.push(padToggle ? 0xec : 0x11)
    padToggle = !padToggle
  }
  const codewords = [...data, ...rsRemainder(data, spec.ecBytes)]
  const allBits: boolean[] = []
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) allBits.push(((byte >> i) & 1) === 1)
  }

  const n = spec.size
  const base = Array.from({ length: n }, () => new Array<boolean>(n).fill(false))
  const fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false))

  function setFixed(r: number, c: number, val: boolean) {
    if (r < 0 || c < 0 || r >= n || c >= n) return
    base[r][c] = val
    fixed[r][c] = true
  }

  function placeFinder(top: number, left: number) {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6
        const dark = inside && (
          r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)
        )
        setFixed(top + r, left + c, dark)
      }
    }
  }
  placeFinder(0, 0)
  placeFinder(0, n - 7)
  placeFinder(n - 7, 0)

  if (spec.align.length) {
    const center = spec.align[1]
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) {
        const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1
        setFixed(center + r, center + c, dark)
      }
    }
  }

  for (let i = 8; i < n - 8; i += 1) {
    setFixed(6, i, i % 2 === 0)
    setFixed(i, 6, i % 2 === 0)
  }
  setFixed(4 * spec.version + 9, 8, true)

  // Reserve format info cells
  for (let i = 0; i <= 8; i += 1) {
    fixed[8][i] = true
    fixed[i][8] = true
  }
  for (let i = 0; i < 8; i += 1) {
    fixed[8][n - 1 - i] = true
    if (i < 7) fixed[n - 1 - i][8] = true
  }

  // Place data bits in zigzag
  let bitIdx = 0
  let upward = true
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step
      for (let dx = 0; dx <= 1; dx += 1) {
        const c = right - dx
        if (fixed[r][c]) continue
        base[r][c] = bitIdx < allBits.length ? allBits[bitIdx] : false
        bitIdx += 1
      }
    }
    upward = !upward
  }

  let bestGrid = base
  let bestScore = Infinity
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row, r) => row.map((cell, c) => fixed[r][c] ? cell : (maskBit(mask, r, c) ? !cell : cell)))
    writeFormat(candidate, qrFormatBits(mask))
    const score = penalty(candidate)
    if (score < bestScore) {
      bestScore = score
      bestGrid = candidate
    }
  }
  return bestGrid
}
