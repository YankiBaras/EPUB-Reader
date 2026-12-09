'use strict'
// Draws the EPUB Reader icon and writes build/icon.ico (IT-986).
//
//   node tools/make-icon.js                 write build/icon.ico
//   node tools/make-icon.js --preview F.png also write an enlarged preview sheet (white and dark backgrounds)
//
// The design is original: a closed book bound on the RIGHT (as Hebrew books are), a blue cover with title lines
// aligned right, white pages showing at the left and bottom, and a red ribbon marking the reading place.
//
// Every size is drawn on its own pixel grid. All rectangles are half-open spans of WHOLE target pixels
// [x0, x1) x [y0, y1), so no edge can paint a fraction of an extra pixel (the IT-917 round 1 halo).
//  - 16, 20, 24 px: hand-placed pixel art, drawn at 1x: every pixel is fully opaque or fully transparent.
//  - 32 px and up: drawn at 8x and box-averaged. Only the cover's rounded corners blend, plus the ribbon's V
//    notch from 64 px up; straight edges stay solid. Below 64 px the notch is a staircase of whole pixels,
//    because a 3-5 px wide ribbon would average its V into pink (IT-986 round 1).
// The generated .ico is kept in the project, so a build needs nothing extra. To change the icon, change this
// script and run it again; never edit the .ico by hand.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const PIXEL_ART_SIZES = new Set([16, 20, 24])
const SS = 8 // supersampling factor from 32 px up
const SMOOTH_NOTCH_MIN = 64 // the ribbon notch is an antialiased V from this size up, whole-pixel steps below it
const ICO_PATH = path.join(__dirname, '..', 'build', 'icon.ico')

const COLORS = {
  edge: [110, 116, 124, 255], // page block outline
  page: [255, 255, 255, 255],
  cover: [47, 93, 138, 255], // the app's accent (#2f5d8a)
  spine: [30, 64, 99, 255],
  title: [221, 232, 243, 255],
  ribbon: [200, 62, 52, 255],
}

// ---- layout: whole target pixels, half-open spans ----

/** Hand-placed layouts for the pixel-art sizes. */
const SMALL = {
  16: {
    pages: [1, 3, 13, 16], edge: 1,
    cover: [3, 0, 15, 13], spine: 2, radius: 0,
    titles: [[6, 3, 12, 4], [8, 5, 12, 6]],
    ribbon: [9, 12, 11, 15], notch: false,
  },
  20: {
    pages: [1, 4, 16, 20], edge: 1,
    cover: [4, 0, 19, 16], spine: 3, radius: 0,
    titles: [[7, 3, 15, 5], [10, 7, 15, 8]],
    ribbon: [11, 15, 13, 19], notch: false,
  },
  24: {
    pages: [2, 5, 19, 24], edge: 1,
    cover: [5, 0, 23, 19], spine: 3, radius: 0,
    titles: [[8, 4, 19, 6], [11, 8, 19, 9]],
    ribbon: [13, 17, 16, 23], notch: true, // a one-pixel step notch, still pure pixels
  },
}

/** Layout for 32 px and up, from fractions of the size, rounded to whole pixels. */
function largeLayout(s) {
  const p = f => Math.round(f * s)
  const edge = Math.max(1, Math.round(s / 32))
  const line = Math.max(1, Math.round(s * 0.05))
  const coverRight = p(0.90)
  const titleRight = coverRight - p(0.10) - p(0.06)
  return {
    pages: [p(0.08), p(0.14), p(0.76), p(0.96)], edge,
    cover: [p(0.18), p(0.04), coverRight, p(0.84)], spine: p(0.10), radius: Math.max(1, Math.round(s * 0.05)),
    titles: [
      [p(0.34), p(0.20), titleRight, p(0.20) + line],
      [p(0.48), p(0.20) + 2 * line, titleRight, p(0.20) + 3 * line],
    ],
    ribbon: [p(0.52), p(0.76), p(0.62), p(0.92)], notch: true,
  }
}

