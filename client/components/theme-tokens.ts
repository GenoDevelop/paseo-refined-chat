import { Platform } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  DEFAULT_PREFERENCES,
  type EnhancerPreferences,
  type MonoFontPreference,
  type UiFontPreference,
  paletteHex,
  PALETTE,
} from "../preferences";

export type PluginSurfaceColors = PluginTheme["colors"];

/**
 * Corner rounding, in three tiers: outer card, inner block, small chip. Each
 * tier steps down so a block nested in a card reads as inside it rather than
 * as a second card. Components reference these rather than literals, so the
 * tier a surface belongs to is stated once and stays consistent.
 */
export const radius = { card: 12, block: 8, chip: 5 } as const;
export const spacing = { xs: 4, sm: 8, card: 12, section: 16 } as const;
export const cardMetrics = { minHeaderHeight: Platform.OS === "web" ? 34 : 44, longBody: 280, caption: 11 } as const;

/**
 * One family name per stack, never a comma-separated CSS list. React Native's
 * `fontFamily` takes a single family; a list is not parsed and the whole
 * declaration is dropped, which silently leaves every surface on the host
 * default. Fallbacks live in the `@font-face` `src` chain instead, so these
 * names always resolve to something.
 */
export const fontMono = "OMP Iosevka";

/**
 * The ligature cut of Iosevka, used only inside code blocks. Terminal output,
 * diffs and paths stay on `fontMono`: a shaped `->` or `=>` stops matching the
 * bytes it stands for, which is wrong for a log line or a patch.
 */
export const fontCode = "OMP Iosevka Code";
export const fontUi = "OMP Inter";

/**
 * Paseo's own Code font (Settings → Appearance → Fonts). The host publishes its
 * theme as CSS variables on web and desktop, so the `var()` follows the setting
 * live; the fallback is Paseo's default stack. React Native Web passes
 * `fontFamily` through as raw CSS, which is why a `var()` and a list are valid
 * here. Native has no CSS, so it gets the platform monospace.
 */
const hostMonoFont =
  Platform.OS === "web"
    ? "var(--fontFamily-mono, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace)"
    : Platform.select({ ios: "Menlo", default: "monospace" });

/**
 * The monospace family for the chosen setting. A named family comes first and
 * Paseo's stack follows, so a name that is not installed still renders as code.
 */
export function monoFamily(monoFont: MonoFontPreference, custom: string): string | undefined {
  if (monoFont === "paseo") return hostMonoFont;
  if (monoFont === "custom" && custom !== "") {
    return Platform.OS === "web" ? `"${custom}", ${hostMonoFont}` : custom;
  }
  return Platform.OS === "web" ? undefined : hostMonoFont;
}

/** The family a React Native style takes for the chosen interface font. */
export const uiFontFamily = (uiFont: UiFontPreference): string =>
  Platform.OS === "android" ? "sans-serif" : Platform.OS !== "web" || uiFont === "system" ? "System" : fontUi;

/**
 * The same choice as a CSS stack, for the few elements built outside React.
 * React Native Web resolves `System` to the platform stack itself, but a raw
 * `font-family: System` matches nothing and drops to the browser default, and
 * the host's own font rule does not reach these elements either.
 */
export const domFontStack = (family: string): string =>
  family === "System"
    ? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
    : `"${family}", system-ui, sans-serif`;

export interface ExtendedThemeTokens {
  isDark: boolean;
  fontMono: string;
  fontCode: string;
  fontUi: string;

  /** Per-area font multipliers; 1 = 100%. */
  scales: Readonly<Record<"reply" | "tool" | "code", number>>;
  /** Line-height multiplier for markdown in replies; 1 = 100%. */
  replySpacing: number;
  /**
   * Scale typography in the chosen area. Defaults to tool UI for legacy
   * callouts; Markdown uses the reply scale and code surfaces pass "code".
   * Two decimal places preserve fractional percentages without pixel drift.
   */
  fs(base: number, area?: "reply" | "tool" | "code"): number;

  // Surfaces
  surface0: string;
  surface1: string;
  surface2: string;
  surfaceCode: string;
  // Translucent variants, for surfaces that blur what sits behind them.
  surfaceGlass: string;
  surfaceCodeGlass: string;

