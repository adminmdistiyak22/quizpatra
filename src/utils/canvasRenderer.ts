import { DEFAULT_FREE_THEME_16X9, DEFAULT_FREE_THEME_9X16, THEME_PRESETS } from '../constants/themes';
import {
  AdminFreeThemeConfig,
  AppConfig,
  OptionKey,
  QuizQuestion,
  SlideTransitionType,
  StudioSettings,
  ThemePreset,
} from '../types';
import { QuizAudioEngine } from './soundEffects';
import { resolveSlideCustomTheme } from './themePalette';
import { buildQuizVectorDocument, generateVectorPDF } from './vectorPdfClient';

export interface ResolvedVisualTheme {
  bgColor: string;
  bgGradientEnd?: string;
  bgImageUrl?: string;
  bgOverlayOpacity: number;
  cardBg: string;
  cardBorder: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
  optionBg: string;
  optionBorder: string;
  correctBg: string;
  correctBorder: string;
  correctText: string;
  isDarkSurface: boolean;
}

export function resolveAdminFreeVisualTheme(
  freeCfg?: AdminFreeThemeConfig,
  fallbackPresetId = 'classic-slate'
): ResolvedVisualTheme {
  if (freeCfg?.mode === 'image' && freeCfg.bgImageUrl) {
    const isDark = freeCfg.isDarkSurface !== false;
    const overlay = Math.max(0, Math.min(85, Number(freeCfg.bgOverlayOpacity ?? 50)));
    const accent =
      freeCfg.customBrandTheme?.accentColor?.trim() || (isDark ? '#FBBF24' : '#4F46E5');
    return {
      bgColor: isDark ? '#0F172A' : '#F8FAFC',
      bgImageUrl: freeCfg.bgImageUrl,
      bgOverlayOpacity: overlay,
      cardBg: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
      cardBorder: isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(15, 23, 42, 0.16)',
      textColor: isDark ? '#F8FAFC' : '#0F172A',
      mutedColor: isDark ? '#CBD5E1' : '#475569',
      accentColor: accent,
      optionBg: isDark ? 'rgba(30, 41, 59, 0.78)' : 'rgba(241, 245, 249, 0.92)',
      optionBorder: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.16)',
      correctBg: isDark ? 'rgba(16, 185, 129, 0.28)' : '#DCFCE7',
      correctBorder: '#10B981',
      correctText: isDark ? '#ECFDF5' : '#14532D',
      isDarkSurface: isDark,
    };
  }

  if (freeCfg?.mode === 'custom-brand' && freeCfg.customBrandTheme) {
    const customSlide = resolveSlideCustomTheme(freeCfg.customBrandTheme);
    return {
      ...customSlide,
      bgOverlayOpacity: 0,
    };
  }

  const preset =
    THEME_PRESETS.find((t) => t.id === freeCfg?.presetId) ||
    THEME_PRESETS.find((t) => t.id === fallbackPresetId) ||
    THEME_PRESETS[0];

  return {
    bgColor: preset.bgColor,
    bgGradientEnd: preset.bgGradientEnd,
    bgImageUrl: preset.bgImageUrl,
    bgOverlayOpacity: preset.bgImageUrl ? 32 : 0,
    cardBg: preset.cardBg,
    cardBorder: preset.cardBorder,
    textColor: preset.textColor,
    mutedColor: preset.mutedColor,
    accentColor: preset.accentColor,
    optionBg: preset.optionBg,
    optionBorder: preset.optionBorder,
    correctBg: preset.correctBg,
    correctBorder: preset.correctBorder,
    correctText: preset.correctText,
    isDarkSurface: preset.isDarkSurface,
  };
}

export function resolveVisualTheme(
  settings: StudioSettings,
  isProActive: boolean,
  allowCustomPreview = true,
  appConfig?: AppConfig
): ResolvedVisualTheme {
  const preset: ThemePreset =
    THEME_PRESETS.find((t) => t.id === settings.themeId) || THEME_PRESETS[0];

  const usingProOverride =
    Boolean(settings.customBgUrl) ||
    settings.themeId === 'custom-brand' ||
    preset.tier === 'pro';

  if (!isProActive && (!allowCustomPreview || !usingProOverride)) {
    const adminFreeSlot =
      settings.aspectRatio === '9:16'
        ? appConfig?.freeTheme9x16 || DEFAULT_FREE_THEME_9X16
        : appConfig?.freeTheme16x9 || DEFAULT_FREE_THEME_16X9;
    return resolveAdminFreeVisualTheme(adminFreeSlot);
  }

  const effectivePreset =
    preset.tier === 'pro' && !isProActive && !allowCustomPreview ? THEME_PRESETS[0] : preset;

  const hasCustomBg = Boolean(settings.customBgUrl && (isProActive || allowCustomPreview));

  if (hasCustomBg) {
    const isLightText = settings.customTextMode === 'light';
    return {
      bgColor: isLightText ? '#0F172A' : '#F8FAFC',
      bgImageUrl: settings.customBgUrl,
      bgOverlayOpacity: settings.customBgOverlayOpacity,
      cardBg: isLightText ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
      cardBorder: isLightText ? 'rgba(255, 255, 255, 0.22)' : 'rgba(15, 23, 42, 0.16)',
      textColor: isLightText ? '#F8FAFC' : '#0F172A',
      mutedColor: isLightText ? '#CBD5E1' : '#475569',
      accentColor: isLightText ? '#FBBF24' : '#4F46E5',
      optionBg: isLightText ? 'rgba(30, 41, 59, 0.78)' : 'rgba(241, 245, 249, 0.92)',
      optionBorder: isLightText ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.16)',
      correctBg: isLightText ? 'rgba(16, 185, 129, 0.28)' : '#DCFCE7',
      correctBorder: '#10B981',
      correctText: isLightText ? '#ECFDF5' : '#14532D',
      isDarkSurface: isLightText,
    };
  }

  if (settings.themeId === 'custom-brand' && settings.customBrandTheme) {
    const customSlide = resolveSlideCustomTheme(settings.customBrandTheme);
    return {
      ...customSlide,
      bgOverlayOpacity: 0,
    };
  }

  return {
    bgColor: effectivePreset.bgColor,
    bgGradientEnd: effectivePreset.bgGradientEnd,
    bgImageUrl: effectivePreset.bgImageUrl,
    bgOverlayOpacity: effectivePreset.bgImageUrl ? 32 : 0,
    cardBg: effectivePreset.cardBg,
    cardBorder: effectivePreset.cardBorder,
    textColor: effectivePreset.textColor,
    mutedColor: effectivePreset.mutedColor,
    accentColor: effectivePreset.accentColor,
    optionBg: effectivePreset.optionBg,
    optionBorder: effectivePreset.optionBorder,
    correctBg: effectivePreset.correctBg,
    correctBorder: effectivePreset.correctBorder,
    correctText: effectivePreset.correctText,
    isDarkSurface: effectivePreset.isDarkSurface,
  };
}