const layoutFor = size => SMALL[size] ?? largeLayout(size)

// ---- raster ----

class Canvas {
  constructor(size, ss) {
    this.size = size
    this.ss = ss
    this.n = size * ss
    this.px = new Uint8Array(this.n * this.n * 4) // transparent
  }

  set(x, y, color) {
    if (x < 0 || y < 0 || x >= this.n || y >= this.n) return
    this.px.set(color, (y * this.n + x) * 4)
  }

  /** Fills the target-pixel span [x0, x1) x [y0, y1); `inside` can reject subsamples (corners, notches). */
  fill([x0, y0, x1, y1], color, inside = () => true) {
    const s = this.ss
    for (let y = y0 * s; y < y1 * s; y++) {
      for (let x = x0 * s; x < x1 * s; x++) {
        if (inside(x + 0.5, y + 0.5)) this.set(x, y, color)
      }
    }
  }

  /** Box-averages down to the target size (premultiplied, so transparent subsamples add no colour). */
  reduce() {
    const { size, ss, n, px } = this
    if (ss === 1) return px.slice()
    const out = new Uint8Array(size * size * 4)
    const count = ss * ss
    for (let ty = 0; ty < size; ty++) {
      for (let tx = 0; tx < size; tx++) {
        let r = 0, g = 0, b = 0, a = 0
        for (let y = ty * ss; y < (ty + 1) * ss; y++) {
          for (let x = tx * ss; x < (tx + 1) * ss; x++) {
            const i = (y * n + x) * 4
            const al = px[i + 3]
            r += px[i] * al; g += px[i + 1] * al; b += px[i + 2] * al; a += al
          }
        }
        const o = (ty * size + tx) * 4
        if (a > 0) {
          out[o] = Math.round(r / a)
          out[o + 1] = Math.round(g / a)
          out[o + 2] = Math.round(b / a)
          out[o + 3] = Math.round(a / count)
        }
      }
    }
    return out
  }
}

/** Point test for a rectangle (in subsamples) whose chosen corners are rounded with radius r (subsamples). */
function roundedInside([x0, y0, x1, y1], r, corners) {
  return (x, y) => {
    if (r <= 0) return true
    const checks = {
      tl: [x0 + r, y0 + r, x < x0 + r && y < y0 + r],
      tr: [x1 - r, y0 + r, x > x1 - r && y < y0 + r],
      bl: [x0 + r, y1 - r, x < x0 + r && y > y1 - r],
      br: [x1 - r, y1 - r, x > x1 - r && y > y1 - r],
    }
    for (const c of corners) {
      const [cx, cy, inCorner] = checks[c]
      if (inCorner && (x - cx) ** 2 + (y - cy) ** 2 > r * r) return false
    }
    return true
  }
}

/**
 * Draws one size. Returns { size, rgba } with straight (not premultiplied) RGBA, top row first.
 */
