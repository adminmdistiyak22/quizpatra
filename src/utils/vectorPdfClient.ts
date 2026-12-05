import type {
  AppConfig,
  BoardVviAnswer,
  BoardVviPaper,
  CustomBrandTheme,
  QuizQuestion,
  StudioSettings,
  TopicNoteDocument,
} from '../types';
import type {
  PdfBlock,
  PdfColorTheme,
  PdfDocumentData,
  PdfFontSize,
} from './pdfStudioRenderer';
import { resolveA4Palette, resolveAdminFreePdfConfig } from './themePalette';
import { auth } from '../firebase';
import {
  addUsedFreePdfPagesToday,
  FREE_PDF_DAILY_PAGE_LIMIT,
  getRemainingFreePdfPagesToday,
} from './photoScanClient';

export class FreePdfLimitError extends Error {
  readonly code = 'FREE_PDF_PAGE_LIMIT';
  readonly pageCount: number;
  readonly maxAllowedPages: number;

  constructor(message: string, pageCount = 0, maxAllowedPages = 0) {
    super(message);
    this.name = 'FreePdfLimitError';
    this.pageCount = pageCount;
    this.maxAllowedPages = maxAllowedPages;
  }
}

export interface VectorBoardHeaderMeta {
  boardName?: string;
  className?: string;
  subjectName?: string;
  chapterName?: string;
  totalMarks?: string;
}

export type ExtendedPdfBlock = PdfBlock & {
  importanceTag?: string;
  pyqYears?: string;
  questionTypeLabel?: string;
  chanceLabel?: string;
  reason2027?: string;
  vviAnswer?: BoardVviAnswer;
};

export interface ExtendedPdfDocumentData extends Omit<PdfDocumentData, 'mcqMode' | 'blocks'> {
  mcqMode: 'practice' | 'solved' | 'vvi_no_answer';
  boardMeta?: VectorBoardHeaderMeta;
  isRtlDocument?: boolean;
  blocks: ExtendedPdfBlock[];
}

const normalizedImgCache = new Map<string, string>();

async function normalizeImageForVectorPdf(url?: string): Promise<string | undefined> {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(jpeg|jpg|png);base64,/i.test(trimmed)) {
    return trimmed;
  }
  if (normalizedImgCache.has(trimmed)) {
    return normalizedImgCache.get(trimmed);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: string | undefined) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(undefined), 4500);
    const img = new Image();
    if (!trimmed.startsWith('data:') && !trimmed.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        if (!img.naturalWidth || !img.naturalHeight) {
          finish(undefined);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        normalizedImgCache.set(trimmed, dataUrl);
        finish(dataUrl);
      } catch {
        finish(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : undefined);
      }
    };
    img.onerror = () => finish(undefined);
    img.src = trimmed;
  });
}

function mapThemeIdToVectorColor(themeId?: string): PdfColorTheme {
  const id = (themeId || '').toLowerCase();
  if (id.includes('emerald') || id.includes('green') || id.includes('chalkboard')) {
    return 'emerald';
  }
  if (id.includes('crimson') || id.includes('red') || id.includes('rose')) {
    return 'crimson';
  }
  if (id.includes('classic') || id.includes('slate') || id.includes('dark')) {
    return 'classic';
  }
  return 'indigo';
}

