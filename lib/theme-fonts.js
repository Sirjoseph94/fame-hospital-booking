// Font family names (as registered by useFonts in app/_layout.tsx) and the
// type scale. CommonJS so tailwind.config.js can require it; JS uses it where
// a className can't reach (native stack header titles, tab bar labels).
const fonts = {
  regular: "AtkinsonHyperlegible_400Regular",
  bold: "AtkinsonHyperlegible_700Bold",
};

/** [fontSize, lineHeight] in px. */
const typeScale = {
  display: [32, 40],
  title: [28, 36],
  "sheet-title": [24, 32],
  "body-lg": [18, 26],
  body: [16, 24],
  "body-compact": [15, 22],
  caption: [14, 20],
  overline: [14, 20],
  ticket: [64, 72],
  // Admin console only. Secondary text reuses caption / body-compact.
  "admin-title": [34, 42],
  "admin-section": [22, 28],
  /** Table headers: uppercase, 0.04em tracking. */
  "admin-header": [13, 18],
  "admin-chip": [13, 18],
};

module.exports = { fonts, typeScale };
