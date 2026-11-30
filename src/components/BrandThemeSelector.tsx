import React, { useRef } from 'react';
import { ImagePlus, Palette, Trash2 } from 'lucide-react';
import { THEME_PRESETS } from '../constants/themes';
import { CustomBrandTheme } from '../types';
import { DEFAULT_CUSTOM_BRAND_THEME, normalizeHexColor } from '../utils/themePalette';

const QUICK_BRAND_COLORS = [
  { label: 'Royal Violet', accent: '#7C3AED', bg: '#F5F3FF' },
  { label: 'Indigo Pro', accent: '#4F46E5', bg: '#EEF2FF' },
  { label: 'Coaching Teal', accent: '#0F766E', bg: '#F0FDFA' },
  { label: 'Crimson Red', accent: '#B91C1C', bg: '#FEF2F2' },
  { label: 'Saffron Gold', accent: '#C2410C', bg: '#FFF7ED' },
  { label: 'Navy Blue', accent: '#1D4ED8', bg: '#EFF6FF' },
  { label: 'Forest Green', accent: '#15803D', bg: '#F0FDF4' },
  { label: 'Classic Slate', accent: '#1E293B', bg: '#F8FAFC' },
];

interface BrandThemeSelectorProps {
  selectedThemeId: string;
  customBrandTheme?: CustomBrandTheme;
  isProActive?: boolean;
  showTierBadges?: boolean;
  showSurfaceToggle?: boolean;
  hasCustomBgImage?: boolean;
  customMode?: 'color' | 'gallery';
  customPageUrl?: string;
  customPageOverlay?: number;
  onUploadCustomPage?: (file: File) => void;
  onRemoveCustomPage?: () => void;
  onChangeCustomPageOverlay?: (opacity: number) => void;
  onSelectPreset: (themeId: string) => void;
  onSelectCustomBrand: (next: CustomBrandTheme) => void;
}

