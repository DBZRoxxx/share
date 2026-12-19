// Generates the Tavernly app icon (512×512 PNG) with no external dependencies:
// rasterizes the logo's shapes (src/renderer/src/components/logo.tsx, same
// 64-unit coordinates) into an RGBA buffer and encodes a PNG.
//   build/icon.png        installer and exe icon (electron-builder makes the .ico)
//   resources/icon.png    window and tray icon, loaded by the main process
//   src/renderer/src/assets/app-icon.png
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const SIZE = 512
const SS = 4 // supersampling per axis for anti-aliasing

const WOOD = [0x2a, 0x1e, 0x14]
const AMBER = [0xe0, 0xa4, 0x3a]
const INK = [0x2a, 0x1e, 0x10]
const COPPER = [0xb8, 0x69, 0x3a]

// ---- geometry (64-unit space) ----
function insideRoundRect(x, y, x0, y0, w, h, r) {
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r)
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r)
  return x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h && (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

/** Even-odd point-in-polygon. */
function insidePolygon(x, y, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function cubic(p0, p1, p2, p3, steps = 24) {
  const out = []
  for (let s = 1; s <= steps; s++) {
    const t = s / steps
    const u = 1 - t
    out.push([
      u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1],
    ])
  }
  return out
}

// Door: M19 52 V31 A13 13 0 0 1 45 31 V52 Z (the arch is the top half of a circle).
const door = [
  [19, 52],
  [19, 31],
]
for (let s = 1; s <= 48; s++) {
  const a = Math.PI + (Math.PI * s) / 48
  door.push([32 + 13 * Math.cos(a), 31 + 13 * Math.sin(a)])
}
door.push([45, 52])

// Flame: the logo's path, its cubic segments flattened.
const flame = [[32, 49]]
const segments = [
  [
    [27.5, 49],
    [25, 46],
    [25, 42.2],
  ],
  [
    [25, 37.8],
    [29.2, 35.8],
    [29.6, 31],
  ],
  [
    [32.6, 33],
    [34.4, 35.6],
    [34, 38.4],
  ],
  [
    [35.6, 37.4],
    [36.4, 36],
    [36.4, 34.2],
  ],
  [
    [38.8, 36.6],
    [39.5, 39.4],
    [39.5, 42],
  ],
  [
    [39.5, 46],
    [36.4, 49],
    [32, 49],
  ],
]
for (const [c1, c2, end] of segments) flame.push(...cubic(flame.at(-1), c1, c2, end))

/** Threshold line: (13,52.5)→(51,52.5), 3 wide with round caps. */
function onGround(x, y) {
  const sx = Math.min(Math.max(x, 13), 51)
  return (x - sx) ** 2 + (y - 52.5) ** 2 <= 1.5 ** 2
}

function colorAt(x, y) {
  if (!insideRoundRect(x, y, 0, 0, 64, 64, 15)) return null
  if (onGround(x, y)) return COPPER
  if (insidePolygon(x, y, flame)) return INK
  if (insidePolygon(x, y, door)) return AMBER
  return WOOD
}

// ---- raster ----
const px = new Uint8Array(SIZE * SIZE * 4)
for (let py = 0; py < SIZE; py++) {
  for (let pxl = 0; pxl < SIZE; pxl++) {
    let r = 0,
      g = 0,
      b = 0,
      a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const c = colorAt(
          ((pxl + (sx + 0.5) / SS) / SIZE) * 64,
          ((py + (sy + 0.5) / SS) / SIZE) * 64,
        )
        if (!c) continue
        r += c[0]
        g += c[1]
        b += c[2]
        a += 255
      }
    }
    const n = SS * SS
    const i = (py * SIZE + pxl) * 4
    const cover = a / n
    px[i] = cover ? (r / n) * (255 / cover) : 0
    px[i + 1] = cover ? (g / n) * (255 / cover) : 0
    px[i + 2] = cover ? (b / n) * (255 / cover) : 0
    px[i + 3] = cover
  }
}

// ---- PNG ----
function crc32(buf) {
  let c,
    crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  Buffer.from(px.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1)
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
])

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
for (const out of [
  'build/icon.png',
  'resources/icon.png',
  'src/renderer/src/assets/app-icon.png',
]) {
  const file = resolve(root, out)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, png)
  console.log('wrote', out)
}