const imageCache = new Map<string, HTMLImageElement>();

export async function loadImageSafe(src?: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  if (!src) return null;
  if (imageCache.has(src)) {
    return imageCache.get(src)!;
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        finish(null);
        return;
      }
      imageCache.set(src, img);
      finish(img);
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const imgRatio = img.width / img.height;
  const targetRatio = w / h;
  let drawW = w;
  let drawH = h;
  let dx = 0;
  let dy = 0;
  if (imgRatio > targetRatio) {
    drawW = h * imgRatio;
    dx = (w - drawW) / 2;
  } else {
    drawH = w / imgRatio;
    dy = (h - drawH) / 2;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

export function drawAntiCropWatermark(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isDarkSurface: boolean,
  appConfig: AppConfig,
  wmLogoImg: HTMLImageElement | null
) {
  if (!appConfig.watermarkEnabled) return;
  const wmText = appConfig.watermarkText || 'QuizPatra.in';
  const alpha = Math.max(0.03, Math.min(0.28, (appConfig.watermarkOpacity || 8) / 100));

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 7);
  ctx.fillStyle = isDarkSurface
    ? `rgba(255, 255, 255, ${alpha})`
    : `rgba(15, 23, 42, ${alpha})`;
  ctx.font = `700 ${Math.round(Math.min(w, h) * 0.055)}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(wmText, 0, -Math.round(h * 0.14));
  ctx.fillText(wmText, 0, Math.round(h * 0.16));
  ctx.restore();

  // Integrated badge near center-bottom content (anti-crop)
  ctx.save();
  const badgeFontSize = Math.round(Math.min(w, h) * 0.02);
  ctx.font = `600 ${badgeFontSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
  const label = `Made on ${wmText}`;
  const textWidth = ctx.measureText(label).width;
  const badgeW = textWidth + (wmLogoImg ? 42 : 24);
  const badgeH = Math.round(badgeFontSize * 1.9);
  const bx = w - badgeW - Math.round(w * 0.045);
  const by = h - badgeH - Math.round(h * 0.045);

  ctx.fillStyle = isDarkSurface ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.85)';
  ctx.strokeStyle = isDarkSurface ? 'rgba(255, 255, 255, 0.18)' : 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, bx, by, badgeW, badgeH, 8);
  ctx.fill();
  ctx.stroke();

  let tx = bx + 12;
  if (wmLogoImg) {
    const iconSize = Math.round(badgeH * 0.62);
    ctx.drawImage(wmLogoImg, bx + 9, by + (badgeH - iconSize) / 2, iconSize, iconSize);
    tx += iconSize + 6;
  }
  ctx.fillStyle = isDarkSurface ? '#E2E8F0' : '#334155';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, tx, by + badgeH / 2);
  ctx.restore();
}

export interface QuizSlideRenderParams {
  width: number;
  height: number;
  question: QuizQuestion;
  questionIndex: number;
  totalQuestions: number;
  remainingSeconds: number;
  totalSeconds: number;
  revealAnswer: boolean;
  entranceProgress?: number;
  timerTickProgress?: number; // 0..1 elapsed inside current integer second
  isTimerActive?: boolean;
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  forExport: boolean;
}

export async function renderQuizSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  params: QuizSlideRenderParams
): Promise<void> {
  const { settings, appConfig, isProActive, forExport } = params;
  const theme = resolveVisualTheme(settings, isProActive, !forExport, appConfig);

  const [bgImg, chLogoImg, wmLogoImg] = await Promise.all([
    loadImageSafe(theme.bgImageUrl),
    isProActive || !forExport ? loadImageSafe(settings.channelLogoUrl) : Promise.resolve(null),
    !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
  ]);

  drawQuizSlideSync(ctx, params, theme, bgImg, chLogoImg, wmLogoImg);
}

