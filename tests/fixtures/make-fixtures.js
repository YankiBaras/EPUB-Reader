'use strict'
// Generates small test EPUBs into tests/fixtures/out. Run by the tests; output is not committed.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const yazl = require('yazl')

const OUT = path.join(__dirname, 'out')

/** Solid-colour PNG, enough for a cover. */
function makePng(width, height, [r, g, b]) {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function writeZip(file, entries) {
  return new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile()
    zip.addBuffer(Buffer.from('application/epub+zip'), 'mimetype', { compress: false })
    for (const [name, data] of Object.entries(entries)) zip.addBuffer(Buffer.from(data), name)
    zip.end()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    zip.outputStream.pipe(fs.createWriteStream(file)).on('close', resolve).on('error', reject)
  })
}

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const xhtml = (lang, dir, title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}" dir="${dir}">
<head><title>${title}</title></head>
<body><h1>${title}</h1>${body}</body></html>`

const HEB_PARA = 'בראשית היה הספר פתוח על השולחן, והאור נפל על דפיו בשקט. הקורא הפך דף אחר דף, ושם לב שהשורות זורמות מימין לשמאל בדיוק כמו שצריך. '
const ENG_PARA = 'The quick brown fox jumps over the lazy dog while the reader turns page after page in the quiet evening light. '

const paras = (text, n) => Array.from({ length: n }, (_, i) => `<p>${i + 1}. ${text.repeat(3)}</p>`).join('\n')

async function hebrewBook(file) {
  const chapters = Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 1}`, title: `פרק ${i + 1}` }))
  const entries = {
    'META-INF/container.xml': CONTAINER,
    'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" dir="rtl">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:11111111-1111-1111-1111-111111111111</dc:identifier>
    <dc:title>ספר בדיקה בעברית</dc:title>
    <dc:creator>ישראל ישראלי</dc:creator>
    <dc:language>he</dc:language>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover-img" href="images/cover%20art.png" media-type="image/png" properties="cover-image"/>
    ${chapters.map(c => `<item id="${c.id}" href="text/${c.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine page-progression-direction="rtl">
    ${chapters.map(c => `<itemref idref="${c.id}"/>`).join('\n    ')}
  </spine>
</package>`,
    'OEBPS/nav.xhtml': xhtml('he', 'rtl', 'תוכן', `<nav epub:type="toc"><ol>${chapters.map(c => `<li><a href="text/${c.id}.xhtml">${c.title}</a></li>`).join('')}</ol></nav>`),
    'OEBPS/images/cover art.png': makePng(300, 450, [40, 90, 140]),
  }
  for (const c of chapters) entries[`OEBPS/text/${c.id}.xhtml`] = xhtml('he', 'rtl', c.title, paras(HEB_PARA, 30))
  await writeZip(file, entries)
}

async function englishBook(file) {
  const chapters = Array.from({ length: 3 }, (_, i) => ({ id: `ch${i + 1}`, title: `Chapter ${i + 1}` }))
  await writeZip(file, {
    'META-INF/container.xml': CONTAINER,
    'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?>
<opf:package xmlns:opf="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <opf:metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:22222222-2222-2222-2222-222222222222</dc:identifier>
    <dc:title>An English Test Book</dc:title>
    <dc:creator opf:role="aut">Jane Doe</dc:creator>
    <dc:creator opf:role="aut">John Roe</dc:creator>
    <dc:language>en</dc:language>
    <opf:meta name="cover" content="coverimage"/>
  </opf:metadata>
  <opf:manifest>
    <opf:item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <opf:item id="coverimage" href="cover.png" media-type="image/png"/>
    ${chapters.map(c => `<opf:item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </opf:manifest>
  <opf:spine toc="ncx">${chapters.map(c => `<opf:itemref idref="${c.id}"/>`).join('')}</opf:spine>
</opf:package>`,
    'OEBPS/toc.ncx': `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>An English Test Book</text></docTitle>
<navMap>${chapters.map((c, i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${c.title}</text></navLabel><content src="${c.id}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`,
    'OEBPS/cover.png': makePng(200, 300, [160, 60, 40]),
    ...Object.fromEntries(chapters.map(c => [`OEBPS/${c.id}.xhtml`, xhtml('en', 'ltr', c.title, paras(ENG_PARA, 25))])),
  })
}

/**
 * EPUB 2 with nothing that says "right-to-left": no dc:language, no page-progression-direction, no dir, no CSS.
 * With `english` it is an English book with one Hebrew word per paragraph (well under 5%).
 */
async function bareBook(file, { english = false } = {}) {
  const chapters = Array.from({ length: 3 }, (_, i) => ({ id: `p${i + 1}`, title: english ? `Part ${i + 1}` : `חלק ${i + 1}` }))
  const text = english ? `${ENG_PARA}שלום. ` : HEB_PARA
  const page = c => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${c.title}</title></head>
<body><h1>${c.title}</h1>${paras(text, 25)}</body></html>`
  await writeZip(file, {
    'META-INF/container.xml': CONTAINER,
    'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:3333333${english ? 4 : 3}-3333-3333-3333-333333333333</dc:identifier>
    <dc:title>${english ? 'Mixed English' : 'ספר עברי בלי הגדרות'}</dc:title>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${chapters.map(c => `<item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine toc="ncx">${chapters.map(c => `<itemref idref="${c.id}"/>`).join('')}</spine>
</package>`,
    'OEBPS/toc.ncx': `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>x</text></docTitle>
<navMap>${chapters.map((c, i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${c.title}</text></navLabel><content src="${c.id}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`,
    ...Object.fromEntries(chapters.map(c => [`OEBPS/${c.id}.xhtml`, page(c)])),
  })
}

async function drmBook(file) {
  await writeZip(file, {
    'META-INF/container.xml': CONTAINER,
    'META-INF/encryption.xml': `<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
  <enc:CipherData><enc:CipherReference URI="OEBPS/c1.xhtml"/></enc:CipherData></enc:EncryptedData>
</encryption>`,
    'OEBPS/content.opf': `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>Locked Book</dc:title><dc:language>en</dc:language></metadata>
<manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`,
    'OEBPS/c1.xhtml': 'encrypted-bytes',
  })
}

async function makeFixtures() {
  fs.rmSync(OUT, { recursive: true, force: true })
  const files = {
    hebrew: path.join(OUT, 'hebrew.epub'),
    english: path.join(OUT, 'english.epub'),
    drm: path.join(OUT, 'drm.epub'),
    broken: path.join(OUT, 'broken.epub'),
    notEpub: path.join(OUT, 'notes.txt'),
    bareHebrew: path.join(OUT, 'bare-hebrew.epub'),
    mixedEnglish: path.join(OUT, 'mixed-english.epub'),
  }
  await bareBook(files.bareHebrew)
  await bareBook(files.mixedEnglish, { english: true })
  await hebrewBook(files.hebrew)
  await englishBook(files.english)
  await drmBook(files.drm)
  fs.writeFileSync(files.broken, 'this is not a zip file')
  fs.writeFileSync(files.notEpub, 'plain text')
  return { root: OUT, files }
}

module.exports = { makeFixtures }

if (require.main === module) makeFixtures().then(r => console.log(r))
