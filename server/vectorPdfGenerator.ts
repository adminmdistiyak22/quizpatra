import PDFDocument from 'pdfkit';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { sanitizeSvgDiagram } from './svgDiagramHelper.ts';
import { drawSanitizedSvgInPdf } from './svgToPdfKit.ts';

export type VectorPdfLayoutMode = '1col' | '2col';
export type VectorPdfColorTheme = 'indigo' | 'classic' | 'emerald' | 'crimson';
export type VectorPdfFontSize = 'compact' | 'medium' | 'large';
export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export interface VectorPdfHeadingBlock {
  id: string;
  type: 'heading';
  text: string;
  align: 'left' | 'center';
  pageBreakBefore?: boolean;
}

export interface VectorPdfVviAnswer {
  kyaHai: string;
  kaiseHotaHai: string[];
  exampleOrFormula: string;
  mainKeyword?: string;
  formulaText?: string;
  exampleText?: string;
  samjhoText?: string;
  needsDiagram?: boolean;
  diagramTitle?: string;
  diagramSvg?: string;
  diagramHighlightPart?: string;
}

export interface VectorPdfTextBlock {
  id: string;
  type: 'text';
  heading: string;
  body: string;
  bullets: string[];
  callout: string;
  marks?: string;
  importanceTag?: string;
  pyqYears?: string;
  questionTypeLabel?: string;
  chanceLabel?: string;
  reason2027?: string;
  vviAnswer?: VectorPdfVviAnswer;
  pageBreakBefore?: boolean;
}

export interface VectorPdfMcqBlock {
  id: string;
  type: 'mcq';
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: OptionLetter;
  explanation: string;
  marks?: string;
  importanceTag?: string;
  pyqYears?: string;
  questionTypeLabel?: string;
  chanceLabel?: string;
  reason2027?: string;
  vviAnswer?: VectorPdfVviAnswer;
  pageBreakBefore?: boolean;
}

export interface VectorPdfImageBlock {
  id: string;
  type: 'image';
  imageUrl: string;
  caption: string;
  pageBreakBefore?: boolean;
}

export type VectorPdfBlock =
  | VectorPdfHeadingBlock
  | VectorPdfTextBlock
  | VectorPdfMcqBlock
  | VectorPdfImageBlock;

export interface VectorBoardHeaderMeta {
  boardName?: string;
  className?: string;
  subjectName?: string;
  chapterName?: string;
  totalMarks?: string;
}

export interface VectorCustomPalette {
  accent?: string;
  accentSoft?: string;
  border?: string;
  calloutBg?: string;
  calloutText?: string;
}

export interface VectorPdfDocumentData {
  instituteName: string;
  docTitle: string;
  subtitle: string;
  batchOrClass: string;
  dateText: string;
  timeLimit: string;
  maxMarks: string;
  footerText: string;
  logoUrl?: string;
  layoutMode: VectorPdfLayoutMode;
  colorTheme: VectorPdfColorTheme;
  customPalette?: VectorCustomPalette;
  customBgImageUrl?: string;
  customBgOverlayOpacity?: number;
  fontSize: VectorPdfFontSize;
  mcqMode: 'practice' | 'solved' | 'vvi_no_answer';
  showQuestionNumbers: boolean;
  boardMeta?: VectorBoardHeaderMeta;
  isRtlDocument?: boolean;
  blocks: VectorPdfBlock[];
}

export interface VectorAppConfig {
  watermarkText?: string;
  watermarkLogoUrl?: string;
}

type FontKey = 'sans' | 'sansBold' | 'deva' | 'devaBold' | 'math' | 'urdu' | 'urduBold';

interface TextRun {
  text: string;
  font: FontKey;
  color?: string;
  highlightBg?: string;
}

interface PdfKitFontWrapper {
  font: {
    hasGlyphForCodePoint: (cp: number) => boolean;
  };
}

const FONT_FALLBACKS: Record<FontKey, string[]> = {
  sans: ['NotoSans-Regular.ttf', 'NotoSansDevanagari-Regular.ttf'],
  sansBold: ['NotoSans-Bold.ttf', 'NotoSans-Regular.ttf', 'NotoSansDevanagari-Bold.ttf'],
  deva: ['NotoSansDevanagari-Regular.ttf', 'NotoSans-Regular.ttf'],
  devaBold: ['NotoSansDevanagari-Bold.ttf', 'NotoSansDevanagari-Regular.ttf', 'NotoSans-Bold.ttf', 'NotoSans-Regular.ttf'],
  math: ['NotoSansMath-Regular.ttf', 'NotoSans-Regular.ttf'],
  urdu: ['NotoNastaliqUrdu-Regular.ttf', 'NotoSansArabic-Regular.ttf', 'NotoSans-Regular.ttf'],
  urduBold: ['NotoNastaliqUrdu-Bold.ttf', 'NotoSansArabic-Bold.ttf', 'NotoNastaliqUrdu-Regular.ttf', 'NotoSansArabic-Regular.ttf', 'NotoSans-Bold.ttf', 'NotoSans-Regular.ttf'],
};

function resolveFontPath(candidatesList: string[]): string | null {
  for (const name of candidatesList) {
    const candidates = [
      path.join(process.cwd(), 'assets', 'fonts', name),
      path.join('/usr/share/fonts/truetype/noto', name),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

const FONT_PATHS: Record<FontKey, string | null> = {
  sans: resolveFontPath(FONT_FALLBACKS.sans),
  sansBold: resolveFontPath(FONT_FALLBACKS.sansBold),
  deva: resolveFontPath(FONT_FALLBACKS.deva),
  devaBold: resolveFontPath(FONT_FALLBACKS.devaBold),
  math: resolveFontPath(FONT_FALLBACKS.math),
  urdu: resolveFontPath(FONT_FALLBACKS.urdu),
  urduBold: resolveFontPath(FONT_FALLBACKS.urduBold),
};

function safeHex(val: string | undefined, fallback: string): string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;
}

function getPalette(theme: VectorPdfColorTheme, custom?: VectorCustomPalette) {
  let base;
  switch (theme) {
    case 'classic':
      base = {
        accent: '#1E293B',
        accentSoft: '#F1F5F9',
        text: '#0F172A',
        muted: '#475569',
        border: '#CBD5E1',
        cardBg: '#FFFFFF',
        calloutBg: '#F8FAFC',
        calloutText: '#1E293B',
        correctBg: '#DCFCE7',
        correctBorder: '#16A34A',
        correctText: '#14532D',
      };
      break;
    case 'emerald':
      base = {
        accent: '#047857',
        accentSoft: '#ECFDF5',
        text: '#0F172A',
        muted: '#475569',
        border: '#A7F3D0',
        cardBg: '#FFFFFF',
        calloutBg: '#ECFDF5',
        calloutText: '#065F46',
        correctBg: '#DCFCE7',
        correctBorder: '#16A34A',
        correctText: '#14532D',
      };
      break;
    case 'crimson':
      base = {
        accent: '#B91C1C',
        accentSoft: '#FEF2F2',
        text: '#0F172A',
        muted: '#475569',
        border: '#FECACA',
        cardBg: '#FFFFFF',
        calloutBg: '#FEF2F2',
        calloutText: '#991B1B',
        correctBg: '#DCFCE7',
        correctBorder: '#16A34A',
        correctText: '#14532D',
      };
      break;
    case 'indigo':
    default:
      base = {
        accent: '#3730A3',
        accentSoft: '#EEF2FF',
        text: '#0F172A',
        muted: '#475569',
        border: '#C7D2FE',
        cardBg: '#FFFFFF',
        calloutBg: '#EEF2FF',
        calloutText: '#312E81',
        correctBg: '#DCFCE7',
        correctBorder: '#16A34A',
        correctText: '#14532D',
      };
      break;
  }

  if (!custom || typeof custom !== 'object') return base;
  return {
    ...base,
    accent: safeHex(custom.accent, base.accent),
    accentSoft: safeHex(custom.accentSoft, base.accentSoft),
    border: safeHex(custom.border, base.border),
    calloutBg: safeHex(custom.calloutBg, base.calloutBg),
    calloutText: safeHex(custom.calloutText, base.calloutText),
  };
}

function getTypographyScale(size: VectorPdfFontSize, isTwoCol: boolean) {
  // Points (72pt = 1 inch, proportional to A4 595.28 x 841.89)
  const base = size === 'compact' ? 9.2 : size === 'large' ? 11.4 : 10.2;
  const colAdjust = isTwoCol ? -0.6 : 0;
  const heading = base + 2 + colAdjust;
  const body = base + colAdjust;
  const option = Math.max(8.2, base - 0.5 + colAdjust);
  const small = Math.max(7.6, base - 1.2 + colAdjust);
  return {
    sectionTitle: heading + 1.8,
    headingSize: heading,
    headingLine: heading * 1.42,
    bodySize: body,
    bodyLine: body * 1.46,
    optionSize: option,
    optionLine: option * 1.42,
    smallSize: small,
    smallLine: small * 1.38,
    blockGap: isTwoCol ? 8 : 11,
  };
}

function isDevanagariCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0900 && cp <= 0x097f) ||
    (cp >= 0xa8e0 && cp <= 0xa8ff) ||
    (cp >= 0x1cd0 && cp <= 0x1cff)
  );
}

function isUrduCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0600 && cp <= 0x06ff) ||
    (cp >= 0x0750 && cp <= 0x077f) ||
    (cp >= 0x08a0 && cp <= 0x08ff) ||
    (cp >= 0xfb50 && cp <= 0xfdff) ||
    (cp >= 0xfe70 && cp <= 0xfeff)
  );
}

function hasUrduChars(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isUrduCodePoint(cp)) return true;
  }
  return false;
}

function runsHaveUrdu(runs: TextRun[]): boolean {
  return runs.some((r) => r.font === 'urdu' || r.font === 'urduBold');
}