export function buildNotesVectorDocument(params: {
  note: TopicNoteDocument;
  settings: StudioSettings;
  appConfig?: AppConfig;
  isProActive: boolean;
}): PdfDocumentData {
  const { note, settings, appConfig, isProActive } = params;
  const blocks: PdfBlock[] = [];

  if (note.overview?.trim()) {
    blocks.push({
      id: `${note.id || 'note'}-overview`,
      type: 'text',
      heading: 'Topic Overview',
      body: note.overview.trim(),
      bullets: [],
      callout: '',
    });
  }

  (note.sections || []).forEach((sec, idx) => {
    const cleanBullets = (sec.bulletPoints || [])
      .map((b) => String(b || '').trim())
      .filter(Boolean);
    const calloutParts = [
      sec.keyFormulaOrFact?.trim() ? `Key Formula / Fact: ${sec.keyFormulaOrFact.trim()}` : '',
      sec.example?.trim() ? `Example: ${sec.example.trim()}` : '',
    ].filter(Boolean);

    blocks.push({
      id: sec.id || `sec-${idx + 1}`,
      type: 'text',
      heading: sec.heading?.trim() || `${idx + 1}. Topic Section`,
      body: sec.summary?.trim() || '',
      bullets: cleanBullets,
      callout: calloutParts.join('  |  '),
    });
  });

  if (note.examTip?.trim()) {
    blocks.push({
      id: `${note.id || 'note'}-exam-tip`,
      type: 'text',
      heading: 'Exam Tip / Quick Revision Note',
      body: note.examTip.trim(),
      bullets: [],
      callout: '',
    });
  }

  const freePdf = !isProActive ? resolveAdminFreePdfConfig(appConfig) : null;
  const mappedColor = freePdf ? freePdf.colorTheme : mapThemeIdToVectorColor(settings.themeId);
  return {
    instituteName: settings.channelName?.trim() || 'QuizPatra Notes',
    docTitle: note.title?.trim() || 'Study Notes',
    subtitle: `${note.subject?.trim() ? `${note.subject.trim()} · ` : ''}Complete Study Notes`,
    batchOrClass: note.subject?.trim() || '',
    dateText: '',
    timeLimit: '',
    maxMarks: note.sections?.length ? `${note.sections.length} Sections` : '',
    footerText: settings.channelFooter?.trim() || 'Prepared with QuizPatra Typed Notes Studio',
    logoUrl: isProActive ? settings.channelLogoUrl || '' : '',
    layoutMode: '1col',
    colorTheme: mappedColor,
    themePresetId: freePdf ? freePdf.themePresetId : settings.themeId,
    customBrandTheme: freePdf ? freePdf.customBrandTheme : settings.customBrandTheme,
    customPalette: freePdf
      ? freePdf.palette
      : resolveA4Palette(settings.themeId, settings.customBrandTheme, mappedColor),
    customBgImageUrl: freePdf ? freePdf.customBgImageUrl : settings.customBgUrl || '',
    customBgOverlayOpacity: freePdf
      ? freePdf.customBgOverlayOpacity
      : Math.max(15, Math.min(90, Number(settings.customBgOverlayOpacity ?? 70))),
    fontSize: 'medium',
    mcqMode: 'solved',
    showQuestionNumbers: true,
    blocks,
  };
}

export function buildQuizVectorDocument(params: {
  mode: 'practice' | 'solved';
  questions: QuizQuestion[];
  settings: StudioSettings;
  appConfig?: AppConfig;
  isProActive: boolean;
}): PdfDocumentData {
  const { mode, questions, settings, appConfig, isProActive } = params;

  const blocks: PdfBlock[] = (questions || []).map((q, idx) => ({
    id: q.id || `quiz-q-${idx + 1}`,
    type: 'mcq',
    question: q.question || '',
    optionA: q.options?.A || '',
    optionB: q.options?.B || '',
    optionC: q.options?.C || '',
    optionD: q.options?.D || '',
    correctOption: q.correctOption || 'A',
    explanation: q.explanation || '',
  }));

  const freePdf = !isProActive ? resolveAdminFreePdfConfig(appConfig) : null;
  const mappedColor = freePdf ? freePdf.colorTheme : mapThemeIdToVectorColor(settings.themeId);
  return {
    instituteName: settings.channelName?.trim() || 'QuizPatra',
    docTitle: settings.quizTitle?.trim() || 'MCQ Practice Set',
    subtitle:
      mode === 'practice'
        ? 'Practice Question Paper (with Answer Key)'
        : 'Solved Notes & Explanations',
    batchOrClass: settings.subjectTag?.trim() || '',
    dateText: '',
    timeLimit: '',
    maxMarks: `${questions.length} Questions`,
    footerText: settings.channelFooter?.trim() || 'Created for Exam Practice',
    logoUrl: isProActive ? settings.channelLogoUrl || '' : '',
    layoutMode: '1col',
    colorTheme: mappedColor,
    themePresetId: freePdf ? freePdf.themePresetId : settings.themeId,
    customBrandTheme: freePdf ? freePdf.customBrandTheme : settings.customBrandTheme,
    customPalette: freePdf
      ? freePdf.palette
      : resolveA4Palette(settings.themeId, settings.customBrandTheme, mappedColor),
    customBgImageUrl: freePdf ? freePdf.customBgImageUrl : settings.customBgUrl || '',
    customBgOverlayOpacity: freePdf
      ? freePdf.customBgOverlayOpacity
      : Math.max(15, Math.min(90, Number(settings.customBgOverlayOpacity ?? 70))),
    fontSize: 'medium',
    mcqMode: mode,
    showQuestionNumbers: true,
    blocks,
  };
}

