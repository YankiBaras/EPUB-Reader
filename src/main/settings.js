'use strict'
// Reader settings with validation. Unknown keys and out-of-range values are ignored.

const SCHEMA = {
  theme: { values: ['light', 'sepia', 'dark'], default: 'light' },
  flow: { values: ['paginated', 'scrolled'], default: 'paginated' },
  font: { values: ['book', 'David', 'FrankRuehl', 'Narkisim', 'Arial', 'Segoe UI', 'Georgia'], default: 'book' },
  layout: { values: ['narrow', 'normal', 'wide'], default: 'normal' },
  columns: { values: [1, 2], default: 2 },
  fontSize: { min: 70, max: 220, default: 100 },
  lineHeight: { min: 1, max: 2.6, default: 1.5 },
}

const makeSettingsDefaults = () =>
  Object.fromEntries(Object.entries(SCHEMA).map(([k, s]) => [k, s.default]))

/** Returns only the valid entries of `patch`. */
function sanitizeSettings(patch) {
  const out = {}
  if (!patch || typeof patch !== 'object') return out
  for (const [key, value] of Object.entries(patch)) {
    const rule = SCHEMA[key]
    if (!rule) continue
    if (rule.values) {
      if (rule.values.includes(value)) out[key] = value
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = Math.min(rule.max, Math.max(rule.min, value))
    }
  }
  return out
}

module.exports = { makeSettingsDefaults, sanitizeSettings }