function sanitizePdfText(raw: string): string {
  // Strip control characters except newline/tab; normalize non-breaking spaces
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function classifyCodePoint(
  cp: number,
  bold: boolean,
  fonts: Record<FontKey, PdfKitFontWrapper>
): FontKey {
  if (isUrduCodePoint(cp)) {
    return bold ? 'urduBold' : 'urdu';
  }
  if (isDevanagariCodePoint(cp)) {
    return bold ? 'devaBold' : 'deva';
  }
  const sansKey: FontKey = bold ? 'sansBold' : 'sans';
  if (fonts[sansKey].font.hasGlyphForCodePoint(cp)) {
    return sansKey;
  }
  if (fonts.math.font.hasGlyphForCodePoint(cp)) {
    return 'math';
  }
  const devaKey: FontKey = bold ? 'devaBold' : 'deva';
  if (fonts[devaKey].font.hasGlyphForCodePoint(cp)) {
    return devaKey;
  }
  const urduKey: FontKey = bold ? 'urduBold' : 'urdu';
  if (fonts[urduKey].font.hasGlyphForCodePoint(cp)) {
    return urduKey;
  }
  return sansKey;
}

function segmentRuns(
  text: string,
  bold: boolean,
  fonts: Record<FontKey, PdfKitFontWrapper>
): TextRun[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];

  const runs: TextRun[] = [];
  let currentFont: FontKey | null = null;
  let currentText = '';

  const chars = Array.from(clean);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0) ?? 32;

    let fk: FontKey;
    // Keep ZWNJ/ZWJ & spaces adjacent to Devanagari/Urdu smoothly grouped
    if ((cp === 0x200c || cp === 0x200d) && currentFont && (currentFont.startsWith('deva') || currentFont.startsWith('urdu'))) {
      fk = currentFont;
    } else if (cp === 0x20 && currentFont === (bold ? 'devaBold' : 'deva')) {
      const next = chars[i + 1];
      const nextCp = next ? next.codePointAt(0) ?? 32 : 32;
      fk = isDevanagariCodePoint(nextCp) ? currentFont : bold ? 'sansBold' : 'sans';
    } else {
      fk = classifyCodePoint(cp, bold, fonts);
    }

    if (fk === currentFont) {
      currentText += ch;
    } else {
      if (currentFont && currentText) {
        runs.push({ text: currentText, font: currentFont });
      }
      currentFont = fk;
      currentText = ch;
    }
  }
  if (currentFont && currentText) {
    runs.push({ text: currentText, font: currentFont });
  }
  return runs;
}

function measureRunsWidth(
  doc: PDFKit.PDFDocument,
  runs: TextRun[],
  fontSize: number
): number {
  let total = 0;
  for (const r of runs) {
    if (!r.text) continue;
    doc.font(r.font).fontSize(fontSize);
    total += doc.widthOfString(r.text);
  }
  return total;
}

function splitLongWordToFit(
  doc: PDFKit.PDFDocument,
  word: string,
  maxWidth: number,
  fontSize: number,
  bold: boolean,
  fonts: Record<FontKey, PdfKitFontWrapper>
): TextRun[][] {
  const lines: TextRun[][] = [];
  let acc = '';
  for (const ch of Array.from(word)) {
    const test = acc + ch;
    const runs = segmentRuns(test, bold, fonts);
    if (measureRunsWidth(doc, runs, fontSize) > maxWidth && acc.length > 0) {
      lines.push(segmentRuns(acc, bold, fonts));
      acc = ch;
    } else {
      acc = test;
    }
  }
  if (acc.length > 0) {
    lines.push(segmentRuns(acc, bold, fonts));
  }
  return lines;
}

function wrapMixedLines(
  doc: PDFKit.PDFDocument,
  text: string,
  maxWidth: number,
  fontSize: number,
  bold: boolean,
  fonts: Record<FontKey, PdfKitFontWrapper>
): TextRun[][] {
  const clean = sanitizePdfText(text);
  if (!clean.trim()) return [];
  const paragraphs = clean.split('\n');
  const allLines: TextRun[][] = [];

  for (const para of paragraphs) {
    const trimmedRight = para.replace(/\s+$/, '');
    if (!trimmedRight.trim()) {
      allLines.push([]);
      continue;
    }
    const words = trimmedRight.split(/(\s+)/).filter((t) => t.length > 0);
    let currentLineStr = '';

    for (const token of words) {
      const isSpace = /^\s+$/.test(token);
      if (isSpace && currentLineStr.length === 0) continue;

      const candidate = currentLineStr + token;
      const candidateRuns = segmentRuns(candidate, bold, fonts);
      const candidateW = measureRunsWidth(doc, candidateRuns, fontSize);

      if (candidateW <= maxWidth || currentLineStr.length === 0) {
        if (!isSpace && candidateW > maxWidth && currentLineStr.length === 0) {
          const splitLines = splitLongWordToFit(doc, token, maxWidth, fontSize, bold, fonts);
          for (let i = 0; i < splitLines.length - 1; i++) {
            allLines.push(splitLines[i]);
          }
          currentLineStr = splitLines[splitLines.length - 1].map((r) => r.text).join('');
        } else {
          currentLineStr = candidate;
        }
      } else {
        allLines.push(segmentRuns(currentLineStr.trimEnd(), bold, fonts));
        currentLineStr = isSpace ? '' : token;
        if (!isSpace) {
          const singleRuns = segmentRuns(currentLineStr, bold, fonts);
          if (measureRunsWidth(doc, singleRuns, fontSize) > maxWidth) {
            const splitLines = splitLongWordToFit(doc, currentLineStr, maxWidth, fontSize, bold, fonts);
            for (let i = 0; i < splitLines.length - 1; i++) {
              allLines.push(splitLines[i]);
            }
            currentLineStr = splitLines[splitLines.length - 1].map((r) => r.text).join('');
          }
        }
      }
    }

    if (currentLineStr.trim().length > 0) {
      allLines.push(segmentRuns(currentLineStr.trimEnd(), bold, fonts));
    }
  }

  return allLines;
}

function splitIntoRtlVisualGroups(lineText: string): Array<{ dir: 'rtl' | 'ltr'; text: string }> {
  const rawTokens = lineText.trim().split(/\s+/).filter(Boolean);
  const groups: Array<{ dir: 'rtl' | 'ltr'; text: string }> = [];
  let ltrAcc: string[] = [];

  for (const tok of rawTokens) {
    if (hasUrduChars(tok)) {
      if (ltrAcc.length > 0) {
        groups.push({ dir: 'ltr', text: ltrAcc.join(' ') });
        ltrAcc = [];
      }
      groups.push({ dir: 'rtl', text: tok });
    } else {
      ltrAcc.push(tok);
    }
  }
  if (ltrAcc.length > 0) {
    groups.push({ dir: 'ltr', text: ltrAcc.join(' ') });
  }
  return groups;
}

function drawRtlVisualLine(
  doc: PDFKit.PDFDocument,
  lineText: string,
  x: number,
  y: number,
  fontSize: number,
  bold: boolean,
  color: string,
  align: 'left' | 'center' | 'right',
  maxWidth: number,
  fonts: Record<FontKey, PdfKitFontWrapper>
) {
  const groups = splitIntoRtlVisualGroups(lineText);
  if (groups.length === 0) return;

  const isTokenBold = bold;
  const groupWidths = groups.map((g) => {
    if (g.dir === 'rtl') {
      // Segment inner Latin/punctuation vs Urdu inside a single token safely
      const subRuns = segmentRuns(g.text, isTokenBold, fonts);
      return measureRunsWidth(doc, subRuns, fontSize);
    }
    const subRuns = segmentRuns(g.text, isTokenBold, fonts);
    return measureRunsWidth(doc, subRuns, fontSize);
  });

  doc.font(isTokenBold ? 'sansBold' : 'sans').fontSize(fontSize);
  const spaceW = doc.widthOfString(' ');
  const totalW =
    groupWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, groups.length - 1) * spaceW;

  let curRight = x + totalW;
  if (maxWidth > 0) {
    if (align === 'right') {
      curRight = x + maxWidth;
    } else if (align === 'center') {
      curRight = x + (maxWidth + totalW) / 2;
    }
  }

  doc.fillColor(color);
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const w = groupWidths[i];
    curRight -= w;

    const mirroredTokenText =
      g.dir === 'rtl'
        ? g.text.replace(/[()\[\]]/g, (m) =>
            m === '(' ? ')' : m === ')' ? '(' : m === '[' ? ']' : '['
          )
        : g.text;
    const subRuns = segmentRuns(mirroredTokenText, isTokenBold, fonts);
    if (g.dir === 'rtl' && subRuns.length > 1) {
      // Place subRuns RTL inside the word (e.g. "سوال:" or "(مضمون)")
      let innerRight = curRight + w;
      for (const r of subRuns) {
        doc.font(r.font).fontSize(fontSize);
        const rw = doc.widthOfString(r.text);
        innerRight -= rw;
        const yOff = r.font.startsWith('urdu') ? -fontSize * 0.24 : r.font.startsWith('deva') ? -0.4 : 0;
        doc.text(r.text, innerRight, y + yOff, { lineBreak: false });
      }
    } else {
      let innerX = curRight;
      for (const r of subRuns) {
        doc.font(r.font).fontSize(fontSize);
        const rw = doc.widthOfString(r.text);
        const yOff = r.font.startsWith('urdu') ? -fontSize * 0.24 : r.font.startsWith('deva') ? -0.4 : 0;
        doc.text(r.text, innerX, y + yOff, { lineBreak: false });
        innerX += rw;
      }
    }

    if (i < groups.length - 1) {
      curRight -= spaceW;
    }
  }
}