export function drawQuizSlideSync(
  ctx: CanvasRenderingContext2D,
  params: QuizSlideRenderParams,
  theme: ResolvedVisualTheme,
  bgImg: HTMLImageElement | null,
  chLogoImg: HTMLImageElement | null,
  wmLogoImg: HTMLImageElement | null
): void {
  const {
    width: w,
    height: h,
    question,
    questionIndex,
    totalQuestions,
    remainingSeconds,
    totalSeconds,
    revealAnswer,
    settings,
    appConfig,
    isProActive,
  } = params;

  const isPortrait = h > w;

  // 1. Background
  if (theme.bgGradientEnd) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme.bgColor);
    grad.addColorStop(1, theme.bgGradientEnd);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = theme.bgColor;
  }
  ctx.fillRect(0, 0, w, h);

  if (bgImg) {
    drawCoverImage(ctx, bgImg, w, h);
    if (theme.bgOverlayOpacity > 0) {
      ctx.fillStyle = theme.isDarkSurface
        ? `rgba(15, 23, 42, ${theme.bgOverlayOpacity / 100})`
        : `rgba(255, 255, 255, ${theme.bgOverlayOpacity / 100})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  const padX = isPortrait ? Math.round(w * 0.065) : Math.round(w * 0.055);
  const topY = isPortrait ? Math.round(h * 0.09) : Math.round(h * 0.055);

  const animType: SlideTransitionType =
    question.customTransition || settings.slideTransition || 'slide';
  const eProg =
    animType === 'none' || params.entranceProgress === undefined
      ? 1
      : Math.max(0, Math.min(1, params.entranceProgress));

  const withElementEntrance = (
    x: number,
    y: number,
    bw: number,
    bh: number,
    rawT: number,
    drawFn: () => void
  ) => {
    if (animType === 'none' || rawT >= 1) {
      drawFn();
      return;
    }
    if (rawT <= 0) return;
    const ease = 1 - Math.pow(1 - rawT, 3);
    ctx.save();
    if (animType === 'fade') {
      ctx.globalAlpha = ease;
      ctx.translate(0, Math.round((1 - ease) * 14));
    } else if (animType === 'zoom') {
      ctx.globalAlpha = ease;
      const scale = 0.86 + 0.14 * ease;
      const cx = x + bw / 2;
      const cy = y + bh / 2;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
    } else if (animType === 'wipe') {
      ctx.beginPath();
      ctx.rect(x - 4, y - 4, Math.round((bw + 8) * ease), bh + 8);
      ctx.clip();
    } else {
      // 'slide': glide smoothly from right
      ctx.globalAlpha = ease;
      ctx.translate(Math.round((1 - ease) * 56), 0);
    }
    drawFn();
    ctx.restore();
  };

  // 2. Top Header Bar (Channel Name / Logo + Subject + Counter + Animated Timer)
  ctx.save();
  let headerLeftX = padX;
  const headerH = Math.round(Math.min(w, h) * 0.075);
  if (chLogoImg && (isProActive || !params.forExport)) {
    const logoSize = Math.round(headerH * 0.85);
    ctx.save();
    ctx.translate(headerLeftX, topY);
    drawRoundedRect(ctx, 0, 0, logoSize, logoSize, 10);
    ctx.clip();
    drawCoverImage(ctx, chLogoImg, logoSize, logoSize);
    ctx.restore();
    headerLeftX += logoSize + 14;
  }

  const headerTextAnim = Math.min(1, eProg / 0.36);
  withElementEntrance(headerLeftX, topY, Math.round(w * 0.45), headerH, headerTextAnim, () => {
    ctx.fillStyle = theme.textColor;
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.03)}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(settings.channelName || 'QuizPatra Class', headerLeftX, topY);

    ctx.fillStyle = theme.mutedColor;
    ctx.font = `500 ${Math.round(Math.min(w, h) * 0.02)}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    ctx.fillText(
      settings.subjectTag || settings.quizTitle || 'MCQ Practice',
      headerLeftX,
      topY + Math.round(Math.min(w, h) * 0.036)
    );
  });

  // Question counter + Animated Countdown Pill
  const timerBoxW = Math.round(Math.min(w, h) * 0.2);
  const timerBoxH = Math.round(Math.min(w, h) * 0.074);
  const timerX = w - padX - timerBoxW;
  const displaySec = Math.max(0, Math.ceil(remainingSeconds));
  const isUrgent = !revealAnswer && params.isTimerActive && displaySec <= 3 && displaySec > 0;
  const tickProg =
    params.timerTickProgress === undefined
      ? 1
      : Math.max(0, Math.min(1, params.timerTickProgress));
  const timerAccent = revealAnswer
    ? theme.correctBorder
    : isUrgent
    ? '#EF4444'
    : theme.accentColor;

  // Expanding pulse halo on every countdown tick (9, 8, 7, ..., 1)
  if (!revealAnswer && params.isTimerActive && tickProg < 0.55) {
    const pulseNorm = tickProg / 0.55;
    const expand = Math.round(10 * pulseNorm);
    ctx.save();
    ctx.globalAlpha = 0.42 * (1 - pulseNorm);
    ctx.strokeStyle = timerAccent;
    ctx.lineWidth = 3;
    drawRoundedRect(
      ctx,
      timerX - expand,
      topY - expand,
      timerBoxW + expand * 2,
      timerBoxH + expand * 2,
      12 + expand * 0.5
    );
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = revealAnswer ? theme.correctBg : theme.cardBg;
  ctx.strokeStyle = timerAccent;
  ctx.lineWidth = isUrgent ? 2.5 : 2;
  drawRoundedRect(ctx, timerX, topY, timerBoxW, timerBoxH, 12);
  ctx.fill();
  ctx.stroke();

  if (revealAnswer) {
    ctx.fillStyle = theme.correctText;
    ctx.font = `700 ${Math.round(Math.min(w, h) * 0.026)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`ANS: ${question.correctOption}`, timerX + timerBoxW / 2, topY + timerBoxH / 2);
  } else {
    // Circular countdown ring inside left of timer pill
    const ringR = Math.round(timerBoxH * 0.31);
    const ringCx = timerX + Math.round(timerBoxH * 0.52);
    const ringCy = topY + timerBoxH / 2;
    const ratioForRing =
      totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;

    ctx.save();
    ctx.beginPath();
    ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    if (ratioForRing > 0) {
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratioForRing);
      ctx.strokeStyle = timerAccent;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();

    // Pop-animated countdown digit (9, 8, 7, ..., 1)
    const popNorm = params.isTimerActive ? Math.min(1, tickProg / 0.38) : 1;
    const popEase = 1 - Math.pow(1 - popNorm, 3);
    const digitScale = params.isTimerActive ? 1 + 0.45 * (1 - popEase) : 1;
    const digitSlideY = params.isTimerActive ? Math.round(-6 * (1 - popEase)) : 0;
    const numCx = timerX + timerBoxW * 0.65;
    const numCy = topY + timerBoxH / 2 + digitSlideY;

    ctx.save();
    ctx.translate(numCx, numCy);
    ctx.scale(digitScale, digitScale);
    ctx.globalAlpha = params.isTimerActive ? 0.35 + 0.65 * popEase : 1;
    ctx.fillStyle = timerAccent;
    ctx.font = `800 ${Math.round(Math.min(w, h) * 0.031)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${displaySec}s`, 0, 0);
    ctx.restore();
  }

  const counterAnim = Math.min(1, Math.max(0, (eProg - 0.04) / 0.36));
  withElementEntrance(timerX - 140, topY, 128, timerBoxH, counterAnim, () => {
    ctx.fillStyle = theme.mutedColor;
    ctx.font = `600 ${Math.round(Math.min(w, h) * 0.022)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `Q ${questionIndex + 1} / ${totalQuestions}`,
      timerX - 16,
      topY + timerBoxH / 2
    );
  });
  ctx.restore();

  // 3. Progress Timer Bar (smooth 60fps drain)
  const barY = topY + Math.round(Math.min(w, h) * 0.092);
  const barW = w - padX * 2;
  const barH = 8;
  ctx.fillStyle = theme.cardBorder;
  drawRoundedRect(ctx, padX, barY, barW, barH, 4);
  ctx.fill();

  const ratio =
    totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
  const activeBarW = revealAnswer ? barW : Math.round(barW * ratio);
  if (activeBarW > 0) {
    ctx.fillStyle = timerAccent;
    drawRoundedRect(ctx, padX, barY, activeBarW, barH, 4);
    ctx.fill();
  }

  // 4. Question Card + Line-by-Line Animated Question Text
  const qCardY = barY + Math.round(h * 0.032);
  const qCardW = w - padX * 2;
  const qCardH = isPortrait ? Math.round(h * 0.24) : Math.round(h * 0.28);
  const qCardAnim = Math.max(0, Math.min(1, eProg / 0.44));

  withElementEntrance(padX, qCardY, qCardW, qCardH, qCardAnim, () => {
    ctx.fillStyle = theme.cardBg;
    ctx.strokeStyle = theme.cardBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, padX, qCardY, qCardW, qCardH, 16);
    ctx.fill();
    ctx.stroke();

    // Auto-fit question font
    const qTextPad = Math.round(qCardW * 0.045);
    const qMaxW = qCardW - qTextPad * 2;
    let qFontSize = isPortrait ? Math.round(w * 0.044) : Math.round(h * 0.045);
    let qLines: string[] = [];
    while (qFontSize >= 18) {
      ctx.font = `700 ${qFontSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      qLines = wrapTextLines(ctx, `Q${questionIndex + 1}. ${question.question}`, qMaxW);
      const totalTextH = qLines.length * qFontSize * 1.38;
      if (totalTextH <= qCardH - 36) break;
      qFontSize -= 2;
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const lineH = Math.round(qFontSize * 1.38);
    const qStartY = qCardY + Math.max(18, Math.round((qCardH - qLines.length * lineH) / 2));
    qLines.forEach((line, idx) => {
      const lineAnim = Math.max(0, Math.min(1, (eProg - (0.08 + idx * 0.08)) / 0.34));
      withElementEntrance(padX + qTextPad, qStartY + idx * lineH, qMaxW, lineH, lineAnim, () => {
        ctx.fillStyle = theme.textColor;
        ctx.font = `700 ${qFontSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
        ctx.fillText(line, padX + qTextPad, qStartY + idx * lineH);
      });
    });
  });

  // 5. Options Grid (2x2 on landscape, 1x4 on portrait) with animated Option Box & Text
  const optsStartY = qCardY + qCardH + Math.round(h * 0.028);
  const optionKeys: OptionKey[] = ['A', 'B', 'C', 'D'];
  const bottomReserve = isPortrait ? Math.round(h * 0.16) : Math.round(h * 0.11);
  const availOptH = h - optsStartY - bottomReserve;

  if (isPortrait) {
    const gap = Math.round(h * 0.016);
    const optH = Math.floor((availOptH - gap * 3) / 4);
    optionKeys.forEach((key, i) => {
      const oy = optsStartY + i * (optH + gap);
      const optAnim = Math.max(0, Math.min(1, (eProg - (0.16 + i * 0.11)) / 0.42));
      const textAnim = Math.max(0, Math.min(1, (eProg - (0.22 + i * 0.11)) / 0.38));
      withElementEntrance(padX, oy, qCardW, optH, optAnim, () => {
        drawOptionBox(ctx, {
          x: padX,
          y: oy,
          w: qCardW,
          h: optH,
          key,
          text: question.options[key],
          isCorrect: revealAnswer && question.correctOption === key,
          theme,
          baseFontSize: Math.round(w * 0.036),
          textAnimProgress: textAnim,
          animType,
        });
      });
    });
  } else {
    const colGap = Math.round(w * 0.022);
    const rowGap = Math.round(h * 0.028);
    const optW = Math.floor((qCardW - colGap) / 2);
    const optH = Math.floor((availOptH - rowGap) / 2);
    optionKeys.forEach((key, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ox = padX + col * (optW + colGap);
      const oy = optsStartY + row * (optH + rowGap);
      const optAnim = Math.max(0, Math.min(1, (eProg - (0.16 + i * 0.11)) / 0.42));
      const textAnim = Math.max(0, Math.min(1, (eProg - (0.22 + i * 0.11)) / 0.38));
      withElementEntrance(ox, oy, optW, optH, optAnim, () => {
        drawOptionBox(ctx, {
          x: ox,
          y: oy,
          w: optW,
          h: optH,
          key,
          text: question.options[key],
          isCorrect: revealAnswer && question.correctOption === key,
          theme,
          baseFontSize: Math.round(h * 0.034),
          textAnimProgress: textAnim,
          animType,
        });
      });
    });
  }

  // 6. Footer CTA (with smooth text entrance)
  const footerY = isPortrait ? h - Math.round(h * 0.11) : h - Math.round(h * 0.068);
  const footerAnim = Math.max(0, Math.min(1, (eProg - 0.52) / 0.42));
  withElementEntrance(padX, footerY - 18, qCardW, 36, footerAnim, () => {
    ctx.fillStyle = theme.mutedColor;
    ctx.font = `600 ${Math.round(Math.min(w, h) * 0.021)}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      revealAnswer && question.explanation
        ? `Note: ${question.explanation.slice(0, 82)}`
        : settings.channelFooter || 'Subscribe for Daily Practice',
      padX,
      footerY
    );
  });

  // 7. Anti-crop Watermark for Free users
  if (!isProActive) {
    drawAntiCropWatermark(ctx, w, h, theme.isDarkSurface, appConfig, wmLogoImg);
  }
}

function drawOptionBox(
  ctx: CanvasRenderingContext2D,
  params: {
    x: number;
    y: number;
    w: number;
    h: number;
    key: OptionKey;
    text: string;
    isCorrect: boolean;
    theme: ResolvedVisualTheme;
    baseFontSize: number;
    textAnimProgress?: number;
    animType?: SlideTransitionType;
  }
) {
  const {
    x,
    y,
    w,
    h,
    key,
    text,
    isCorrect,
    theme,
    baseFontSize,
    textAnimProgress = 1,
    animType = 'slide',
  } = params;
  ctx.fillStyle = isCorrect ? theme.correctBg : theme.optionBg;
  ctx.strokeStyle = isCorrect ? theme.correctBorder : theme.optionBorder;
  ctx.lineWidth = isCorrect ? 3 : 1.5;
  drawRoundedRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.stroke();

  const badgeSize = Math.min(Math.round(h * 0.56), 48);
  const badgeX = x + 16;
  const badgeY = y + Math.round((h - badgeSize) / 2);

  ctx.fillStyle = isCorrect ? theme.correctBorder : theme.accentColor;
  drawRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 10);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(badgeSize * 0.52)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(key, badgeX + badgeSize / 2, badgeY + badgeSize / 2);

  const textX = badgeX + badgeSize + 16;
  const maxTextW = w - (textX - x) - 18;
  let fontSize = baseFontSize;
  let lines: string[] = [];
  while (fontSize >= 14) {
    ctx.font = `${isCorrect ? 700 : 600} ${fontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    lines = wrapTextLines(ctx, text, maxTextW);
    if (lines.length * fontSize * 1.28 <= h - 14) break;
    fontSize -= 2;
  }

  if (animType !== 'none' && textAnimProgress <= 0) {
    return;
  }

  const tEase = 1 - Math.pow(1 - Math.max(0, Math.min(1, textAnimProgress)), 3);
  ctx.save();
  if (animType !== 'none' && textAnimProgress < 1) {
    if (animType === 'wipe') {
      ctx.beginPath();
      ctx.rect(textX, y + 4, Math.round(maxTextW * tEase), h - 8);
      ctx.clip();
    } else if (animType === 'zoom') {
      ctx.globalAlpha = tEase;
      const s = 0.9 + 0.1 * tEase;
      const cx = textX + maxTextW / 2;
      const cy = y + h / 2;
      ctx.translate(cx, cy);
      ctx.scale(s, s);
      ctx.translate(-cx, -cy);
    } else if (animType === 'fade') {
      ctx.globalAlpha = tEase;
      ctx.translate(0, Math.round((1 - tEase) * 10));
    } else {
      ctx.globalAlpha = tEase;
      ctx.translate(Math.round((1 - tEase) * 28), 0);
    }
  }

  ctx.fillStyle = isCorrect ? theme.correctText : theme.textColor;
  ctx.font = `${isCorrect ? 700 : 600} ${fontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const lh = Math.round(fontSize * 1.28);
  const startY = y + Math.max(8, Math.round((h - lines.length * lh) / 2));
  lines.forEach((line, idx) => {
    ctx.fillText(line, textX, startY + idx * lh);
  });
  ctx.restore();
}

export function drawTransitionFrameSync(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fromSource: HTMLCanvasElement,
  toSource: HTMLCanvasElement,
  transition: SlideTransitionType,
  rawProgress: number,
  accentColor = '#6366F1'
): void {
  const p = Math.max(0, Math.min(1, rawProgress));
  if (transition === 'none' || p >= 1) {
    ctx.drawImage(toSource, 0, 0, w, h);
    return;
  }

  // Smooth easeInOutCubic
  const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  if (transition === 'fade') {
    ctx.drawImage(fromSource, 0, 0, w, h);
    ctx.globalAlpha = ease;
    ctx.drawImage(toSource, 0, 0, w, h);
  } else if (transition === 'zoom') {
    const outScale = 1 - 0.08 * ease;
    const outW = w * outScale;
    const outH = h * outScale;
    ctx.globalAlpha = 1 - ease;
    ctx.drawImage(fromSource, (w - outW) / 2, (h - outH) / 2, outW, outH);

    const inScale = 1.08 - 0.08 * ease;
    const inW = w * inScale;
    const inH = h * inScale;
    ctx.globalAlpha = ease;
    ctx.drawImage(toSource, (w - inW) / 2, (h - inH) / 2, inW, inH);
  } else if (transition === 'wipe') {
    ctx.drawImage(fromSource, 0, 0, w, h);
    const splitX = Math.round(w * ease);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    ctx.drawImage(toSource, 0, 0, w, h);
    ctx.restore();

    if (splitX > 0 && splitX < w) {
      ctx.fillStyle = accentColor;
      ctx.fillRect(splitX - 3, 0, 6, h);
    }
  } else {
    // Default 'slide': parallax push left with soft depth shadow
    const fromShift = -Math.round(w * 0.32 * ease);
    ctx.drawImage(fromSource, fromShift, 0, w, h);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.32 * ease})`;
    ctx.fillRect(0, 0, w, h);

    const toX = Math.round(w * (1 - ease));
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = -8;
    ctx.drawImage(toSource, toX, 0, w, h);
    ctx.restore();
  }

  ctx.restore();
}

