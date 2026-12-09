'use strict'
// Remembers the last reading position per file, like a PDF viewer does. No library, just a small map
// keyed by a hash of the file path, capped so it never grows without bound.
const path = require('path')
const crypto = require('crypto')

const MAX_ENTRIES = 1000

const fileKey = file => crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 20)

const makePositionsDefaults = () => ({ version: 1, positions: {} })

class Positions {
  /** @param {import('./store').JsonStore} store */
  constructor(store) {
    this.store = store
  }

  get(file) {
    return this.store.data.positions[fileKey(file)] ?? null
  }

  set(file, progress) {
    if (!progress || typeof progress.cfi !== 'string' || !progress.cfi) return
    const fraction = Number(progress.fraction)
    const positions = this.store.data.positions
    positions[fileKey(file)] = {
      cfi: progress.cfi.slice(0, 4096),
      fraction: Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0,
      updatedAt: Date.now(),
    }
    const keys = Object.keys(positions)
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => positions[a].updatedAt - positions[b].updatedAt)
      for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete positions[k]
    }
    this.store.save()
  }
}

module.exports = { Positions, makePositionsDefaults, fileKey, MAX_ENTRIES }
