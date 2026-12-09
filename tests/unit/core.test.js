'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { makeFixtures } = require('../fixtures/make-fixtures')
const { isDrmProtected } = require('../../src/main/drm')
const { JsonStore } = require('../../src/main/store')
const { Positions, makePositionsDefaults, MAX_ENTRIES } = require('../../src/main/positions')
const { sanitizeSettings, makeSettingsDefaults } = require('../../src/main/settings')

let fx
test.before(async () => { fx = await makeFixtures() })

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'epubreader-test-'))

test('DRM: real encryption is detected, normal books are not', async () => {
  assert.equal(await isDrmProtected(fx.files.drm), true)
  assert.equal(await isDrmProtected(fx.files.hebrew), false)
  assert.equal(await isDrmProtected(fx.files.english), false)
})

test('DRM check rejects a file that is not a zip', async () => {
  await assert.rejects(isDrmProtected(fx.files.broken))
})

test('positions: saved per file, case-insensitive path, clamped, invalid input ignored, survives reload', () => {
  const dir = tmpDir()
  const file = path.join(dir, 'positions.json')
  const store = new JsonStore(file, makePositionsDefaults)
  const pos = new Positions(store)
  assert.equal(pos.get('C:\\Books\\a.epub'), null)

  pos.set('C:\\Books\\a.epub', { cfi: 'epubcfi(/6/4!/4/2)', fraction: 3 })
  assert.equal(pos.get('c:\\books\\A.epub').cfi, 'epubcfi(/6/4!/4/2)')
  assert.equal(pos.get('C:\\Books\\a.epub').fraction, 1)

  pos.set('C:\\Books\\a.epub', { cfi: 42 })
  pos.set('C:\\Books\\a.epub', null)
  assert.equal(pos.get('C:\\Books\\a.epub').cfi, 'epubcfi(/6/4!/4/2)')

  store.flush()
  const reloaded = new Positions(new JsonStore(file, makePositionsDefaults))
  assert.equal(reloaded.get('C:\\Books\\a.epub').cfi, 'epubcfi(/6/4!/4/2)')
})

test('positions: the oldest entries are dropped past the cap', () => {
  const store = new JsonStore(path.join(tmpDir(), 'positions.json'), makePositionsDefaults, 60_000)
  const pos = new Positions(store)
  const realNow = Date.now
  let t = 1
  Date.now = () => t++
  try {
    for (let i = 0; i <= MAX_ENTRIES; i++) pos.set(`C:\\b\\${i}.epub`, { cfi: `epubcfi(/${i})`, fraction: 0 })
  } finally {
    Date.now = realNow
    clearTimeout(store.timer)
  }
  assert.equal(Object.keys(store.data.positions).length, MAX_ENTRIES)
  assert.equal(pos.get('C:\\b\\0.epub'), null)
  assert.ok(pos.get(`C:\\b\\${MAX_ENTRIES}.epub`))
})

test('store keeps a corrupt file aside and starts from defaults', () => {
  const dir = tmpDir()
  const file = path.join(dir, 'settings.json')
  fs.writeFileSync(file, '{ not json')
  const store = new JsonStore(file, makeSettingsDefaults)
  assert.equal(store.data.theme, 'light')
  assert.ok(fs.readdirSync(dir).some(n => n.startsWith('settings.json.corrupt-')))
})

test('direction: more than 5% Hebrew letters means right-to-left', async () => {
  const { countLetters, isHebrew, languageDirection, applyBookDirection } = await import('../../src/renderer/direction.js')
  assert.deepEqual(countLetters('שלום world 123!'), { letters: 9, hebrew: 4 })
  // 5 of 100 letters is exactly 5%: not "more than", so not Hebrew; 6 of 100 is.
  assert.equal(isHebrew({ letters: 100, hebrew: 5 }), false)
  assert.equal(isHebrew({ letters: 100, hebrew: 6 }), true)
  assert.equal(isHebrew({ letters: 0, hebrew: 0 }), false)

  assert.equal(languageDirection('he'), 'rtl')
  assert.equal(languageDirection(['ar-EG']), 'rtl')
  assert.equal(languageDirection('en'), 'ltr')
  assert.equal(languageDirection(''), null)
  assert.equal(languageDirection('not a tag!'), null)

  const doc = text => ({ createDocument: async () => ({ body: { textContent: text } }) })
  const hebrewNoMeta = { metadata: {}, sections: [doc('בראשית ברא אלהים את השמים'), doc('and some English')] }
  assert.equal(await applyBookDirection(hebrewNoMeta), 'rtl')
  assert.equal(hebrewNoMeta.dir, 'rtl')
  assert.equal(hebrewNoMeta.metadata.language, 'he')

  const hebrewTaggedEnglish = { dir: 'ltr', metadata: { language: 'en' }, sections: [doc('שלום עולם')] }
  assert.equal(await applyBookDirection(hebrewTaggedEnglish), 'rtl', 'Hebrew text wins over wrong metadata')

  const english = { metadata: { language: 'en' }, sections: [doc(`${'word '.repeat(200)}שלום`)] }
  assert.equal(await applyBookDirection(english), 'ltr')

  const arabicEpub2 = { metadata: { language: 'ar' }, sections: [doc('مرحبا بالعالم')] }
  assert.equal(await applyBookDirection(arabicEpub2), 'rtl', 'EPUB 2 RTL language without spine attribute')

  const brokenSection = { metadata: {}, sections: [{ createDocument: async () => { throw new Error('x') } }, doc('שלום')] }
  assert.equal(await applyBookDirection(brokenSection), 'rtl')
})

test('settings are validated and clamped', () => {
  assert.deepEqual(
    sanitizeSettings({ theme: 'dark', fontSize: 999, font: 'Comic Sans', columns: 1, evil: 'x', lineHeight: 'big' }),
    { theme: 'dark', fontSize: 220, columns: 1 },
  )
  assert.deepEqual(sanitizeSettings(null), {})
})
