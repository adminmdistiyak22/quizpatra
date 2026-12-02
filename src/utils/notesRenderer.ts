import {
  AppConfig,
  SlideTransitionType,
  StudioSettings,
  TopicNoteDocument,
  TopicSlide,
} from '../types';
import {
  drawAntiCropWatermark,
  drawCoverImage,
  drawRoundedRect,
  drawTransitionFrameSync,
  loadImageSafe,
  ResolvedVisualTheme,
  resolveVisualTheme,
  wrapTextLines,
} from './canvasRenderer';
import { buildNotesVectorDocument, generateVectorPDF } from './vectorPdfClient';

function chunkLongText(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxChars) {
    let splitAt = -1;
    // Prefer sentence boundary (. ! ? ।) inside [maxChars*0.55, maxChars]
    for (let i = Math.min(maxChars, remaining.length - 1); i >= Math.floor(maxChars * 0.5); i--) {
      const ch = remaining[i];
      if (ch === '.' || ch === '।' || ch === '!' || ch === '?') {
        splitAt = i + 1;
        break;
      }
    }
    if (splitAt === -1) {
      splitAt = remaining.lastIndexOf(' ', maxChars);
    }
    if (splitAt <= 0) {
      splitAt = maxChars;
    }
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export function buildTopicSlides(note: TopicNoteDocument): TopicSlide[] {
  const slides: TopicSlide[] = [];
  const topicTitle = (note.title || 'Study Topic').trim();

  if (note.overview.trim() || note.sections.length === 0) {
    const overviewChunks = chunkLongText(
      note.overview.trim() || 'Is topic ke sabhi mahatvapurna points aage ke slides me diye gaye hain.',
      420
    );
    overviewChunks.forEach((chunk, idx) => {
      slides.push({
        id: `${note.id}-intro-${idx + 1}`,
        slideType: 'intro',
        slideTitle: topicTitle,
        badgeLabel:
          overviewChunks.length > 1
            ? `${note.subject || 'Overview'} (${idx + 1}/${overviewChunks.length})`
            : note.subject || 'Topic Overview',
        bodyParagraph: chunk,
        bullets: idx === 0 ? note.sections.slice(0, 4).map((s) => s.heading).filter(Boolean) : [],
        calloutLabel: idx === 0 && note.sections.length > 0 ? 'Topics Covered' : undefined,
        calloutText:
          idx === 0 && note.sections.length > 0
            ? `${note.sections.length} Sections · Complete Notes & PDF`
            : undefined,
      });
    });
  }

  note.sections.forEach((sec, secIdx) => {
    const cleanBullets = (sec.bulletPoints || []).map((b) => b.trim()).filter(Boolean);
    const summaryChunks = chunkLongText(sec.summary || '', 340);

    // Pair summary chunks first, then bullets cleanly across slides so nothing overflows
    const subParts: { summary: string; bullets: string[] }[] = [];
    if (summaryChunks.length > 0) {
      summaryChunks.forEach((sc, i) => {
        if (i === summaryChunks.length - 1 && sc.length < 180 && cleanBullets.length > 0) {
          subParts.push({ summary: sc, bullets: cleanBullets.slice(0, 2) });
          const rest = cleanBullets.slice(2);
          for (let b = 0; b < rest.length; b += 3) {
            subParts.push({ summary: '', bullets: rest.slice(b, b + 3) });
          }
        } else {
          subParts.push({ summary: sc, bullets: [] });
        }
      });
      if (summaryChunks[summaryChunks.length - 1].length >= 180 && cleanBullets.length > 0) {
        for (let b = 0; b < cleanBullets.length; b += 3) {
          subParts.push({ summary: '', bullets: cleanBullets.slice(b, b + 3) });
        }
      }
    } else if (cleanBullets.length > 0) {
      for (let b = 0; b < cleanBullets.length; b += 3) {
        subParts.push({ summary: '', bullets: cleanBullets.slice(b, b + 3) });
      }
    } else {
      subParts.push({ summary: '', bullets: [] });
    }

    subParts.forEach((part, c) => {
      const isLastChunk = c === subParts.length - 1;
      const calloutParts: string[] = [];
      let calloutLabel: string | undefined;

      if (isLastChunk && sec.keyFormulaOrFact?.trim()) {
        calloutLabel = 'Key Formula / Fact';
        calloutParts.push(sec.keyFormulaOrFact.trim());
      }
      if (isLastChunk && sec.example?.trim()) {
        if (!calloutLabel) calloutLabel = 'Example';
        calloutParts.push(`Ex: ${sec.example.trim()}`);
      }

      slides.push({
        id: `${sec.id}-part-${c + 1}`,
        slideType: 'section',
        slideTitle: sec.heading || `Topic ${secIdx + 1}`,
        badgeLabel:
          subParts.length > 1
            ? `${secIdx + 1}.${c + 1} · ${note.subject || 'Notes'}`
            : `Part ${secIdx + 1}`,
        bodyParagraph: part.summary,
        bullets: part.bullets,
        calloutLabel,
        calloutText: calloutParts.length > 0 ? calloutParts.join('  ·  ') : undefined,
      });
    });
  });

  if (note.examTip?.trim()) {
    slides.push({
      id: `${note.id}-takeaway`,
      slideType: 'takeaway',
      slideTitle: 'Key Revision Note',
      badgeLabel: 'Important Tip',
      bodyParagraph: note.examTip.trim(),
      bullets: note.sections
        .map((s) => s.keyFormulaOrFact?.trim())
        .filter((v): v is string => Boolean(v))
        .slice(0, 3),
      calloutLabel: 'Notes Complete',
      calloutText: `${topicTitle} — Complete Typed PDF download ke liye Export button dabayein.`,
    });
  }

  return slides;
}

export interface NoteSlideRenderParams {
  width: number;
  height: number;
  slide: TopicSlide;
  slideIndex: number;
  totalSlides: number;
  topicTitle: string;
  subjectTag: string;
  entranceProgress?: number;
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  forExport: boolean;
}

export async function renderNoteSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  params: NoteSlideRenderParams
): Promise<void> {
  const { settings, appConfig, isProActive, forExport } = params;
  const theme = resolveVisualTheme(settings, isProActive, !forExport, appConfig);

  const [bgImg, chLogoImg, wmLogoImg] = await Promise.all([
    loadImageSafe(theme.bgImageUrl),
    isProActive || !forExport ? loadImageSafe(settings.channelLogoUrl) : Promise.resolve(null),
    !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
  ]);

  drawNoteSlideSync(ctx, params, theme, bgImg, chLogoImg, wmLogoImg);
}