export function buildVviVectorDocument(params: {
  paper: BoardVviPaper;
  settings: StudioSettings;
  isProActive: boolean;
  colorTheme?: PdfColorTheme;
  themePresetId?: string;
  customBrandTheme?: CustomBrandTheme;
  customBgImageUrl?: string;
  customBgOverlayOpacity?: number;
  brandName?: string;
  brandFooter?: string;
  brandLogoUrl?: string;
  fontSize?: PdfFontSize;
}): ExtendedPdfDocumentData {
  const {
    paper,
    settings,
    isProActive,
    colorTheme,
    themePresetId,
    customBrandTheme,
    customBgImageUrl,
    customBgOverlayOpacity,
    brandName,
    brandFooter,
    brandLogoUrl,
    fontSize,
  } = params;

  const blocks: ExtendedPdfBlock[] = (paper.questions || []).map((q, idx) => {
    const qNum = q.questionNumber || idx + 1;
    const isMcq =
      q.questionType.toLowerCase() === 'mcq' &&
      Boolean(q.options?.A && q.options?.B);

    if (isMcq && q.options) {
      return {
        id: q.id || `vvi-q-${qNum}`,
        type: 'mcq',
        question: `Q${qNum}. ${q.questionText}`,
        optionA: q.options.A || '',
        optionB: q.options.B || '',
        optionC: q.options.C || '',
        optionD: q.options.D || '',
        correctOption: 'A',
        explanation: '',
        marks: q.marks || '1 Mark',
        questionTypeLabel: 'MCQ',
        chanceLabel: q.chanceLabel || `2027 me Aane ka Chance: ${q.chancePercent || 90}%`,
        reason2027: q.reason2027 || '',
        ...(q.answer ? { vviAnswer: q.answer } : {}),
      };
    }

    return {
      id: q.id || `vvi-q-${qNum}`,
      type: 'text',
      heading: `Q${qNum}. ${q.questionText}`,
      body: '',
      bullets: [],
      callout: '',
      marks: q.marks || '2 Marks',
      questionTypeLabel: q.questionType || 'Question',
      chanceLabel: q.chanceLabel || `2027 me Aane ka Chance: ${q.chancePercent || 90}%`,
      reason2027: q.reason2027 || '',
      ...(q.answer ? { vviAnswer: q.answer } : {}),
    };
  });

  const hasAnswers =
    paper.outputMode === 'question_answer' ||
    (paper.questions || []).some((q) => Boolean(q.answer));
  const effectiveThemeId = themePresetId || settings.themeId;
  const effectiveCustomBrand = customBrandTheme || settings.customBrandTheme;
  const effectiveColor = colorTheme || mapThemeIdToVectorColor(effectiveThemeId);
  const resolvedName = (brandName ?? settings.channelName ?? '').trim();
  const resolvedFooter = (brandFooter ?? settings.channelFooter ?? '').trim();
  const resolvedLogo =
    brandLogoUrl !== undefined
      ? brandLogoUrl
      : isProActive
      ? settings.channelLogoUrl || ''
      : '';

  return {
    instituteName: resolvedName || `${paper.board} 2027 Exam Predictor`,
    docTitle: `${paper.board} Class ${paper.classLevel} — ${paper.subject} (2027 VVI Questions)`,
    subtitle: `${paper.chapterLabel} · 2027 Board Exam High-Chance (85%+) Selection (${
      hasAnswers ? 'Question & Answer' : 'Questions Only'
    })`,
    batchOrClass: `Class ${paper.classLevel}`,
    dateText: '',
    timeLimit: '',
    maxMarks: paper.totalMarks,
    footerText:
      resolvedFooter ||
      `${paper.board} Class ${paper.classLevel} ${paper.subject} — VVI Question Paper`,
    logoUrl: resolvedLogo,
    layoutMode: '1col',
    colorTheme: effectiveColor,
    themePresetId: effectiveThemeId,
    customBrandTheme: effectiveCustomBrand,
    customPalette: resolveA4Palette(effectiveThemeId, effectiveCustomBrand, effectiveColor),
    customBgImageUrl: customBgImageUrl || '',
    customBgOverlayOpacity:
      typeof customBgOverlayOpacity === 'number' ? customBgOverlayOpacity : 70,
    fontSize: fontSize || 'medium',
    mcqMode: 'vvi_no_answer',
    showQuestionNumbers: false,
    isRtlDocument: paper.subject === 'Urdu',
    boardMeta: {
      boardName: paper.board,
      className: `Class ${paper.classLevel}`,
      subjectName: paper.subject,
      chapterName: paper.chapterLabel,
      totalMarks: paper.totalMarks,
    },
    blocks,
  };
}

/**
 * Common True Vector PDF Generator used across all 4 sections:
 * 1. MCQ / Quiz Studio (Practice Sheet & Solved Notes)
 * 2. Theory & Notes Studio
 * 3. PDF Studio
 * 4. Board VVI / PYQ Studio
 *
 * Embeds NotoSans + NotoSansDevanagari + NotoSansMath + NotoNastaliqUrdu server-side via PDFKit
 * so all text is 100% real selectable vector text (0% pixelation at any zoom),
 * and only real photos/diagrams/logos are embedded as images.
 */
