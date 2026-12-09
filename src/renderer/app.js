// Entry point of the page: opening files (button, Ctrl+O, drag-and-drop, double-click) and the settings panel.
import { ReaderView } from './reader-view.js'

const api = window.api
const $ = id => document.getElementById(id)

let settings = await api.getSettings()

const reader = new ReaderView({
  api,
  onOpenShortcut: () => chooseAndOpen(),
  onDocLoad: doc => watchDrops(doc),
})

async function chooseAndOpen() {
  const file = await api.chooseFile()
  if (file) reader.open(file, settings)
}

$('open').addEventListener('click', chooseAndOpen)
$('welcome-open').addEventListener('click', chooseAndOpen)
api.onOpenPath(file => reader.open(file, settings))

// ---- drag and drop ----

const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files')
let dragDepth = 0

function watchDrops(target) {
  target.addEventListener('dragenter', e => {
    if (!hasFiles(e)) return
    dragDepth++
    $('drop-hint').hidden = false
  })
  target.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1)
    if (!dragDepth) $('drop-hint').hidden = true
  })
  target.addEventListener('dragover', e => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  })
  target.addEventListener('drop', e => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth = 0
    $('drop-hint').hidden = true
    const file = e.dataTransfer.files[0]
    const filePath = file ? api.pathForFile(file) : ''
    if (filePath) reader.open(filePath, settings)
  })
}
watchDrops(document)

// ---- settings ----

function syncSettingsUI() {
  document.documentElement.dataset.theme = settings.theme
  for (const group of document.querySelectorAll('.segmented')) {
    const value = String(settings[group.dataset.setting])
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.value === value))
  }
  $('font').value = settings.font
  $('font-size').value = settings.fontSize
  $('font-size-out').textContent = `${settings.fontSize}%`
  $('line-height').value = settings.lineHeight
  $('line-height-out').textContent = Number(settings.lineHeight).toFixed(1)
}

async function updateSettings(patch) {
  settings = { ...settings, ...patch } // apply at once for a responsive UI
  syncSettingsUI()
  reader.applySettings(settings)
  settings = await api.setSettings(patch)
}

for (const group of document.querySelectorAll('.segmented')) {
  group.addEventListener('click', e => {
    const button = e.target.closest('button[data-value]')
    if (!button) return
    const key = group.dataset.setting
    const value = key === 'columns' ? Number(button.dataset.value) : button.dataset.value
    updateSettings({ [key]: value })
  })
}
$('font').addEventListener('change', e => updateSettings({ font: e.target.value }))
$('font-size').addEventListener('input', e => updateSettings({ fontSize: Number(e.target.value) }))
$('line-height').addEventListener('input', e => updateSettings({ lineHeight: Number(e.target.value) }))

// ---- start ----

syncSettingsUI()
const pending = await api.takePendingOpen()
if (pending) reader.open(pending, settings)
