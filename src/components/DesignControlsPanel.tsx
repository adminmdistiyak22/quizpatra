import React, { useRef } from 'react';
import { Crown, ImagePlus, Lock, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import { SlideTransitionType, StudioSettings } from '../types';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import { BrandThemeSelector } from './BrandThemeSelector';

interface DesignControlsPanelProps {
  settings: StudioSettings;
  setSettings: React.Dispatch<React.SetStateAction<StudioSettings>>;
  isProActive: boolean;
  onApplyTimerToAll: (seconds: number) => void;
  onOpenPlans: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const DesignControlsPanel: React.FC<DesignControlsPanelProps> = ({
  settings,
  setSettings,
  isProActive,
  onApplyTimerToAll,
  onOpenPlans,
  onNotify,
}) => {
  const customBgInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const handleCustomBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 1440, 220000);
      setSettings((s) => ({ ...s, customBgUrl: dataUrl }));
      if (!isProActive) {
        onNotify(
          'info',
          'Custom background preview load ho gaya! Clean export ke liye ₹15 se Pro Pass lein.'
        );
      } else {
        onNotify('success', 'Custom background page upload ho gaya!');
      }
    } catch {
      onNotify('error', 'Image upload karne me problem aayi.');
    }
    e.target.value = '';
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 360, 120000);
      setSettings((s) => ({ ...s, channelLogoUrl: dataUrl }));
      if (!isProActive) {
        onNotify('info', 'Logo preview lag gaya. Export me dikhane ke liye Pro unlock karein.');
      } else {
        onNotify('success', 'Channel logo update ho gaya.');
      }
    } catch {
      onNotify('error', 'Logo upload karne me dikkat aayi.');
    }
    e.target.value = '';
  };

  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-5">
      {/* 1. Video Format & Timer */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Format &amp; Timer
          </h3>
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            {settings.soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Sound On
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                Sound Off
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, aspectRatio: '16:9', showSafeZone: false }))}
            className={`px-3 py-2 text-xs font-medium rounded-lg border text-center transition-colors whitespace-nowrap ${
              settings.aspectRatio === '16:9'
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            YouTube (16:9)
          </button>
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, aspectRatio: '9:16' }))}
            className={`px-3 py-2 text-xs font-medium rounded-lg border text-center transition-colors whitespace-nowrap ${
              settings.aspectRatio === '9:16'
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            Shorts / Reels (9:16)
          </button>
        </div>

        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Default Timer (All Pages · sec)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      timerSeconds: Math.max(1, (s.timerSeconds || 10) - 1),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-bold bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={settings.timerSeconds}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(300, Number(e.target.value) || 1));
                    setSettings((s) => ({ ...s, timerSeconds: val }));
                  }}
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular text-center bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      timerSeconds: Math.min(300, (s.timerSeconds || 10) + 1),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-bold bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  +
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                Answer Display (sec)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      revealSeconds: Math.max(1, (s.revealSeconds || 3) - 1),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-bold bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={settings.revealSeconds}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(60, Number(e.target.value) || 1));
                    setSettings((s) => ({ ...s, revealSeconds: val }));
                  }}
                  className="w-full px-2.5 py-2 text-xs font-mono-tabular text-center bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      revealSeconds: Math.min(60, (s.revealSeconds || 3) + 1),
                    }))
                  }
                  className="px-2.5 py-2 text-xs font-bold bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1">
              {[5, 10, 15, 30, 45].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, timerSeconds: sec }))}
                  className={`px-2 py-1 text-[11px] font-mono-tabular rounded border ${
                    settings.timerSeconds === sec
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onApplyTimerToAll(settings.timerSeconds)}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Apply {settings.timerSeconds}s to All Slides
            </button>
          </div>

          {/* Slide Transition Animation */}
          <div className="pt-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Slide Transition Animation (Between Questions)
              </label>
              <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium capitalize">
                {settings.slideTransition || 'slide'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'slide', label: 'Slide' },
                  { id: 'fade', label: 'Fade' },
                  { id: 'zoom', label: 'Zoom' },
                  { id: 'wipe', label: 'Wipe' },
                  { id: 'none', label: 'None' },
                ] as { id: SlideTransitionType; label: string }[]
              ).map((opt) => {
                const active = (settings.slideTransition || 'slide') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, slideTransition: opt.id }))}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border text-center transition-colors ${
                      active
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <hr className="border-slate-200 dark:border-slate-700/80" />

      {/* 2. Background Themes + Custom Background Upload */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Background Page &amp; Themes
          </h3>
          {!isProActive && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
            >
              <Crown className="w-3.5 h-3.5" />
              Unlock Pro
            </button>
          )}
        </div>

        <BrandThemeSelector
          selectedThemeId={settings.themeId}
          customBrandTheme={settings.customBrandTheme}
          isProActive={isProActive}
          showTierBadges
          showSurfaceToggle
          hasCustomBgImage={Boolean(settings.customBgUrl)}
          onSelectPreset={(themeId) =>
            setSettings((s) => ({
              ...s,
              themeId,
              customBgUrl: '',
            }))
          }
          onSelectCustomBrand={(nextBrand) =>
            setSettings((s) => ({
              ...s,
              themeId: 'custom-brand',
              customBgUrl: '',
              customBrandTheme: nextBrand,
            }))
          }
        />

        {/* Custom Background Page Upload */}
        <div className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Custom Background Page Upload
            </span>
            {!isProActive && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                <Lock className="w-3 h-3" />
                Pro Feature
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Apni coaching ka page ya pasand ki image upload karke uske upar Video aur PDF banayein.
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => customBgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              {settings.customBgUrl ? 'Change Page' : 'Upload Page'}
            </button>
            {settings.customBgUrl && (
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, customBgUrl: '' }))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
            <input
              ref={customBgInputRef}
              type="file"
              accept="image/*"
              onChange={handleCustomBgUpload}
              className="hidden"
            />
          </div>

          {settings.customBgUrl && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  Overlay Contrast: {settings.customBgOverlayOpacity}%
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, customTextMode: 'light' }))}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      settings.customTextMode === 'light'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Light Text
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, customTextMode: 'dark' }))}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      settings.customTextMode === 'dark'
                        ? 'bg-white text-slate-900 border border-slate-300'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Dark Text
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={settings.customBgOverlayOpacity}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, customBgOverlayOpacity: Number(e.target.value) }))
                }
                className="w-full accent-indigo-600"
              />
            </div>
          )}
        </div>
      </div>

      <hr className="border-slate-200 dark:border-slate-700/80" />

      {/* 3. Channel Branding */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Channel &amp; Coaching Branding
        </h3>
        <div className="space-y-2.5">
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
              Channel / Teacher Name
            </label>
            <input
              type="text"
              value={settings.channelName}
              onChange={(e) => setSettings((s) => ({ ...s, channelName: e.target.value }))}
              placeholder="e.g. Target Topper Academy"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
              Footer / Telegram Link Text
            </label>
            <input
              type="text"
              value={settings.channelFooter}
              onChange={(e) => setSettings((s) => ({ ...s, channelFooter: e.target.value }))}
              placeholder="e.g. Join Telegram: @YourChannel"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                {settings.channelLogoUrl ? 'Change Logo' : 'Upload Logo (Pro)'}
              </button>
              {settings.channelLogoUrl && (
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, channelLogoUrl: '' }))}
                  className="text-xs text-rose-600 hover:underline"
                >
                  Clear
                </button>
              )}
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
            </div>
            {settings.channelLogoUrl && (
              <img
                src={settings.channelLogoUrl}
                alt="Channel logo preview"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
