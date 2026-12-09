'use strict'
// Small JSON file store: load once, keep in memory, write atomically (temp file + rename).
const fs = require('fs')
const path = require('path')

class JsonStore {
  /**
   * @param {string} file absolute path of the JSON file
   * @param {() => object} makeDefaults returns a fresh default object
   * @param {number} [delayMs] debounce for save()
   */
  constructor(file, makeDefaults, delayMs = 500) {
    this.file = file
    this.makeDefaults = makeDefaults
    this.delayMs = delayMs
    this.timer = null
    this.data = this.#load()
  }

  #load() {
    const defaults = this.makeDefaults()
    let text
    try {
      text = fs.readFileSync(this.file, 'utf8')
    } catch (err) {
      if (err.code === 'ENOENT') return defaults
      throw err
    }
    try {
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
      return { ...defaults, ...parsed }
    } catch {
      // Keep the broken file for inspection instead of silently overwriting it.
      const backup = `${this.file}.corrupt-${Date.now()}`
      try { fs.renameSync(this.file, backup) } catch { /* ignore */ }
      return defaults
    }
  }

  /** Schedule a debounced write. */
  save() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.delayMs)
  }

  /** Write now (synchronously). Safe to call on quit. */
  flush() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8')
    fs.renameSync(tmp, this.file)
  }
}

module.exports = { JsonStore }
