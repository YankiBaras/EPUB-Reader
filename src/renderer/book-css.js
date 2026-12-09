// CSS injected into every book page, built from the reader settings.

const THEMES = {
  light: { bg: '#ffffff', fg: '#1f1d1a', link: '#2f5d8a', scheme: 'light' },
  sepia: { bg: '#f8f0dc', fg: '#3b2f1e', link: '#8a5a2b', scheme: 'light' },
  dark: { bg: '#1e1f21', fg: '#dedad3', link: '#8fbbe6', scheme: 'dark' },
}

// Margins: gap is the page side margin, maxInline the widest text column.
export const LAYOUTS = {
  narrow: { gap: '4%', maxInline: '900px' },
  normal: { gap: '7%', maxInline: '720px' },
  wide: { gap: '12%', maxInline: '600px' },
}

const quoteFont = name => `"${String(name).replace(/["\\]/g, '')}"`

export function bookCSS(s) {
  const t = THEMES[s.theme] ?? THEMES.light
  // In sepia and dark, books that hard-code black text would be unreadable: force the theme colour.
  const forceColors = s.theme !== 'light'
    ? `body *:not(a):not(svg):not(svg *) { color: inherit !important; background-color: transparent !important; }`
    : ''
  const font = s.font && s.font !== 'book'
    ? `body, body *:not(code):not(pre):not(kbd):not(samp) { font-family: ${quoteFont(s.font)}, serif !important; }`
    : ''
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html { color-scheme: ${t.scheme}; font-size: ${Number(s.fontSize) || 100}% !important; }
    html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
    ${forceColors}
    a:link, a:visited { color: ${t.link} !important; }
    p, li, blockquote, dd { line-height: ${Number(s.lineHeight) || 1.5} !important; }
    ${font}
    pre { white-space: pre-wrap !important; }
    aside[epub|type~="footnote"], aside[epub|type~="endnote"], aside[epub|type~="note"],
    aside[epub|type~="rearnote"] { display: none; }
  `
}
