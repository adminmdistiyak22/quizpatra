import { DEFAULT_FREE_THEME_PDF, THEME_PRESETS } from '../constants/themes';
import { AdminFreeThemeConfig, AppConfig, CustomBrandTheme } from '../types';
import type { PdfColorTheme } from './pdfStudioRenderer';

export interface A4ThemePalette {
  accent: string;
  accentSoft: string;
  text: string;
  muted: string;
  border: string;
  calloutBg: string;
  calloutText: string;
}

export const DEFAULT_CUSTOM_BRAND_THEME: CustomBrandTheme = {
  accentColor: '#7C3AED',
  bgColor: '#F5F3FF',
  isDarkSurface: false,
};

export function normalizeHexColor(input: string | undefined, fallback: string): string {
  if (!input || typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#3730A3').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(
    a.r * (1 - t) + b.r * t,
    a.g * (1 - t) + b.g * t,
    a.b * (1 - t) + b.b * t
  );
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

function ensureReadableAccentOnWhite(hex: string): string {
  const safe = normalizeHexColor(hex, '#3730A3');
  // Darken very bright brand colors (like yellow/lime) so white-paper headings & borders stay sharp
  const lum = relativeLuminance(safe);
  if (lum > 0.45) {
    return mixHex(safe, '#0F172A', 0.45);
  }
  if (lum > 0.32) {
    return mixHex(safe, '#0F172A', 0.25);
  }
  return safe;
}

export function buildA4PaletteFromHex(accentHex: string, tintHex?: string): A4ThemePalette {
  const printableAccent = ensureReadableAccentOnWhite(accentHex);
  const softSource = tintHex ? normalizeHexColor(tintHex, '#FFFFFF') : '#FFFFFF';
  const softBase =
    relativeLuminance(softSource) > 0.85
      ? mixHex(softSource, printableAccent, 0.08)
      : mixHex('#FFFFFF', printableAccent, 0.09);

  return {
    accent: printableAccent,
    accentSoft: softBase,
    text: '#0F172A',
    muted: '#475569',
    border: mixHex('#FFFFFF', printableAccent, 0.28),
    calloutBg: mixHex('#FFFFFF', printableAccent, 0.07),
    calloutText: mixHex(printableAccent, '#0F172A', 0.25),
  };
}

const PRESET_TO_A4_PALETTE: Record<string, A4ThemePalette> = {
  'clean-paper': {
    accent: '#4F46E5',
    accentSoft: '#EEF2FF',
    text: '#0F172A',
    muted: '#475569',
    border: '#C7D2FE',
    calloutBg: '#EEF2FF',
    calloutText: '#312E81',
  },
  'classic-slate': {
    accent: '#1E293B',
    accentSoft: '#F1F5F9',
    text: '#0F172A',
    muted: '#475569',
    border: '#CBD5E1',
    calloutBg: '#F8FAFC',
    calloutText: '#1E293B',
  },
  'chalkboard-green': {
    accent: '#173A2B',
    accentSoft: '#ECFDF5',
    text: '#0F172A',
    muted: '#475569',
    border: '#A7F3D0',
    calloutBg: '#ECFDF5',
    calloutText: '#065F46',
  },
  'parchment-exam': {
    accent: '#B45309',
    accentSoft: '#FEF3C7',
    text: '#0F172A',
    muted: '#57534E',
    border: '#FCD34D',
    calloutBg: '#FFFBEB',
    calloutText: '#78350F',
  },
  'royal-studio': {
    accent: '#312E81',
    accentSoft: '#EEF2FF',
    text: '#0F172A',
    muted: '#475569',
    border: '#A5B4FC',
    calloutBg: '#EEF2FF',
    calloutText: '#1E1B4B',
  },
  'saffron-gk': {
    accent: '#C2410C',
    accentSoft: '#FFF7ED',
    text: '#0F172A',
    muted: '#57534E',
    border: '#FDBA74',
    calloutBg: '#FFF7ED',
    calloutText: '#7C2D12',
  },
  'navy-ssc': {
    accent: '#1D4ED8',
    accentSoft: '#EFF6FF',
    text: '#0F172A',
    muted: '#475569',
    border: '#93C5FD',
    calloutBg: '#EFF6FF',
    calloutText: '#1E3A8A',
  },
  'notebook-ruled': {
    accent: '#059669',
    accentSoft: '#ECFDF5',
    text: '#0F172A',
    muted: '#475569',
    border: '#6EE7B7',
    calloutBg: '#ECFDF5',
    calloutText: '#064E3B',
  },
};

export function resolveA4Palette(
  themePresetId?: string,
  customBrandTheme?: CustomBrandTheme,
  fallbackColorTheme: PdfColorTheme = 'indigo'
): A4ThemePalette {
  if (themePresetId === 'custom-brand' && customBrandTheme) {
    return buildA4PaletteFromHex(customBrandTheme.accentColor, customBrandTheme.bgColor);
  }
  if (themePresetId && PRESET_TO_A4_PALETTE[themePresetId]) {
    return PRESET_TO_A4_PALETTE[themePresetId];
  }

  switch (fallbackColorTheme) {
    case 'classic':
      return PRESET_TO_A4_PALETTE['classic-slate'];
    case 'emerald':
      return PRESET_TO_A4_PALETTE['notebook-ruled'];
    case 'crimson':
      return {
        accent: '#B91C1C',
        accentSoft: '#FEF2F2',
        text: '#0F172A',
        muted: '#475569',
        border: '#FECACA',
        calloutBg: '#FEF2F2',
        calloutText: '#991B1B',
      };
    case 'indigo':
    default:
      return PRESET_TO_A4_PALETTE['clean-paper'];
  }
}

export function mapPresetIdToVectorColor(themeId?: string): PdfColorTheme {
  const id = (themeId || '').toLowerCase();
  if (id.includes('emerald') || id.includes('green') || id.includes('chalkboard') || id.includes('notebook')) {
    return 'emerald';
  }
  if (id.includes('crimson') || id.includes('red') || id.includes('rose') || id.includes('saffron')) {
    return 'crimson';
  }
  if (id.includes('classic') || id.includes('slate') || id.includes('dark')) {
    return 'classic';
  }
  return 'indigo';
}

export interface ResolvedPdfThemeConfig {
  themePresetId: string;
  colorTheme: PdfColorTheme;
  customBrandTheme?: CustomBrandTheme;
  customBgImageUrl?: string;
  customBgOverlayOpacity: number;
  palette: A4ThemePalette;
}

export function resolveAdminFreePdfConfig(appConfig?: AppConfig): ResolvedPdfThemeConfig {
  const slot: AdminFreeThemeConfig = appConfig?.freeThemePdf || DEFAULT_FREE_THEME_PDF;
  const presetId = (slot.presetId || 'clean-paper').trim() || 'clean-paper';
  const fallbackColor = mapPresetIdToVectorColor(presetId);

  if (slot.mode === 'image' && slot.bgImageUrl) {
    const palette = slot.customBrandTheme
      ? buildA4PaletteFromHex(slot.customBrandTheme.accentColor, slot.customBrandTheme.bgColor)
      : resolveA4Palette(presetId, undefined, fallbackColor);
    return {
      themePresetId: presetId,
      colorTheme: fallbackColor,
      customBrandTheme: slot.customBrandTheme,
      customBgImageUrl: slot.bgImageUrl,
      customBgOverlayOpacity: Math.max(15, Math.min(90, Number(slot.bgOverlayOpacity ?? 70))),
      palette,
    };
  }

  if (slot.mode === 'custom-brand' && slot.customBrandTheme) {
    return {
      themePresetId: 'custom-brand',
      colorTheme: 'indigo',
      customBrandTheme: slot.customBrandTheme,
      customBgImageUrl: '',
      customBgOverlayOpacity: 70,
      palette: buildA4PaletteFromHex(slot.customBrandTheme.accentColor, slot.customBrandTheme.bgColor),
    };
  }

  return {
    themePresetId: presetId,
    colorTheme: fallbackColor,
    customBrandTheme: slot.customBrandTheme,
    customBgImageUrl: '',
    customBgOverlayOpacity: 70,
    palette: resolveA4Palette(presetId, slot.customBrandTheme, fallbackColor),
  };
}

export function resolveSlideCustomTheme(customBrand: CustomBrandTheme) {
  const accent = normalizeHexColor(customBrand.accentColor, '#7C3AED');
  const bg = normalizeHexColor(customBrand.bgColor, customBrand.isDarkSurface ? '#0F172A' : '#F8FAFC');
  const isDark = Boolean(customBrand.isDarkSurface);

  return {
    bgColor: bg,
    bgGradientEnd: isDark ? mixHex(bg, accent, 0.22) : mixHex(bg, accent, 0.08),
    cardBg: isDark ? mixHex(bg, '#FFFFFF', 0.07) : '#FFFFFF',
    cardBorder: isDark ? mixHex(bg, accent, 0.45) : mixHex('#FFFFFF', accent, 0.32),
    textColor: isDark ? '#F8FAFC' : '#0F172A',
    mutedColor: isDark ? '#CBD5E1' : '#475569',
    accentColor: accent,
    optionBg: isDark ? mixHex(bg, '#000000', 0.18) : mixHex('#FFFFFF', accent, 0.06),
    optionBorder: isDark ? mixHex(bg, accent, 0.38) : mixHex('#FFFFFF', accent, 0.28),
    correctBg: isDark ? '#064E3B' : '#DCFCE7',
    correctBorder: '#16A34A',
    correctText: isDark ? '#ECFDF5' : '#14532D',
    isDarkSurface: isDark,
  };
}

export function getPresetDisplayName(
  themePresetId?: string,
  fallbackColorTheme: PdfColorTheme = 'indigo'
): string {
  if (themePresetId === 'custom-brand') return 'Custom Brand';
  if (themePresetId) {
    const found = THEME_PRESETS.find((t) => t.id === themePresetId);
    if (found) return found.name;
  }
  return fallbackColorTheme;
}