export function drawNoteSlideSync(
  ctx: CanvasRenderingContext2D,
  params: NoteSlideRenderParams,
  theme: ResolvedVisualTheme,
  bgImg: HTMLImageElement | null,
  chLogoImg: HTMLImageElement | null,
  wmLogoImg: HTMLImageElement | null
): void {
  const {
    width: w,
    height: h,
    slide,
    slideIndex,
    totalSlides,
    topicTitle,
    subjectTag,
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

  const eProg = params.entranceProgress === undefined ? 1 : Math.max(0, Math.min(1, params.entranceProgress));
  const ease = 1 - Math.pow(1 - eProg, 3);

  const padX = isPortrait ? Math.round(w * 0.065) : Math.round(w * 0.055);
  const topY = isPortrait ? Math.round(h * 0.08) : Math.round(h * 0.052);

  // 2. Top Header Bar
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

  ctx.fillStyle = theme.textColor;
  ctx.font = `700 ${Math.round(Math.min(w, h) * 0.029)}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(settings.channelName || 'QuizPatra Notes', headerLeftX, topY);

  ctx.fillStyle = theme.mutedColor;
  ctx.font = `500 ${Math.round(Math.min(w, h) * 0.019)}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.fillText((subjectTag || topicTitle).slice(0, 56), headerLeftX, topY + Math.round(Math.min(w, h) * 0.035));

  // Slide Counter Pill
  const badgeW = Math.round(Math.min(w, h) * 0.19);
  const badgeH = Math.round(Math.min(w, h) * 0.064);
  const badgeX = w - padX - badgeW;
  ctx.fillStyle = theme.cardBg;
  ctx.strokeStyle = theme.accentColor;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, badgeX, topY, badgeW, badgeH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = theme.accentColor;
  ctx.font = `700 ${Math.round(Math.min(w, h) * 0.022)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`SLIDE ${slideIndex + 1}/${Math.max(1, totalSlides)}`, badgeX + badgeW / 2, topY + badgeH / 2);
  ctx.restore();

  // Divider Bar
  const barY = topY + Math.round(Math.min(w, h) * 0.088);
  const contentW = w - padX * 2;
  ctx.fillStyle = theme.cardBorder;
  drawRoundedRect(ctx, padX, barY, contentW, 5, 3);
  ctx.fill();
  const progRatio = totalSlides > 0 ? (slideIndex + 1) / totalSlides : 1;
  ctx.fillStyle = theme.accentColor;
  drawRoundedRect(ctx, padX, barY, Math.round(contentW * progRatio), 5, 3);
  ctx.fill();

  // 3. Main Slide Card
  const cardY = barY + Math.round(h * 0.028);
  const bottomReserve = isPortrait ? Math.round(h * 0.115) : Math.round(h * 0.095);
  const cardH = h - cardY - bottomReserve;

  ctx.save();
  if (eProg < 1) {
    ctx.globalAlpha = ease;
    ctx.translate(Math.round((1 - ease) * 32), 0);
  }

  ctx.fillStyle = theme.cardBg;
  ctx.strokeStyle = theme.cardBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, padX, cardY, contentW, cardH, 18);
  ctx.fill();
  ctx.stroke();

  const innerPad = Math.round(contentW * 0.042);
  const innerW = contentW - innerPad * 2;
  let cursorY = cardY + Math.round(cardH * 0.055);

  // Badge label pill inside card
  const pillFontSize = Math.round(Math.min(w, h) * 0.02);
  ctx.font = `700 ${pillFontSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
  const pillLabel = slide.badgeLabel.toUpperCase().slice(0, 32);
  const pillTextW = ctx.measureText(pillLabel).width;
  const pillW = Math.min(innerW, pillTextW + 26);
  const pillH = Math.round(pillFontSize * 1.75);
  ctx.fillStyle = theme.accentColor;
  drawRoundedRect(ctx, padX + innerPad, cursorY, pillW, pillH, 8);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillLabel, padX + innerPad + 13, cursorY + pillH / 2);

  cursorY += pillH + Math.round(cardH * 0.032);

  // Slide Title
  let titleSize = isPortrait ? Math.round(w * 0.048) : Math.round(h * 0.048);
  let titleLines: string[] = [];
  while (titleSize >= 20) {
    ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
    titleLines = wrapTextLines(ctx, slide.slideTitle, innerW);
    if (titleLines.length <= 2) break;
    titleSize -= 2;
  }
  ctx.fillStyle = theme.textColor;
  ctx.textBaseline = 'top';
  const titleLineH = Math.round(titleSize * 1.28);
  titleLines.forEach((line) => {
    ctx.fillText(line, padX + innerPad, cursorY);
    cursorY += titleLineH;
  });

  cursorY += Math.round(cardH * 0.022);

  // Callout reservation at bottom of card if present
  let calloutBoxH = 0;
  let calloutLines: string[] = [];
  const calloutFontSize = isPortrait ? Math.round(w * 0.029) : Math.round(h * 0.026);
  if (slide.calloutText) {
    ctx.font = `600 ${calloutFontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    const prefix = slide.calloutLabel ? `${slide.calloutLabel}: ` : '';
    calloutLines = wrapTextLines(ctx, `${prefix}${slide.calloutText}`, innerW - 36).slice(0, 3);
    calloutBoxH = Math.round(calloutLines.length * calloutFontSize * 1.35 + 24);
  }

  const maxBodyY = cardY + cardH - Math.round(cardH * 0.045) - (calloutBoxH > 0 ? calloutBoxH + 16 : 0);

  // Body Paragraph & Bullets auto-fit
  let bodyFontSize = isPortrait ? Math.round(w * 0.035) : Math.round(h * 0.031);
  let fittedParaLines: string[] = [];
  let fittedBullets: string[][] = [];

  while (bodyFontSize >= 15) {
    ctx.font = `500 ${bodyFontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    const lh = Math.round(bodyFontSize * 1.38);
    fittedParaLines = slide.bodyParagraph ? wrapTextLines(ctx, slide.bodyParagraph, innerW) : [];
    fittedBullets = slide.bullets.map((b) => wrapTextLines(ctx, b, innerW - 32));
    const paraH = fittedParaLines.length * lh + (fittedParaLines.length > 0 ? 14 : 0);
    const bulletsH = fittedBullets.reduce((acc, lines) => acc + lines.length * lh + 10, 0);
    if (cursorY + paraH + bulletsH <= maxBodyY) break;
    bodyFontSize -= 2;
  }

  const bodyLh = Math.round(bodyFontSize * 1.38);
  if (fittedParaLines.length > 0) {
    ctx.fillStyle = theme.textColor;
    ctx.font = `500 ${bodyFontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    fittedParaLines.forEach((l) => {
      if (cursorY + bodyLh <= maxBodyY) {
        ctx.fillText(l, padX + innerPad, cursorY);
        cursorY += bodyLh;
      }
    });
    cursorY += 12;
  }

  fittedBullets.forEach((bLines) => {
    if (cursorY + bodyLh > maxBodyY) return;
    // Accent bullet dot
    ctx.fillStyle = theme.accentColor;
    ctx.beginPath();
    ctx.arc(padX + innerPad + 9, cursorY + Math.round(bodyLh * 0.45), 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = theme.textColor;
    ctx.font = `600 ${bodyFontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    bLines.forEach((l) => {
      if (cursorY + bodyLh <= maxBodyY) {
        ctx.fillText(l, padX + innerPad + 26, cursorY);
        cursorY += bodyLh;
      }
    });
    cursorY += 8;
  });

  // Draw Callout Box
  if (calloutBoxH > 0 && calloutLines.length > 0) {
    const cy = cardY + cardH - Math.round(cardH * 0.045) - calloutBoxH;
    ctx.fillStyle = theme.correctBg;
    ctx.strokeStyle = theme.correctBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, padX + innerPad, cy, innerW, calloutBoxH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = theme.correctText;
    ctx.font = `600 ${calloutFontSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
    const cLh = Math.round(calloutFontSize * 1.35);
    calloutLines.forEach((line, idx) => {
      ctx.fillText(line, padX + innerPad + 18, cy + 12 + idx * cLh);
    });
  }

  ctx.restore();

  // 4. Footer CTA
  const footerY = h - Math.round(bottomReserve * 0.52);
  ctx.fillStyle = theme.mutedColor;
  ctx.font = `600 ${Math.round(Math.min(w, h) * 0.02)}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(settings.channelFooter || 'Like · Share · Subscribe for Complete Notes', padX, footerY);

  // 5. Anti-crop Watermark for Free users
  if (!isProActive) {
    drawAntiCropWatermark(ctx, w, h, theme.isDarkSurface, appConfig, wmLogoImg);
  }
}

export async function exportNotesVideoBlob(params: {
  note: TopicNoteDocument;
  slides: TopicSlide[];
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  onProgress: (info: { currentSlide: number; totalSlides: number; elapsedSec: number; percent: number }) => void;
  signal: AbortSignal;
}): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const { note, slides, settings, appConfig, isProActive, onProgress, signal } = params;
  const isPortrait = settings.aspectRatio === '9:16';
  const width = isPortrait ? 720 : 1280;
  const height = isPortrait ? 1280 : 720;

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

  const slideSec = Math.max(4, Math.min(60, settings.timerSeconds || 12));
  const transitionType: SlideTransitionType = settings.slideTransition || 'slide';
  const transMs = transitionType === 'none' ? 0 : 450;
  const totalDurationMs = slides.length * slideSec * 1000 + Math.max(0, slides.length - 1) * transMs;

  const fromBuf = document.createElement('canvas');
  fromBuf.width = width;
  fromBuf.height = height;
  const fromCtx = fromBuf.getContext('2d', { alpha: false });

  const toBuf = document.createElement('canvas');
  toBuf.width = width;
  toBuf.height = height;
  const toCtx = toBuf.getContext('2d', { alpha: false });

  drawNoteSlideSync(
    ctx,
    {
      width,
      height,
      slide: slides[0],
      slideIndex: 0,
      totalSlides: slides.length,
      topicTitle: note.title,
      subjectTag: note.subject,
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

  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    canvas.remove();
    throw new Error('Aapka browser video recording support nahi karta. Chrome ya Edge browser use karein.');
  }

  const videoStream = canvas.captureStream(30);
  const videoTracks = videoStream.getVideoTracks();
  const primaryVideoTrack = videoTracks[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;

  const mimeCandidates = [
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9',
    'video/webm',
    'video/mp4',
  ];
  const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  let recorder: MediaRecorder;
  try {
    recorder = selectedMime
      ? new MediaRecorder(videoStream, { mimeType: selectedMime, videoBitsPerSecond: 3500000 })
      : new MediaRecorder(videoStream);
  } catch {
    recorder = new MediaRecorder(videoStream);
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      videoTracks.forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || selectedMime || 'video/webm' }));
    };
    recorder.onerror = () => {
      videoTracks.forEach((t) => t.stop());
      reject(new Error('Video recording error aaya. Dobara try karein.'));
    };
  });
  stopPromise.catch(() => undefined);

  try {
    recorder.start(200);
    primaryVideoTrack?.requestFrame?.();

    let elapsedTotalMs = 0;
    const slideDurationMs = slideSec * 1000;

    for (let idx = 0; idx < slides.length; idx++) {
      if (signal.aborted) {
        if (recorder.state !== 'inactive') recorder.stop();
        throw new Error('Video export cancelled');
      }

      if (idx > 0 && transMs > 0 && fromCtx && toCtx) {
        drawNoteSlideSync(
          fromCtx,
          {
            width,
            height,
            slide: slides[idx - 1],
            slideIndex: idx - 1,
            totalSlides: slides.length,
            topicTitle: note.title,
            subjectTag: note.subject,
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
        drawNoteSlideSync(
          toCtx,
          {
            width,
            height,
            slide: slides[idx],
            slideIndex: idx,
            totalSlides: slides.length,
            topicTitle: note.title,
            subjectTag: note.subject,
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

        const transStart = performance.now();
        while (true) {
          if (signal.aborted) {
            if (recorder.state !== 'inactive') recorder.stop();
            throw new Error('Video export cancelled');
          }
          const tElapsed = performance.now() - transStart;
          if (tElapsed >= transMs) break;
          drawTransitionFrameSync(
            ctx,
            width,
            height,
            fromBuf,
            toBuf,
            transitionType,
            tElapsed / transMs,
            theme.accentColor
          );
          primaryVideoTrack?.requestFrame?.();
          await new Promise((r) => setTimeout(r, 33));
        }
        elapsedTotalMs += transMs;
      }

      const slideStart = performance.now();
      while (true) {
        if (signal.aborted) {
          if (recorder.state !== 'inactive') recorder.stop();
          throw new Error('Video export cancelled');
        }
        const sElapsed = performance.now() - slideStart;
        if (sElapsed >= slideDurationMs) break;

        const entranceProgress = transitionType === 'none' ? 1 : Math.min(1, sElapsed / 520);
        drawNoteSlideSync(
          ctx,
          {
            width,
            height,
            slide: slides[idx],
            slideIndex: idx,
            totalSlides: slides.length,
            topicTitle: note.title,
            subjectTag: note.subject,
            entranceProgress,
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

        const currentTotal = elapsedTotalMs + sElapsed;
        onProgress({
          currentSlide: idx + 1,
          totalSlides: slides.length,
          elapsedSec: Math.round(currentTotal / 1000),
          percent: Math.min(99, Math.round((currentTotal / totalDurationMs) * 100)),
        });

        await new Promise((r) => setTimeout(r, 33));
      }
      elapsedTotalMs += slideDurationMs;
    }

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
      currentSlide: slides.length,
      totalSlides: slides.length,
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
    videoTracks.forEach((t) => t.stop());
    canvas.remove();
  }
}

export async function generateNotesPdfBlob(params: {
  note: TopicNoteDocument;
  settings: StudioSettings;
  appConfig: AppConfig;
  isProActive: boolean;
  userId?: string | null;
}): Promise<Blob> {
  const vectorDoc = buildNotesVectorDocument({
    note: params.note,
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
