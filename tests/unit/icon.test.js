'use strict'
// IT-986: the app icon. These tests fail on a half-transparent halo (the IT-917 round 1 defect), on an .ico that is
// not the script's output, and on missing wiring in the build config.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { SIZES, PIXEL_ART_SIZES, ICO_PATH, drawAll, readIco } = require('../../tools/make-icon')

const ROOT = path.join(__dirname, '..', '..')
const ico = readIco(fs.readFileSync(ICO_PATH))
const bySize = new Map(ico.map(e => [e.size, e]))

const alphaAt = (img, x, y) => img.rgba[(y * img.size + x) * 4 + 3]

/** Bounding box of all pixels with alpha > 0: [x0, y0, x1, y1] inclusive. */
function bbox(img) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1
  for (let y = 0; y < img.size; y++) {
    for (let x = 0; x < img.size; x++) {
      if (alphaAt(img, x, y) > 0) {
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
      }
    }
  }
  return [x0, y0, x1, y1]
}

test('the .ico holds exactly the nine sizes, DIB below 256 and PNG at 256', () => {
  assert.deepEqual(ico.map(e => e.size), SIZES)
  assert.deepEqual(SIZES, [16, 20, 24, 32, 40, 48, 64, 128, 256])
  for (const e of ico) assert.equal(e.format, e.size >= 256 ? 'png' : 'dib', `${e.size} px format`)
})

test('the .ico is exactly what tools/make-icon.js draws (no hand edits)', () => {
  for (const drawn of drawAll()) {
    const stored = bySize.get(drawn.size)
    let diff = 0
    for (let i = 0; i < drawn.rgba.length; i++) if (drawn.rgba[i] !== stored.rgba[i]) diff++
    assert.equal(diff, 0, `${drawn.size} px: ${diff} bytes differ; run "npm run icon"`)
  }
})

test('16, 20 and 24 px are pure pixel art: no half-transparent pixel', () => {
  // The list is fixed here on purpose: taking it from the script would let a script change empty the test.
  const small = [16, 20, 24]
  assert.deepEqual([...PIXEL_ART_SIZES], small, 'the script must draw 16, 20 and 24 px as pixel art')
  for (const size of small) {
    const img = bySize.get(size)
    const bad = []
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const a = alphaAt(img, x, y)
        if (a > 0 && a < 255) bad.push(`(${x},${y})=${a}`)
      }
    }
    assert.deepEqual(bad.slice(0, 10), [], `${size} px has ${bad.length} half-transparent pixels`)
  }
})

test('every size: the outermost row/column on each side is solid (no ghost line, no halo)', () => {
  for (const img of ico) {
    const [x0, y0, x1, y1] = bbox(img)
    const sides = {
      top: Array.from({ length: x1 - x0 + 1 }, (_, i) => alphaAt(img, x0 + i, y0)),
      bottom: Array.from({ length: x1 - x0 + 1 }, (_, i) => alphaAt(img, x0 + i, y1)),
      left: Array.from({ length: y1 - y0 + 1 }, (_, i) => alphaAt(img, x0, y0 + i)),
      right: Array.from({ length: y1 - y0 + 1 }, (_, i) => alphaAt(img, x1, y0 + i)),
    }
    for (const [side, line] of Object.entries(sides)) {
      const visible = line.filter(a => a > 0)
      const solid = visible.filter(a => a === 255).length
      // A ghost line of a few % alpha would be 0% solid. Rounded cover corners leave a few blended pixels at the
      // ends of the top and right lines; everything else is solid.
      assert.ok(solid / visible.length >= 0.8,
        `${img.size} px ${side} edge: only ${solid}/${visible.length} pixels fully opaque`)
    }
  }
})

test('24 to 48 px: the ribbon is only pure red and page white (no pink notch)', () => {
  // IT-986 round 1: at 32-48 px the ribbon is 3-5 px wide, and an antialiased V notch averaged into pink. These
  // pixels are alpha 255, so the alpha tests above cannot see it. The list is fixed here, not taken from the script.
  const RED = [200, 62, 52, 255]
  const WHITE = [255, 255, 255, 255]
  const same = (a, b) => a.every((v, i) => v === b[i])
  for (const size of [24, 32, 40, 48]) {
    const img = bySize.get(size)
    const at = (x, y) => [...img.rgba.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)]
    // The ribbon area is found in the image itself: every pixel that is reddish (red, or red mixed with anything).
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [r, g, b, a] = at(x, y)
        if (a > 0 && r - g >= 40 && r - b >= 40) {
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
        }
      }
    }
    assert.ok(x1 >= x0 + 2, `${size} px: no ribbon found`)
    const bad = []
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!same(at(x, y), RED) && !same(at(x, y), WHITE)) bad.push(`(${x},${y})=${at(x, y).join(',')}`)
      }
    }
    assert.deepEqual(bad.slice(0, 10), [], `${size} px: ${bad.length} ribbon pixels are neither red nor white`)
    // The notch is there: the last row has red at both ends and white between them.
    const last = Array.from({ length: x1 - x0 + 1 }, (_, i) => at(x0 + i, y1))
    assert.ok(same(last[0], RED) && same(last.at(-1), RED), `${size} px: the ribbon tip has no red tails`)
    assert.ok(last.slice(1, -1).every(p => same(p, WHITE)), `${size} px: the ribbon tip has no white notch`)
  }
})

test('every size: the drawing fills most of the canvas and uses the cover blue', () => {
  for (const img of ico) {
    const [x0, y0, x1, y1] = bbox(img)
    assert.ok(x1 - x0 + 1 >= img.size * 0.75 && y1 - y0 + 1 >= img.size * 0.85, `${img.size} px drawing too small`)
    let blue = 0
    for (let i = 0; i < img.rgba.length; i += 4) {
      if (img.rgba[i + 3] === 255 && img.rgba[i] === 47 && img.rgba[i + 1] === 93 && img.rgba[i + 2] === 138) blue++
    }
    assert.ok(blue >= img.size * img.size * 0.25, `${img.size} px: cover blue covers too little`)
  }
})

test('the build config and the window use the icon', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const b = pkg.build
  assert.equal(b.win.icon, 'build/icon.ico')
  assert.equal(b.nsis.installerIcon, 'build/icon.ico')
  assert.equal(b.nsis.uninstallerIcon, 'build/icon.ico')
  // fileAssociations icons are relative to the build resources folder ("build").
  const epub = b.fileAssociations.find(f => f.ext === 'epub')
  assert.equal(epub.icon, 'icon.ico')
  assert.ok(fs.existsSync(path.join(ROOT, b.directories?.buildResources ?? 'build', epub.icon)))
  // Packed into the app so BrowserWindow can load it at runtime.
  assert.ok(b.files.includes('build/icon.ico'))
  const main = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8')
  assert.match(main, /icon: path\.join\(app\.getAppPath\(\), 'build', 'icon\.ico'\)/)
})
