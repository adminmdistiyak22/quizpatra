import { AppConfig, CustomBrandTheme, StudioSettings } from '../types';
import {
  PdfPagePayload,
  buildPdfFromPages,
  drawAntiCropWatermark,
  drawCoverImage,
  drawRoundedRect,
  loadImageSafe,
} from './canvasRenderer';
import { resolveAdminFreePdfConfig } from './themePalette';
import { generateVectorPDF } from './vectorPdfClient';

export { generateVectorPDF };

function wrapPdfTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const safeText = typeof text === 'string' ? text : String(text ?? '');
  const paragraphs = safeText.split('\n');
  const lines: string[] = [];

  const pushOversizedToken = (token: string): string => {
    let chunk = '';
    for (const ch of token) {
      const next = chunk + ch;
      if (chunk && ctx.measureText(next).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = next;
      }
    }
    return chunk;
  };

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      if (!current) {
        current =
          ctx.measureText(word).width <= maxWidth ? word : pushOversizedToken(word);
        continue;
      }
      const test = `${current} ${word}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current =
          ctx.measureText(word).width <= maxWidth ? word : pushOversizedToken(word);
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export type PdfLayoutMode = '1col' | '2col';
export type PdfColorTheme = 'classic' | 'indigo' | 'emerald' | 'crimson';
export type PdfFontSize = 'compact' | 'medium' | 'large';

export interface PdfHeadingBlock {
  id: string;
  type: 'heading';
  text: string;
  align: 'left' | 'center';
  pageBreakBefore?: boolean;
}

export interface PdfTextBlock {
  id: string;
  type: 'text';
  heading: string;
  body: string;
  bullets: string[];
  callout: string;
  marks?: string;
  pageBreakBefore?: boolean;
}

export interface PdfMcqBlock {
  id: string;
  type: 'mcq';
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  marks?: string;
  pageBreakBefore?: boolean;
}

export interface PdfImageBlock {
  id: string;
  type: 'image';
  imageUrl: string;
  caption: string;
  pageBreakBefore?: boolean;
}

export type PdfBlock = PdfHeadingBlock | PdfTextBlock | PdfMcqBlock | PdfImageBlock;

export interface PdfDocumentData {
  instituteName: string;
  docTitle: string;
  subtitle: string;
  batchOrClass: string;
  dateText: string;
  timeLimit: string;
  maxMarks: string;
  footerText: string;
  logoUrl: string;
  layoutMode: PdfLayoutMode;
  colorTheme: PdfColorTheme;
  themePresetId?: string;
  customBrandTheme?: CustomBrandTheme;
  customPalette?: {
    accent: string;
    accentSoft: string;
    border: string;
    calloutBg: string;
    calloutText: string;
  };
  customBgImageUrl?: string;
  customBgOverlayOpacity?: number;
  fontSize: PdfFontSize;
  mcqMode: 'practice' | 'solved';
  showQuestionNumbers: boolean;
  blocks: PdfBlock[];
}

export function createDefaultPdfDocument(settings?: StudioSettings): PdfDocumentData {
  const today = new Date();
  const formattedDate = today.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return {
    instituteName: settings?.channelName || 'QuizPatra Coaching Institute',
    docTitle: 'Science & GK — Practice Paper & Study Notes',
    subtitle: 'Typed DTP Question Paper & Revision Sheet',
    batchOrClass: 'Class 10 / Competitive Batch',
    dateText: formattedDate,
    timeLimit: '45 Mins',
    maxMarks: '50 Marks',
    footerText: settings?.channelFooter || 'Prepared with QuizPatra High-Quality PDF Studio',
    logoUrl: settings?.channelLogoUrl || '',
    layoutMode: '1col',
    colorTheme: 'indigo',
    themePresetId: settings?.themeId || 'clean-paper',
    customBrandTheme: settings?.customBrandTheme,
    fontSize: 'medium',
    mcqMode: 'practice',
    showQuestionNumbers: true,
    blocks: [
      {
        id: 'pdf-blk-1',
        type: 'heading',
        text: 'Section A — Important Theory & Short Notes',
        align: 'left',
      },
      {
        id: 'pdf-blk-2',
        type: 'text',
        heading: '1. प्रकाश क्या है? (What is Light?)',
        body: 'प्रकाश ऊर्जा का एक रूप है जो हमारी आँखों में दृष्टि की संवेदना उत्पन्न करता है। यह निर्वात (vacuum) में भी सीधी रेखा में गमन करता है।',
        bullets: [
          'निर्वात में प्रकाश की चाल 3 × 10⁸ m/s होती है।',
          'प्रकाश परावर्तन (Reflection) तथा अपवर्तन (Refraction) के नियमों का पालन करता है।',
        ],
        callout: 'महत्वपूर्ण सूत्र: c = ν × λ (जहाँ c = प्रकाश की चाल, ν = आवृत्ति, λ = तरंगदैर्घ्य)',
        marks: '3 Marks',
      },
      {
        id: 'pdf-blk-3',
        type: 'heading',
        text: 'Section B — Multiple Choice Questions (MCQs)',
        align: 'left',
      },
      {
        id: 'pdf-blk-4',
        type: 'mcq',
        question: 'निर्वात (Vacuum) में प्रकाश की चाल कितनी होती है?',
        optionA: '3 × 10⁶ m/s',
        optionB: '3 × 10⁸ m/s',
        optionC: '3 × 10⁵ km/s²',
        optionD: '1.5 × 10⁸ m/s',
        correctOption: 'B',
        explanation: 'निर्वात में प्रकाश की चाल लगभग 3 × 10⁸ मीटर प्रति सेकंड होती है।',
        marks: '1 Mark',
      },
      {
        id: 'pdf-blk-5',
        type: 'mcq',
        question: 'समतल दर्पण (Plane Mirror) द्वारा बना प्रतिबिम्ब कैसा होता है?',
        optionA: 'वास्तविक और उल्टा',
        optionB: 'आभासी और सीधा',
        optionC: 'केवल छोटा',
        optionD: 'वास्तविक और सीधा',
        correctOption: 'B',
        explanation: 'समतल दर्पण हमेशा वस्तु के बराबर आकार का आभासी और सीधा प्रतिबिम्ब बनाता है।',
        marks: '1 Mark',
      },
    ],
  };
}

interface PdfPalette {
  bg: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  border: string;
  cardBg: string;
  calloutBg: string;
  calloutBorder: string;
  calloutText: string;
  correctBg: string;
  correctBorder: string;
  correctText: string;
}

function getPdfPalette(theme: PdfColorTheme): PdfPalette {
  switch (theme) {
    case 'classic':
      return {
        bg: '#FFFFFF',
        text: '#0F172A',
        muted: '#475569',
        accent: '#1E293B',
        accentSoft: '#F1F5F9',
        border: '#94A3B8',
        cardBg: '#FFFFFF',
        calloutBg: '#F8FAFC',
        calloutBorder: '#475569',
        calloutText: '#0F172A',
        correctBg: '#ECFDF5',
        correctBorder: '#059669',
        correctText: '#065F46',
      };
    case 'emerald':
      return {
        bg: '#FFFFFF',
        text: '#0F172A',
        muted: '#475569',
        accent: '#047857',
        accentSoft: '#ECFDF5',
        border: '#CBD5E1',
        cardBg: '#F8FAFC',
        calloutBg: '#ECFDF5',
        calloutBorder: '#10B981',
        calloutText: '#065F46',
        correctBg: '#D1FAE5',
        correctBorder: '#059669',
        correctText: '#064E3B',
      };
    case 'crimson':
      return {
        bg: '#FFFFFF',
        text: '#0F172A',
        muted: '#475569',
        accent: '#B91C1C',
        accentSoft: '#FEF2F2',
        border: '#CBD5E1',
        cardBg: '#FAFAFA',
        calloutBg: '#FFFBEB',
        calloutBorder: '#D97706',
        calloutText: '#78350F',
        correctBg: '#ECFDF5',
        correctBorder: '#059669',
        correctText: '#065F46',
      };
    case 'indigo':
    default:
      return {
        bg: '#FFFFFF',
        text: '#0F172A',
        muted: '#475569',
        accent: '#3730A3',
        accentSoft: '#EEF2FF',
        border: '#CBD5E1',
        cardBg: '#F8FAFC',
        calloutBg: '#ECFDF5',
        calloutBorder: '#10B981',
        calloutText: '#065F46',
        correctBg: '#ECFDF5',
        correctBorder: '#10B981',
        correctText: '#065F46',
      };
  }
}

interface TypographyScale {
  headingSize: number;
  headingLine: number;
  titleSize: number;
  titleLine: number;
  bodySize: number;
  bodyLine: number;
  optionSize: number;
  optionLine: number;
  smallSize: number;
  smallLine: number;
  blockGap: number;
}

function getTypographyScale(fontSize: PdfFontSize, isTwoCol: boolean): TypographyScale {
  const colAdjust = isTwoCol ? -4 : 0;
  if (fontSize === 'compact') {
    return {
      headingSize: 30 + colAdjust,
      headingLine: 40 + colAdjust,
      titleSize: 27 + colAdjust,
      titleLine: 37 + colAdjust,
      bodySize: 24 + colAdjust,
      bodyLine: 34 + colAdjust,
      optionSize: 23 + colAdjust,
      optionLine: 32 + colAdjust,
      smallSize: 21 + colAdjust,
      smallLine: 29 + colAdjust,
      blockGap: isTwoCol ? 18 : 24,
    };
  }
  if (fontSize === 'large') {
    return {
      headingSize: 38 + colAdjust,
      headingLine: 50 + colAdjust,
      titleSize: 34 + colAdjust,
      titleLine: 46 + colAdjust,
      bodySize: 31 + colAdjust,
      bodyLine: 44 + colAdjust,
      optionSize: 29 + colAdjust,
      optionLine: 40 + colAdjust,
      smallSize: 26 + colAdjust,
      smallLine: 36 + colAdjust,
      blockGap: isTwoCol ? 24 : 32,
    };
  }
  // medium
  return {
    headingSize: 34 + colAdjust,
    headingLine: 44 + colAdjust,
    titleSize: 30 + colAdjust,
    titleLine: 42 + colAdjust,
    bodySize: 27 + colAdjust,
    bodyLine: 38 + colAdjust,
    optionSize: 25 + colAdjust,
    optionLine: 35 + colAdjust,
    smallSize: 23 + colAdjust,
    smallLine: 32 + colAdjust,
    blockGap: isTwoCol ? 20 : 28,
  };
}

/**
 * Renders an entire PdfDocumentData into sharp A4 HTMLCanvasElements (default 200-DPI 1654x2339; 1.5x = 300-DPI 2481x3509).
 * Both Live A4 Preview and High-Quality PDF Export use this exact function so WYSIWYG matches 100%.
 */
export async function renderPdfPagesToCanvases(params: {
  doc: PdfDocumentData;
  appConfig: AppConfig;
  isProActive: boolean;
  dpiScale?: number;
}): Promise<HTMLCanvasElement[]> {
  const { doc, appConfig, isProActive } = params;
  const dpiScale = Math.max(1, Math.min(2, params.dpiScale ?? 1));
  const pageW = 1654;
  const pageH = 2339;
  const marginX = 96;
  const contentW = pageW - marginX * 2;
  const isTwoCol = doc.layoutMode === '2col';
  const colGap = 48;
  const colW = isTwoCol ? (contentW - colGap) / 2 : contentW;

  const palette = getPdfPalette(doc.colorTheme);
  const typo = getTypographyScale(doc.fontSize, isTwoCol);

  const safeBlocks = Array.isArray(doc.blocks) ? doc.blocks : [];
  const imageBlocks = safeBlocks.filter(
    (b): b is PdfImageBlock => Boolean(b) && b.type === 'image' && Boolean(b.imageUrl)
  );
  const [logoImg, wmLogoImg, ...loadedBlockImgs] = await Promise.all([
    doc.logoUrl ? loadImageSafe(doc.logoUrl) : Promise.resolve(null),
    !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
    ...imageBlocks.map((b) => loadImageSafe(b.imageUrl)),
  ]);
  const blockImageMap = new Map<string, HTMLImageElement | null>();
  imageBlocks.forEach((b, i) => {
    blockImageMap.set(b.id, loadedBlockImgs[i] || null);
  });

  const batchText = (doc.batchOrClass || '').trim();
  const dateText = (doc.dateText || '').trim();
  const timeText = (doc.timeLimit || '').trim();
  const marksHeaderText = (doc.maxMarks || '').trim();

  const metaItems = [
    batchText ? `Class / Batch: ${batchText}` : '',
    dateText ? `Date: ${dateText}` : '',
    timeText ? `Time: ${timeText}` : '',
    marksHeaderText ? `Max Marks: ${marksHeaderText}` : '',
  ].filter(Boolean);

  const firstPageHeaderH = metaItems.length > 0 ? 316 : 262;
  const nextPageHeaderH = 148;
  const footerTopY = pageH - 118;

  const pages: Array<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; pageNum: number }> = [];

  const createPage = (pageNum: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(pageW * dpiScale);
    canvas.height = Math.round(pageH * dpiScale);
    const ctx = canvas.getContext('2d')!;
    if (dpiScale !== 1) {
      ctx.scale(dpiScale, dpiScale);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, pageW, pageH);

    // Top accent bar
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, 0, pageW, 16);

    if (pageNum === 1) {
      let hx = marginX;
      if (logoImg) {
        ctx.save();
        ctx.translate(hx, 52);
        drawRoundedRect(ctx, 0, 0, 108, 108, 16);
        ctx.clip();
        drawCoverImage(ctx, logoImg, 108, 108);
        ctx.restore();
        hx += 132;
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = palette.accent;
      ctx.font = '800 28px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
      const maxTitleW = pageW - marginX - hx;
      ctx.fillText((doc.instituteName || 'QuizPatra Coaching').trim(), hx, 52, maxTitleW);

      ctx.fillStyle = palette.text;
      ctx.font = '800 42px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
      const titleLines = wrapPdfTextLines(ctx, (doc.docTitle || 'Study Paper').trim(), maxTitleW).slice(0, 2);
      titleLines.forEach((line, i) => {
        ctx.fillText(line, hx, 92 + i * 48, maxTitleW);
      });

      const subtitleText = (doc.subtitle || '').trim();
      if (subtitleText) {
        ctx.fillStyle = palette.muted;
        ctx.font = '500 24px "DM Sans", "Noto Sans Devanagari", sans-serif';
        ctx.fillText(
          subtitleText,
          hx,
          titleLines.length > 1 ? 192 : 148,
          maxTitleW
        );
      }

      const dividerY = metaItems.length > 0 ? 236 : 230;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(marginX, dividerY);
      ctx.lineTo(pageW - marginX, dividerY);
      ctx.stroke();

      if (metaItems.length > 0) {
        ctx.fillStyle = palette.accentSoft;
        drawRoundedRect(ctx, marginX, 248, contentW, 48, 8);
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = palette.text;
        ctx.font = '600 22px "DM Sans", "Noto Sans Devanagari", sans-serif';
        ctx.textBaseline = 'middle';
        const stepW = contentW / metaItems.length;
        metaItems.forEach((item, idx) => {
          ctx.textAlign = idx === 0 ? 'left' : idx === metaItems.length - 1 ? 'right' : 'center';
          const xPos =
            idx === 0
              ? marginX + 20
              : idx === metaItems.length - 1
              ? pageW - marginX - 20
              : marginX + stepW * (idx + 0.5);
          ctx.fillText(item, xPos, 272, stepW - 18);
        });
        ctx.textBaseline = 'top';
      }
    } else {
      // Compact continuation header on pages 2+
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = palette.accent;
      ctx.font = '700 24px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
      ctx.fillText((doc.instituteName || 'QuizPatra').trim(), marginX, 46, contentW * 0.44);

      ctx.textAlign = 'right';
      ctx.fillStyle = palette.muted;
      ctx.font = '500 22px "DM Sans", "Noto Sans Devanagari", sans-serif';
      ctx.fillText((doc.docTitle || '').trim().slice(0, 62), pageW - marginX, 48, contentW * 0.52);

      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(marginX, 96);
      ctx.lineTo(pageW - marginX, 96);
      ctx.stroke();
    }

    // Column separator for 2-column exam paper layout
    if (isTwoCol) {
      const topY = pageNum === 1 ? firstPageHeaderH : nextPageHeaderH;
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(pageW / 2, topY);
      ctx.lineTo(pageW / 2, footerTopY - 18);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Footer separator
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, footerTopY);
    ctx.lineTo(pageW - marginX, footerTopY);
    ctx.stroke();

    ctx.fillStyle = palette.muted;
    ctx.font = '500 22px "DM Sans", "Noto Sans Devanagari", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText((doc.footerText || '').trim(), marginX, footerTopY + 26, contentW - 220);

    const entry = { canvas, ctx, pageNum };
    pages.push(entry);
    return entry;
  };

  let current = createPage(1);
  let colIndex = 0; // 0 or 1 when isTwoCol
  let cursorY = firstPageHeaderH;

  const getBodyTopY = (pageNum: number) => (pageNum === 1 ? firstPageHeaderH : nextPageHeaderH);
  const getColX = () => (isTwoCol ? marginX + colIndex * (colW + colGap) : marginX);

  const startNewPage = () => {
    current = createPage(pages.length + 1);
    colIndex = 0;
    cursorY = getBodyTopY(current.pageNum);
  };

  const advanceCursorSpace = (neededH: number) => {
    if (cursorY + neededH <= footerTopY - 20) return;
    if (isTwoCol && colIndex === 0) {
      colIndex = 1;
      cursorY = getBodyTopY(current.pageNum);
      if (cursorY + neededH <= footerTopY - 20) return;
    }
    startNewPage();
  };

  let mcqCounter = 0;
  const answerKeyEntries: Array<{ num: number; ans: string }> = [];

  for (const block of safeBlocks) {
    if (!block) continue;
    if (block.pageBreakBefore) {
      const topY = getBodyTopY(current.pageNum);
      if (cursorY > topY + 8 || colIndex > 0) {
        startNewPage();
      }
    }

    const { ctx } = current;

    if (block.type === 'heading') {
      const text = (block.text || '').trim();
      if (!text) continue;
      current.ctx.font = `800 ${typo.headingSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      const lines = wrapPdfTextLines(current.ctx, text, colW - 36);
      const boxH = 26 + lines.length * typo.headingLine;
      advanceCursorSpace(boxH + typo.blockGap);

      const x = getColX();
      const c = current.ctx;
      c.fillStyle = palette.accentSoft;
      drawRoundedRect(c, x, cursorY, colW, boxH, 10);
      c.fill();

      c.fillStyle = palette.accent;
      c.fillRect(x, cursorY, 8, boxH);

      c.font = `800 ${typo.headingSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      c.textBaseline = 'top';
      c.textAlign = block.align === 'center' ? 'center' : 'left';
      const textX = block.align === 'center' ? x + colW / 2 : x + 24;
      lines.forEach((line, idx) => {
        c.fillText(line, textX, cursorY + 14 + idx * typo.headingLine);
      });
      c.textAlign = 'left';

      cursorY += boxH + typo.blockGap;
      continue;
    }

    if (block.type === 'image') {
      const loadedImg = blockImageMap.get(block.id);
      if (!loadedImg || !loadedImg.width || !loadedImg.height) continue;
      const pad = 20;
      const innerW = colW - pad * 2;
      const maxImgH = footerTopY - getBodyTopY(current.pageNum) - 130;
      const scale = Math.min(innerW / loadedImg.width, maxImgH / loadedImg.height);
      const drawW = Math.max(100, Math.round(loadedImg.width * scale));
      const drawH = Math.max(80, Math.round(loadedImg.height * scale));

      const capText = (block.caption || '').trim();
      current.ctx.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
      const capLines = capText ? wrapPdfTextLines(current.ctx, capText, innerW) : [];
      const capH = capLines.length > 0 ? capLines.length * typo.smallLine + 12 : 0;
      const totalH = pad + drawH + capH + pad;

      advanceCursorSpace(totalH + typo.blockGap);
      const ac = current.ctx;
      const x = getColX();

      ac.fillStyle = palette.cardBg;
      ac.strokeStyle = palette.border;
      ac.lineWidth = 2;
      drawRoundedRect(ac, x, cursorY, colW, totalH, 12);
      ac.fill();
      ac.stroke();

      const imgX = x + Math.round((colW - drawW) / 2);
      const imgY = cursorY + pad;
      ac.drawImage(loadedImg, imgX, imgY, drawW, drawH);

      if (capLines.length > 0) {
        ac.fillStyle = palette.muted;
        ac.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
        ac.textAlign = 'center';
        ac.textBaseline = 'top';
        capLines.forEach((l, li) => {
          ac.fillText(l, x + colW / 2, imgY + drawH + 12 + li * typo.smallLine);
        });
        ac.textAlign = 'left';
      }

      cursorY += totalH + typo.blockGap;
      continue;
    }

    if (block.type === 'text') {
      const c = current.ctx;
      const padX = isTwoCol ? 20 : 28;
      const innerW = colW - padX * 2;
      const headingText = (block.heading || '').trim();
      const marksText = (block.marks || '').trim();

      c.font = `700 ${typo.titleSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      const headingReserve = marksText ? Math.max(120, innerW - 150) : innerW;
      const hLines = headingText ? wrapPdfTextLines(c, headingText, headingReserve) : [];

      const bodyText = (block.body || '').trim();
      c.font = `500 ${typo.bodySize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
      const bodyLines = bodyText ? wrapPdfTextLines(c, bodyText, innerW) : [];

      const bulletGroups = (Array.isArray(block.bullets) ? block.bullets : [])
        .map((b) => String(b ?? '').trim())
        .filter(Boolean)
        .map((b) => wrapPdfTextLines(c, b, innerW - 34));

      const calloutText = (block.callout || '').trim();
      c.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
      const calloutLines = calloutText
        ? wrapPdfTextLines(c, calloutText, innerW - 32)
        : [];

      const bulletsH = bulletGroups.reduce((s, g) => s + g.length * typo.bodyLine + 10, 0);
      const calloutH = calloutLines.length > 0 ? calloutLines.length * typo.smallLine + 26 : 0;

      const totalBlockH =
        24 +
        (hLines.length > 0 ? hLines.length * typo.titleLine + 8 : 0) +
        (bodyLines.length > 0 ? bodyLines.length * typo.bodyLine + 10 : 0) +
        (bulletGroups.length > 0 ? bulletsH + 8 : 0) +
        (calloutH > 0 ? calloutH + 12 : 0) +
        20;

      const maxColHeight = footerTopY - getBodyTopY(current.pageNum) - 24;

      if (totalBlockH <= maxColHeight) {
        advanceCursorSpace(totalBlockH + typo.blockGap);
        const activeCtx = current.ctx;
        const x = getColX();

        activeCtx.fillStyle = palette.cardBg;
        activeCtx.strokeStyle = palette.border;
        activeCtx.lineWidth = 2;
        drawRoundedRect(activeCtx, x, cursorY, colW, totalBlockH, 12);
        activeCtx.fill();
        activeCtx.stroke();

        let iy = cursorY + 22;
        activeCtx.textAlign = 'left';
        activeCtx.textBaseline = 'top';

        if (marksText) {
          activeCtx.font = `700 ${typo.smallSize - 2}px "JetBrains Mono", monospace`;
          const mW = Math.min(160, activeCtx.measureText(marksText).width + 26);
          activeCtx.fillStyle = palette.accentSoft;
          drawRoundedRect(activeCtx, x + colW - padX - mW, iy, mW, 34, 8);
          activeCtx.fill();
          activeCtx.fillStyle = palette.accent;
          activeCtx.textAlign = 'center';
          activeCtx.fillText(marksText, x + colW - padX - mW / 2, iy + 6);
          activeCtx.textAlign = 'left';
        }

        if (hLines.length > 0) {
          activeCtx.fillStyle = palette.accent;
          activeCtx.font = `700 ${typo.titleSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
          hLines.forEach((l) => {
            activeCtx.fillText(l, x + padX, iy);
            iy += typo.titleLine;
          });
          iy += 8;
        }

        if (bodyLines.length > 0) {
          activeCtx.fillStyle = palette.text;
          activeCtx.font = `500 ${typo.bodySize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          bodyLines.forEach((l) => {
            activeCtx.fillText(l, x + padX, iy);
            iy += typo.bodyLine;
          });
          iy += 10;
        }

        if (bulletGroups.length > 0) {
          bulletGroups.forEach((g) => {
            activeCtx.fillStyle = palette.accent;
            activeCtx.beginPath();
            activeCtx.arc(x + padX + 10, iy + Math.round(typo.bodyLine * 0.45), 5, 0, Math.PI * 2);
            activeCtx.fill();

            activeCtx.fillStyle = palette.text;
            activeCtx.font = `500 ${typo.bodySize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
            g.forEach((l) => {
              activeCtx.fillText(l, x + padX + 30, iy);
              iy += typo.bodyLine;
            });
            iy += 10;
          });
        }

        if (calloutH > 0) {
          activeCtx.fillStyle = palette.calloutBg;
          activeCtx.strokeStyle = palette.calloutBorder;
          activeCtx.lineWidth = 2;
          drawRoundedRect(activeCtx, x + padX, iy, innerW, calloutH, 10);
          activeCtx.fill();
          activeCtx.stroke();

          activeCtx.fillStyle = palette.calloutText;
          activeCtx.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          let cy = iy + 13;
          calloutLines.forEach((l) => {
            activeCtx.fillText(l, x + padX + 16, cy);
            cy += typo.smallLine;
          });
        }

        cursorY += totalBlockH + typo.blockGap;
      } else {
        // Multi-page flowing block for very long answers/chapters
        advanceCursorSpace(120);
        if (hLines.length > 0) {
          for (const l of hLines) {
            advanceCursorSpace(typo.titleLine + 8);
            const ac = current.ctx;
            const x = getColX();
            ac.fillStyle = palette.accent;
            ac.font = `700 ${typo.titleSize}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
            ac.textAlign = 'left';
            ac.textBaseline = 'top';
            ac.fillText(l, x + 8, cursorY);
            cursorY += typo.titleLine;
          }
          cursorY += 10;
        }
        for (const l of bodyLines) {
          advanceCursorSpace(typo.bodyLine + 8);
          const ac = current.ctx;
          ac.fillStyle = palette.text;
          ac.font = `500 ${typo.bodySize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          ac.textAlign = 'left';
          ac.textBaseline = 'top';
          ac.fillText(l, getColX() + 8, cursorY);
          cursorY += typo.bodyLine;
        }
        cursorY += 8;
        for (const g of bulletGroups) {
          for (let li = 0; li < g.length; li++) {
            advanceCursorSpace(typo.bodyLine + 8);
            const ac = current.ctx;
            const x = getColX();
            if (li === 0) {
              ac.fillStyle = palette.accent;
              ac.beginPath();
              ac.arc(x + 18, cursorY + Math.round(typo.bodyLine * 0.45), 5, 0, Math.PI * 2);
              ac.fill();
            }
            ac.fillStyle = palette.text;
            ac.font = `500 ${typo.bodySize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
            ac.textAlign = 'left';
            ac.textBaseline = 'top';
            ac.fillText(g[li], x + 36, cursorY);
            cursorY += typo.bodyLine;
          }
          cursorY += 10;
        }
        if (calloutH > 0) {
          advanceCursorSpace(calloutH + 16);
          const ac = current.ctx;
          const x = getColX();
          ac.fillStyle = palette.calloutBg;
          ac.strokeStyle = palette.calloutBorder;
          ac.lineWidth = 2;
          drawRoundedRect(ac, x + 8, cursorY, colW - 16, calloutH, 10);
          ac.fill();
          ac.stroke();
          ac.fillStyle = palette.calloutText;
          ac.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          let cy = cursorY + 13;
          calloutLines.forEach((l) => {
            ac.fillText(l, x + 24, cy);
            cy += typo.smallLine;
          });
          cursorY += calloutH + 16;
        }
        cursorY += typo.blockGap;
      }
      continue;
    }

    if (block.type === 'mcq') {
      mcqCounter += 1;
      const correctOpt = block.correctOption || 'A';
      answerKeyEntries.push({ num: mcqCounter, ans: correctOpt });

      const c = current.ctx;
      const padX = isTwoCol ? 18 : 26;
      const innerW = colW - padX * 2;
      const prefix = doc.showQuestionNumbers ? `Q${mcqCounter}. ` : '';
      const marksText = (block.marks || '').trim();
      const questionText = (block.question || '').trim();

      c.font = `700 ${typo.titleSize - 1}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      const qMaxW = marksText ? Math.max(120, innerW - 135) : innerW;
      const qLines = wrapPdfTextLines(c, `${prefix}${questionText || 'Question'}`, qMaxW);

      const opts: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }> = [
        { key: 'A', text: block.optionA || '' },
        { key: 'B', text: block.optionB || '' },
        { key: 'C', text: block.optionC || '' },
        { key: 'D', text: block.optionD || '' },
      ];

      c.font = `500 ${typo.optionSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
      const optBoxW = isTwoCol ? innerW : (innerW - 22) / 2;
      const optLineGroups = opts.map((o) =>
        wrapPdfTextLines(c, `(${o.key}) ${o.text}`, optBoxW - 24)
      );

      let optionsH = 0;
      const optHeights = optLineGroups.map((lines) => lines.length * typo.optionLine + 16);
      if (isTwoCol) {
        optionsH = optHeights.reduce((s, h) => s + h + 8, 0);
      } else {
        const row1H = Math.max(optHeights[0], optHeights[1]);
        const row2H = Math.max(optHeights[2], optHeights[3]);
        optionsH = row1H + row2H + 14;
      }

      const expText = (block.explanation || '').trim();
      const showExp = doc.mcqMode === 'solved' && Boolean(expText);
      c.font = `500 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
      const expLines = showExp
        ? wrapPdfTextLines(c, `Ans (${correctOpt}): ${expText}`, innerW - 26)
        : [];
      const expH = expLines.length > 0 ? expLines.length * typo.smallLine + 20 : 0;

      const cardH =
        22 +
        qLines.length * (typo.titleLine - 2) +
        14 +
        optionsH +
        (expH > 0 ? expH + 12 : 0) +
        16;

      advanceCursorSpace(cardH + typo.blockGap);
      const ac = current.ctx;
      const x = getColX();

      ac.fillStyle = palette.cardBg;
      ac.strokeStyle = palette.border;
      ac.lineWidth = 2;
      drawRoundedRect(ac, x, cursorY, colW, cardH, 12);
      ac.fill();
      ac.stroke();

      let iy = cursorY + 20;
      ac.textBaseline = 'top';
      ac.textAlign = 'left';

      if (marksText) {
        ac.font = `700 ${typo.smallSize - 3}px "JetBrains Mono", monospace`;
        const mW = Math.min(130, ac.measureText(marksText).width + 22);
        ac.fillStyle = palette.accentSoft;
        drawRoundedRect(ac, x + colW - padX - mW, iy, mW, 30, 6);
        ac.fill();
        ac.fillStyle = palette.accent;
        ac.textAlign = 'center';
        ac.fillText(marksText, x + colW - padX - mW / 2, iy + 5);
        ac.textAlign = 'left';
      }

      ac.fillStyle = palette.text;
      ac.font = `700 ${typo.titleSize - 1}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      qLines.forEach((l) => {
        ac.fillText(l, x + padX, iy);
        iy += typo.titleLine - 2;
      });

      iy += 14;
      if (isTwoCol) {
        opts.forEach((o, idx) => {
          const isCorr = doc.mcqMode === 'solved' && o.key === block.correctOption;
          const oh = optHeights[idx];
          ac.fillStyle = isCorr ? palette.correctBg : '#FFFFFF';
          ac.strokeStyle = isCorr ? palette.correctBorder : palette.border;
          ac.lineWidth = isCorr ? 2 : 1.5;
          drawRoundedRect(ac, x + padX, iy, optBoxW, oh, 8);
          ac.fill();
          ac.stroke();

          ac.fillStyle = isCorr ? palette.correctText : palette.text;
          ac.font = `${isCorr ? '700' : '500'} ${typo.optionSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          optLineGroups[idx].forEach((l, li) => {
            ac.fillText(
              li === 0 && isCorr ? `${l} ✓` : l,
              x + padX + 12,
              iy + 8 + li * typo.optionLine
            );
          });
          iy += oh + 8;
        });
      } else {
        const row1H = Math.max(optHeights[0], optHeights[1]);
        const row2H = Math.max(optHeights[2], optHeights[3]);
        const drawOptCell = (idx: number, ox: number, oy: number, cellH: number) => {
          const o = opts[idx];
          const isCorr = doc.mcqMode === 'solved' && o.key === block.correctOption;
          ac.fillStyle = isCorr ? palette.correctBg : '#FFFFFF';
          ac.strokeStyle = isCorr ? palette.correctBorder : palette.border;
          ac.lineWidth = isCorr ? 2 : 1.5;
          drawRoundedRect(ac, ox, oy, optBoxW, cellH, 8);
          ac.fill();
          ac.stroke();

          ac.fillStyle = isCorr ? palette.correctText : palette.text;
          ac.font = `${isCorr ? '700' : '500'} ${typo.optionSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
          optLineGroups[idx].forEach((l, li) => {
            ac.fillText(
              li === 0 && isCorr ? `${l} ✓` : l,
              ox + 12,
              oy + 8 + li * typo.optionLine
            );
          });
        };

        drawOptCell(0, x + padX, iy, row1H);
        drawOptCell(1, x + padX + optBoxW + 22, iy, row1H);
        iy += row1H + 12;
        drawOptCell(2, x + padX, iy, row2H);
        drawOptCell(3, x + padX + optBoxW + 22, iy, row2H);
        iy += row2H + 6;
      }

      if (expH > 0) {
        iy += 8;
        ac.fillStyle = palette.calloutBg;
        ac.strokeStyle = palette.calloutBorder;
        ac.lineWidth = 1.5;
        drawRoundedRect(ac, x + padX, iy, innerW, expH, 8);
        ac.fill();
        ac.stroke();

        ac.fillStyle = palette.calloutText;
        ac.font = `600 ${typo.smallSize}px "DM Sans", "Noto Sans Devanagari", sans-serif`;
        expLines.forEach((l, li) => {
          ac.fillText(l, x + padX + 14, iy + 10 + li * typo.smallLine);
        });
      }

      cursorY += cardH + typo.blockGap;
    }
  }

  // Practice Mode Answer Key Box
  if (doc.mcqMode === 'practice' && answerKeyEntries.length > 0) {
    const colsPerRow = isTwoCol ? 3 : 5;
    const rows = Math.ceil(answerKeyEntries.length / colsPerRow);
    const keyBoxH = 88 + rows * 44;
    advanceCursorSpace(keyBoxH + 16);

    const ac = current.ctx;
    const x = getColX();
    ac.fillStyle = palette.cardBg;
    ac.strokeStyle = palette.accent;
    ac.lineWidth = 2.5;
    drawRoundedRect(ac, x, cursorY, colW, keyBoxH, 12);
    ac.fill();
    ac.stroke();

    ac.fillStyle = palette.accent;
    ac.font = '800 28px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
    ac.textAlign = 'left';
    ac.textBaseline = 'top';
    ac.fillText('Answer Key (उत्तर कुंजी)', x + 24, cursorY + 20);

    const cellW = (colW - 48) / colsPerRow;
    ac.fillStyle = palette.text;
    ac.font = '700 24px "JetBrains Mono", monospace';
    answerKeyEntries.forEach((item, idx) => {
      const cIdx = idx % colsPerRow;
      const rIdx = Math.floor(idx / colsPerRow);
      ac.fillText(
        `Q${item.num}: ${item.ans}`,
        x + 24 + cIdx * cellW,
        cursorY + 72 + rIdx * 44
      );
    });
  }

  // Stamp exact Page X / TotalPages and watermark on every page
  const totalPages = pages.length;
  for (const p of pages) {
    p.ctx.fillStyle = palette.muted;
    p.ctx.font = '600 22px "JetBrains Mono", monospace';
    p.ctx.textAlign = 'right';
    p.ctx.textBaseline = 'top';
    p.ctx.fillText(`Page ${p.pageNum} / ${totalPages}`, pageW - marginX, footerTopY + 26);

    if (!isProActive) {
      drawAntiCropWatermark(p.ctx, pageW, pageH, false, appConfig, wmLogoImg);
    }
  }

  return pages.map((p) => p.canvas);
}

async function encodeCanvasLosslessFlateRgb(
  canvas: HTMLCanvasElement
): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const w = canvas.width;
  const h = canvas.height;
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const [compressedBuffer] = await Promise.all([
    new Response(cs.readable).arrayBuffer(),
    writer.write(rgb).then(() => writer.close()),
  ]);
  const compressed = new Uint8Array(compressedBuffer);
  // Basic zlib header check (CMF low nibble 8 = deflate)
  if (compressed.length < 6 || (compressed[0] & 0x0f) !== 8) return null;
  return compressed;
}

export async function generatePdfStudioBlob(params: {
  doc: PdfDocumentData;
  appConfig: AppConfig;
  isProActive: boolean;
  userId?: string | null;
}): Promise<Blob> {
  if (!params.isProActive) {
    const freePdf = resolveAdminFreePdfConfig(params.appConfig);
    return generateVectorPDF({
      ...params,
      enforceFreePageLimit: true,
      doc: {
        ...params.doc,
        colorTheme: freePdf.colorTheme,
        themePresetId: freePdf.themePresetId,
        customBrandTheme: freePdf.customBrandTheme,
        customPalette: freePdf.palette,
        customBgImageUrl: freePdf.customBgImageUrl,
        customBgOverlayOpacity: freePdf.customBgOverlayOpacity,
      },
    });
  }
  return generateVectorPDF({
    ...params,
    enforceFreePageLimit: true,
  });
}