export const BrandThemeSelector: React.FC<BrandThemeSelectorProps> = ({
  selectedThemeId,
  customBrandTheme,
  isProActive = true,
  showTierBadges = false,
  showSurfaceToggle = false,
  hasCustomBgImage = false,
  customMode = 'color',
  customPageUrl = '',
  customPageOverlay = 70,
  onUploadCustomPage,
  onRemoveCustomPage,
  onChangeCustomPageOverlay,
  onSelectPreset,
  onSelectCustomBrand,
}) => {
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);
  const brand = customBrandTheme || DEFAULT_CUSTOM_BRAND_THEME;
  const isCustomSelected =
    customMode === 'color' && selectedThemeId === 'custom-brand' && !hasCustomBgImage;
  const isGalleryActive = customMode === 'gallery' && Boolean(customPageUrl);

  const updateBrand = (patch: Partial<CustomBrandTheme>) => {
    onSelectCustomBrand({
      ...brand,
      ...patch,
    });
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        {THEME_PRESETS.map((theme) => {
          const selected = selectedThemeId === theme.id && !hasCustomBgImage;
          const locked = theme.tier === 'pro' && !isProActive;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onSelectPreset(theme.id)}
              className={`p-2 rounded-lg border text-left transition-colors ${
                selected
                  ? 'border-indigo-600 ring-2 ring-indigo-500/20 bg-indigo-50/40 dark:bg-indigo-950/30'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <div className="flex items-center gap-1">
                  <span
                    className="w-5 h-3.5 rounded-sm border border-black/15 shrink-0"
                    style={{
                      backgroundColor: theme.bgColor,
                      backgroundImage: theme.bgImageUrl ? `url(${theme.bgImageUrl})` : undefined,
                      backgroundSize: 'cover',
                    }}
                  />
                  <span
                    className="w-2.5 h-3.5 rounded-sm border border-black/10 shrink-0"
                    style={{ backgroundColor: theme.accentColor }}
                  />
                </div>
                {showTierBadges && (
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {theme.tier === 'free' ? 'Free' : locked ? 'Pro (Preview)' : 'Pro'}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {theme.name}
              </p>
            </button>
          );
        })}

        {/* Custom Brand Theme Card (Color mode only) */}
        {customMode === 'color' && (
          <button
            type="button"
            onClick={() => onSelectCustomBrand(brand)}
            className={`col-span-2 p-2.5 rounded-lg border text-left transition-colors ${
              isCustomSelected
                ? 'border-indigo-600 ring-2 ring-indigo-500/20 bg-indigo-50/50 dark:bg-indigo-950/30'
                : 'border-dashed border-slate-300 dark:border-slate-600 bg-slate-50/70 dark:bg-slate-900 hover:border-indigo-400'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className="w-5 h-4 rounded-sm border border-black/15"
                    style={{ backgroundColor: normalizeHexColor(brand.accentColor, '#7C3AED') }}
                  />
                  <span
                    className="w-4 h-4 rounded-sm border border-black/15"
                    style={{ backgroundColor: normalizeHexColor(brand.bgColor, '#F5F3FF') }}
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    Custom Brand Theme (Apna Coaching Color)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Apni coaching brand ka primary &amp; background color set karein
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                {isCustomSelected ? 'Active' : 'Custom'}
              </span>
            </div>
          </button>
        )}
      </div>

      {/* Gallery Upload for Custom Page / Theme (when customMode === 'gallery') */}
      {customMode === 'gallery' && (
        <div
          className={`p-3 rounded-xl border space-y-2.5 ${
            isGalleryActive
              ? 'border-indigo-600 ring-2 ring-indigo-500/15 bg-indigo-50/40 dark:bg-indigo-950/25'
              : 'border-dashed border-slate-300 dark:border-slate-600 bg-slate-50/70 dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Gallery se Custom Theme / Page Upload Karein
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Apne phone/gallery se coaching letterhead ya custom page image lagayein
              </p>
            </div>
            {isGalleryActive && (
              <img
                src={customPageUrl}
                alt="Custom Page Preview"
                className="w-9 h-11 rounded border border-slate-300 dark:border-slate-600 object-cover shrink-0 bg-white"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={galleryFileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file && onUploadCustomPage) {
                  onUploadCustomPage(file);
                }
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => galleryFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              {isGalleryActive ? 'Gallery se Page Change Karein' : 'Gallery se Upload Karein'}
            </button>
            {isGalleryActive && onRemoveCustomPage && (
              <button
                type="button"
                onClick={onRemoveCustomPage}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>

          {isGalleryActive && onChangeCustomPageOverlay && (
            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Page Readability Overlay (Contrast)
                </span>
                <span className="font-mono-tabular font-bold text-indigo-600 dark:text-indigo-400">
                  {customPageOverlay}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={90}
                value={customPageOverlay}
                onChange={(e) => onChangeCustomPageOverlay(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
          )}
        </div>
      )}

      {/* Expanded Custom Brand Color Controls (Color mode only) */}
      {isCustomSelected && (
        <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-slate-900/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Quick Brand Swatches
            </span>
            {showSurfaceToggle && (
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() =>
                    updateBrand({
                      isDarkSurface: false,
                      bgColor: brand.isDarkSurface ? '#F8FAFC' : brand.bgColor,
                    })
                  }
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-md ${
                    !brand.isDarkSurface
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Light Board
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateBrand({
                      isDarkSurface: true,
                      bgColor: !brand.isDarkSurface ? '#0F172A' : brand.bgColor,
                    })
                  }
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-md ${
                    brand.isDarkSurface
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Dark Board
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_BRAND_COLORS.map((swatch) => {
              const active =
                normalizeHexColor(brand.accentColor, '') === swatch.accent.toUpperCase();
              return (
                <button
                  key={swatch.label}
                  type="button"
                  title={swatch.label}
                  onClick={() =>
                    updateBrand({
                      accentColor: swatch.accent,
                      bgColor: brand.isDarkSurface ? '#0F172A' : swatch.bg,
                    })
                  }
                  className={`w-6 h-6 rounded-full border-2 transition-transform ${
                    active
                      ? 'border-slate-900 dark:border-white scale-110'
                      : 'border-white dark:border-slate-700 hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.accent }}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer">
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Brand Color
                </span>
                <span className="block text-[11px] font-mono-tabular font-bold text-slate-800 dark:text-slate-100">
                  {normalizeHexColor(brand.accentColor, '#7C3AED')}
                </span>
              </div>
              <input
                type="color"
                value={normalizeHexColor(brand.accentColor, '#7C3AED')}
                onChange={(e) => updateBrand({ accentColor: e.target.value.toUpperCase() })}
                className="w-7 h-7 rounded border-0 bg-transparent cursor-pointer shrink-0 p-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 cursor-pointer">
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Background Tint
                </span>
                <span className="block text-[11px] font-mono-tabular font-bold text-slate-800 dark:text-slate-100">
                  {normalizeHexColor(brand.bgColor, '#F5F3FF')}
                </span>
              </div>
              <input
                type="color"
                value={normalizeHexColor(brand.bgColor, '#F5F3FF')}
                onChange={(e) => updateBrand({ bgColor: e.target.value.toUpperCase() })}
                className="w-7 h-7 rounded border-0 bg-transparent cursor-pointer shrink-0 p-0"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
