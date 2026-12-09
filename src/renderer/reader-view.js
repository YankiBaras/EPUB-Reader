// The reader: wraps a foliate-js <foliate-view>, the TOC, the footer progress and input handling.
import { makeBook } from '../foliate/view.js'
import { bookCSS, LAYOUTS } from './book-css.js'
import { applyBookDirection } from './direction.js'

const $ = id => document.getElementById(id)
const SAVE_DELAY_MS = 800
const WHEEL_GAP_MS = 250

const isFormField = target =>
  target instanceof Element && target.closest('input, select, textarea, [contenteditable="true"]')

export class ReaderView {
  /**
   * @param {object} deps
   * @param {object} deps.api the preload bridge
   * @param {() => void} deps.onOpenShortcut Ctrl+O pressed (also inside the book)
   * @param {(doc: Document) => void} deps.onDocLoad called for each loaded book page
   */
  constructor({ api, onOpenShortcut, onDocLoad }) {
    this.api = api
    this.onOpenShortcut = onOpenShortcut
    this.onDocLoadHook = onDocLoad
    this.view = null
    this.file = null
    this.settings = null
    this.location = null
    this.saveTimer = null
    this.lastWheel = 0
    this.seeking = false
    this.openToken = 0

    $('toc-toggle').addEventListener('click', () => this.#togglePanel('toc'))
    $('settings-toggle').addEventListener('click', () => this.#togglePanel('settings'))

    const slider = $('progress')
    slider.addEventListener('pointerdown', () => { this.seeking = true })
    slider.addEventListener('change', () => {
      this.seeking = false
      this.view?.goToFraction(Number(slider.value) / 1000)
    })

    document.addEventListener('keydown', e => this.#onKey(e))
    $('viewer').addEventListener('wheel', e => this.#onWheel(e), { passive: false })
  }

  /** Opens the .epub at `file` (an absolute path). */
  async open(file, settings) {
    const token = ++this.openToken
    this.settings = settings
    this.#showError(null)
    let book
    try {
      book = await this.api.loadBook(file)
    } catch (err) {
      if (token === this.openToken) this.#showError(`לא הצלחנו לפתוח את הקובץ. ${cleanIpcError(err)}`)
      return
    }
    if (token !== this.openToken) return
    this.close()
    this.#setTitle(book.name.replace(/\.epub$/i, ''))

    if (book.drm) {
      this.#showError('הספר מוגן בהגנת העתקה (DRM) ולכן אי אפשר לפתוח אותו כאן.')
      return
    }

    try {
      const view = document.createElement('foliate-view')
      this.view = view
      this.file = book.path
      $('welcome').hidden = true
      $('viewer').append(view)
      view.addEventListener('relocate', e => this.#onRelocate(e.detail))
      view.addEventListener('load', e => this.#onDocLoad(e.detail.doc))
      view.addEventListener('external-link', e => {
        e.preventDefault()
        this.api.openExternal(e.detail.a.href)
      })
      const ebook = await makeBook(new File([book.data], book.name, { type: 'application/epub+zip' }))
      const dir = await applyBookDirection(ebook)
      if (token !== this.openToken) return
      $('progress').dir = dir // the bar fills in reading direction
      await view.open(ebook)
      if (token !== this.openToken) return
      const title = formatTitle(view.book.metadata?.title)
      if (title) this.#setTitle(title)
      this.applySettings(settings)
      this.#buildToc(view.book.toc ?? [])
      $('footer').hidden = false
      const cfi = book.progress?.cfi
      await view.init({ lastLocation: cfi, showTextStart: !cfi })
      view.focus()
    } catch (err) {
      if (token !== this.openToken) return
      console.error(err)
      this.close()
      this.#showError('לא הצלחנו לפתוח את הספר. ייתכן שהקובץ פגום או שאינו EPUB תקין.')
    }
  }

  /** Saves the position and removes the current book. */
  close() {
    this.#flushSave()
    if (this.view) {
      this.view.close()
      this.view.remove()
    }
    this.view = null
    this.file = null
    this.location = null
    this.#setTitle('')
    this.#closePanel('toc')
    $('toc').replaceChildren()
    $('toc-toggle').disabled = true
    $('footer').hidden = true
    $('chapter').textContent = ''
    $('percent').textContent = '0%'
    $('progress').value = 0
    $('progress').dir = 'rtl'
    $('welcome').hidden = false
  }

  applySettings(settings) {
    this.settings = settings
    const renderer = this.view?.renderer
    if (!renderer) return
    const layout = LAYOUTS[settings.layout] ?? LAYOUTS.normal
    renderer.setAttribute('flow', settings.flow)
    renderer.setAttribute('gap', layout.gap)
    renderer.setAttribute('max-inline-size', layout.maxInline)
    renderer.setAttribute('max-column-count', String(settings.columns))
    renderer.setStyles?.(bookCSS(settings))
  }

  #setTitle(title) {
    $('book-title').textContent = title
    document.title = title ? `${title} — EPUB Reader` : 'EPUB Reader'
  }

  #showError(message) {
    const box = $('error')
    box.hidden = !message
    box.textContent = message ?? ''
    if (message) $('welcome').hidden = true
    else if (!this.view) $('welcome').hidden = false
  }

  #togglePanel(name) {
    const panel = $(name)
    const open = panel.hidden
    panel.hidden = !open
    $(`${name}-toggle`).setAttribute('aria-expanded', String(open))
    if (open && name === 'toc') panel.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' })
  }

  #closePanel(name) {
    if ($(name).hidden) return false
    $(name).hidden = true
    $(`${name}-toggle`).setAttribute('aria-expanded', 'false')
    return true
  }

  #buildToc(items) {
    const build = list => {
      const ol = document.createElement('ol')
      for (const item of list) {
        const li = document.createElement('li')
        const a = document.createElement('a')
        a.href = '#'
        a.textContent = item.label?.trim() || '—'
        a.dir = 'auto'
        a.dataset.href = item.href ?? ''
        a.addEventListener('click', e => {
          e.preventDefault()
          if (item.href) this.view?.goTo(item.href)
        })
        li.append(a)
        if (item.subitems?.length) li.append(build(item.subitems))
        ol.append(li)
      }
      return ol
    }
    $('toc').replaceChildren(build(items))
    $('toc-toggle').disabled = items.length === 0
  }

  #onRelocate(detail) {
    this.location = detail
    const fraction = detail.fraction ?? 0
    $('percent').textContent = `${Math.round(fraction * 100)}%`
    if (!this.seeking) $('progress').value = Math.round(fraction * 1000)
    $('chapter').textContent = detail.tocItem?.label?.trim() ?? ''
    const href = detail.tocItem?.href
    for (const a of $('toc').querySelectorAll('a')) {
      a.setAttribute('aria-current', String(Boolean(href) && a.dataset.href === href))
    }
    this.#scheduleSave()
  }