function drawMixedLine(
  doc: PDFKit.PDFDocument,
  runs: TextRun[],
  x: number,
  y: number,
  fontSize: number,
  color: string,
  align: 'left' | 'center' | 'right' = 'left',
  maxWidth = 0,
  fonts?: Record<FontKey, PdfKitFontWrapper>
) {
  if (runs.length === 0) return;
  if (runsHaveUrdu(runs) && fonts) {
    const rawLine = runs.map((r) => r.text).join('');
    const isBold = runs.some((r) => r.font === 'urduBold' || r.font === 'sansBold');
    const effAlign = align === 'left' && maxWidth > 0 ? 'right' : align;
    drawRtlVisualLine(doc, rawLine, x, y, fontSize, isBold, color, effAlign, maxWidth, fonts);
    return;
  }

  let curX = x;
  if (align === 'center' && maxWidth > 0) {
    const w = measureRunsWidth(doc, runs, fontSize);
    curX = x + Math.max(0, (maxWidth - w) / 2);
  } else if (align === 'right' && maxWidth > 0) {
    const w = measureRunsWidth(doc, runs, fontSize);
    curX = x + maxWidth - w;
  }

  doc.fillColor(color);
  for (const r of runs) {
    if (!r.text) continue;
    doc.font(r.font).fontSize(fontSize);
    const w = doc.widthOfString(r.text);
    if (r.highlightBg) {
      doc.save();
      doc.roundedRect(curX - 1, y - 0.8, w + 2, fontSize + 3.2, 2).fill(r.highlightBg);
      doc.restore();
    }
    doc.fillColor(r.color || color);
    // Slight baseline compensation keeps Devanagari shirorekha aligned cleanly with Latin cap-height
    const yOffset = r.font.startsWith('deva') ? -0.4 : 0;
    doc.text(r.text, curX, y + yOffset, { lineBreak: false });
    curX += w;
  }
}

function getEffectiveLineHeight(lines: TextRun[][], baseLineHeight: number): number {
  const hasUrdu = lines.some((line) => runsHaveUrdu(line));
  return hasUrdu ? Math.max(baseLineHeight * 1.48, baseLineHeight + 5) : baseLineHeight;
}

function drawMixedParagraph(
  doc: PDFKit.PDFDocument,
  lines: TextRun[][],
  x: number,
  startY: number,
  fontSize: number,
  lineHeight: number,
  color: string,
  align: 'left' | 'center' | 'right' = 'left',
  maxWidth = 0,
  fonts?: Record<FontKey, PdfKitFontWrapper>
): number {
  let y = startY;
  const effLineH = getEffectiveLineHeight(lines, lineHeight);
  for (const line of lines) {
    if (line.length > 0) {
      drawMixedLine(doc, line, x, y, fontSize, color, align, maxWidth, fonts);
    }
    y += effLineH;
  }
  return y;
}

interface StyledSegment {
  text: string;
  bold?: boolean;
  color?: string;
  highlightBg?: string;
}

function isCombiningOrVirama(ch: string | undefined): boolean {
  if (!ch) return false;
  const cp = ch.codePointAt(0) ?? 0;
  return (
    cp === 0x094d ||
    (cp >= 0x0900 && cp <= 0x0903) ||
    (cp >= 0x093a && cp <= 0x094f) ||
    (cp >= 0x0951 && cp <= 0x0957) ||
    (cp >= 0x0962 && cp <= 0x0963) ||
    (cp >= 0x0300 && cp <= 0x036f)
  );
}

function isWordBoundarySafe(text: string, start: number, end: number): boolean {
  if (start > 0) {
    const prev = text[start - 1];
    const curr = text[start];
    if (prev === '\u094d' || isCombiningOrVirama(curr)) return false;
    if (/[A-Za-z0-9\u0900-\u097f]/.test(prev) && /[A-Za-z0-9\u0900-\u097f]/.test(curr)) {
      return false;
    }
  }
  if (end < text.length) {
    const last = text[end - 1];
    const next = text[end];
    if (last === '\u094d' || isCombiningOrVirama(next)) return false;
    if (/[A-Za-z0-9\u0900-\u097f]/.test(last) && /[A-Za-z0-9\u0900-\u097f]/.test(next)) {
      return false;
    }
  }
  return true;
}

function splitTextWithKeywordHighlight(
  text: string,
  keyword: string | undefined,
  bold: boolean,
  color: string,
  highlightBg: string
): { segments: StyledSegment[]; matched: boolean } {
  const cleanText = sanitizePdfText(text);
  const cleanKey = sanitizePdfText(keyword || '').trim();
  if (!cleanText) return { segments: [], matched: false };
  if (!cleanKey || cleanKey.length < 2) {
    return { segments: [{ text: cleanText, bold, color }], matched: false };
  }

  const lowerText = cleanText.toLowerCase();
  const lowerKey = cleanKey.toLowerCase();
  const segments: StyledSegment[] = [];
  let cursor = 0;
  let searchFrom = 0;
  let matched = false;

  while (searchFrom < cleanText.length) {
    const idx = lowerText.indexOf(lowerKey, searchFrom);
    if (idx === -1) {
      if (cursor < cleanText.length) {
        segments.push({ text: cleanText.slice(cursor), bold, color });
      }
      break;
    }
    const endIdx = idx + cleanKey.length;
    if (!isWordBoundarySafe(cleanText, idx, endIdx)) {
      searchFrom = idx + 1;
      continue;
    }
    if (idx > cursor) {
      segments.push({ text: cleanText.slice(cursor, idx), bold, color });
    }
    segments.push({
      text: cleanText.slice(idx, endIdx),
      bold: true,
      color: '#111827',
      highlightBg,
    });
    matched = true;
    cursor = endIdx;
    searchFrom = endIdx;
  }

  if (!matched && segments.length === 0) {
    segments.push({ text: cleanText, bold, color });
  }

  return { segments, matched };
}

function wrapStyledLineList(
  doc: PDFKit.PDFDocument,
  segments: StyledSegment[],
  maxWidth: number,
  fontSize: number,
  fonts: Record<FontKey, PdfKitFontWrapper>
): TextRun[][] {
  if (!segments || segments.length === 0) return [];

  const tokens: Array<{
    text: string;
    isSpace: boolean;
    bold: boolean;
    color?: string;
    highlightBg?: string;
  }> = [];

  for (const seg of segments) {
    const segText = sanitizePdfText(seg.text || '');
    if (!segText) continue;
    const parts = segText.split(/(\s+)/).filter((p) => p.length > 0);
    for (const part of parts) {
      tokens.push({
        text: part,
        isSpace: /^\s+$/.test(part),
        bold: Boolean(seg.bold),
        color: seg.color,
        highlightBg: seg.highlightBg,
      });
    }
  }

  const convertTokensToRuns = (lineTokens: typeof tokens): TextRun[] => {
    const trimmed = [...lineTokens];
    while (trimmed.length > 0 && trimmed[trimmed.length - 1].isSpace) {
      trimmed.pop();
    }
    const runs: TextRun[] = [];
    for (const tok of trimmed) {
      const sub = segmentRuns(tok.text, tok.bold, fonts);
      for (const r of sub) {
        runs.push({
          ...r,
          ...(tok.color ? { color: tok.color } : {}),
          ...(tok.highlightBg ? { highlightBg: tok.highlightBg } : {}),
        });
      }
    }
    return runs;
  };

  const lines: TextRun[][] = [];
  let current: typeof tokens = [];

  for (const tok of tokens) {
    if (tok.isSpace && current.length === 0) continue;
    const candidateRuns = convertTokensToRuns([...current, tok]);
    const candidateW = measureRunsWidth(doc, candidateRuns, fontSize);

    if (candidateW <= maxWidth || current.length === 0) {
      if (!tok.isSpace && candidateW > maxWidth && current.length === 0) {
        const splitLines = splitLongWordToFit(doc, tok.text, maxWidth, fontSize, tok.bold, fonts);
        for (let i = 0; i < splitLines.length; i++) {
          const decorated = splitLines[i].map((r) => ({
            ...r,
            ...(tok.color ? { color: tok.color } : {}),
            ...(tok.highlightBg ? { highlightBg: tok.highlightBg } : {}),
          }));
          if (i < splitLines.length - 1) {
            lines.push(decorated);
          } else {
            current = decorated.map((r) => ({
              text: r.text,
              isSpace: false,
              bold: tok.bold,
              color: r.color,
              highlightBg: r.highlightBg,
            }));
          }
        }
      } else {
        current.push(tok);
      }
    } else {
      const flushed = convertTokensToRuns(current);
      if (flushed.length > 0) lines.push(flushed);
      current = tok.isSpace ? [] : [tok];
      if (!tok.isSpace) {
        const singleW = measureRunsWidth(doc, convertTokensToRuns(current), fontSize);
        if (singleW > maxWidth) {
          const splitLines = splitLongWordToFit(doc, tok.text, maxWidth, fontSize, tok.bold, fonts);
          for (let i = 0; i < splitLines.length - 1; i++) {
            lines.push(
              splitLines[i].map((r) => ({
                ...r,
                ...(tok.color ? { color: r.color } : {}),
                ...(tok.highlightBg ? { highlightBg: r.highlightBg } : {}),
              }))
            );
          }
          const tail = splitLines[splitLines.length - 1] || [];
          current = tail.map((r) => ({
            text: r.text,
            isSpace: false,
            bold: tok.bold,
            color: tok.color,
            highlightBg: tok.highlightBg,
          }));
        }
      }
    }
  }

  const tailRuns = convertTokensToRuns(current);
  if (tailRuns.length > 0) {
    lines.push(tailRuns);
  }
  return lines;
}

interface PreparedVviAnswerBlock {
  lines: TextRun[][];
  fontSize: number;
  lineH: number;
  textSectionH: number;
  diagramSvg?: string;
  diagramHeaderLines: TextRun[][];
  diagramHeaderLineH: number;
  diagramAreaH: number;
  boxH: number;
}

