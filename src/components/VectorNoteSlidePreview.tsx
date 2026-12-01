import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppConfig, StudioSettings, TopicSlide } from '../types';
import { resolveVisualTheme } from '../utils/canvasRenderer';

interface VectorNoteSlidePreviewProps {
  slide?: TopicSlide;
  slideIndex: number;
  totalSlides: number;
  topicTitle: string;
  subjectTag: string;
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
}

export const VectorNoteSlidePreview: React.FC<VectorNoteSlidePreviewProps> = ({
  slide,
  slideIndex,
  totalSlides,
  topicTitle,
  subjectTag,
  settings,
  appConfig,
  isProActive,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isPortrait = settings.aspectRatio === '9:16';
  const baseW = isPortrait ? 720 : 1280;
  const baseH = isPortrait ? 1280 : 720;

  const [containerW, setContainerW] = useState<number>(isPortrait ? 330 : 640);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerW(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isPortrait]);

  const theme = useMemo(
    () => resolveVisualTheme(settings, isProActive, true, appConfig),
    [settings, isProActive, appConfig]
  );

  const zoomScale = Math.max(0.2, Math.min(1.2, containerW / baseW));
  const wmText = (appConfig.watermarkText || '').trim() || 'QuizPatra.in';
  const progPct = totalSlides > 0 ? Math.min(100, Math.round(((slideIndex + 1) / totalSlides) * 100)) : 100;

  const bgStyle: React.CSSProperties = {
    width: `${baseW}px`,
    height: `${baseH}px`,
    zoom: zoomScale,
    fontFamily: '"Plus Jakarta Sans", "DM Sans", "Noto Sans Devanagari", sans-serif',
    backgroundColor: theme.bgColor,
    backgroundImage: theme.bgGradientEnd
      ? `linear-gradient(135deg, ${theme.bgColor}, ${theme.bgGradientEnd})`
      : undefined,
  };

  return (
    <div
      ref={containerRef}
      className={`relative rounded-lg overflow-hidden shadow-lg mx-auto ${
        isPortrait ? 'w-full max-w-[330px] aspect-[9/16]' : 'w-full aspect-video'
      }`}
    >
      <div
        className="relative flex flex-col justify-between overflow-hidden select-text"
        style={bgStyle}
      >
        {/* Optional Background Image + Overlay */}
        {theme.bgImageUrl && (
          <>
            <img
              src={theme.bgImageUrl}
              alt=""
              className="pointer-events-none absolute inset-0 w-full h-full object-cover"
            />
            {theme.bgOverlayOpacity > 0 && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundColor: theme.isDarkSurface
                    ? `rgba(15, 23, 42, ${theme.bgOverlayOpacity / 100})`
                    : `rgba(255, 255, 255, ${theme.bgOverlayOpacity / 100})`,
                }}
              />
            )}
          </>
        )}

        {/* Anti-Crop Watermark for Free users */}
        {!isProActive && (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center overflow-hidden opacity-[0.09]">
            <span
              className="font-extrabold tracking-widest -rotate-30 select-none whitespace-nowrap"
              style={{
                color: theme.textColor,
                fontSize: isPortrait ? '48px' : '64px',
              }}
            >
              {wmText}
            </span>
          </div>
        )}

        {/* Main Content Wrapper */}
        <div
          className="relative z-10 flex flex-col h-full justify-between"
          style={{
            padding: isPortrait
              ? '72px 46px 52px 46px'
              : '38px 70px 30px 70px',
          }}
        >
          {/* Top Header + Progress Bar */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {settings.channelLogoUrl && (
                  <img
                    src={settings.channelLogoUrl}
                    alt="Logo"
                    className="rounded-xl object-cover shrink-0"
                    style={{
                      width: isPortrait ? '48px' : '50px',
                      height: isPortrait ? '48px' : '50px',
                    }}
                  />
                )}
                <div className="min-w-0">
                  <div
                    className="font-bold truncate leading-tight"
                    style={{
                      color: theme.textColor,
                      fontSize: isPortrait ? '22px' : '22px',
                    }}
                  >
                    {settings.channelName || 'QuizPatra Notes'}
                  </div>
                  <div
                    className="font-medium truncate mt-0.5"
                    style={{
                      color: theme.mutedColor,
                      fontSize: isPortrait ? '15px' : '15px',
                    }}
                  >
                    {(subjectTag || topicTitle || 'Complete Study Notes').slice(0, 64)}
                  </div>
                </div>
              </div>

              <div
                className="shrink-0 font-mono-tabular font-bold rounded-xl border-2 px-3.5 py-2"
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: theme.accentColor,
                  color: theme.accentColor,
                  fontSize: isPortrait ? '16px' : '16px',
                }}
              >
                SLIDE {slideIndex + 1}/{Math.max(1, totalSlides)}
              </div>
            </div>

            {/* Progress Bar */}
            <div
              className="w-full h-[5px] rounded-full overflow-hidden mt-4"
              style={{ backgroundColor: theme.cardBorder }}
            >
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${progPct}%`,
                  backgroundColor: theme.accentColor,
                }}
              />
            </div>
          </div>

          {/* Main Slide Card */}
          <div
            className="flex-1 my-5 rounded-2xl border-2 flex flex-col justify-between overflow-hidden"
            style={{
              backgroundColor: theme.cardBg,
              borderColor: theme.cardBorder,
              padding: isPortrait ? '32px 30px' : '28px 46px',
            }}
          >
            {slide ? (
              <>
                <div className="space-y-4 overflow-hidden">
                  {/* Badge Pill */}
                  <div>
                    <span
                      className="inline-block font-bold uppercase tracking-wide rounded-lg px-3.5 py-1.5 text-white"
                      style={{
                        backgroundColor: theme.accentColor,
                        fontSize: isPortrait ? '15px' : '15px',
                      }}
                    >
                      {slide.badgeLabel}
                    </span>
                  </div>

                  {/* Slide Title */}
                  <h3
                    className="font-extrabold leading-snug"
                    style={{
                      color: theme.textColor,
                      fontSize: isPortrait ? '32px' : '32px',
                    }}
                  >
                    {slide.slideTitle}
                  </h3>

                  {/* Body Paragraph */}
                  {slide.bodyParagraph && (
                    <p
                      className="font-medium leading-relaxed whitespace-pre-line"
                      style={{
                        color: theme.textColor,
                        fontSize: isPortrait ? '23px' : '22px',
                      }}
                    >
                      {slide.bodyParagraph}
                    </p>
                  )}

                  {/* Bullets */}
                  {Array.isArray(slide.bullets) && slide.bullets.length > 0 && (
                    <ul className="space-y-3 pt-1">
                      {slide.bullets.map((b, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-3 font-semibold leading-snug"
                          style={{
                            color: theme.textColor,
                            fontSize: isPortrait ? '22px' : '21px',
                          }}
                        >
                          <span
                            className="mt-[0.42em] w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: theme.accentColor }}
                          />
                          <span className="whitespace-pre-line">{b}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Callout Box */}
                {slide.calloutText && (
                  <div
                    className="mt-4 rounded-xl border-2 px-4 py-3 font-semibold leading-snug"
                    style={{
                      backgroundColor: theme.correctBg,
                      borderColor: theme.correctBorder,
                      color: theme.correctText,
                      fontSize: isPortrait ? '20px' : '19px',
                    }}
                  >
                    {slide.calloutLabel ? `${slide.calloutLabel}: ` : ''}
                    {slide.calloutText}
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-2">
                <p className="text-2xl font-bold" style={{ color: theme.textColor }}>
                  Abhi koi slide nahi hai
                </p>
                <p className="text-base" style={{ color: theme.mutedColor }}>
                  Add Section, Write Text / Paste, ya Image Scan se notes add karein.
                </p>
              </div>
            )}
          </div>

          {/* Footer Bar */}
          <div className="flex items-center justify-between text-sm font-medium">
            <span className="truncate" style={{ color: theme.mutedColor, fontSize: '15px' }}>
              {settings.channelFooter || 'QuizPatra High-Quality Typed Notes'}
            </span>
            <span className="shrink-0 font-mono-tabular font-semibold" style={{ color: theme.mutedColor, fontSize: '14px' }}>
              {settings.aspectRatio} · Vector Preview
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