  // Foreground
  foreground: string;
  foregroundMuted: string;
  foregroundSubtle: string;

  // Accent: primary action, selection, and running state only
  accent: string;
  /** Bold text in a reply: the text colour unless the reader picked another. */
  strong: string;
  /** The wash behind a `==mark==`. */
  markBackground: string;
  accentForeground: string;
  accentBg: string;
  // The authored turn sits on a raised theme surface, exactly as the native
  // stream draws it. It carries no accent: colour belongs to the agent's work.
  userSurface: string;
  userBorder: string;
  userText: string;
  userTextMuted: string;

  // Semantic status: failure, risk, and diff markers only
  success: string;
  successBg: string;
  successBorder: string;

  warning: string;
  warningBg: string;
  warningBorder: string;

  danger: string;
  dangerBg: string;
  dangerBorder: string;

  // Borders
  border: string;
  borderSubtle: string;
  boxShadow: {
    shadowColor: string;
    shadowOffset: { width: number; height: number };
    shadowOpacity: number;
    shadowRadius: number;
    elevation: number;
  };

  // Syntax
  syntax: {
    keyword: string;
    string: string;
    number: string;
    comment: string;
    property: string;
    function: string;
    diffAddBg: string;
    diffAddMarker: string;
    /** The changed span inside an added row, a step stronger than the row. */
    diffAddEmphasisBg: string;
    diffRemoveBg: string;
    diffRemoveMarker: string;
    diffRemoveEmphasisBg: string;
    hunk: string;
  };
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(color: string): Rgba | null {
  const value = color.trim();
  if (value.startsWith("#")) {
    let hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = [...hex].map((c) => c + c).join("");
    }
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return null;
    const channel = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
    return {
      r: channel(0),
      g: channel(2),
      b: channel(4),
      a: hex.length === 8 ? channel(6) / 255 : 1,
    };
  }
  const body = /^rgba?\(([^)]+)\)$/i.exec(value)?.[1];
  if (!body) return null;
  const [r, g, b, a = 1] = body
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (r === undefined || g === undefined || b === undefined) return null;
  if ([r, g, b, a].some(Number.isNaN)) return null;
  return { r, g, b, a };
}

/** `color` at `alpha` opacity, multiplied with any alpha it already has. Unparseable colours pass through. */
export function withAlpha(color: string, alpha: number): string {
  const rgba = parseColor(color);
  if (!rgba) return color;
  const a = Number((rgba.a * alpha).toFixed(3));
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${a})`;
}

/** Linear blend from `from` towards `to`; `t = 0` returns `from`. */
export function mix(from: string, to: string, t: number): string {
  const a = parseColor(from);
  const b = parseColor(to);
  if (!a || !b) return from;
  const channel = (x: number, y: number) =>
    Math.round(x + (y - x) * t)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(a.r, b.r)}${channel(a.g, b.g)}${channel(a.b, b.b)}`;
}

