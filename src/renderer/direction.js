// Decides whether a book reads right-to-left, which sets the paging direction (ArrowLeft = next page).
// foliate-js only uses the EPUB 3 spine attribute page-progression-direction, which EPUB 2 books never have.

/** A book with more than this share of Hebrew letters is Hebrew (Yanki's rule, IT-982). */
export const HEBREW_THRESHOLD = 0.05
/** Enough letters to decide; stop reading sections after this. */
const SAMPLE_LETTERS = 200_000

const HEBREW = /[֐-׿יִ-ﭏ]/gu
const LETTER = /\p{L}/gu

/** Counts letters and Hebrew letters in a string. */
export function countLetters(text) {
  return {
    letters: text.match(LETTER)?.length ?? 0,
    hebrew: text.match(HEBREW)?.length ?? 0,
  }
}

/** True when more than HEBREW_THRESHOLD of the letters are Hebrew. */
export const isHebrew = ({ letters, hebrew }) => letters > 0 && hebrew / letters > HEBREW_THRESHOLD

/** Direction of a BCP 47 language tag ('he', 'ar', 'en-US'...), or null if unknown. */
export function languageDirection(lang) {
  const tag = Array.isArray(lang) ? lang[0] : lang
  if (typeof tag !== 'string' || !tag.trim()) return null
  try {
    const locale = new Intl.Locale(tag.trim())
    return (locale.getTextInfo?.() ?? locale.textInfo)?.direction ?? null
  } catch {
    return null
  }
}

/**
 * Reads the text of the book's sections (in spine order, until enough letters) and counts Hebrew letters.
 * @param {{ sections: Array<{ linear?: string, createDocument?: () => Promise<Document> }> }} book a foliate book
 */
export async function countBookLetters(book) {
  const total = { letters: 0, hebrew: 0 }
  for (const section of book.sections ?? []) {
    if (total.letters >= SAMPLE_LETTERS) break
    if (!section.createDocument) continue
    let doc
    try { doc = await section.createDocument() } catch { continue }
    const { letters, hebrew } = countLetters(doc?.body?.textContent ?? '')
    total.letters += letters
    total.hebrew += hebrew
  }
  return total
}

/**
 * Sets book.dir (and the language when it is missing or not right-to-left) before the book is opened, so that
 * foliate pages and handles the arrows in the right direction.
 * @returns {Promise<'rtl' | 'ltr'>}
 */
export async function applyBookDirection(book) {
  const metadata = (book.metadata ??= {})
  if (isHebrew(await countBookLetters(book))) {
    book.dir = 'rtl'
    if (languageDirection(metadata.language) !== 'rtl') metadata.language = 'he'
    return 'rtl'
  }
  if (book.dir !== 'rtl' && book.dir !== 'ltr') {
    book.dir = languageDirection(metadata.language) === 'rtl' ? 'rtl' : 'ltr'
  }
  return book.dir
}
