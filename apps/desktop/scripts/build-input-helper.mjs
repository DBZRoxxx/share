// Compiles native/input-helper/InputHelper.cs into
// resources/input-helper/ShareInputHelper.exe: Share's keyboard helper for
// games run as administrator (see src/main/elevated-input.ts).
//
// Uses the C# compiler of the .NET Framework that ships with every Windows 10/11
// (and the CI runner), so there is nothing to install. The exe gets the app icon
// and "Tavernly" as its description: that is what Windows' confirmation shows.
//
// Not on Windows: skipped (the helper is Windows-only).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native', 'input-helper', 'InputHelper.cs')
const outDir = join(root, 'resources', 'input-helper')
const exe = join(outDir, 'ShareInputHelper.exe')
const work = join(root, 'out', 'input-helper')

if (process.platform !== 'win32') {
  console.log('[input-helper] not on Windows: skipped')
  process.exit(0)
}

const csc = join(
  process.env.WINDIR ?? 'C:\\Windows',
  'Microsoft.NET',
  'Framework64',
  'v4.0.30319',
  'csc.exe',
)
if (!existsSync(csc)) throw new Error(`[input-helper] C# compiler not found: ${csc}`)

// --- icon: build/icon.png → .ico with PNG entries (Windows Vista+) -----------

/** Decodes an 8-bit RGBA, non-interlaced PNG (what scripts/generate-icons.mjs writes). */
function decodePng(buffer) {
  let pos = 8
  let width = 0
  let height = 0
  const idat = []
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos)
    const type = buffer.toString('ascii', pos + 4, pos + 8)
    const data = buffer.subarray(pos + 8, pos + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0)
        throw new Error('[input-helper] icon.png must be 8-bit RGBA, not interlaced')
    } else if (type === 'IDAT') idat.push(data)
    pos += 12 + length
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * 4
  const px = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4] : 0
      const b = y > 0 ? px[(y - 1) * stride + x] : 0
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0
      let value = line[x]
      if (filter === 1) value += a
      else if (filter === 2) value += b
      else if (filter === 3) value += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + x] = value & 0xff
    }
  }
  return { width, height, px }
}

/** Box-filtered downscale, alpha-weighted so edges don't darken. */
function resize({ width, height, px }, size) {
  const out = new Uint8Array(size * size * 4)
  const scale = width / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      const y0 = Math.floor(y * scale)
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * scale))
      const x0 = Math.floor(x * scale)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * scale))
      for (let sy = y0; sy < y1 && sy < height; sy++) {
        for (let sx = x0; sx < x1 && sx < width; sx++) {
          const i = (sy * width + sx) * 4
          const alpha = px[i + 3]
          r += px[i] * alpha
          g += px[i + 1] * alpha
          b += px[i + 2] * alpha
          a += alpha
          n++
        }
      }
      const o = (y * size + x) * 4
      if (a > 0) {
        out[o] = Math.round(r / a)
        out[o + 1] = Math.round(g / a)
        out[o + 2] = Math.round(b / a)
      }
      out[o + 3] = Math.round(a / n)
    }
  }
  return out
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
function encodePng(px, size) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++)
    Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function buildIco(pngFile) {
  const image = decodePng(readFileSync(pngFile))
  const sizes = [256, 64, 48, 32, 24, 16]
  const pngs = sizes.map((size) => encodePng(resize(image, size), size))
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((size, i) => {
    const entry = 6 + 16 * i
    header[entry] = size >= 256 ? 0 : size
    header[entry + 1] = size >= 256 ? 0 : size
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(pngs[i].length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += pngs[i].length
  })
  return Buffer.concat([header, ...pngs])
}

// --- compile -------------------------------------------------------------------

mkdirSync(work, { recursive: true })
mkdirSync(outDir, { recursive: true })
const ico = join(work, 'icon.ico')
writeFileSync(ico, buildIco(join(root, 'build', 'icon.png')))
const manifest = join(work, 'app.manifest')
writeFileSync(
  manifest,
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.0.0.0" name="Share.InputHelper"/>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v2">
    <security><requestedPrivileges xmlns="urn:schemas-microsoft-com:asm.v3">
      <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
    </requestedPrivileges></security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application>
  </compatibility>
</assembly>
`,
)

execFileSync(
  csc,
  [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/platform:anycpu',
    `/out:${exe}`,
    `/win32icon:${ico}`,
    `/win32manifest:${manifest}`,
    '/r:System.Core.dll',
    source,
  ],
  { stdio: 'inherit' },
)
console.log(`[input-helper] ${exe} (${Math.round(readFileSync(exe).length / 1024)} KB)`)
