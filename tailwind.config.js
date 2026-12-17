const { colors } = require("./lib/theme-colors");
const { fonts, typeScale } = require("./lib/theme-fonts");

const REGULAR = fonts.regular;
const BOLD = fonts.bold;

/** Hit-target and control sizes (px so native and web match exactly). */
const sizes = {
  target: "44px",
  icon: "48px",
  chip: "48px",
  "chip-lg": "56px",
  secondary: "56px",
  button: "60px",
  select: "64px",
  hero: "68px",
  "compact-button": "44px",
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  // Required for NativeWind on web (Expo Router syncs color scheme at runtime).
  darkMode: "class",
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./lib/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  // Atkinson Hyperlegible ships 400 and 700 as separate font files, and
  // Android ignores fontWeight on custom fonts, so weight is chosen by
  // family: `font-sans` and `font-bold` below.
  corePlugins: { fontWeight: false },
  theme: {
    extend: {
      // Defined in lib/theme-colors.js (also used for icon/indicator colours).
      colors,
      fontFamily: {
        sans: [REGULAR],
        bold: [BOLD],
        // Pre-refresh weight classes, mapped until every screen is migrated.
        normal: [REGULAR],
        medium: [BOLD],
        semibold: [BOLD],
        extrabold: [BOLD],
        mono: [BOLD],
      },
      fontSize: Object.fromEntries(
        Object.entries(typeScale).map(([name, [size, lineHeight]]) => [
          name,
          [
            `${size}px`,
            name === "overline"
              ? { lineHeight: `${lineHeight}px`, letterSpacing: "0.6px" }
              : { lineHeight: `${lineHeight}px` },
          ],
        ]),
      ),
      letterSpacing: {
        code: "6px",
      },
      borderRadius: {
        control: "12px",
        field: "14px",
        card: "16px",
        panel: "20px",
        sheet: "24px",
      },
      spacing: sizes,
      minHeight: sizes,
      minWidth: sizes,
      maxWidth: {
        patient: "560px",
      },
    },
  },
  plugins: [],
};