function prepareVviAnswerBlock(
  doc: PDFKit.PDFDocument,
  ans: VectorPdfVviAnswer | undefined,
  innerW: number,
  fontSize: number,
  baseLineHeight: number,
  fonts: Record<FontKey, PdfKitFontWrapper>
): PreparedVviAnswerBlock | null {
  if (!ans || typeof ans !== 'object') return null;
  const kyaHai = sanitizePdfText(ans.kyaHai || '').trim();
  const kaiseList = Array.isArray(ans.kaiseHotaHai)
    ? ans.kaiseHotaHai.map((p) => sanitizePdfText(p || '').trim()).filter(Boolean).slice(0, 6)
    : [];
  const mainKeyword = sanitizePdfText(ans.mainKeyword || '').trim();
  const formulaText = sanitizePdfText(ans.formulaText || '').trim();
  const exampleText = sanitizePdfText(ans.exampleText || '').trim();
  const exampleOrFormula = sanitizePdfText(ans.exampleOrFormula || '').trim();
  const samjhoText = sanitizePdfText(ans.samjhoText || '').trim();
  const cleanDiagramSvg = ans.needsDiagram && ans.diagramSvg ? sanitizeSvgDiagram(ans.diagramSvg) : '';
  const diagramTitle = sanitizePdfText(ans.diagramTitle || '').trim();
  const diagramHighlight = sanitizePdfText(ans.diagramHighlightPart || '').trim();

  const flowingBodyText = [kyaHai, ...kaiseList].filter(Boolean).join(' ');

  if (!flowingBodyText && !formulaText && !exampleText && !exampleOrFormula && !samjhoText && !cleanDiagramSvg) {
    return null;
  }

  const YELLOW_BG = '#FEF08A';
  const BLUE_TEXT = '#1D4ED8';
  const GREEN_TEXT = '#15803D';
  const BODY_TEXT = '#1E293B';
  const maxW = Math.max(80, innerW - 16);

  const lines: TextRun[][] = [];
  const bodySplit = splitTextWithKeywordHighlight(flowingBodyText, mainKeyword, false, BODY_TEXT, YELLOW_BG);

  // Header line: strictly "Answer:" (never print "Answer: Key:")
  const headerSegments: StyledSegment[] = [
    { text: 'Answer:', bold: true, color: '#312E81' },
  ];
  lines.push(...wrapStyledLineList(doc, headerSegments, maxW, fontSize, fonts));

  // Single-flow Board-Topper body paragraph (no step headings, no bullets)
  if (flowingBodyText) {
    lines.push(...wrapStyledLineList(doc, bodySplit.segments, maxW, fontSize, fonts));
  }

  // Separate Blue line for Formula / Reaction (if present)
  if (formulaText) {
    lines.push(
      ...wrapStyledLineList(
        doc,
        [{ text: `Formula: ${formulaText}`, bold: true, color: BLUE_TEXT }],
        maxW,
        fontSize,
        fonts
      )
    );
  }

  // Separate Green 1-line Example (if present)
  if (exampleText) {
    lines.push(
      ...wrapStyledLineList(
        doc,
        [{ text: `Example: ${exampleText}`, bold: true, color: GREEN_TEXT }],
        maxW,
        fontSize,
        fonts
      )
    );
  } else if (!formulaText && exampleOrFormula) {
    lines.push(
      ...wrapStyledLineList(
        doc,
        [{ text: exampleOrFormula, bold: true, color: GREEN_TEXT }],
        maxW,
        fontSize,
        fonts
      )
    );
  }

  // Single-line "Samjho:" for symbols / units / Greek letters / hard words used in the answer
  if (samjhoText) {
    lines.push(
      ...wrapStyledLineList(
        doc,
        [
          { text: 'Samjho: ', bold: true, color: '#0F172A' },
          { text: samjhoText, bold: false, color: '#475569' },
        ],
        maxW,
        Math.max(7.6, fontSize - 0.6),
        fonts
      )
    );
  }

  if (lines.length === 0 && !cleanDiagramSvg) return null;
  const lineH = getEffectiveLineHeight(lines, baseLineHeight);
  const textSectionH = lines.length * lineH;

  let diagramHeaderLines: TextRun[][] = [];
  let diagramHeaderLineH = baseLineHeight * 0.9;
  let diagramAreaH = 0;
  if (cleanDiagramSvg) {
    const headerText = [
      `Figure / Diagram${diagramTitle ? `: ${diagramTitle}` : ''}`,
      diagramHighlight ? `  [${diagramHighlight}]` : '',
    ]
      .filter(Boolean)
      .join('');
    diagramHeaderLines = wrapStyledLineList(
      doc,
      [{ text: headerText, bold: true, color: '#3730A3' }],
      maxW,
      Math.max(7.6, fontSize - 0.8),
      fonts
    );
    diagramHeaderLineH = getEffectiveLineHeight(diagramHeaderLines, baseLineHeight * 0.92);
    diagramAreaH = 132;
  }

  const diagramTotalH = cleanDiagramSvg
    ? 6 + diagramHeaderLines.length * diagramHeaderLineH + 4 + diagramAreaH
    : 0;
  const boxH = textSectionH + diagramTotalH + 12;
  return {
    lines,
    fontSize,
    lineH,
    textSectionH,
    ...(cleanDiagramSvg ? { diagramSvg: cleanDiagramSvg } : {}),
    diagramHeaderLines,
    diagramHeaderLineH,
    diagramAreaH,
    boxH,
  };
}

function drawPreparedVviAnswerBox(
  pdfDoc: PDFKit.PDFDocument,
  vviAnsBlock: PreparedVviAnswerBlock,
  boxX: number,
  curY: number,
  innerW: number,
  fonts: Record<FontKey, PdfKitFontWrapper>
): void {
  pdfDoc.save();
  pdfDoc.roundedRect(boxX, curY, innerW, vviAnsBlock.boxH, 4).fillAndStroke('#FFFFFF', '#CBD5E1');
  pdfDoc.rect(boxX, curY, 2.5, vviAnsBlock.boxH).fill('#4F46E5');
  pdfDoc.restore();

  let innerY = curY + 5;
  if (vviAnsBlock.lines.length > 0) {
    innerY = drawMixedParagraph(
      pdfDoc,
      vviAnsBlock.lines,
      boxX + 8,
      innerY,
      vviAnsBlock.fontSize,
      vviAnsBlock.lineH,
      '#1E293B',
      'left',
      innerW - 16,
      fonts
    );
  }

  if (vviAnsBlock.diagramSvg) {
    innerY += 4;
    if (vviAnsBlock.diagramHeaderLines.length > 0) {
      innerY = drawMixedParagraph(
        pdfDoc,
        vviAnsBlock.diagramHeaderLines,
        boxX + 8,
        innerY,
        Math.max(7.6, vviAnsBlock.fontSize - 0.8),
        vviAnsBlock.diagramHeaderLineH,
        '#3730A3',
        'left',
        innerW - 16,
        fonts
      );
      innerY += 2;
    }

    const diagBoxW = Math.min(innerW - 16, 290);
    const diagBoxX = boxX + (innerW - diagBoxW) / 2;
    pdfDoc.save();
    pdfDoc
      .roundedRect(diagBoxX, innerY, diagBoxW, vviAnsBlock.diagramAreaH, 4)
      .fillAndStroke('#FFFFFF', '#E2E8F0');
    pdfDoc.restore();

    drawSanitizedSvgInPdf(
      pdfDoc,
      vviAnsBlock.diagramSvg,
      diagBoxX + 4,
      innerY + 4,
      diagBoxW - 8,
      vviAnsBlock.diagramAreaH - 8,
      (labelTxt, lx, ly, lSize, lBold, lColor, lAlign) => {
        const runs = segmentRuns(labelTxt, lBold, fonts);
        drawMixedLine(pdfDoc, runs, lx, ly, lSize, lColor, lAlign, 140, fonts);
      }
    );
  }
}

const MAX_PDF_IMAGE_BYTES = 6 * 1024 * 1024;

function parseDataUrlImage(dataUrl?: string): Buffer | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const m = trimmed.match(/^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return null;
  try {
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0 || buf.length > MAX_PDF_IMAGE_BYTES) return null;
    return buf;
  } catch {
    return null;
  }
}

