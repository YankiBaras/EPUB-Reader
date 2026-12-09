// End-to-end smoke test: drives the real Electron app with Playwright.
// Usage: npm run test:e2e   (screenshots go to tests/e2e/out)
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { makeFixtures } = require('../fixtures/make-fixtures.js')
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SHOTS = path.join(ROOT, 'tests', 'e2e', 'out')
const electronPath = require('electron')

fs.rmSync(SHOTS, { recursive: true, force: true })
fs.mkdirSync(SHOTS, { recursive: true })
const fx = await makeFixtures()
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'epubreader-e2e-'))
const env = { ...process.env, EPUBREADER_USER_DATA: userData }
const errors = []

async function launch(extraArgs = []) {
  const app = await electron.launch({ executablePath: electronPath, args: [ROOT, ...extraArgs], env })
  const page = await app.firstWindow()
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.setViewportSize({ width: 1200, height: 800 })
  return { app, page }
}

/** Makes the next "Open" dialog return `file` without showing it. */
const answerDialog = (app, file) => app.evaluate(({ dialog }, f) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] })
}, file)

const step = name => console.log(`- ${name}`)
const percent = async page => Number((await page.textContent('#percent')).replace('%', ''))
const waitToc = (page, n, opts) => page.waitForFunction(k => document.querySelectorAll('#toc a').length === k, n, opts)
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) })

// ---- run 1 ----
let { app, page } = await launch()

step('starts on an empty "open a book" screen, no library')
await page.waitForSelector('#welcome:not([hidden])')
assert.equal(await page.isHidden('#footer'), true)
assert.equal(await page.isDisabled('#toc-toggle'), true)
await shot(page, '1-welcome')

step('Open button opens the Hebrew book: title, TOC, chapter label')
await answerDialog(app, fx.files.hebrew)
await page.click('#welcome-open')
await waitToc(page, 5)
await page.waitForFunction(() => document.getElementById('chapter').textContent === 'פרק 1')
assert.equal(await page.textContent('#book-title'), 'ספר בדיקה בעברית')
assert.equal(await page.title(), 'ספר בדיקה בעברית — EPUB Reader')
assert.equal(await page.isHidden('#welcome'), true)
await shot(page, '2-hebrew')

step('arrow left pages forward in an RTL book')
for (let i = 0; i < 4; i++) {
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(350)
}
const afterPaging = await percent(page)
assert.ok(afterPaging > 0, `progress should move, got ${afterPaging}%`)

step('TOC jumps to chapter 4')
await page.click('#toc-toggle')
await page.click('#toc a:has-text("פרק 4")')
await page.waitForFunction(() => document.getElementById('chapter').textContent === 'פרק 4')
assert.ok(await percent(page) > afterPaging)
await shot(page, '3-toc')
await page.keyboard.press('Escape')
assert.equal(await page.isHidden('#toc'), true)

step('settings: dark, bigger font, David, scrolled, then sepia + pages')
await page.click('#settings-toggle')
await page.click('[data-setting="theme"] button[data-value="dark"]')
await page.locator('#font-size').fill('140')
await page.selectOption('#font', 'David')
assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
await page.waitForTimeout(500)
await shot(page, '4-dark')
await page.click('[data-setting="flow"] button[data-value="scrolled"]')
await page.waitForTimeout(500)
await shot(page, '5-scrolled')
await page.click('[data-setting="flow"] button[data-value="paginated"]')
await page.click('[data-setting="theme"] button[data-value="sepia"]')
await page.click('#settings-toggle')
await page.waitForTimeout(1200) // let the position save debounce run
const savedChapter = await page.textContent('#chapter')

step('Ctrl+O opens another book (English, EPUB 2 / NCX)')
await answerDialog(app, fx.files.english)
await page.keyboard.press('Control+o')
await waitToc(page, 3)
assert.equal(await page.textContent('#book-title'), 'An English Test Book')
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(400)
assert.ok(await percent(page) > 0)

step('EPUB 2 Hebrew book with no language/dir: ArrowLeft goes forward, ArrowRight does not at the start')
await answerDialog(app, fx.files.bareHebrew)
await page.click('#open')
await waitToc(page, 3)
await page.waitForTimeout(500)
assert.equal(await page.getAttribute('#progress', 'dir'), 'rtl')
const hebStart = await percent(page)
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(400)
assert.equal(await percent(page), hebStart, 'ArrowRight at the start of a Hebrew book must not advance')
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(400)
}
const hebForward = await percent(page)
assert.ok(hebForward > hebStart, 'ArrowLeft must advance a Hebrew book')
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(400)
assert.ok(await percent(page) < hebForward, 'ArrowRight must go back in a Hebrew book')
assert.equal(await page.evaluate(() =>
  document.querySelector('foliate-view').renderer.getContents()[0].doc.documentElement.dir), 'rtl')
await shot(page, '6-bare-hebrew')

step('English book with a few Hebrew words (<5%) stays left-to-right')
await answerDialog(app, fx.files.mixedEnglish)
await page.click('#open')
await waitToc(page, 3)
await page.waitForTimeout(500)
assert.equal(await page.getAttribute('#progress', 'dir'), 'ltr')
const engStart = await percent(page)
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(400)
assert.equal(await percent(page), engStart, 'ArrowLeft at the start of an English book must not advance')
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(400)
}
assert.ok(await percent(page) > engStart, 'ArrowRight must advance an English book')

step('DRM book: clear message')
await answerDialog(app, fx.files.drm)
await page.click('#open')
await page.waitForSelector('#error:not([hidden])')
assert.match(await page.textContent('#error'), /DRM/)
await shot(page, '7-drm')

step('broken file: clear message, app keeps working')
await answerDialog(app, fx.files.broken)
await page.click('#open')
await page.waitForFunction(() => /פגום/.test(document.getElementById('error').textContent))

step('a non-EPUB path is refused by the main process')
await page.evaluate(f => window.api.loadBook(f).then(() => 'ok', e => e.message), fx.files.notEpub)
  .then(msg => assert.match(msg, /EPUB/))
await app.close()

// ---- run 2: double-click (path on the command line) resumes where we stopped ----
step(`double-click opens the book at the saved place (${savedChapter}), sepia kept`)
;({ app, page } = await launch([fx.files.hebrew]))
await waitToc(page, 5)
await page.waitForFunction(() => document.getElementById('chapter').textContent.length > 0)
assert.equal(await page.textContent('#chapter'), savedChapter)
assert.equal(await page.getAttribute('html', 'data-theme'), 'sepia')
await shot(page, '8-resumed')

step('double-clicking a second file while open reuses the same window')
const second = spawn(electronPath, [ROOT, fx.files.english], { env, stdio: 'ignore' })
await new Promise(resolve => second.once('exit', resolve))
await waitToc(page, 3, { timeout: 15000 })
assert.equal(await page.textContent('#book-title'), 'An English Test Book')
assert.equal(app.windows().length, 1)
await app.close()

const relevant = errors.filter(e => !/zip|central directory|File type not supported|Failed to load resource/i.test(e))
assert.deepEqual(relevant, [], `unexpected page errors:\n${relevant.join('\n')}`)
fs.rmSync(userData, { recursive: true, force: true })
console.log(`\nE2E passed. Screenshots: ${SHOTS}`)
