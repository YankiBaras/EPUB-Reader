'use strict'
// Detects DRM-protected EPUBs (META-INF/encryption.xml with a real cipher), so the user gets a clear message
// instead of garbled text. Only the zip central directory and that one entry are read.
const yauzl = require('yauzl')
const { XMLParser } = require('fast-xml-parser')

const MAX_XML_BYTES = 4 * 1024 * 1024

// Font obfuscation is not DRM: books that only use it open normally.
const FONT_OBFUSCATION = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  isArray: name => name === 'EncryptedData',
})

const openZip = file => new Promise((resolve, reject) => {
  yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => err ? reject(err) : resolve(zip))
})

const findEntry = (zip, name) => new Promise((resolve, reject) => {
  zip.on('entry', entry => {
    if (entry.fileName === name) resolve(entry)
    else zip.readEntry()
  })
  zip.once('end', () => resolve(null))
  zip.once('error', reject)
  zip.readEntry()
})

const readEntry = (zip, entry) => new Promise((resolve, reject) => {
  if (entry.uncompressedSize > MAX_XML_BYTES) return reject(new Error('encryption.xml too large'))
  zip.openReadStream(entry, (err, stream) => {
    if (err) return reject(err)
    const chunks = []
    stream.on('data', c => chunks.push(c))
    stream.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    stream.once('error', reject)
  })
})

/**
 * @param {string} file path of the .epub
 * @returns {Promise<boolean>} true when the book is DRM-protected. Throws if the file is not a zip.
 */
async function isDrmProtected(file) {
  const zip = await openZip(file)
  try {
    const entry = await findEntry(zip, 'META-INF/encryption.xml')
    if (!entry) return false
    const xml = parser.parse(await readEntry(zip, entry))
    const data = xml?.encryption?.EncryptedData ?? []
    return data.some(d => !FONT_OBFUSCATION.has(d?.EncryptionMethod?.['@_Algorithm']))
  } finally {
    zip.close()
  }
}

module.exports = { isDrmProtected }
