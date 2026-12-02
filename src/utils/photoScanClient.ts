import { auth, getTodayDateKey } from '../firebase';
import { QuizQuestion, TopicNoteDocument } from '../types';

export type AiLanguageHint = 'auto' | 'hindi' | 'english';

export interface CompressedScanImage {
  id: string;
  name: string;
  previewUrl: string;
  rawPreviewUrl?: string;
  mimeType: 'image/jpeg';
  base64: string;
}

const SCAN_QUOTA_PREFIX = 'quizpatra_ai_scans_';
const PDF_PAGE_QUOTA_PREFIX = 'quizpatra_free_pdf_pages_';
export const FREE_PDF_DAILY_PAGE_LIMIT = 3;

function resolveQuotaUid(uid?: string | null): string {
  return uid || auth?.currentUser?.uid || 'guest';
}

function getQuotaStorageKey(uid?: string | null): string {
  return `${SCAN_QUOTA_PREFIX}${getTodayDateKey()}_${resolveQuotaUid(uid)}`;
}

function getPdfQuotaStorageKey(uid?: string | null): string {
  return `${PDF_PAGE_QUOTA_PREFIX}${getTodayDateKey()}_${resolveQuotaUid(uid)}`;
}

export function getUsedFreeAiScansToday(uid?: string | null): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(getQuotaStorageKey(uid));
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function incrementFreeAiScansToday(uid?: string | null): number {
  if (typeof window === 'undefined') return 0;
  const next = getUsedFreeAiScansToday(uid) + 1;
  try {
    localStorage.setItem(getQuotaStorageKey(uid), String(next));
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

export function getUsedFreePdfPagesToday(uid?: string | null): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(getPdfQuotaStorageKey(uid));
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function getRemainingFreePdfPagesToday(
  uid?: string | null,
  dailyLimit: number = FREE_PDF_DAILY_PAGE_LIMIT
): number {
  const safeLimit = Math.max(1, Math.min(50, Math.round(Number(dailyLimit) || FREE_PDF_DAILY_PAGE_LIMIT)));
  return Math.max(0, safeLimit - getUsedFreePdfPagesToday(uid));
}

export function addUsedFreePdfPagesToday(pages: number, uid?: string | null): number {
  if (typeof window === 'undefined') return 0;
  const delta = Math.max(1, Math.floor(Number(pages) || 1));
  const next = getUsedFreePdfPagesToday(uid) + delta;
  try {
    localStorage.setItem(getPdfQuotaStorageKey(uid), String(next));
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

const DEFAULT_AI_TIMEOUT_MS = 95000;

async function buildAuthHeaders(forceRefreshToken = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken(forceRefreshToken);
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    } catch {
      // Proceed without token for guest trial
    }
  }
  return headers;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  payload: Record<string, unknown>,
  timeoutMs = DEFAULT_AI_TIMEOUT_MS
): Promise<{ res: Response; data: T }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    let headers = await buildAuthHeaders(false);
    let res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (res.status === 401 && auth?.currentUser) {
      headers = await buildAuthHeaders(true);
      res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('application/json')) {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new Error(
          'Backend server abhi start/wake-up ho raha hai. 20-30 second intezar karke dubara try karein.'
        );
      }
      throw new Error(
        'Backend API server active nahi hai (Static hosting par AI features nahi chalte). Render par Web Service deploy karein aur GEMINI_API_KEY set karein.'
      );
    }
    const data = (await res.json().catch(() => ({}))) as T;
    return { res, data };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('Request me zyada samay lag gaya. Kripya dobara try karein.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function compressImageForAi(file: File, maxDim = 1500): Promise<CompressedScanImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Photo read karne me problem aayi.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file selected.'));
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) {
          reject(new Error('Invalid or empty image dimensions.'));
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        let quality = 0.76;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 420_000 && quality > 0.52) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        if (!base64 || base64.length < 32) {
          reject(new Error('Photo process karne me problem aayi.'));
          return;
        }

        // Generate high-res copy for crisp 300-DPI raw photo PDF insertion
        let rawPreviewUrl = dataUrl;
        try {
          const rawMax = 2400;
          const rawScale = Math.min(1, rawMax / Math.max(img.width, img.height));
          const rw = Math.max(1, Math.round(img.width * rawScale));
          const rh = Math.max(1, Math.round(img.height * rawScale));
          const rawCanvas = document.createElement('canvas');
          rawCanvas.width = rw;
          rawCanvas.height = rh;
          const rCtx = rawCanvas.getContext('2d');
          if (rCtx) {
            rCtx.fillStyle = '#FFFFFF';
            rCtx.fillRect(0, 0, rw, rh);
            rCtx.imageSmoothingEnabled = true;
            rCtx.imageSmoothingQuality = 'high';
            rCtx.drawImage(img, 0, 0, rw, rh);
            rawPreviewUrl = rawCanvas.toDataURL('image/jpeg', 0.92);
          }
        } catch {
          rawPreviewUrl = dataUrl;
        }

        resolve({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || 'page.jpg',
          previewUrl: dataUrl,
          rawPreviewUrl,
          mimeType: 'image/jpeg',
          base64,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function extractMcqsFromImages(params: {
  images: CompressedScanImage[];
  topicPrompt?: string;
  languageHint?: AiLanguageHint;
}): Promise<{ quizTitle: string; subjectTag: string; questions: QuizQuestion[] }> {
  const { res, data } = await fetchJsonWithTimeout<{
    quizTitle?: string;
    subjectTag?: string;
    questions?: QuizQuestion[];
    error?: string;
  }>('/api/extract-from-images', {
    mode: 'mcq',
    images: params.images.map((i) => ({ mimeType: i.mimeType, base64: i.base64 })),
    topicPrompt: params.topicPrompt || '',
    languageHint: params.languageHint || 'auto',
  });
  if (!res.ok) {
    throw new Error(data.error || 'Photo se MCQ extract nahi ho paya.');
  }
  return {
    quizTitle: data.quizTitle || 'Scanned Copy MCQ Set',
    subjectTag: data.subjectTag || 'Photo Scan',
    questions: Array.isArray(data.questions) ? data.questions : [],
  };
}

export async function extractTopicNotesFromInput(params: {
  images: CompressedScanImage[];
  topicPrompt?: string;
  languageHint?: AiLanguageHint;
  noteCategory?: 'theory' | 'long_qa' | 'short_qa';
}): Promise<TopicNoteDocument> {
  const { res, data } = await fetchJsonWithTimeout<{
    note?: TopicNoteDocument;
    error?: string;
  }>('/api/extract-from-images', {
    mode: 'notes',
    images: params.images.map((i) => ({ mimeType: i.mimeType, base64: i.base64 })),
    topicPrompt: params.topicPrompt || '',
    languageHint: params.languageHint || 'auto',
    noteCategory: params.noteCategory || 'theory',
  });
  if (!res.ok || !data.note) {
    throw new Error(data.error || 'Notes generate karne me problem aayi.');
  }
  return data.note;
}

export interface ExtractedPdfBlockPayload {
  id: string;
  type: 'heading' | 'text' | 'mcq';
  text?: string;
  align?: 'left' | 'center';
  heading?: string;
  body?: string;
  bullets?: string[];
  callout?: string;
  marks?: string;
  question?: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctOption?: 'A' | 'B' | 'C' | 'D';
  explanation?: string;
}

export type PdfSubjectKey =
  | 'all'
  | 'maths'
  | 'science'
  | 'hindi'
  | 'english'
  | 'sst_gk'
  | 'commerce'
  | 'computer';

export type PdfDocStyle =
  | 'notes'
  | 'exam_paper'
  | 'mcq_test'
  | 'qa_sheet'
  | 'formula_sheet';

export async function extractExactPdfBlocksFromImages(params: {
  images: CompressedScanImage[];
  topicPrompt?: string;
  languageHint?: AiLanguageHint;
  pdfFocus?: 'auto' | 'mcq';
  subject?: PdfSubjectKey;
  pageNumber?: number;
  totalPages?: number;
}): Promise<{
  docTitle: string;
  subtitle: string;
  blocks: ExtractedPdfBlockPayload[];
  filteredOut?: boolean;
}> {
  const { res, data } = await fetchJsonWithTimeout<{
    docTitle?: string;
    subtitle?: string;
    blocks?: ExtractedPdfBlockPayload[];
    filteredOut?: boolean;
    error?: string;
  }>('/api/extract-from-images', {
    mode: 'pdf_exact',
    pdfFocus: params.pdfFocus || 'auto',
    subject: params.subject || 'all',
    images: params.images.map((i) => ({ mimeType: i.mimeType, base64: i.base64 })),
    topicPrompt: params.topicPrompt || '',
    languageHint: params.languageHint || 'auto',
    pageNumber: params.pageNumber || 0,
    totalPages: params.totalPages || 0,
  });
  if (res.ok && data.filteredOut) {
    return {
      docTitle: '',
      subtitle: '',
      blocks: [],
      filteredOut: true,
    };
  }
  if (!res.ok || !Array.isArray(data.blocks) || data.blocks.length === 0) {
    throw new Error(data.error || 'Photo se content read nahi ho paya.');
  }
  return {
    docTitle: typeof data.docTitle === 'string' ? data.docTitle : '',
    subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
    blocks: data.blocks,
  };
}

export async function createSubjectPdfBlocks(params: {
  subject: PdfSubjectKey;
  docStyle: PdfDocStyle;
  classLevel?: string;
  topicPrompt?: string;
  rawSourceText?: string;
  languageHint?: AiLanguageHint;
}): Promise<{
  docTitle: string;
  subtitle: string;
  blocks: ExtractedPdfBlockPayload[];
}> {
  const { res, data } = await fetchJsonWithTimeout<{
    docTitle?: string;
    subtitle?: string;
    blocks?: ExtractedPdfBlockPayload[];
    error?: string;
  }>('/api/extract-from-images', {
    mode: 'pdf_create',
    subject: params.subject,
    docStyle: params.docStyle,
    classLevel: params.classLevel || '',
    topicPrompt: params.topicPrompt || '',
    rawSourceText: params.rawSourceText || '',
    languageHint: params.languageHint || 'auto',
  });
  if (!res.ok || !Array.isArray(data.blocks) || data.blocks.length === 0) {
    throw new Error(data.error || 'PDF content generate nahi ho paya.');
  }
  return {
    docTitle: data.docTitle || 'Study Document',
    subtitle: data.subtitle || '',
    blocks: data.blocks,
  };
}