export async function exportQuizVideoBlob(params: {
  questions: QuizQuestion[];
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  onProgress: (info: { currentSlide: number; totalSlides: number; elapsedSec: number; percent: number }) => void;
  signal: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const { questions, settings, appConfig, isProActive, onProgress, signal } = params;
  const isPortrait = settings.aspectRatio === '9:16';
  const width = isPortrait ? 720 : 1280;
  const height = isPortrait ? 1280 : 720;

  // Attach canvas off-viewport in DOM (required by Chromium/Android/Safari so captureStream emits real video frames)
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.position = 'fixed';
  canvas.style.left = '-99999px';
  canvas.style.top = '0px';
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.style.opacity = '0.01';
  canvas.style.pointerEvents = 'none';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    canvas.remove();
    throw new Error('Canvas 2D context unavailable');
  }

  const theme = resolveVisualTheme(settings, isProActive, false, appConfig);
  const [bgImg, chLogoImg, wmLogoImg] = await Promise.all([
    loadImageSafe(theme.bgImageUrl),
    isProActive ? loadImageSafe(settings.channelLogoUrl) : Promise.resolve(null),
    !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
  ]);

  const defaultTimerSec = Math.max(1, Math.min(300, settings.timerSeconds || 10));
  const revealSec = Math.max(1, Math.min(60, settings.revealSeconds || 3));
  const defaultTransition: SlideTransitionType = settings.slideTransition || 'slide';
  const totalDurationMs = questions.reduce((sum, q, idx) => {
    const t = Math.max(1, Math.min(300, q.customTimerSeconds || defaultTimerSec));
    const qTrans = q.customTransition || defaultTransition;
    const tMs = idx > 0 && qTrans !== 'none' ? 480 : 0;
    return sum + (t + revealSec) * 1000 + tMs;
  }, 0);

  // Offscreen scratch buffers for smooth slide transitions
  const fromBuf = document.createElement('canvas');
  fromBuf.width = width;
  fromBuf.height = height;
  const fromCtx = fromBuf.getContext('2d', { alpha: false });

  const toBuf = document.createElement('canvas');
  toBuf.width = width;
  toBuf.height = height;
  const toCtx = toBuf.getContext('2d', { alpha: false });

  // Paint initial frame synchronously BEFORE captureStream & MediaRecorder start
  const firstTimer = Math.max(1, Math.min(300, questions[0].customTimerSeconds || defaultTimerSec));
  drawQuizSlideSync(
    ctx,
    {
      width,
      height,
      question: questions[0],
      questionIndex: 0,
      totalQuestions: questions.length,
      remainingSeconds: firstTimer,
      totalSeconds: firstTimer,
      revealAnswer: false,
      settings,
      appConfig,
      isProActive,
      forExport: true,
    },
    theme,
    bgImg,
    chLogoImg,
    wmLogoImg
  );

  const audio = settings.soundEnabled ? new QuizAudioEngine(true) : null;
  if (audio) {
    await audio.resume();
  }

  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    audio?.close();
    canvas.remove();
    throw new Error('Aapka browser video recording support nahi karta. Chrome ya Edge browser use karein.');
  }

  const videoStream = canvas.captureStream(30);
  const videoTracks = videoStream.getVideoTracks();
  const primaryVideoTrack = videoTracks[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;
  const audioStream = audio ? audio.getStream() : null;
  const combinedStream = new MediaStream([
    ...videoTracks,
    ...(audioStream ? audioStream.getAudioTracks() : []),
  ]);

  const mimeCandidates = audioStream
    ? [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm',
        'video/mp4',
      ];
  const selectedMime =
    mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

  let recorder: MediaRecorder;
  try {
    recorder = selectedMime
      ? new MediaRecorder(combinedStream, { mimeType: selectedMime, videoBitsPerSecond: 3500000 })
      : new MediaRecorder(combinedStream);
  } catch {
    recorder = new MediaRecorder(combinedStream);
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      audio?.close();
      videoTracks.forEach((t) => t.stop());
      const finalType = recorder.mimeType || selectedMime || 'video/webm';
      resolve(new Blob(chunks, { type: finalType }));
    };
    recorder.onerror = () => {
      audio?.close();
      videoTracks.forEach((t) => t.stop());
      reject(new Error('Video recording error aaya. Dobara try karein.'));
    };
  });
  stopPromise.catch(() => undefined);

  try {
    recorder.start(200);
    primaryVideoTrack?.requestFrame?.();

    let elapsedTotalMs = 0;
    for (let idx = 0; idx < questions.length; idx++) {
      if (signal.aborted) {
        if (recorder.state !== 'inactive') recorder.stop();
        throw new Error('Video export cancelled');
      }

      const q = questions[idx];
      const timerSec = Math.max(1, Math.min(300, q.customTimerSeconds || defaultTimerSec));
      const slideDurationMs = (timerSec + revealSec) * 1000;
      const qTransition: SlideTransitionType = q.customTransition || defaultTransition;
      const qTransitionMs = qTransition === 'none' ? 0 : 480;

      // Render smooth transition between previous question's end and this question's start
      if (idx > 0 && qTransitionMs > 0 && fromCtx && toCtx) {
        const prevQ = questions[idx - 1];
        const prevTimer = Math.max(1, Math.min(300, prevQ.customTimerSeconds || defaultTimerSec));
        drawQuizSlideSync(
          fromCtx,
          {
            width,
            height,
            question: prevQ,
            questionIndex: idx - 1,
            totalQuestions: questions.length,
            remainingSeconds: 0,
            totalSeconds: prevTimer,
            revealAnswer: true,
            entranceProgress: 1,
            settings,
            appConfig,
            isProActive,
            forExport: true,
          },
          theme,
          bgImg,
          chLogoImg,
          wmLogoImg
        );
        drawQuizSlideSync(
          toCtx,
          {
            width,
            height,
            question: q,
            questionIndex: idx,
            totalQuestions: questions.length,
            remainingSeconds: timerSec,
            totalSeconds: timerSec,
            revealAnswer: false,
            entranceProgress: 0,
            settings,
            appConfig,
            isProActive,
            forExport: true,
          },
          theme,
          bgImg,
          chLogoImg,
          wmLogoImg
        );

        const transStart = performance.now();
        while (true) {
          if (signal.aborted) {
            if (recorder.state !== 'inactive') recorder.stop();
            throw new Error('Video export cancelled');
          }
          const transElapsed = performance.now() - transStart;
          if (transElapsed >= qTransitionMs) break;
          drawTransitionFrameSync(
            ctx,
            width,
            height,
            fromBuf,
            toBuf,
            qTransition,
            transElapsed / qTransitionMs,
            theme.accentColor
          );
          primaryVideoTrack?.requestFrame?.();
          await new Promise((r) => setTimeout(r, 33));
        }
        elapsedTotalMs += qTransitionMs;
      }

      let lastTickSec = timerSec + 1;
      let chimePlayed = false;

      const slideStart = performance.now();
      while (true) {
        if (signal.aborted) {
          if (recorder.state !== 'inactive') recorder.stop();
          throw new Error('Video export cancelled');
        }
        const now = performance.now();
        const slideElapsedMs = now - slideStart;
        if (slideElapsedMs >= slideDurationMs) break;

        const isReveal = slideElapsedMs >= timerSec * 1000;
        const remainingSeconds = isReveal ? 0 : Math.max(0, timerSec - slideElapsedMs / 1000);
        const ceilSec = Math.ceil(remainingSeconds);
        const entranceProgress = qTransition === 'none' ? 1 : Math.min(1, slideElapsedMs / 650);
        const timerTickProgress = isReveal ? 1 : Math.max(0, Math.min(1, ceilSec - remainingSeconds));

        if (!isReveal && ceilSec < lastTickSec && ceilSec > 0) {
          lastTickSec = ceilSec;
          if (settings.soundEnabled) audio?.playTick(ceilSec <= 3);
        }
        if (isReveal && !chimePlayed) {
          chimePlayed = true;
          if (settings.soundEnabled) audio?.playRevealChime();
        }

        drawQuizSlideSync(
          ctx,
          {
            width,
            height,
            question: q,
            questionIndex: idx,
            totalQuestions: questions.length,
            remainingSeconds,
            totalSeconds: timerSec,
            revealAnswer: isReveal,
            entranceProgress,
            timerTickProgress,
            isTimerActive: !isReveal,
            settings,
            appConfig,
            isProActive,
            forExport: true,
          },
          theme,
          bgImg,
          chLogoImg,
          wmLogoImg
        );
        primaryVideoTrack?.requestFrame?.();

        const currentTotal = elapsedTotalMs + slideElapsedMs;
        onProgress({
          currentSlide: idx + 1,
          totalSlides: questions.length,
          elapsedSec: Math.round(currentTotal / 1000),
          percent: Math.min(99, Math.round((currentTotal / totalDurationMs) * 100)),
        });

        await new Promise((r) => setTimeout(r, 33));
      }

      elapsedTotalMs += slideDurationMs;
    }

    // Flush final frame before stopping recorder
    await new Promise((r) => setTimeout(r, 120));
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // Ignore if unsupported
      }
      recorder.stop();
    }
    const blob = await stopPromise;
    if (!blob || blob.size === 0) {
      throw new Error('Video empty record hua. Kripya dubara Export karein.');
    }
    const actualMime = blob.type || 'video/webm';
    const extension = actualMime.includes('mp4') ? 'mp4' : 'webm';
    onProgress({
      currentSlide: questions.length,
      totalSlides: questions.length,
      elapsedSec: Math.round(totalDurationMs / 1000),
      percent: 100,
    });

    return { blob, mimeType: actualMime, extension };
  } finally {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // Ignore cleanup stop errors
    }
    audio?.close();
    videoTracks.forEach((t) => t.stop());
    canvas.remove();
  }
}