export async function generateVectorPDF(params: {
  doc: PdfDocumentData | ExtendedPdfDocumentData;
  appConfig: AppConfig;
  isProActive: boolean;
  enforceFreePageLimit?: boolean;
  userId?: string | null;
}): Promise<Blob> {
  const enforceLimit = Boolean(params.enforceFreePageLimit) && !params.isProActive;
  const dailyPdfLimit = Math.max(
    1,
    Math.min(50, Math.round(Number(params.appConfig.freePdfDailyPageLimit) || FREE_PDF_DAILY_PAGE_LIMIT))
  );
  let maxAllowedPages: number | undefined;
  if (enforceLimit) {
    const remaining = getRemainingFreePdfPagesToday(params.userId, dailyPdfLimit);
    if (remaining <= 0) {
      throw new FreePdfLimitError(
        `Aaj ke ${dailyPdfLimit}/${dailyPdfLimit} Free PDF pages poore ho gaye hain. Kal dobara ${dailyPdfLimit} pages milenge ya unlimited PDF pages ke liye Pro Plan lein.`,
        0,
        0
      );
    }
    maxAllowedPages = remaining;
  }

  const safeBlocks = Array.isArray(params.doc.blocks) ? params.doc.blocks : [];
  const [normalizedLogo, normalizedCustomBg, normalizedWmLogo, normalizedBlocks] = await Promise.all([
    normalizeImageForVectorPdf(params.doc.logoUrl),
    normalizeImageForVectorPdf(params.doc.customBgImageUrl),
    !params.isProActive
      ? normalizeImageForVectorPdf(params.appConfig.watermarkLogoUrl)
      : Promise.resolve(undefined),
    Promise.all(
      safeBlocks.map(async (b) => {
        if (b.type !== 'image' || !b.imageUrl) return b;
        const normUrl = await normalizeImageForVectorPdf(b.imageUrl);
        return { ...b, imageUrl: normUrl || b.imageUrl };
      })
    ),
  ]);

  const resolvedPalette =
    params.doc.customPalette ||
    resolveA4Palette(
      params.doc.themePresetId,
      params.doc.customBrandTheme,
      params.doc.colorTheme
    );

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 60000);
  const requestBody = JSON.stringify({
    doc: {
      ...params.doc,
      customPalette: resolvedPalette,
      logoUrl: normalizedLogo || '',
      customBgImageUrl: normalizedCustomBg || '',
      blocks: normalizedBlocks,
    },
    appConfig: {
      watermarkText: params.appConfig.watermarkText || '',
      watermarkLogoUrl: normalizedWmLogo || '',
    },
    isProActive: params.isProActive,
    ...(typeof maxAllowedPages === 'number' ? { maxAllowedPages } : {}),
  });

  const buildPdfHeaders = async (forceRefresh = false): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth?.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken(forceRefresh);
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      } catch {
        // Proceed as guest
      }
    }
    return headers;
  };

  try {
    let headers = await buildPdfHeaders(false);
    let res = await fetch('/api/export-pdf', {
      method: 'POST',
      headers,
      body: requestBody,
      signal: controller.signal,
    });
    if (res.status === 401 && auth?.currentUser) {
      headers = await buildPdfHeaders(true);
      res = await fetch('/api/export-pdf', {
        method: 'POST',
        headers,
        body: requestBody,
        signal: controller.signal,
      });
    }

    if (!res.ok) {
      const ctypeErr = (res.headers.get('content-type') || '').toLowerCase();
      if (ctypeErr.includes('application/json')) {
        const errJson = (await res.json().catch(() => ({}))) as {
          code?: string;
          pageCount?: number;
          maxAllowedPages?: number;
          error?: string;
        };
        if (errJson.code === 'FREE_PDF_PAGE_LIMIT') {
          throw new FreePdfLimitError(
            errJson.error ||
              `Free Plan me daily sirf ${dailyPdfLimit} PDF pages hi free hain. Unlimited pages ke liye Pro Plan lein.`,
            Number(errJson.pageCount || 0),
            Number(errJson.maxAllowedPages ?? maxAllowedPages ?? 0)
          );
        }
        throw new Error(errJson.error || `Vector PDF export failed (${res.status})`);
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new Error(
          'Backend server abhi start/wake-up ho raha hai. 20 second ruk kar dubara download karein.'
        );
      }
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `Vector PDF export failed (${res.status})`);
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('application/pdf')) {
      throw new Error('Server ne valid Vector PDF return nahi kiya.');
    }

    const blob = await res.blob();
    if (!blob || blob.size < 100) {
      throw new Error('Generated PDF empty nikla. Kripya dubara try karein.');
    }
    if (enforceLimit) {
      const pageCountHeader = Number(res.headers.get('X-PDF-Page-Count'));
      const exportedPages =
        Number.isFinite(pageCountHeader) && pageCountHeader > 0 ? Math.floor(pageCountHeader) : 1;
      addUsedFreePdfPagesToday(exportedPages, params.userId);
    }
    return blob;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('PDF export me zyada samay lag gaya. Kripya dubara try karein.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}
