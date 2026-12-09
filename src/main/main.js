'use strict'
const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, Menu } = require('electron')
const path = require('path')
const fs = require('fs')
const fsp = require('fs/promises')
const { pathToFileURL } = require('url')
const { JsonStore } = require('./store')
const { Positions, makePositionsDefaults } = require('./positions')
const { makeSettingsDefaults, sanitizeSettings } = require('./settings')
const { isDrmProtected } = require('./drm')

// Tests point the app at a throw-away data folder.
if (process.env.EPUBREADER_USER_DATA) app.setPath('userData', process.env.EPUBREADER_USER_DATA)

const isEpubPath = p => typeof p === 'string' && p.toLowerCase().endsWith('.epub')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  start()
}

function start() {
  protocol.registerSchemesAsPrivileged([{
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  }])

  let win = null
  let settings = null
  let positions = null
  let pendingOpen = null // path waiting for the page to be ready
  let rendererReady = false // set when the page asks for pendingOpen, after its listeners exist
  const loaded = new Set() // paths the page has opened: the only ones it may save a position for

  const epubArg = argv => argv.slice(1).find(a => !a.startsWith('-') && isEpubPath(a) && fs.existsSync(a))

  function requestOpen(file) {
    const full = path.resolve(file)
    if (rendererReady && win) win.webContents.send('open-path', full)
    else pendingOpen = full
  }

  app.on('second-instance', (_e, argv) => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
    const file = epubArg(argv)
    if (file) requestOpen(file)
  })

  app.whenReady().then(() => {
    const userData = app.getPath('userData')
    const positionsStore = new JsonStore(path.join(userData, 'positions.json'), makePositionsDefaults)
    positions = new Positions(positionsStore)
    settings = new JsonStore(path.join(userData, 'settings.json'), makeSettingsDefaults)

    registerProtocol()
    registerIpc()
    Menu.setApplicationMenu(null)

    const file = epubArg(process.argv)
    if (file) requestOpen(file)
    win = createWindow()

    app.on('before-quit', () => {
      positionsStore.flush()
      settings.flush()
    })
  })

  app.on('window-all-closed', () => app.quit())

  function registerProtocol() {
    const root = app.getAppPath()
    const mounts = {
      // app://bundle/renderer/... and app://bundle/foliate/...
      renderer: path.join(root, 'src', 'renderer'),
      foliate: path.join(root, 'node_modules', 'foliate-js'),
    }
    protocol.handle('app', req => {
      const url = new URL(req.url)
      if (url.host !== 'bundle') return new Response('not found', { status: 404 })
      const [, mount, ...rest] = decodeURIComponent(url.pathname).split('/')
      const base = mounts[mount]
      if (!base) return new Response('not found', { status: 404 })
      const target = path.resolve(base, rest.join('/'))
      if (!target.startsWith(base + path.sep)) return new Response('forbidden', { status: 403 })
      return net.fetch(pathToFileURL(target).toString())
    })
  }

  function createWindow() {
    const w = new BrowserWindow({
      width: 1200,
      height: 860,
      minWidth: 600,
      minHeight: 480,
      backgroundColor: '#f7f5f0',
      title: 'EPUB Reader',
      // Multi-size .ico (tools/make-icon.js): Windows takes the real 16 px for the title bar, 32 px for the taskbar.
      icon: path.join(app.getAppPath(), 'build', 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    })
    w.webContents.on('will-navigate', e => e.preventDefault())
    w.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url)
      return { action: 'deny' }
    })
    w.loadURL('app://bundle/renderer/index.html')
    return w
  }

  function openExternal(url) {
    try {
      const { protocol: p } = new URL(url)
      if (p === 'http:' || p === 'https:' || p === 'mailto:') shell.openExternal(url)
    } catch { /* invalid URL: ignore */ }
  }

  function registerIpc() {
    ipcMain.handle('book:chooseFile', async () => {
      const res = await dialog.showOpenDialog(win, {
        title: 'פתיחת ספר',
        properties: ['openFile'],
        filters: [{ name: 'EPUB', extensions: ['epub'] }],
      })
      return res.canceled ? null : res.filePaths[0] ?? null
    })

    // Reads a book chosen by the user (dialog, double-click or drag-and-drop).
    ipcMain.handle('book:load', async (_e, file) => {
      if (!isEpubPath(file)) throw new Error('אפשר לפתוח רק קבצי EPUB.')
      const full = path.resolve(file)
      const stat = await fsp.stat(full).catch(() => null)
      if (!stat?.isFile()) throw new Error('הקובץ לא נמצא.')
      let drm = false
      try { drm = await isDrmProtected(full) } catch { /* not a zip: the viewer reports it */ }
      loaded.add(full)
      return {
        path: full,
        name: path.basename(full),
        drm,
        progress: positions.get(full),
        data: drm ? null : await fsp.readFile(full),
      }
    })

    ipcMain.handle('book:savePosition', (_e, file, progress) => {
      if (typeof file === 'string' && loaded.has(file)) positions.set(file, progress)
    })

    ipcMain.handle('settings:get', () => settings.data)

    ipcMain.handle('settings:set', (_e, patch) => {
      Object.assign(settings.data, sanitizeSettings(patch))
      settings.save()
      return settings.data
    })

    ipcMain.handle('app:takePendingOpen', () => {
      rendererReady = true
      const file = pendingOpen
      pendingOpen = null
      return file
    })

    ipcMain.on('app:openExternal', (_e, url) => {
      if (typeof url === 'string') openExternal(url)
    })
  }
}
