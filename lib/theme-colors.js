// Single source of truth for brand colours. CommonJS so tailwind.config.js
// can require it; components import it for props that can't take a
// className (icon `color`, ActivityIndicator, Switch tracks, print HTML).
const palette = {
  /** App background. */
  paper: "#F5F3EE",
  surface: "#FFFFFF",
  ink: "#17202B",
  "ink-muted": "#4F5B67",
  line: "#E2DED4",
  "line-strong": "#D6D1C4",
  divider: "#ECE8DF",
  primary: "#1D5446",
  "primary-dark": "#123A30",
  "primary-tint": "#E3EEE9",
  /** Preparation / "needs your attention" panels. */
  "prep-bg": "#FBEBD6",
  "prep-ink": "#5E3307",
  "prep-icon": "#8A4A0B",
  danger: "#A2312A",
  /** Keyboard focus ring. */
  focus: "#B4610E",
};

// Pre-refresh names, kept until every screen has moved to the palette above.
const legacyAliases = {
  "surface-muted": palette.paper,
  available: palette.primary,
  warning: palette["prep-icon"],
};

const colors = { ...palette, ...legacyAliases };

module.exports = { colors };