function drawIcon(size) {
  const L = layoutFor(size)
  const ss = PIXEL_ART_SIZES.has(size) ? 1 : SS
  const c = new Canvas(size, ss)
  const sub = span => span.map(v => v * ss)

  // Page block: grey outline, white inside.
  c.fill(L.pages, COLORS.edge)
  const [px0, py0, px1, py1] = L.pages
  c.fill([px0 + L.edge, py0 + L.edge, px1 - L.edge, py1 - L.edge], COLORS.page)

  // Cover: the whole cover in the spine colour, then the front part (left of the spine) in the cover colour.
  const r = L.radius * ss
  const [cx0, cy0, cx1, cy1] = L.cover
  c.fill(L.cover, COLORS.spine, roundedInside(sub(L.cover), r, ['tl', 'tr', 'bl', 'br']))
  const front = [cx0, cy0, cx1 - L.spine, cy1]
  c.fill(front, COLORS.cover, roundedInside(sub(front), r, ['tl', 'bl']))

  // Title lines, aligned right (towards the spine): a right-to-left book.
  for (const t of L.titles) c.fill(t, COLORS.title)

  // Ribbon, with a V notch at its lower end. The notch shows the page beneath, so nothing turns transparent.
  c.fill(L.ribbon, COLORS.ribbon)
  if (L.notch) {
    const [rx0, , rx1, ry1] = L.ribbon
    if (size < SMOOTH_NOTCH_MIN) {
      // Below 64 px the ribbon is only 3-5 px wide, so an antialiased V would average into pink. Draw a
      // staircase of whole pixels instead: the last row is white except one red pixel at each side, and each
      // row above is two pixels narrower (width 3 or 4: one step; width 5: two steps).
      for (let k = 0, w = rx1 - rx0 - 2; w > 0; k++, w -= 2) {
        c.fill([rx0 + 1 + k, ry1 - 1 - k, rx1 - 1 - k, ry1 - k], COLORS.page)
      }
    } else {
      const [sx0, , sx1, sy1] = sub(L.ribbon)
      const depth = (sx1 - sx0) / 2
      const midX = (sx0 + sx1) / 2
      // Inside the triangle (sx0, sy1) - (sx1, sy1) - (midX, sy1 - depth): repaint with page white.
      c.fill([rx0, ry1 - Math.ceil(depth / ss), rx1, ry1], COLORS.page,
        (x, y) => y > sy1 - depth + Math.abs(x - midX))
    }
  }
  return { size, rgba: c.reduce() }
}

// ---- encoders ----

const crcChunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body))
  return Buffer.concat([len, body, crc])
}

/** RGBA (top row first) to a PNG file. */
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 6, 0, 0, 0], 8) // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    crcChunk('IHDR', ihdr),
    crcChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    crcChunk('IEND', Buffer.alloc(0)),
  ])
}

/** RGBA to a classic 32-bit icon DIB (BITMAPINFOHEADER, BGRA bottom-up, then the 1-bit AND mask). */
function encodeDib(size, rgba) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // colour + mask
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  const maskStride = Math.ceil(size / 32) * 4
  const mask = Buffer.alloc(maskStride * size)
  for (let y = 0; y < size; y++) {
    const row = size - 1 - y // bottom-up
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const o = (row * size + x) * 4
      pixels[o] = rgba[i + 2]
      pixels[o + 1] = rgba[i + 1]
      pixels[o + 2] = rgba[i]
      pixels[o + 3] = rgba[i + 3]
      if (rgba[i + 3] === 0) mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return Buffer.concat([header, pixels, mask])
}

/** Builds the .ico: DIB images below 256 px (best compatibility), PNG for 256 px. */
function buildIco(images) {
  const data = images.map(({ size, rgba }) => size >= 256 ? encodePng(size, size, rgba) : encodeDib(size, rgba))
  const dir = Buffer.alloc(6 + 16 * images.length)
  dir.writeUInt16LE(0, 0)
  dir.writeUInt16LE(1, 2)
  dir.writeUInt16LE(images.length, 4)
  let offset = dir.length
  images.forEach(({ size }, i) => {
    const e = 6 + 16 * i
    dir[e] = size >= 256 ? 0 : size
    dir[e + 1] = size >= 256 ? 0 : size
    dir.writeUInt16LE(1, e + 4) // planes
    dir.writeUInt16LE(32, e + 6) // bit count
    dir.writeUInt32LE(data[i].length, e + 8)
    dir.writeUInt32LE(offset, e + 12)
    offset += data[i].length
  })
  return Buffer.concat([dir, ...data])
}

// ---- decoder (used by the tests) ----

function decodePng(buf) {
  let pos = 8
  let width = 0, height = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const body = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8 || body[9] !== 6) throw new Error('only 8-bit RGBA PNG is supported')
    }
    if (type === 'IDAT') idat.push(body)
    pos += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * 4
  const out = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    if (f !== 0) throw new Error('only PNG filter 0 is supported')
    raw.copy(out, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1))
  }
  return { width, height, rgba: out }
}

