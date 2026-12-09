# EPUB Reader

A plain EPUB viewer for Windows: open a book and read it. No library, no scanning.

- Open: double-click a `.epub` (after installing), the **פתיחה** button / `Ctrl+O`, or drag a file onto the window.
- Read: arrows / PageUp / PageDown / Space / mouse wheel, table of contents, progress bar.
- Each file reopens at the place you stopped (stored in `%APPDATA%\epub-reader\positions.json`).
- Display: light / sepia / dark, font, size, line spacing, margins, one or two columns, pages or scrolling.
- Hebrew and other right-to-left books page in the right direction.
- DRM-protected books are not supported; the app says so.

Built with Electron and [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT).

## Download and install

1. Download `EPUB-Reader-Setup-<version>.exe` from the
   [latest release](https://github.com/YankiBaras/EPUB-Reader/releases/latest).
2. Run it. The installer is not signed, so Windows SmartScreen may warn: click **More info**, then **Run anyway**.
3. To make it the default app for EPUB files: right-click any `.epub` file, choose **Open with** → **Choose another
   app**, select **EPUB Reader** and tick **Always**.

Installing a newer version over an older one keeps your reading positions and settings. If Explorer still shows the old
icon on `.epub` files after an update, sign out and back in (or run `ie4uinit -show`).

## Development

```powershell
npm install
npm start            # run the app
npm test             # unit tests
npm run test:e2e     # drives the real app, screenshots in tests/e2e/out
npm run dist         # Windows installer in dist/
npm run icon         # regenerate build/icon.ico from tools/make-icon.js
```

The icon is drawn by `tools/make-icon.js`. To change it, edit the script and run `npm run icon`; never edit
`build/icon.ico` by hand (a unit test compares it with the script's output).
