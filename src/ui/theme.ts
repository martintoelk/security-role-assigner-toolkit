import { createDarkTheme, createLightTheme, type BrandVariants, type Theme } from "@fluentui/react-components";

/**
 * The shared look of all add-ons. Generated from the design system, so change it there and not here.
 * Fluent's own controls and addon.css get the same values: Fluent writes every key of a theme as a CSS variable.
 */
const LIGHT = {
    "ground": "#f3f6f6",
    "surface": "#ffffff",
    "header": "#e8eeee",
    "line": "#d3dcdc",
    "line-strong": "#768789",
    "ink": "#16282b",
    "ink-muted": "#4d6063",
    "accent": "#0b6970",
    "accent-hover": "#085459",
    "on-accent": "#ffffff",
    "accent-tint": "#dcefef",
    "bar": "#12353a",
    "bar-production": "#701a20",
    "on-bar": "#ffffff",
    "on-bar-muted": "#c9d9db",
    "on-bar-button": "#12353a",
    "gain": "#1d5a9e",
    "gain-tint": "#e3edf9",
    "loss": "#9c3f0a",
    "loss-tint": "#fbeadf",
    "warning": "#5e4200",
    "warning-tint": "#fff1cc",
    "error": "#a0252b",
    "error-tint": "#fbe6e6",
    "done": "#1a663a",
    "done-tint": "#e0f2e6"
};
const DARK: typeof LIGHT = {
    "ground": "#1b2123",
    "surface": "#232b2d",
    "header": "#2c3638",
    "line": "#3d494b",
    "line-strong": "#869799",
    "ink": "#eef3f3",
    "ink-muted": "#a9b8ba",
    "accent": "#63c3c9",
    "accent-hover": "#7fd3d8",
    "on-accent": "#0b2326",
    "accent-tint": "#1c4145",
    "bar": "#0c4a51",
    "bar-production": "#7d2028",
    "on-bar": "#ffffff",
    "on-bar-muted": "#cfdfe1",
    "on-bar-button": "#0c3338",
    "gain": "#93bdf4",
    "gain-tint": "#203552",
    "loss": "#f4ac82",
    "loss-tint": "#4a2c1c",
    "warning": "#f7dc96",
    "warning-tint": "#43340f",
    "error": "#f7a3a3",
    "error-tint": "#4a2023",
    "done": "#8ad6a4",
    "done-tint": "#1b3d29"
};

const BRAND: BrandVariants = { 10: "#021314", 20: "#06282a", 30: "#073b3f", 40: "#074a4f", 50: "#085459", 60: "#0a6066", 70: "#0a656b", 80: "#0b6970", 90: "#2b7d83", 100: "#468f95", 110: "#61a2a7", 120: "#7cb4b8", 130: "#97c6c9", 140: "#b3d8da", 150: "#cfe8e9", 160: "#dcefef" };

const make = (base: Theme, c: typeof LIGHT) => ({
    ...base,
    ...c,
    "row-height": "24px", "control-height": "28px", "bar-control-height": "34px", "toolbar-height": "44px", "bar-height": "60px",
    "space-1": "4px", "space-2": "8px", "space-3": "12px", "space-4": "16px", "space-6": "24px",
    "radius-control": "4px", "radius-dialog": "8px",
    "font-ui": '"Segoe UI", system-ui, sans-serif',
    fontFamilyBase: '"Segoe UI", system-ui, sans-serif',
    fontSizeBase200: "13px", lineHeightBase200: "18px", fontSizeBase300: "13px", lineHeightBase300: "18px", fontSizeBase500: "18px", lineHeightBase500: "24px",
    colorNeutralBackground1: c.surface, colorNeutralBackground2: c.ground, colorNeutralBackground3: c.header,
    colorNeutralForeground1: c.ink, colorNeutralForeground2: c.ink, colorNeutralForeground3: c["ink-muted"], colorNeutralForeground4: c["ink-muted"],
    colorNeutralStroke1: c["line-strong"], colorNeutralStroke2: c.line, colorNeutralStroke3: c.line, colorNeutralStrokeAccessible: c["line-strong"],
    colorBrandBackground: c.accent, colorBrandBackgroundHover: c["accent-hover"], colorBrandBackgroundPressed: c["accent-hover"], colorBrandBackground2: c["accent-tint"],
    colorNeutralForegroundOnBrand: c["on-accent"], colorNeutralForegroundInverted: c["on-accent"],
    colorCompoundBrandBackground: c.accent, colorCompoundBrandBackgroundHover: c["accent-hover"], colorCompoundBrandStroke: c.accent, colorCompoundBrandStrokeHover: c["accent-hover"], colorCompoundBrandForeground1: c.accent,
    colorBrandStroke1: c.accent, colorBrandForeground1: c.accent, colorBrandForegroundLink: c.accent, colorStrokeFocus2: c.accent,
    borderRadiusMedium: "4px", borderRadiusXLarge: "8px",
});

export const themes = { light: make(createLightTheme(BRAND), LIGHT), dark: make(createDarkTheme(BRAND), DARK) };