function decodeDib(buf) {
  const width = buf.readInt32LE(4)
  const height = buf.readInt32LE(8) / 2
  if (buf.readUInt16LE(14) !== 32) throw new Error('only 32-bit DIB is supported')
  const rgba = new Uint8Array(width * height * 4)
  for (let row = 0; row < height; row++) {
    const y = height - 1 - row
    for (let x = 0; x < width; x++) {
      const i = 40 + (row * width + x) * 4
      const o = (y * width + x) * 4
      rgba[o] = buf[i + 2]; rgba[o + 1] = buf[i + 1]; rgba[o + 2] = buf[i]; rgba[o + 3] = buf[i + 3]
    }
  }
  return { width, height, rgba }
}

/** Parses an .ico into [{ size, format, rgba }]. */
function readIco(buf) {
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) throw new Error('not an icon file')
  const count = buf.readUInt16LE(4)
  return Array.from({ length: count }, (_, i) => {
    const e = 6 + 16 * i
    const size = buf[e] || 256
    const len = buf.readUInt32LE(e + 8)
    const off = buf.readUInt32LE(e + 12)
    const data = buf.subarray(off, off + len)
    const isPng = data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const img = isPng ? decodePng(data) : decodeDib(data)
    if (img.width !== size || img.height !== size) throw new Error(`entry ${i}: header says ${size}, image is ${img.width}`)
    return { size, format: isPng ? 'png' : 'dib', rgba: img.rgba }
  })
}

// ---- preview ----

/** Enlarged sheet: each size scaled up (nearest neighbour), on white (top) and on dark (bottom). */
function previewSheet(images) {
  const scale = s => (s <= 48 ? 8 : s <= 64 ? 4 : s <= 128 ? 2 : 1)
  const pad = 16
  const cells = images.map(({ size }) => size * scale(size))
  const width = cells.reduce((a, b) => a + b + pad, pad)
  const rowH = Math.max(...cells) + 2 * pad
  const height = rowH * 2
  const out = new Uint8Array(width * height * 4)
  const bgs = [[255, 255, 255], [32, 33, 36]]
  for (let y = 0; y < height; y++) {
    const bg = bgs[y < rowH ? 0 : 1]
    for (let x = 0; x < width; x++) out.set([...bg, 255], (y * width + x) * 4)
  }
  bgs.forEach((bg, band) => {
    let ox = pad
    images.forEach(({ size, rgba }, k) => {
      const k2 = scale(size)
      const oy = band * rowH + pad
      for (let y = 0; y < size * k2; y++) {
        for (let x = 0; x < size * k2; x++) {
          const i = (Math.floor(y / k2) * size + Math.floor(x / k2)) * 4
          const a = rgba[i + 3] / 255
          const o = ((oy + y) * width + ox + x) * 4
          for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.round(rgba[i + ch] * a + bg[ch] * (1 - a))
        }
      }
      ox += cells[k] + pad
    })
  })
  return encodePng(width, height, out)
}

const drawAll = () => SIZES.map(drawIcon)

module.exports = { SIZES, PIXEL_ART_SIZES, ICO_PATH, drawIcon, drawAll, buildIco, readIco, encodePng, previewSheet }

if (require.main === module) {
  const images = drawAll()
  fs.mkdirSync(path.dirname(ICO_PATH), { recursive: true })
  fs.writeFileSync(ICO_PATH, buildIco(images))
  console.log(`wrote ${ICO_PATH}`)
  const i = process.argv.indexOf('--preview')
  if (i > 0 && process.argv[i + 1]) {
    fs.writeFileSync(process.argv[i + 1], previewSheet(images))
    console.log(`wrote ${process.argv[i + 1]}`)
  }
}