function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isBlockedIpAddress(ip.slice(7));
  }

  const ipType = net.isIP(ip);
  if (ipType === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ipType === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

async function isSafePublicImageUrl(rawUrl: string): Promise<URL | null> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;

    const host = parsed.hostname.trim().toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.arpa')
    ) {
      return null;
    }

    if (net.isIP(host)) {
      return isBlockedIpAddress(host) ? null : parsed;
    }

    const resolved = await dns.lookup(host, { all: true, verbatim: true });
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    if (resolved.some((entry) => isBlockedIpAddress(entry.address))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function resolveImageBuffer(url?: string): Promise<Buffer | null> {
  if (!url || typeof url !== 'string') return null;
  const inline = parseDataUrlImage(url);
  if (inline) return inline;

  const safeUrl = await isSafePublicImageUrl(url);
  if (!safeUrl) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(safeUrl.toString(), {
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('jpeg') && !ctype.includes('jpg') && !ctype.includes('png')) {
      return null;
    }
    const contentLen = Number(res.headers.get('content-length') || 0);
    if (Number.isFinite(contentLen) && contentLen > MAX_PDF_IMAGE_BYTES) {
      return null;
    }
    const reader = res.body?.getReader();
    if (!reader) {
      const ab = await res.arrayBuffer();
      return ab.byteLength <= MAX_PDF_IMAGE_BYTES ? Buffer.from(ab) : null;
    }
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_PDF_IMAGE_BYTES) {
          controller.abort();
          return null;
        }
        chunks.push(Buffer.from(value));
      }
    }
    return Buffer.concat(chunks);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildVectorPdfResult(params: {
  doc: VectorPdfDocumentData;
  appConfig?: VectorAppConfig;
  isProActive: boolean;
}): Promise<{ buffer: Buffer; pageCount: number }> {
  const { doc: pdfData, appConfig = {}, isProActive } = params;

  const pageW = 595.28; // A4 width in points
  const pageH = 841.89; // A4 height in points
  const marginX = 34;
  const contentW = pageW - marginX * 2;
  const isTwoCol = pdfData.layoutMode === '2col';
  const colGap = 16;
  const colW = isTwoCol ? (contentW - colGap) / 2 : contentW;

  const palette = getPalette(pdfData.colorTheme || 'indigo', pdfData.customPalette);
  const typo = getTypographyScale(pdfData.fontSize || 'medium', isTwoCol);

  const safeBlocks = Array.isArray(pdfData.blocks) ? pdfData.blocks : [];
  const imageBlocks = safeBlocks.filter(
    (b): b is VectorPdfImageBlock => Boolean(b) && b.type === 'image' && Boolean(b.imageUrl)
  );

  // Only real photos, logos, page backgrounds, or watermark images are decoded — NEVER text
  const [logoBuf, customBgBuf, wmLogoBuf, ...blockImgBufs] = await Promise.all([
    resolveImageBuffer(pdfData.logoUrl),
    resolveImageBuffer(pdfData.customBgImageUrl),
    !isProActive ? resolveImageBuffer(appConfig.watermarkLogoUrl) : Promise.resolve(null),
    ...imageBlocks.map((b) => resolveImageBuffer(b.imageUrl)),
  ]);
  const blockImgMap = new Map<string, Buffer | null>();
  imageBlocks.forEach((b, i) => blockImgMap.set(b.id, blockImgBufs[i] || null));

  const pdfDoc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: sanitizePdfText(pdfData.docTitle || pdfData.instituteName || 'QuizPatra Document'),
      Author: sanitizePdfText(pdfData.instituteName || 'QuizPatra Studio'),
      Creator: 'QuizPatra Vector DTP Engine',
    },
  });

  const chunks: Buffer[] = [];
  pdfDoc.on('data', (c: Buffer) => chunks.push(c));

  const fonts = {} as Record<FontKey, PdfKitFontWrapper>;
  let defaultFontWrapper: PdfKitFontWrapper | null = null;
  (Object.keys(FONT_PATHS) as FontKey[]).forEach((k) => {
    const fp = FONT_PATHS[k];
    if (fp && fs.existsSync(fp)) {
      try {
        pdfDoc.registerFont(k, fp);
        pdfDoc.font(k);
        fonts[k] = (pdfDoc as unknown as { _font: PdfKitFontWrapper })._font;
        if (!defaultFontWrapper) defaultFontWrapper = fonts[k];
        return;
      } catch {
        // Fallback below if individual font file is unreadable
      }
    }
    const fallbackRef = fonts.sans || defaultFontWrapper;
    if (fallbackRef) {
      fonts[k] = fallbackRef;
      const fallbackPath = FONT_PATHS.sans || Object.values(FONT_PATHS).find(Boolean);
      if (fallbackPath && fs.existsSync(fallbackPath)) {
        pdfDoc.registerFont(k, fallbackPath);
      }
    } else {
      pdfDoc.font('Helvetica');
      fonts[k] = (pdfDoc as unknown as { _font: PdfKitFontWrapper })._font;
    }
  });

  const batchText = (pdfData.batchOrClass || '').trim();
  const dateText = (pdfData.dateText || '').trim();
  const timeText = (pdfData.timeLimit || '').trim();
  const marksHeaderText = (pdfData.maxMarks || '').trim();
  const metaItems = [
    batchText ? `Class / Batch: ${batchText}` : '',
    dateText ? `Date: ${dateText}` : '',
    timeText ? `Time: ${timeText}` : '',
    marksHeaderText ? `Max Marks: ${marksHeaderText}` : '',
  ].filter(Boolean);

  const footerTopY = pageH - 42;
  const maxContentY = footerTopY - 12;

  const drawPageChrome = (isFirstPage: boolean): number => {
    if (customBgBuf) {
      try {
        const veilPct = Math.max(
          0,
          Math.min(90, Number(pdfData.customBgOverlayOpacity ?? 70))
        );
        pdfDoc.save();
        pdfDoc.image(customBgBuf, 0, 0, { width: pageW, height: pageH });
        if (veilPct > 0) {
          pdfDoc.fillOpacity(veilPct / 100).rect(0, 0, pageW, pageH).fill('#FFFFFF');
        }
        pdfDoc.restore();
      } catch {
        // Ignore malformed custom background image
      }
    }

    // Top accent bar (pure vector rect)
    pdfDoc.save();
    pdfDoc.rect(0, 0, pageW, 5).fill(palette.accent);
    pdfDoc.restore();

    let headerBottom = 0;
    if (isFirstPage) {
      let curY = 18;
      const logoSize = logoBuf ? 38 : 0;
      const textLeft = marginX + (logoBuf ? logoSize + 10 : 0);
      const textWidth = contentW - (logoBuf ? logoSize + 10 : 0);

      if (logoBuf) {
        try {
          pdfDoc.image(logoBuf, marginX, curY, {
            fit: [logoSize, logoSize],
            align: 'center',
            valign: 'center',
          });
        } catch {
          // Ignore malformed image
        }
      }

      const instText = (pdfData.instituteName || '').trim() || 'QuizPatra';
      const instRuns = segmentRuns(instText, true, fonts);
      drawMixedLine(pdfDoc, instRuns, textLeft, curY, 13.5, palette.accent, 'left', textWidth, fonts);
      curY += 17;

      const titleText = (pdfData.docTitle || '').trim();
      if (titleText) {
        const titleLines = wrapMixedLines(pdfDoc, titleText, textWidth, 11.2, true, fonts).slice(0, 2);
        curY = drawMixedParagraph(pdfDoc, titleLines, textLeft, curY, 11.2, 14.5, palette.text, 'left', textWidth, fonts);
      }

      const subText = (pdfData.subtitle || '').trim();
      if (subText) {
        const subLines = wrapMixedLines(pdfDoc, subText, textWidth, 9, false, fonts).slice(0, 1);
        curY = drawMixedParagraph(pdfDoc, subLines, textLeft, curY, 9, 12, palette.muted, 'left', textWidth, fonts);
      }

      curY = Math.max(curY + 4, logoBuf ? 18 + logoSize + 6 : curY + 4);

      if (pdfData.boardMeta) {
        const bm = pdfData.boardMeta;
        const row1 = [
          bm.boardName ? `Board: ${bm.boardName}` : '',
          bm.className ? `Class: ${bm.className}` : '',
          bm.subjectName ? `Subject: ${bm.subjectName}` : '',
        ]
          .filter(Boolean)
          .join('   |   ');
        const row2 = [
          bm.chapterName ? `Chapter: ${bm.chapterName}` : '',
          bm.totalMarks ? `Marks: ${bm.totalMarks}` : '',
        ]
          .filter(Boolean)
          .join('   |   ');
        const boxH = row2 ? 34 : 20;
        pdfDoc.save();
        pdfDoc.roundedRect(marginX, curY, contentW, boxH, 4).fillAndStroke(palette.accentSoft, palette.border);
        pdfDoc.restore();
        if (row1) {
          const r1Runs = segmentRuns(row1, true, fonts);
          drawMixedLine(pdfDoc, r1Runs, marginX + 8, curY + 5, 8.3, palette.accent, 'left', contentW - 16, fonts);
        }
        if (row2) {
          const r2Runs = segmentRuns(row2, true, fonts);
          drawMixedLine(pdfDoc, r2Runs, marginX + 8, curY + 19, 8.1, palette.text, 'left', contentW - 16, fonts);
        }
        curY += boxH + 6;
      } else if (metaItems.length > 0) {
        pdfDoc.save();
        pdfDoc.roundedRect(marginX, curY, contentW, 20, 4).fill(palette.accentSoft);
        pdfDoc.restore();
        const metaLine = segmentRuns(metaItems.join('   |   '), true, fonts);
        drawMixedLine(pdfDoc, metaLine, marginX + 8, curY + 5, 8.2, palette.text, 'left', contentW - 16, fonts);
        curY += 26;
      }

      pdfDoc.save();
      pdfDoc
        .strokeColor(palette.border)
        .lineWidth(0.75)
        .moveTo(marginX, curY)
        .lineTo(pageW - marginX, curY)
        .stroke();
      pdfDoc.restore();
      headerBottom = curY + 10;
    } else {
      const compactTitle = [
        (pdfData.instituteName || '').trim(),
        (pdfData.docTitle || '').trim(),
      ]
        .filter(Boolean)
        .join(' — ');
      if (compactTitle) {
        const lineRuns = segmentRuns(compactTitle, true, fonts);
        drawMixedLine(pdfDoc, lineRuns, marginX, 18, 9, palette.muted, 'left', contentW, fonts);
      }
      pdfDoc.save();
      pdfDoc
        .strokeColor(palette.border)
        .lineWidth(0.6)
        .moveTo(marginX, 34)
        .lineTo(pageW - marginX, 34)
        .stroke();
      pdfDoc.restore();
      headerBottom = 44;
    }

    // Footer separator & left footer text
    pdfDoc.save();
    pdfDoc
      .strokeColor(palette.border)
      .lineWidth(0.6)
      .moveTo(marginX, footerTopY)
      .lineTo(pageW - marginX, footerTopY)
      .stroke();
    pdfDoc.restore();

    const fText = (pdfData.footerText || '').trim();
    if (fText) {
      const fRuns = segmentRuns(fText, false, fonts);
      drawMixedLine(pdfDoc, fRuns, marginX, footerTopY + 9, 8.2, palette.muted, 'left', contentW - 90, fonts);
    }

    return headerBottom;
  };

  let curPageStartY = drawPageChrome(true);
  let activeCol = 0;
  let cursorY = curPageStartY;

  const getColX = (colIdx: number) =>
    isTwoCol ? marginX + colIdx * (colW + colGap) : marginX;

  const advanceToNextColumnOrPage = (forceNewPage = false) => {
    if (!forceNewPage && isTwoCol && activeCol === 0) {
      activeCol = 1;
      cursorY = curPageStartY;
      return;
    }
    pdfDoc.addPage({ size: 'A4', margin: 0 });
    curPageStartY = drawPageChrome(false);
    activeCol = 0;
    cursorY = curPageStartY;
  };

  const ensureSpace = (neededH: number, forceFullWidth = false) => {
    if (forceFullWidth && isTwoCol && activeCol === 1) {
      advanceToNextColumnOrPage(true);
      return;
    }
    if (cursorY + neededH > maxContentY) {
      advanceToNextColumnOrPage(forceFullWidth);
    }
  };

  let questionCounter = 0;
  const answerKeyEntries: Array<{ num: number; ans: OptionLetter }> = [];

  for (const block of safeBlocks) {
    if (!block) continue;

    if (block.pageBreakBefore && cursorY > curPageStartY + 4) {
      advanceToNextColumnOrPage(true);
    }

    if (block.type === 'heading') {
      const spanW = contentW;
      const lines = wrapMixedLines(
        pdfDoc,
        block.text || 'Section',
        spanW - 18,
        typo.sectionTitle,
        true,
        fonts
      );
      const hLineH = getEffectiveLineHeight(lines, typo.sectionTitle * 1.38);
      const boxH = Math.max(22, lines.length * hLineH + 10);
      ensureSpace(boxH + 4, isTwoCol);

      const x = marginX;
      pdfDoc.save();
      pdfDoc.roundedRect(x, cursorY, spanW, boxH, 4).fill(palette.accentSoft);
      pdfDoc.rect(x, cursorY, 3.5, boxH).fill(palette.accent);
      pdfDoc.restore();

      drawMixedParagraph(
        pdfDoc,
        lines,
        x + 10,
        cursorY + 5,
        typo.sectionTitle,
        hLineH,
        palette.accent,
        block.align === 'center' ? 'center' : 'left',
        spanW - 20,
        fonts
      );

      cursorY += boxH + typo.blockGap;
      if (isTwoCol) {
        activeCol = 0;
        curPageStartY = cursorY;
      }
      continue;
    }

    if (block.type === 'image') {
      const imgBuf = blockImgMap.get(block.id);
      if (!imgBuf) continue;

      const targetW = colW;
      const maxImgH = isTwoCol ? 220 : 320;
      const capText = (block.caption || '').trim();
      const capLines = capText
        ? wrapMixedLines(pdfDoc, capText, targetW - 16, typo.smallSize, false, fonts)
        : [];
      const capH = capLines.length > 0 ? capLines.length * typo.smallLine + 6 : 0;

      // Read intrinsic aspect ratio from PNG/JPEG if possible via pdfkit openImage
      let drawW = targetW - 12;
      let drawH = 160;
      try {
        const opened = (pdfDoc as unknown as { openImage: (b: Buffer) => { width: number; height: number } }).openImage(imgBuf);
        if (opened && opened.width > 0 && opened.height > 0) {
          const ratio = Math.min((targetW - 16) / opened.width, maxImgH / opened.height);
          drawW = Math.max(24, opened.width * ratio);
          drawH = Math.max(24, opened.height * ratio);
        }
      } catch {
        // Use fallback box
      }

      const cardH = drawH + 16 + capH;
      ensureSpace(cardH, false);
      const x = getColX(activeCol);

      pdfDoc.save();
      pdfDoc.roundedRect(x, cursorY, targetW, cardH, 6).fillAndStroke(palette.cardBg, palette.border);
      pdfDoc.restore();

      try {
        pdfDoc.image(imgBuf, x + (targetW - drawW) / 2, cursorY + 8, {
          width: drawW,
          height: drawH,
        });
      } catch {
        // Skip invalid image
      }

      if (capLines.length > 0) {
        drawMixedParagraph(
          pdfDoc,
          capLines,
          x + 8,
          cursorY + 8 + drawH + 5,
          typo.smallSize,
          typo.smallLine,
          palette.muted,
          'center',
          targetW - 16,
          fonts
        );
      }

      cursorY += cardH + typo.blockGap;
      continue;
    }

    if (block.type === 'text') {
      const cardPadX = 10;
      const cardPadY = 9;
      const innerW = colW - cardPadX * 2;
      const marksText = (block.marks || '').trim();
      const impTag = (block.importanceTag || '').trim();
      const qTypeTag = (block.questionTypeLabel || '').trim();
      const pyqYears = (block.pyqYears || '').trim();
      const chanceLabel = (block.chanceLabel || '').trim();
      const reason2027 = (block.reason2027 || '').trim();
      const hasVviTagStrip = Boolean(impTag || qTypeTag || pyqYears || chanceLabel);
      const marksReserve = marksText && !hasVviTagStrip ? 54 : 0;

      const headText = (block.heading || '').trim();
      const headLines = headText
        ? wrapMixedLines(pdfDoc, headText, innerW - marksReserve, typo.headingSize, true, fonts)
        : [];
      const headLineH = getEffectiveLineHeight(headLines, typo.headingLine);
      const headIsUrdu = headLines.some((l) => runsHaveUrdu(l));

      const bodyLines = (block.body || '').trim()
        ? wrapMixedLines(pdfDoc, block.body, innerW, typo.bodySize, false, fonts)
        : [];
      const bodyLineH = getEffectiveLineHeight(bodyLines, typo.bodyLine);
      const bodyIsUrdu = bodyLines.some((l) => runsHaveUrdu(l));

      const bulletGroups = (Array.isArray(block.bullets) ? block.bullets : [])
        .map((b) => String(b || '').trim())
        .filter(Boolean)
        .map((b) => wrapMixedLines(pdfDoc, b, innerW - 14, typo.bodySize, false, fonts));
      const calloutText = (block.callout || '').trim();
      const calloutLines = calloutText
        ? wrapMixedLines(pdfDoc, calloutText, innerW - 16, typo.bodySize, true, fonts)
        : [];
      const calloutLineH = getEffectiveLineHeight(calloutLines, typo.bodyLine);
      const reasonLines = reason2027
        ? wrapMixedLines(pdfDoc, `Reason: ${reason2027}`, innerW - 14, typo.smallSize, false, fonts)
        : [];
      const reasonLineH = getEffectiveLineHeight(reasonLines, typo.smallLine);
      const reasonBoxH = reasonLines.length > 0 ? reasonLines.length * reasonLineH + 8 : 0;
      const vviAnsBlock = prepareVviAnswerBlock(
        pdfDoc,
        block.vviAnswer,
        innerW,
        typo.optionSize,
        typo.optionLine,
        fonts
      );

      let cardH = cardPadY * 2;
      const tagStripH = hasVviTagStrip ? typo.smallLine + 8 : 0;
      if (tagStripH > 0) cardH += tagStripH + 4;
      if (headLines.length > 0) cardH += headLines.length * headLineH + 4;
      if (bodyLines.length > 0) cardH += bodyLines.length * bodyLineH + 4;
      if (bulletGroups.length > 0) {
        bulletGroups.forEach((g) => {
          const gH = getEffectiveLineHeight(g, typo.bodyLine);
          cardH += Math.max(1, g.length) * gH + 2;
        });
        cardH += 3;
      }
      const calloutBoxH =
        calloutLines.length > 0 ? calloutLines.length * calloutLineH + 10 : 0;
      if (calloutBoxH > 0) cardH += calloutBoxH + 4;
      if (vviAnsBlock) cardH += vviAnsBlock.boxH + 5;
      if (reasonBoxH > 0) cardH += reasonBoxH + 4;

      if (cardH <= maxContentY - curPageStartY) {
        ensureSpace(cardH, false);
      } else if (cursorY > maxContentY - 80) {
        advanceToNextColumnOrPage(false);
      }

      const x = getColX(activeCol);
      const drawCard = cardH <= maxContentY - cursorY + 4;
      if (drawCard) {
        pdfDoc.save();
        pdfDoc.roundedRect(x, cursorY, colW, cardH, 6).fillAndStroke(palette.cardBg, palette.border);
        pdfDoc.restore();
      }

      let curY = cursorY + cardPadY;

      if (hasVviTagStrip) {
        let tagX = x + cardPadX;
        const drawPill = (label: string, bg: string, fg: string) => {
          const runs = segmentRuns(label, true, fonts);
          const w = Math.min(innerW * 0.65, measureRunsWidth(pdfDoc, runs, typo.smallSize) + 12);
          pdfDoc.save();
          pdfDoc.roundedRect(tagX, curY, w, typo.smallLine + 4, 3).fill(bg);
          pdfDoc.restore();
          drawMixedLine(pdfDoc, runs, tagX, curY + 2, typo.smallSize, fg, 'center', w, fonts);
          tagX += w + 5;
        };
        if (qTypeTag) drawPill(qTypeTag, palette.accentSoft, palette.accent);
        if (marksText) drawPill(marksText, '#E0E7FF', '#1E3A8A');
        if (impTag && !chanceLabel) drawPill(impTag, '#FEF3C7', '#92400E');
        if (chanceLabel) {
          const cRuns = segmentRuns(chanceLabel, true, fonts);
          const cW = Math.min(
            Math.max(80, x + colW - cardPadX - tagX),
            measureRunsWidth(pdfDoc, cRuns, typo.smallSize) + 14
          );
          const cX = x + colW - cardPadX - cW;
          pdfDoc.save();
          pdfDoc.roundedRect(cX, curY, cW, typo.smallLine + 4, 3).fill('#DCFCE7');
          pdfDoc.restore();
          drawMixedLine(pdfDoc, cRuns, cX, curY + 2, typo.smallSize, '#166534', 'center', cW, fonts);
        } else if (pyqYears) {
          const pyqRuns = segmentRuns(`PYQ: ${pyqYears}`, true, fonts);
          const avail = Math.max(40, x + colW - cardPadX - tagX);
          drawMixedLine(
            pdfDoc,
            pyqRuns,
            tagX,
            curY + 2,
            typo.smallSize,
            palette.muted,
            'right',
            avail,
            fonts
          );
        }
        curY += tagStripH + 4;
      } else if (marksText) {
        const mRuns = segmentRuns(marksText, true, fonts);
        const mW = Math.min(64, measureRunsWidth(pdfDoc, mRuns, typo.smallSize) + 10);
        pdfDoc.save();
        pdfDoc
          .roundedRect(x + colW - cardPadX - mW, curY - 1, mW, typo.smallLine + 4, 3)
          .fill(palette.accentSoft);
        pdfDoc.restore();
        drawMixedLine(
          pdfDoc,
          mRuns,
          x + colW - cardPadX - mW,
          curY + 1,
          typo.smallSize,
          palette.accent,
          'center',
          mW,
          fonts
        );
      }

      if (headLines.length > 0) {
        curY = drawMixedParagraph(
          pdfDoc,
          headLines,
          x + cardPadX,
          curY,
          typo.headingSize,
          headLineH,
          palette.text,
          headIsUrdu ? 'right' : 'left',
          innerW - marksReserve,
          fonts
        );
        curY += 4;
      }

      if (bodyLines.length > 0) {
        for (const line of bodyLines) {
          if (curY + bodyLineH > maxContentY) {
            advanceToNextColumnOrPage(false);
            curY = cursorY + 4;
          }
          const curX = getColX(activeCol);
          if (line.length > 0) {
            drawMixedLine(
              pdfDoc,
              line,
              curX + cardPadX,
              curY,
              typo.bodySize,
              palette.text,
              bodyIsUrdu ? 'right' : 'left',
              innerW,
              fonts
            );
          }
          curY += bodyLineH;
        }
        curY += 4;
      }

      for (const bLines of bulletGroups) {
        const bLineH = getEffectiveLineHeight(bLines, typo.bodyLine);
        if (curY + bLineH > maxContentY) {
          advanceToNextColumnOrPage(false);
          curY = cursorY + 4;
        }
        const curX = getColX(activeCol);
        // Vector bullet dot
        pdfDoc.save();
        pdfDoc.circle(curX + cardPadX + 4, curY + typo.bodySize * 0.48, 1.8).fill(palette.accent);
        pdfDoc.restore();

        for (const bl of bLines) {
          if (curY + bLineH > maxContentY) {
            advanceToNextColumnOrPage(false);
            curY = cursorY + 4;
          }
          const lineX = getColX(activeCol);
          drawMixedLine(pdfDoc, bl, lineX + cardPadX + 12, curY, typo.bodySize, palette.text, 'left', innerW - 14, fonts);
          curY += bLineH;
        }
        curY += 2;
      }

      if (calloutLines.length > 0) {
        if (curY + calloutBoxH > maxContentY) {
          advanceToNextColumnOrPage(false);
          curY = cursorY + 4;
        }
        const boxX = getColX(activeCol) + cardPadX;
        pdfDoc.save();
        pdfDoc.roundedRect(boxX, curY, innerW, calloutBoxH, 4).fill(palette.calloutBg);
        pdfDoc.rect(boxX, curY, 2.5, calloutBoxH).fill(palette.accent);
        pdfDoc.restore();
        drawMixedParagraph(
          pdfDoc,
          calloutLines,
          boxX + 8,
          curY + 5,
          typo.bodySize,
          calloutLineH,
          palette.calloutText,
          'left',
          innerW - 16,
          fonts
        );
        curY += calloutBoxH + 4;
      }

      if (vviAnsBlock) {
        if (curY + vviAnsBlock.boxH > maxContentY) {
          advanceToNextColumnOrPage(false);
          curY = cursorY + 4;
        }
        const boxX = getColX(activeCol) + cardPadX;
        drawPreparedVviAnswerBox(pdfDoc, vviAnsBlock, boxX, curY, innerW, fonts);
        curY += vviAnsBlock.boxH + 5;
      }

      if (reasonLines.length > 0) {
        if (curY + reasonBoxH > maxContentY) {
          advanceToNextColumnOrPage(false);
          curY = cursorY + 4;
        }
        const boxX = getColX(activeCol) + cardPadX;
        pdfDoc.save();
        pdfDoc.roundedRect(boxX, curY, innerW, reasonBoxH, 4).fill('#F8FAFC');
        pdfDoc.rect(boxX, curY, 2.5, reasonBoxH).fill('#059669');
        pdfDoc.restore();
        const reasonIsUrdu = reasonLines.some((l) => runsHaveUrdu(l));
        drawMixedParagraph(
          pdfDoc,
          reasonLines,
          boxX + 8,
          curY + 4,
          typo.smallSize,
          reasonLineH,
          palette.muted,
          reasonIsUrdu ? 'right' : 'left',
          innerW - 14,
          fonts
        );
        curY += reasonBoxH + 4;
      }

      cursorY = drawCard ? Math.max(curY + cardPadY - 4, cursorY + cardH) + typo.blockGap : curY + typo.blockGap;
      continue;
    }

    if (block.type === 'mcq') {
      questionCounter += 1;
      const qNum = questionCounter;
      const isNoAnswerMode = pdfData.mcqMode === 'vvi_no_answer';
      const correctOpt: OptionLetter = block.correctOption || 'A';
      if (!isNoAnswerMode) {
        answerKeyEntries.push({ num: qNum, ans: correctOpt });
      }

      const cardPadX = 10;
      const cardPadY = 9;
      const innerW = colW - cardPadX * 2;
      const marksText = (block.marks || '').trim();
      const impTag = (block.importanceTag || '').trim();
      const qTypeTag = (block.questionTypeLabel || '').trim();
      const pyqYears = (block.pyqYears || '').trim();
      const chanceLabel = (block.chanceLabel || '').trim();
      const reason2027 = (block.reason2027 || '').trim();
      const hasVviTagStrip = Boolean(impTag || qTypeTag || pyqYears || chanceLabel);

      const qPrefix = pdfData.showQuestionNumbers ? `Q${qNum}. ` : '';
      const qLines = wrapMixedLines(
        pdfDoc,
        `${qPrefix}${block.question || ''}`,
        innerW - (marksText && !hasVviTagStrip ? 52 : 0),
        typo.headingSize,
        true,
        fonts
      );
      const qLineH = getEffectiveLineHeight(qLines, typo.headingLine);
      const qIsUrdu = qLines.some((l) => runsHaveUrdu(l));

      const opts: Array<{ key: OptionLetter; text: string }> = [
        { key: 'A', text: block.optionA || '' },
        { key: 'B', text: block.optionB || '' },
        { key: 'C', text: block.optionC || '' },
        { key: 'D', text: block.optionD || '' },
      ];

      const halfOptW = (innerW - 10) / 2;
      const optSingleWidths = opts.map((o) =>
        measureRunsWidth(pdfDoc, segmentRuns(`(${o.key}) ${o.text}`, false, fonts), typo.optionSize)
      );
      const useTwoColOpts = optSingleWidths.every((w) => w <= halfOptW - 10);

      const optLineGroups = opts.map((o) =>
        wrapMixedLines(
          pdfDoc,
          `(${o.key}) ${o.text}`,
          useTwoColOpts ? halfOptW - 8 : innerW - 8,
          typo.optionSize,
          pdfData.mcqMode === 'solved' && o.key === correctOpt,
          fonts
        )
      );
      const optEffectiveLineH = Math.max(
        ...optLineGroups.map((g) => getEffectiveLineHeight(g, typo.optionLine))
      );

      const expText = (block.explanation || '').trim();
      const showExp = pdfData.mcqMode === 'solved' && Boolean(expText);
      const expLines = showExp
        ? wrapMixedLines(
            pdfDoc,
            `Ans (${correctOpt}): ${expText}`,
            innerW - 14,
            typo.smallSize,
            false,
            fonts
          )
        : [];

      const reasonLines = reason2027
        ? wrapMixedLines(pdfDoc, `Reason: ${reason2027}`, innerW - 14, typo.smallSize, false, fonts)
        : [];
      const reasonLineH = getEffectiveLineHeight(reasonLines, typo.smallLine);
      const reasonBoxH = reasonLines.length > 0 ? reasonLines.length * reasonLineH + 8 : 0;
      const vviAnsBlock = prepareVviAnswerBlock(
        pdfDoc,
        block.vviAnswer,
        innerW,
        typo.optionSize,
        typo.optionLine,
        fonts
      );

      let optsHeight = 0;
      let row1H = 0;
      let row2H = 0;
      if (useTwoColOpts) {
        row1H = Math.max(optLineGroups[0].length, optLineGroups[1].length) * optEffectiveLineH + 4;
        row2H = Math.max(optLineGroups[2].length, optLineGroups[3].length) * optEffectiveLineH + 4;
        optsHeight = row1H + row2H + 4;
      } else {
        optLineGroups.forEach((g) => {
          optsHeight += Math.max(1, g.length) * optEffectiveLineH + 4;
        });
      }

      const tagStripH = hasVviTagStrip ? typo.smallLine + 8 : 0;
      const expBoxH = showExp ? expLines.length * typo.smallLine + 10 : 0;
      const cardH =
        cardPadY * 2 +
        (tagStripH > 0 ? tagStripH + 4 : 0) +
        Math.max(1, qLines.length) * qLineH +
        6 +
        optsHeight +
        (showExp ? expBoxH + 6 : 0) +
        (vviAnsBlock ? vviAnsBlock.boxH + 6 : 0) +
        (reasonBoxH > 0 ? reasonBoxH + 5 : 0);

      ensureSpace(cardH, false);
      const x = getColX(activeCol);

      pdfDoc.save();
      pdfDoc.roundedRect(x, cursorY, colW, cardH, 6).fillAndStroke(palette.cardBg, palette.border);
      pdfDoc.restore();

      let curY = cursorY + cardPadY;
      if (hasVviTagStrip) {
        let tagX = x + cardPadX;
        const drawPill = (label: string, bg: string, fg: string) => {
          const runs = segmentRuns(label, true, fonts);
          const w = Math.min(innerW * 0.65, measureRunsWidth(pdfDoc, runs, typo.smallSize) + 12);
          pdfDoc.save();
          pdfDoc.roundedRect(tagX, curY, w, typo.smallLine + 4, 3).fill(bg);
          pdfDoc.restore();
          drawMixedLine(pdfDoc, runs, tagX, curY + 2, typo.smallSize, fg, 'center', w, fonts);
          tagX += w + 5;
        };
        if (qTypeTag) drawPill(qTypeTag, palette.accentSoft, palette.accent);
        if (marksText) drawPill(marksText, '#E0E7FF', '#1E3A8A');
        if (impTag && !chanceLabel) drawPill(impTag, '#FEF3C7', '#92400E');
        if (chanceLabel) {
          const cRuns = segmentRuns(chanceLabel, true, fonts);
          const cW = Math.min(
            Math.max(80, x + colW - cardPadX - tagX),
            measureRunsWidth(pdfDoc, cRuns, typo.smallSize) + 14
          );
          const cX = x + colW - cardPadX - cW;
          pdfDoc.save();
          pdfDoc.roundedRect(cX, curY, cW, typo.smallLine + 4, 3).fill('#DCFCE7');
          pdfDoc.restore();
          drawMixedLine(pdfDoc, cRuns, cX, curY + 2, typo.smallSize, '#166534', 'center', cW, fonts);
        } else if (pyqYears) {
          const pyqRuns = segmentRuns(`PYQ: ${pyqYears}`, true, fonts);
          const avail = Math.max(40, x + colW - cardPadX - tagX);
          drawMixedLine(pdfDoc, pyqRuns, tagX, curY + 2, typo.smallSize, palette.muted, 'right', avail, fonts);
        }
        curY += tagStripH + 4;
      } else if (marksText) {
        const mRuns = segmentRuns(marksText, true, fonts);
        const mW = Math.min(60, measureRunsWidth(pdfDoc, mRuns, typo.smallSize) + 10);
        pdfDoc.save();
        pdfDoc
          .roundedRect(x + colW - cardPadX - mW, curY - 1, mW, typo.smallLine + 4, 3)
          .fill(palette.accentSoft);
        pdfDoc.restore();
        drawMixedLine(
          pdfDoc,
          mRuns,
          x + colW - cardPadX - mW,
          curY + 1,
          typo.smallSize,
          palette.accent,
          'center',
          mW,
          fonts
        );
      }

      curY = drawMixedParagraph(
        pdfDoc,
        qLines,
        x + cardPadX,
        curY,
        typo.headingSize,
        qLineH,
        palette.text,
        qIsUrdu ? 'right' : 'left',
        innerW - (marksText && !hasVviTagStrip ? 52 : 0),
        fonts
      );
      curY += 6;

      if (useTwoColOpts) {
        const drawOptCell = (idx: number, ox: number, oy: number, rowH: number) => {
          const isCorr = pdfData.mcqMode === 'solved' && opts[idx].key === correctOpt;
          if (isCorr) {
            pdfDoc.save();
            pdfDoc
              .roundedRect(ox, oy - 2, halfOptW, rowH, 3)
              .fillAndStroke(palette.correctBg, palette.correctBorder);
            pdfDoc.restore();
          }
          const cellIsUrdu = optLineGroups[idx].some((l) => runsHaveUrdu(l));
          drawMixedParagraph(
            pdfDoc,
            optLineGroups[idx],
            ox + 4,
            oy,
            typo.optionSize,
            optEffectiveLineH,
            isCorr ? palette.correctText : palette.text,
            cellIsUrdu ? 'right' : 'left',
            halfOptW - 8,
            fonts
          );
        };
        const leftColX = x + cardPadX;
        const rightColX = x + cardPadX + halfOptW + 10;
        drawOptCell(0, qIsUrdu ? rightColX : leftColX, curY, row1H);
        drawOptCell(1, qIsUrdu ? leftColX : rightColX, curY, row1H);
        curY += row1H + 4;
        drawOptCell(2, qIsUrdu ? rightColX : leftColX, curY, row2H);
        drawOptCell(3, qIsUrdu ? leftColX : rightColX, curY, row2H);
        curY += row2H;
      } else {
        for (let idx = 0; idx < 4; idx++) {
          const g = optLineGroups[idx];
          const itemH = Math.max(1, g.length) * optEffectiveLineH + 3;
          const isCorr = pdfData.mcqMode === 'solved' && opts[idx].key === correctOpt;
          if (isCorr) {
            pdfDoc.save();
            pdfDoc
              .roundedRect(x + cardPadX, curY - 2, innerW, itemH, 3)
              .fillAndStroke(palette.correctBg, palette.correctBorder);
            pdfDoc.restore();
          }
          const cellIsUrdu = g.some((l) => runsHaveUrdu(l));
          drawMixedParagraph(
            pdfDoc,
            g,
            x + cardPadX + 4,
            curY,
            typo.optionSize,
            optEffectiveLineH,
            isCorr ? palette.correctText : palette.text,
            cellIsUrdu ? 'right' : 'left',
            innerW - 8,
            fonts
          );
          curY += itemH + 1;
        }
      }

      if (showExp) {
        curY += 5;
        pdfDoc.save();
        pdfDoc.roundedRect(x + cardPadX, curY, innerW, expBoxH, 4).fill(palette.correctBg);
        pdfDoc.restore();
        drawMixedParagraph(
          pdfDoc,
          expLines,
          x + cardPadX + 7,
          curY + 5,
          typo.smallSize,
          typo.smallLine,
          palette.correctText,
          'left',
          innerW - 14,
          fonts
        );
      }

      if (vviAnsBlock) {
        curY += 5;
        const boxX = x + cardPadX;
        drawPreparedVviAnswerBox(pdfDoc, vviAnsBlock, boxX, curY, innerW, fonts);
        curY += vviAnsBlock.boxH;
      }

      if (reasonLines.length > 0) {
        curY += 5;
        pdfDoc.save();
        pdfDoc.roundedRect(x + cardPadX, curY, innerW, reasonBoxH, 4).fill('#F8FAFC');
        pdfDoc.rect(x + cardPadX, curY, 2.5, reasonBoxH).fill('#059669');
        pdfDoc.restore();
        const reasonIsUrdu = reasonLines.some((l) => runsHaveUrdu(l));
        drawMixedParagraph(
          pdfDoc,
          reasonLines,
          x + cardPadX + 8,
          curY + 4,
          typo.smallSize,
          reasonLineH,
          palette.muted,
          reasonIsUrdu ? 'right' : 'left',
          innerW - 14,
          fonts
        );
      }

      cursorY += cardH + typo.blockGap;
    }
  }

  // Answer Key Box at the end in Practice mode (never in vvi_no_answer mode)
  if (pdfData.mcqMode === 'practice' && answerKeyEntries.length > 0) {
    const perRow = 5;
    const rows = Math.ceil(answerKeyEntries.length / perRow);
    const neededH = 34 + rows * 18 + 10;
    ensureSpace(neededH, true);

    pdfDoc.save();
    pdfDoc.roundedRect(marginX, cursorY, contentW, neededH, 6).fillAndStroke(palette.cardBg, palette.accent);
    pdfDoc.restore();

    const titleRuns = segmentRuns('Answer Key (उत्तर कुंजी)', true, fonts);
    drawMixedLine(pdfDoc, titleRuns, marginX + 12, cursorY + 10, 10.5, palette.accent, 'left', contentW - 24, fonts);

    const cellW = (contentW - 24) / perRow;
    answerKeyEntries.forEach((item, idx) => {
      const col = idx % perRow;
      const row = Math.floor(idx / perRow);
      const entryRuns = segmentRuns(`Q${item.num}: ${item.ans}`, true, fonts);
      drawMixedLine(
        pdfDoc,
        entryRuns,
        marginX + 12 + col * cellW,
        cursorY + 32 + row * 18,
        9.2,
        palette.text,
        'left',
        cellW - 4,
        fonts
      );
    });
  }

  // Stamp exact Page X / TotalPages and vector watermark on every buffered page
  const pageRange = pdfDoc.bufferedPageRange();
  const totalPages = pageRange.count;
  const wmText = (appConfig.watermarkText || '').trim() || 'QuizPatra';

  for (let i = 0; i < totalPages; i++) {
    pdfDoc.switchToPage(pageRange.start + i);

    const pageNumRuns = segmentRuns(`Page ${i + 1} / ${totalPages}`, true, fonts);
    drawMixedLine(
      pdfDoc,
      pageNumRuns,
      marginX,
      footerTopY + 9,
      8.5,
      palette.muted,
      'right',
      contentW,
      fonts
    );

    if (!isProActive) {
      pdfDoc.save();
      pdfDoc.opacity(0.08);
      pdfDoc.rotate(-30, { origin: [pageW / 2, pageH / 2] });
      const wmRuns = segmentRuns(wmText, true, fonts);
      drawMixedLine(pdfDoc, wmRuns, 0, pageH / 2 - 20, 42, palette.accent, 'center', pageW, fonts);
      pdfDoc.restore();

      if (wmLogoBuf) {
        try {
          pdfDoc.save();
          pdfDoc.opacity(0.08);
          pdfDoc.image(wmLogoBuf, pageW / 2 - 36, pageH / 2 + 30, { fit: [72, 72] });
          pdfDoc.restore();
        } catch {
          // Ignore malformed watermark logo
        }
      }
    }
  }

  pdfDoc.end();

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    pdfDoc.on('end', () => resolve(Buffer.concat(chunks)));
    pdfDoc.on('error', reject);
  });

  return { buffer, pageCount: totalPages };
}

export async function buildVectorPdfBuffer(params: {
  doc: VectorPdfDocumentData;
  appConfig?: VectorAppConfig;
  isProActive: boolean;
}): Promise<Buffer> {
  const { buffer } = await buildVectorPdfResult(params);
  return buffer;
}