  #onDocLoad(doc) {
    doc.addEventListener('keydown', e => this.#onKey(e))
    doc.addEventListener('wheel', e => this.#onWheel(e), { passive: false })
    this.onDocLoadHook?.(doc)
  }

  #onKey(e) {
    if (e.defaultPrevented) return
    if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'o') {
      e.preventDefault()
      this.onOpenShortcut()
      return
    }
    if (e.key === 'Escape') {
      if (this.#closePanel('settings') || this.#closePanel('toc')) e.preventDefault()
      return
    }
    if (!this.view || e.altKey || e.ctrlKey || e.metaKey || isFormField(e.target)) return
    // In scrolled mode let the keys scroll natively.
    if (this.settings?.flow === 'scrolled') return
    const actions = {
      ArrowLeft: () => this.view.goLeft(),
      ArrowRight: () => this.view.goRight(),
      PageDown: () => this.view.next(),
      PageUp: () => this.view.prev(),
      ' ': () => (e.shiftKey ? this.view.prev() : this.view.next()),
    }
    const action = actions[e.key]
    if (!action) return
    e.preventDefault()
    action()
  }

  #onWheel(e) {
    if (!this.view || this.settings?.flow === 'scrolled' || e.ctrlKey) return
    e.preventDefault()
    const now = Date.now()
    if (now - this.lastWheel < WHEEL_GAP_MS || Math.abs(e.deltaY) < 2) return
    this.lastWheel = now
    if (e.deltaY > 0) this.view.next()
    else this.view.prev()
  }

  #scheduleSave() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.#flushSave(), SAVE_DELAY_MS)
  }

  #flushSave() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (!this.file || !this.location?.cfi) return
    this.api.savePosition(this.file, { cfi: this.location.cfi, fraction: this.location.fraction ?? 0 })
  }
}

/** foliate gives the title as a string or as a language map. */
function formatTitle(title) {
  if (!title) return ''
  if (typeof title === 'string') return title
  return Object.values(title)[0] ?? ''
}

/** Electron prefixes errors thrown in the main process; keep only the message. */
function cleanIpcError(err) {
  return String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