function isDarkSurface(color: string): boolean {
  const rgba = parseColor(color);
  if (!rgba) return true;
  return (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255 < 0.5;
}

/** A custom accent can be as dark or light as the card it is drawn on. */
export function captionTint(tokens: ExtendedThemeTokens, color: string): string {
  return mix(color, tokens.foreground, isDarkSurface(color) === tokens.isDark ? 0.62 : 0.22);
}

// PluginTheme only carries six colours, so every other surface is derived from
// the host foreground/accent with alpha. That keeps the plugin on-theme for any
// Paseo theme instead of hard-coding a palette that matches only one of them.
export function buildThemeTokens(
  colors: PluginSurfaceColors,
  preferences: EnhancerPreferences = DEFAULT_PREFERENCES,
): ExtendedThemeTokens {
  const isDark = isDarkSurface(colors.surface0);
  const fg = colors.foreground;
  const accent =
    preferences.accent === "host"
      ? colors.accent
      : paletteHex(preferences.accent, preferences.accentCustomColor, isDark);
  // The wash is the soft step on any surface; deep text steps would turn it to mud.
  const markPen =
    preferences.markColor === "custom"
      ? preferences.markCustomColor
      : PALETTE[preferences.markColor];
  const strong =
    preferences.boldColor === "inherit"
      ? fg
      : paletteHex(preferences.boldColor, preferences.boldCustomColor, isDark);
  const success = isDark ? "#4cb782" : "#1f8a5b";
  const warning = isDark ? "#d9a53f" : "#a36a00";
  const danger = colors.statusDanger;
  const tint = isDark ? 0.1 : 0.08;
  const edge = isDark ? 0.22 : 0.18;
  const mono = monoFamily(preferences.monoFont, preferences.monoCustomFont);
  const scales = {
    reply: preferences.replyScale,
    tool: preferences.toolScale,
    code: preferences.codeScale,
  };

  return {
    isDark,
    fontMono: mono ?? fontMono,
    fontCode: mono ?? (preferences.codeFont === "plain" ? fontMono : fontCode),
    fontUi: uiFontFamily(preferences.uiFont),

    scales,
    replySpacing: preferences.replySpacing,
    fs: (base: number, area: "reply" | "tool" | "code" = "tool") =>
      Math.round(base * scales[area] * 100) / 100,

    surface0: colors.surface0,
    surface1: withAlpha(fg, isDark ? 0.03 : 0.025),
    surface2: withAlpha(fg, isDark ? 0.06 : 0.045),
    surfaceCode: isDark ? "rgba(0, 0, 0, 0.22)" : withAlpha(fg, 0.03),
    // Translucent so the blur behind them reads, but still dense enough to
    // keep text legible over whatever scrolls past.
    surfaceGlass: preferences.frostedGlass
      ? withAlpha(colors.surface0, isDark ? 0.7 : 0.78)
      : colors.surface0,
    surfaceCodeGlass: preferences.frostedGlass
      ? isDark
        ? "rgba(0, 0, 0, 0.34)"
        : withAlpha(fg, 0.05)
      : isDark
        ? "rgba(0, 0, 0, 0.22)"
        : withAlpha(fg, 0.03),

    foreground: fg,
    foregroundMuted: colors.foregroundMuted,
    foregroundSubtle: withAlpha(colors.foregroundMuted, 0.88),

    accent,
    strong,
    markBackground: withAlpha(markPen, isDark ? 0.32 : 0.6),
    accentForeground: colors.accentForeground,
    accentBg: withAlpha(accent, isDark ? 0.14 : 0.1),
    userSurface: withAlpha(fg, isDark ? 0.085 : 0.055),
    userBorder: withAlpha(fg, isDark ? 0.115 : 0.095),
    userText: fg,
    userTextMuted: mix(colors.foregroundMuted, fg, 0.12),

    success,
    successBg: withAlpha(success, tint),
    successBorder: withAlpha(success, edge),

    warning,
    warningBg: withAlpha(warning, tint),
    warningBorder: withAlpha(warning, edge),

    danger,
    dangerBg: withAlpha(danger, tint),
    dangerBorder: withAlpha(danger, edge),

    border: withAlpha(fg, isDark ? 0.09 : 0.1),
    borderSubtle: withAlpha(fg, 0.06),
    boxShadow: {
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: isDark ? 0.075 : 0.055,
      shadowRadius: 3,
      elevation: 1,
    },

    // GitHub Dark Dimmed / GitHub Light
    syntax: {
      keyword: isDark ? "#f47067" : "#cf222e",
      string: isDark ? "#96d0ff" : "#0a3069",
      number: isDark ? "#6cb6ff" : "#0550ae",
      comment: isDark ? "#768390" : "#6e7781",
      property: isDark ? "#6cb6ff" : "#0550ae",
      function: isDark ? "#dcbdfb" : "#8250df",
      diffAddBg: withAlpha(success, tint),
      diffAddMarker: success,
      diffAddEmphasisBg: withAlpha(success, isDark ? 0.34 : 0.28),
      diffRemoveBg: withAlpha(danger, tint),
      diffRemoveMarker: danger,
      diffRemoveEmphasisBg: withAlpha(danger, isDark ? 0.34 : 0.28),
      hunk: withAlpha(colors.foregroundMuted, 0.88),
    },
  };
}
