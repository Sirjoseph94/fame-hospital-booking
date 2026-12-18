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

// Admin console only: patient and doctor screens never use these, so admin
// chips and chrome can change without touching the shared StatusChip.
const admin = {
  "admin-sidebar": "#17202B",
  "admin-sidebar-active": "#26313E",
  "admin-sidebar-ink": "#DDE3E8",
  "admin-sidebar-muted": "#B8C2CC",
  "admin-banner-success": palette["primary-tint"],
  "admin-banner-error": "#F6DEDB",
  // Chip background / text pairs.
  "admin-chip-booked-bg": palette.divider,
  "admin-chip-booked-ink": palette["ink-muted"],
  "admin-chip-waiting-bg": palette["prep-bg"],
  "admin-chip-waiting-ink": palette["prep-ink"],
  "admin-chip-with-doctor-bg": palette.primary,
  "admin-chip-with-doctor-ink": palette.surface,
  "admin-chip-seen-bg": palette["primary-tint"],
  "admin-chip-seen-ink": palette["primary-dark"],
  "admin-chip-no-show-bg": "#F6DEDB",
  "admin-chip-no-show-ink": "#7E241F",
  "admin-chip-cancelled-bg": palette.paper,
  "admin-chip-cancelled-ink": palette["ink-muted"],
  "admin-chip-waitlist-bg": "#E4E9F2",
  "admin-chip-waitlist-ink": "#24395E",
  "admin-chip-doctor-bg": palette["primary-tint"],
  "admin-chip-doctor-ink": palette["primary-dark"],
  "admin-chip-admin-bg": "#E4E9F2",
  "admin-chip-admin-ink": "#24395E",
  "admin-chip-patient-bg": palette.divider,
  "admin-chip-patient-ink": palette.ink,
};

// Pre-refresh names, kept until every screen has moved to the palette above.
const legacyAliases = {
  "surface-muted": palette.paper,
  available: palette.primary,
  warning: palette["prep-icon"],
};

const colors = { ...palette, ...admin, ...legacyAliases };

module.exports = { colors };