export async function exportCoverThumbnailPng(params: {
  questionCount: number;
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
}): Promise<Blob> {
  const { questionCount, settings, appConfig, isProActive } = params;
  const isPortrait = settings.aspectRatio === '9:16';
  const w = isPortrait ? 720 : 1280;
  const h = isPortrait ? 1280 : 720;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const theme = resolveVisualTheme(settings, isProActive, false, appConfig);
  const [bgImg, chLogoImg, wmLogoImg] = await Promise.all([
    loadImageSafe(theme.bgImageUrl),
    isProActive ? loadImageSafe(settings.channelLogoUrl) : Promise.resolve(null),
    !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
  ]);

  if (theme.bgGradientEnd) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme.bgColor);
    grad.addColorStop(1, theme.bgGradientEnd);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = theme.bgColor;
  }
  ctx.fillRect(0, 0, w, h);

  if (bgImg) {
    drawCoverImage(ctx, bgImg, w, h);
    ctx.fillStyle = theme.isDarkSurface ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.65)';
    ctx.fillRect(0, 0, w, h);
  }

  const pad = Math.round(w * 0.07);
  ctx.fillStyle = theme.cardBg;
  ctx.strokeStyle = theme.accentColor;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, pad, Math.round(h * 0.14), w - pad * 2, Math.round(h * 0.72), 24);
  ctx.fill();
  ctx.stroke();

  if (chLogoImg && isProActive) {
    const s = Math.round(Math.min(w, h) * 0.12);
    ctx.save();
    ctx.translate((w - s) / 2, Math.round(h * 0.2));
    drawRoundedRect(ctx, 0, 0, s, s, 16);
    ctx.clip();
    drawCoverImage(ctx, chLogoImg, s, s);
    ctx.restore();
  }

  ctx.fillStyle = theme.accentColor;
  ctx.font = `700 ${Math.round(Math.min(w, h) * 0.036)}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${settings.subjectTag || 'VVI MCQ SERIES'} · ${questionCount} QUESTIONS`,
    w / 2,
    Math.round(h * 0.38)
  );

  ctx.fillStyle = theme.textColor;
  let titleSize = isPortrait ? Math.round(w * 0.075) : Math.round(h * 0.085);
  let titleLines: string[] = [];
  while (titleSize >= 24) {
    ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
    titleLines = wrapTextLines(ctx, settings.quizTitle || 'Top GK & Exam Quiz', w - pad * 3);
    if (titleLines.length <= 3) break;
    titleSize -= 4;
  }
  const lh = Math.round(titleSize * 1.25);
  const startY = Math.round(h * 0.52) - ((titleLines.length - 1) * lh) / 2;
  titleLines.forEach((l, i) => {
    ctx.fillText(l, w / 2, startY + i * lh);
  });

  ctx.fillStyle = theme.mutedColor;
  ctx.font = `600 ${Math.round(Math.min(w, h) * 0.032)}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.fillText(settings.channelName || 'QuizPatra', w / 2, Math.round(h * 0.76));

  if (!isProActive) {
    drawAntiCropWatermark(ctx, w, h, theme.isDarkSurface, appConfig, wmLogoImg);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
}

export type PdfPagePayload =
  | { kind: 'jpeg'; data: Uint8Array; width?: number; height?: number }
  | { kind: 'flate'; data: Uint8Array; width: number; height: number };

export function readJpegDimensions(jpeg: Uint8Array): { width: number; height: number } | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  let pos = 2;
  while (pos + 4 < jpeg.length) {
    if (jpeg[pos] !== 0xff) {
      pos += 1;
      continue;
    }
    while (pos < jpeg.length && jpeg[pos] === 0xff) pos += 1;
    if (pos >= jpeg.length) break;
    const marker = jpeg[pos];
    pos += 1;
    // Standalone markers without length (SOI, TEM, RST0-RST7, EOI)
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) break;
      continue;
    }
    if (pos + 2 > jpeg.length) break;
    const segLen = (jpeg[pos] << 8) | jpeg[pos + 1];
    if (segLen < 2 || pos + segLen > jpeg.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (pos + 7 <= jpeg.length) {
        const height = (jpeg[pos + 3] << 8) | jpeg[pos + 4];
        const width = (jpeg[pos + 5] << 8) | jpeg[pos + 6];
        if (width > 0 && height > 0) {
          return { width, height };
        }
      }
      break;
    }
    if (marker === 0xda) {
      // Start of Scan: image dimensions always precede SOS
      break;
    }
    pos += segLen;
  }
  return null;
}

/**
 * Pure TypeScript PDF-1.4 Binary Builder packing JPEG or lossless FlateDecode RGB A4 pages into a real .pdf Blob.
 * Preserves exact XObject dimensions and ProcSet so mobile & desktop PDF viewers never blank/white out on zoom.
 */
export function buildPdfFromPages(
  pages: PdfPagePayload[],
  pageW = 595.28,
  pageH = 841.89
): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLength = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };

  // Standard PDF-1.4 header + 4-byte binary comment
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const n = pages.length;
  const totalObjects = 2 + n * 3;
  offsets.push(0);

  // Obj 1: Catalog
  offsets[1] = byteLength;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets[2] = byteLength;
  const kids = Array.from({ length: n }, (_, i) => `${3 + i * 3} 0 R`).join(' ');
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  for (let i = 0; i < n; i++) {
    const pageObjId = 3 + i * 3;
    const contentObjId = 4 + i * 3;
    const imageObjId = 5 + i * 3;
    const page = pages[i];

    let imgW = page.width || 0;
    let imgH = page.height || 0;
    if (page.kind === 'jpeg' && (!imgW || !imgH)) {
      const parsedDims = readJpegDimensions(page.data);
      imgW = parsedDims?.width || 1654;
      imgH = parsedDims?.height || 2339;
    }

    offsets[pageObjId] = byteLength;
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(
        2
      )}] /Resources << /ProcSet [/PDF /ImageC] /XObject << /Im${i} ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    const streamStr = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im${i} Do\nQ\n`;
    offsets[contentObjId] = byteLength;
    pushStr(`${contentObjId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`);

    const filterName = page.kind === 'flate' ? '/FlateDecode' : '/DCTDecode';
    offsets[imageObjId] = byteLength;
    pushStr(
      `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${filterName} /Length ${page.data.length} >>\nstream\n`
    );
    pushBytes(page.data);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let objId = 1; objId <= totalObjects; objId++) {
    pushStr(`${String(offsets[objId]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const merged = new Uint8Array(byteLength);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return new Blob([merged], { type: 'application/pdf' });
}

export function buildPdfFromJpegPages(
  jpegBuffers: Uint8Array[],
  pageW = 595.28,
  pageH = 841.89
): Blob {
  return buildPdfFromPages(
    jpegBuffers.map((data) => {
      const dims = readJpegDimensions(data);
      return {
        kind: 'jpeg',
        data,
        width: dims?.width || 1240,
        height: dims?.height || 1754,
      };
    }),
    pageW,
    pageH
  );
}

export async function generateQuizPdfBlob(params: {
  mode: 'practice' | 'solved';
  questions: QuizQuestion[];
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  userId?: string | null;
}): Promise<Blob> {
  const vectorDoc = buildQuizVectorDocument({
    mode: params.mode,
    questions: params.questions,
    settings: params.settings,
    appConfig: params.appConfig,
    isProActive: params.isProActive,
  });
  return generateVectorPDF({
    doc: vectorDoc,
    appConfig: params.appConfig,
    isProActive: params.isProActive,
    enforceFreePageLimit: true,
    userId: params.userId,
  });
}

export async function compressImageDataUrl(
  file: File,
  maxWidth = 1280,
  maxBytesTarget = 180000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const hasAlphaType =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          file.type === 'image/svg+xml';

        let curMaxWidth = maxWidth;
        let lastOut = '';

        for (let pass = 0; pass < 6; pass++) {
          const scale = Math.min(1, curMaxWidth / img.width);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, 0, 0, w, h);

          if (pass === 0 && hasAlphaType && maxWidth <= 500) {
            const pngUrl = canvas.toDataURL('image/png');
            if (pngUrl.length <= maxBytesTarget) {
              resolve(pngUrl);
              return;
            }
            let webpQuality = 0.88;
            let webpOut = canvas.toDataURL('image/webp', webpQuality);
            if (webpOut.startsWith('data:image/webp')) {
              while (webpOut.length > maxBytesTarget && webpQuality > 0.35) {
                webpQuality -= 0.1;
                webpOut = canvas.toDataURL('image/webp', webpQuality);
              }
              if (webpOut.length <= maxBytesTarget) {
                resolve(webpOut);
                return;
              }
            }
          }

          let quality = pass === 0 ? 0.84 : 0.72;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > maxBytesTarget && quality > 0.36) {
            quality -= 0.12;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          lastOut = out;
          if (out.length <= maxBytesTarget || Math.max(w, h) <= 220) {
            resolve(out);
            return;
          }
          curMaxWidth = Math.max(200, Math.round(w * 0.76));
        }

        resolve(lastOut);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function compressShareImage1200x630(
  file: File,
  maxBytesTarget = 280000
): Promise<string> {
  const TARGET_W = 1200;
  const TARGET_H = 630;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = TARGET_W;
        canvas.height = TARGET_H;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, TARGET_W, TARGET_H);

        const scale = Math.max(TARGET_W / img.width, TARGET_H / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const offsetX = (TARGET_W - drawW) / 2;
        const offsetY = (TARGET_H - drawH) / 2;
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

        let quality = 0.86;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > maxBytesTarget && quality > 0.4) {
          quality -= 0.08;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
