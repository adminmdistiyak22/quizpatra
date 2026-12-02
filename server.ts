import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  commitVviHistoryAndConsumeCreditServer,
  fetchServerAppConfig,
  fetchUserEntitlementServer,
  hasUserVviHistoryServer,
  isAdminVerifiedUser,
  verifyFirebaseIdToken,
} from './server/firebaseServerAuth.ts';
import type { UserEntitlement, VerifiedFirebaseUser } from './server/firebaseServerAuth.ts';
import { buildVectorPdfResult } from './server/vectorPdfGenerator.ts';
import type { VectorAppConfig, VectorPdfDocumentData } from './server/vectorPdfGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ExtractMode = 'mcq' | 'notes' | 'pdf_exact' | 'pdf_create';
type LanguageHint = 'auto' | 'hindi' | 'english';

interface IncomingImageInput {
  mimeType: string;
  base64: string;
}

interface RawMcqItem {
  question?: unknown;
  optionA?: unknown;
  optionB?: unknown;
  optionC?: unknown;
  optionD?: unknown;
  correctOption?: unknown;
  explanation?: unknown;
}

interface RawMcqPayload {
  quizTitle?: unknown;
  subjectTag?: unknown;
  questions?: unknown;
}

interface RawNoteSection {
  heading?: unknown;
  summary?: unknown;
  bulletPoints?: unknown;
  keyFormulaOrFact?: unknown;
  example?: unknown;
}

interface RawNotesPayload {
  title?: unknown;
  subject?: unknown;
  overview?: unknown;
  sections?: unknown;
  examTip?: unknown;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 30;
const rateBuckets = new Map<string, number[]>();
const freePdfPagesByKey = new Map<string, number>();
const freeAiCallsByKey = new Map<string, number>();
const vviInFlightUids = new Set<string>();

function getTodayDateKeyServer(): string {
  const now = new Date();
  const istMs = now.getTime() + 330 * 60 * 1000;
  const d = new Date(istMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getDailyMapCount(map: Map<string, number>, key: string): number {
  const fullKey = `${getTodayDateKeyServer()}:${key}`;
  return map.get(fullKey) || 0;
}

function addDailyMapCount(map: Map<string, number>, key: string, delta: number): number {
  const today = getTodayDateKeyServer();
  if (map.size > 4000) {
    for (const k of map.keys()) {
      if (!k.startsWith(`${today}:`)) {
        map.delete(k);
      }
    }
  }
  const fullKey = `${today}:${key}`;
  const next = (map.get(fullKey) || 0) + delta;
  map.set(fullKey, next);
  return next;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (rateBuckets.size > 4000) {
    for (const [k, list] of rateBuckets.entries()) {
      if (list.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        rateBuckets.delete(k);
      }
    }
  }
  const recent = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return true;
}

function getGenAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  return (
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 500 ||
    msg.includes('429') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('resource_exhausted') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('empty') ||
    msg.includes('json') ||
    msg.includes('unexpected') ||
    msg.includes('fetch failed') ||
    msg.includes('etimedout') ||
    msg.includes('network') ||
    msg.includes('socket') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset')
  );
}

async function generateWithFastFallback<T>(params: {
  hasImages: boolean;
  run: (model: 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel) => Promise<T>;
}): Promise<T> {
  const attempts: Array<{
    model: 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen';
    thinkingLevel: ThinkingLevel;
    timeoutMs: number;
    backoffMs: number;
  }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 26000, backoffMs: 600 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 22000, backoffMs: 900 },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 26000, backoffMs: 0 },
  ];

  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinkingLevel, timeoutMs, backoffMs } = attempts[i];
    try {
      return await withTimeout(params.run(model, thinkingLevel), timeoutMs, model);
    } catch (err) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      if (i === attempts.length - 1 || status === 403 || status === 401 || !isTransientAiError(err)) {
        throw err;
      }
      if (backoffMs > 0) {
        await sleep(backoffMs);
      }
    }
  }
  throw lastError;
}

function parseModelJson<T>(rawText: string): T {
  let cleaned = (rawText || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
  if (!cleaned) {
    throw new Error('Empty JSON response from AI');
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch (directErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate) as T;
      } catch {
        // Fall through to throw original error
      }
    }
    throw directErr;
  }
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanParagraph(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

type OptionLetter = 'A' | 'B' | 'C' | 'D';

function stripOptionLabelPrefix(text: string, key: OptionLetter): string {
  const re = new RegExp(`^\\(?${key}\\)?[\\)\\.\\:\\-]\\s+`, 'i');
  return text.replace(re, '').trim();
}

function resolveCorrectOption(
  rawCorrect: unknown,
  options: { A: string; B: string; C: string; D: string },
  explanation = ''
): OptionLetter {
  const raw = cleanStr(rawCorrect, 240).trim();
  const upper = raw.toUpperCase();

  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }

  // Labeled formats: "Option B", "(C)", "Ans: D", "B)", "C.", "Answer - B"
  const labeledMatch = upper.match(
    /^(?:OPTION|OPT|ANS|ANSWER|UTTAR|SAHI\s*UTTAR|CORRECT\s*OPTION|CORRECT\s*ANSWER)?\s*[:\-\(\[]*\s*([ABCD])(?:[\)\]\.\:\-\s]|$)/
  );
  if (labeledMatch) {
    return labeledMatch[1] as OptionLetter;
  }

  // Numeric or Hindi letter labels (1-4 or अ/ब/स/द or क/ख/ग/घ)
  const numHindiMap: Record<string, OptionLetter> = {
    '1': 'A',
    'OPTION 1': 'A',
    अ: 'A',
    क: 'A',
    '2': 'B',
    'OPTION 2': 'B',
    ब: 'B',
    ख: 'B',
    '3': 'C',
    'OPTION 3': 'C',
    स: 'C',
    ग: 'C',
    '4': 'D',
    'OPTION 4': 'D',
    द: 'D',
    घ: 'D',
  };
  const compactUpper = upper.replace(/[\(\)\.\:\-\[\]]/g, '').trim();
  if (numHindiMap[compactUpper]) {
    return numHindiMap[compactUpper];
  }

  // Match if the model returned the answer text instead of the letter
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const rawNorm = norm(raw);
  if (rawNorm.length >= 1) {
    const keys: OptionLetter[] = ['A', 'B', 'C', 'D'];
    for (const k of keys) {
      if (norm(options[k]) === rawNorm) return k;
    }
    if (rawNorm.length >= 3) {
      const partialMatches = keys.filter((k) => {
        const ok = norm(options[k]);
        return ok.length >= 2 && (ok.includes(rawNorm) || rawNorm.includes(ok));
      });
      if (partialMatches.length === 1) {
        return partialMatches[0];
      }
    }
  }

  // Cross-check explanation for explicit "(B)" / "Option C" etc.
  if (explanation) {
    const expMatch = explanation
      .toUpperCase()
      .match(/(?:OPTION|OPT|ANS|ANSWER|CORRECT(?:\s+ANSWER|\s+OPTION)?|UTTAR)\s*(?:IS|:|\-)?\s*[\(\[]?\s*([ABCD])\b/);
    if (expMatch) {
      return expMatch[1] as OptionLetter;
    }
  }

  return 'A';
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
};

function toUnicodeSuper(s: string): string {
  const mapped = [...s].map((ch) => SUPERSCRIPT_MAP[ch] ?? ch).join('');
  return mapped === s ? `^(${s})` : mapped;
}

function toUnicodeSub(s: string): string {
  const mapped = [...s].map((ch) => SUBSCRIPT_MAP[ch] ?? ch).join('');
  return mapped === s ? `_${s}` : mapped;
}

function normalizeMathUnicode(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/\$\$([\s\S]*?)\$\$/g, '$1').replace(/\$([^$\n]+)\$/g, '$1');
  text = text
    .replace(/\\(?:left|right)\s*/g, '')
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\overline\{([^{}]*)\}/g, '$1')
    .replace(/\\bar\{([^{}]*)\}/g, '$1');

  // Convert \frac{a}{b} (iteratively for simple nested cases)
  for (let pass = 0; pass < 3; pass++) {
    text = text.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, a: string, b: string) => {
      const num = a.trim().includes(' ') || /[+\-]/.test(a.trim()) ? `(${a.trim()})` : a.trim();
      const den = b.trim().includes(' ') || /[+\-]/.test(b.trim()) ? `(${b.trim()})` : b.trim();
      return `${num}/${den}`;
    });
  }

  text = text
    .replace(/\\sqrt\[3\]\{([^{}]+)\}/g, '∛($1)')
    .replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner: string) =>
      inner.trim().length <= 3 && !/\s/.test(inner.trim()) ? `√${inner.trim()}` : `√(${inner.trim()})`
    )
    .replace(/\^\s*\\circ/g, '°')
    .replace(/\\degree/g, '°')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\mp/g, '∓')
    .replace(/\\cdot/g, '·')
    .replace(/\\leq/g, '≤')
    .replace(/\\geq/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\equiv/g, '≡')
    .replace(/\\propto/g, '∝')
    .replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\delta/g, 'δ')
    .replace(/\\Delta/g, 'Δ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\Sigma/g, 'Σ')
    .replace(/\\sum/g, '∑')
    .replace(/\\int/g, '∫')
    .replace(/\\angle/g, '∠')
    .replace(/\\triangle/g, '△')
    .replace(/\\perp/g, '⊥')
    .replace(/\\parallel/g, '∥')
    .replace(/\\therefore/g, '∴')
    .replace(/\\because/g, '∵')
    .replace(/\\Rightarrow/g, '⇒')
    .replace(/\\rightarrow|\\to/g, '→')
    .replace(/\\leftrightarrow/g, '↔')
    .replace(/\\in/g, '∈')
    .replace(/\\cup/g, '∪')
    .replace(/\\cap/g, '∩')
    .replace(/\\subseteq/g, '⊆')
    .replace(/\\ldots|\\cdots/g, '...')
    .replace(/\\,/g, ' ')
    .replace(/\\;/g, ' ')
    .replace(/\\quad/g, '  ')
    .replace(/\^\{([0-9+\-=()ni]+)\}/g, (_m, exp: string) => toUnicodeSuper(exp))
    .replace(/\^([0-9n])/g, (_m, ch: string) => toUnicodeSuper(ch))
    .replace(/_\{([0-9+\-=()]+)\}/g, (_m, sub: string) => toUnicodeSub(sub))
    .replace(/([A-Za-z)\]])_([0-9]+)(?![A-Za-z_])/g, (_m, pre: string, digits: string) => `${pre}${toUnicodeSub(digits)}`);

  return text;
}

function sanitizeImageParts(rawImages: unknown): IncomingImageInput[] {
  if (!Array.isArray(rawImages)) return [];
  const out: IncomingImageInput[] = [];
  for (const item of rawImages.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rawMime = String((item as { mimeType?: unknown }).mimeType || 'image/jpeg').toLowerCase();
    const mimeType = ALLOWED_IMAGE_MIME.has(rawMime) ? rawMime : 'image/jpeg';
    let base64 = String((item as { base64?: unknown }).base64 || '').trim();
    const commaIdx = base64.indexOf(',');
    if (base64.startsWith('data:') && commaIdx !== -1) {
      base64 = base64.slice(commaIdx + 1);
    }
    if (!base64 || base64.length > 4_800_000) continue;
    out.push({ mimeType, base64 });
  }
  return out;
}

function getLanguageInstruction(hint: LanguageHint): string {
  if (hint === 'hindi') {
    return 'Write all questions, options, headings, summaries, and explanations in crisp, natural Hindi (Devanagari script), keeping technical terms in brackets where helpful.';
  }
  if (hint === 'english') {
    return 'Write all questions, options, headings, summaries, and explanations in crisp, clear academic English.';
  }
  return 'Match the primary language of the uploaded copy/book or prompt (Hindi Devanagari, English, or Bilingual Hindi+English as appropriate for Indian school/competitive exam teachers).';
}

async function handleExtractFromImages(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  if (!checkRateLimit(ip)) {
    res.status(429).json({
      error: 'Bahut zyada requests aayi hain. Kripya 1-2 minute baad dobara koshish karein.',
    });
    return;
  }

  const serverCfg = await fetchServerAppConfig();
  if (!serverCfg.aiPhotoScanEnabled) {
    res.status(403).json({
      error: 'Admin dwara AI Photo Scan / Generator abhi band kiya gaya hai.',
    });
    return;
  }

  const authUser = await verifyFirebaseIdToken(req.headers.authorization);
  let entitlement: UserEntitlement | null = null;
  if (authUser) {
    try {
      entitlement = await fetchUserEntitlementServer(authUser.uid, authUser.idToken);
    } catch {
      entitlement = null;
    }
  }

  const serverIsPro = Boolean(entitlement?.isProActive);
  if (serverCfg.aiPhotoProOnly && !serverIsPro) {
    res.status(403).json({
      error: 'AI Photo Scan / Generator abhi sirf Pro Plan users ke liye active hai.',
    });
    return;
  }

  const quotaKey = authUser ? `uid:${authUser.uid}` : `ip:${ip}`;
  const serverAiMaxPerDay = Math.max(serverCfg.aiPhotoFreeDailyLimit * 6, 30);
  if (!serverIsPro && getDailyMapCount(freeAiCallsByKey, quotaKey) >= serverAiMaxPerDay) {
    res.status(429).json({
      error: 'Aaj ki Free AI limit poori ho gayi hai. Unlimited AI use ke liye Pro Plan lein.',
    });
    return;
  }

  const ai = getGenAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service key configure nahi hai. Settings > Secrets panel me GEMINI_API_KEY check karein.',
    });
    return;
  }

  const chargeFreeQuota = () => {
    if (!serverIsPro) {
      addDailyMapCount(freeAiCallsByKey, quotaKey, 1);
    }
  };

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const mode: ExtractMode =
    body.mode === 'pdf_create'
      ? 'pdf_create'
      : body.mode === 'pdf_exact'
      ? 'pdf_exact'
      : body.mode === 'notes'
      ? 'notes'
      : 'mcq';
  const languageHint: LanguageHint =
    body.languageHint === 'hindi' || body.languageHint === 'english' ? body.languageHint : 'auto';
  const topicPrompt = cleanParagraph(body.topicPrompt, 1600);
  const rawSourceText = cleanParagraph(body.rawSourceText, 9000);
  const images = sanitizeImageParts(body.images);

  if (images.length === 0 && topicPrompt.length < 2 && rawSourceText.length < 2) {
    res.status(400).json({
      error:
        mode === 'mcq'
          ? 'Kam se kam 1 copy/book photo upload karein ya topic likhein.'
          : 'Kam se kam 1 photo upload karein ya topic/text likhein.',
    });
    return;
  }

  const imageParts = images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType,
      data: img.base64,
    },
  }));

  try {
    if (mode === 'mcq') {
      const hasImageFilter = images.length > 0 && topicPrompt.length >= 2;
      const promptText = [
        hasImageFilter
          ? `MANDATORY USER INSTRUCTION (HIGHEST PRIORITY): "${topicPrompt}"\nStrictly extract/create MCQs ONLY for the requested section, range, or topic (e.g., if the user says "from Q5", "prayog 5 se", or "sirf Q1-Q3", COMPLETELY EXCLUDE content before/outside that target).`
          : '',
        images.length > 0
          ? 'Read all handwritten notebook pages or printed textbook/theory/question paper images carefully.'
          : 'Generate high-quality exam MCQ questions on the requested topic.',
        'If the images show existing MCQs in the selected portion, preserve every question, its 4 options (A, B, C, D), and mark its exact verified correctOption ("A"|"B"|"C"|"D") — if the image does not show the answer key, solve the question yourself and pick the true correctOption.',
        'If the images show THEORY, paragraph notes, formulas, definitions, or factual copy pages without options in the selected portion, create accurate, classroom-ready 4-option MCQs directly covering every key concept shown AND ALWAYS select the true factual right answer in `correctOption` ("A", "B", "C", or "D").',
        'CRITICAL ANSWER-SELECTION RULES (MUST OBEY):',
        '1. Never leave any option blank; always provide optionA, optionB, optionC, optionD (without repeating "A) " / "B) " prefixes inside option text).',
        '2. ALWAYS determine, verify, and output `correctOption` as EXACTLY ONE uppercase letter: "A", "B", "C", or "D" matching the factually right option.',
        '3. Always write a concise 1-sentence `explanation` confirming why that exact `correctOption` is right based on the theory/subject facts.',
        '4. Vary the correct answer position naturally across A, B, C, and D across questions (do NOT place every right answer in optionA).',
        getLanguageInstruction(languageHint),
        !hasImageFilter && topicPrompt ? `Teacher instruction / topic context: ${topicPrompt}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const mcqExtraction = await generateWithFastFallback({
        hasImages: images.length > 0,
        run: async (model, thinkingLevel) => {
          const response = await ai.models.generateContent({
            model,
            contents: {
              parts: [...imageParts, { text: promptText }],
            },
            config: {
              thinkingConfig: { thinkingLevel },
              systemInstruction: hasImageFilter
                ? 'You are an expert Indian educator and DTP typist. STRICTLY obey the user selection/filter instruction first (exclude content outside the requested section/range), create/extract clean MCQs, and ALWAYS verify and set the exact right answer letter in correctOption (A, B, C, or D) with a confirming explanation.'
                : 'You are an expert Indian educator and DTP typist converting handwritten copy photos, theory textbook pages, and topic prompts into clean, accurate multiple-choice quizzes. Whenever generating MCQs from theory pages, ALWAYS solve each question and select the verified correctOption (A, B, C, or D) accurately, distributed naturally across A, B, C, and D.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  quizTitle: {
                    type: Type.STRING,
                    description: 'Short clear title for the quiz set.',
                  },
                  subjectTag: {
                    type: Type.STRING,
                    description: 'Subject and chapter subtitle.',
                  },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        question: { type: Type.STRING },
                        optionA: { type: Type.STRING },
                        optionB: { type: Type.STRING },
                        optionC: { type: Type.STRING },
                        optionD: { type: Type.STRING },
                        correctOption: {
                          type: Type.STRING,
                          enum: ['A', 'B', 'C', 'D'],
                          description:
                            'Exact uppercase letter ("A", "B", "C", or "D") of the verified correct option.',
                        },
                        explanation: { type: Type.STRING },
                      },
                      required: [
                        'question',
                        'optionA',
                        'optionB',
                        'optionC',
                        'optionD',
                        'correctOption',
                        'explanation',
                      ],
                    },
                  },
                },
                required: ['quizTitle', 'subjectTag', 'questions'],
              },
            },
          });

          const rawText = (response.text || '').trim();
          const parsedPayload = parseModelJson<RawMcqPayload>(rawText);
          const rawList = Array.isArray(parsedPayload.questions) ? parsedPayload.questions : [];
          const baseTs = Date.now();
          const normalizedList = rawList
            .slice(0, 40)
            .map((item, idx) => {
              const row = (item || {}) as RawMcqItem;
              const qText = cleanStr(row.question, 600);
              const optA = stripOptionLabelPrefix(cleanStr(row.optionA, 260), 'A');
              const optB = stripOptionLabelPrefix(cleanStr(row.optionB, 260), 'B');
              const optC = stripOptionLabelPrefix(cleanStr(row.optionC, 260), 'C') || 'None of these';
              const optD = stripOptionLabelPrefix(cleanStr(row.optionD, 260), 'D') || 'All of these';
              if (!qText || !optA || !optB) return null;
              const explanation = cleanStr(row.explanation, 500);
              const optionsObj = { A: optA, B: optB, C: optC, D: optD };
              const correctOption = resolveCorrectOption(row.correctOption, optionsObj, explanation);
              return {
                id: `ai-q-${baseTs}-${idx + 1}`,
                question: qText,
                options: optionsObj,
                correctOption,
                explanation,
              };
            })
            .filter((q): q is NonNullable<typeof q> => q !== null);

          if (normalizedList.length === 0) {
            throw new Error('Empty JSON MCQ list from AI');
          }
          return { parsed: parsedPayload, normalized: normalizedList };
        },
      }).catch((err) => {
        if (err instanceof Error && err.message.includes('Empty JSON MCQ list')) {
          return null;
        }
        throw err;
      });

      if (!mcqExtraction || mcqExtraction.normalized.length === 0) {
        res.status(422).json({
          error:
            'Image ya topic se valid MCQ extract nahi ho paya. Photo thodi aur clear upload karein ya topic likhein.',
        });
        return;
      }

      const { parsed, normalized } = mcqExtraction;

      // If model lazily placed every single correct answer in slot A, rotate safe questions so A/B/C/D stays balanced while preserving exact right-answer pairing
      if (normalized.length >= 3 && normalized.every((q) => q.correctOption === 'A')) {
        const slots: OptionLetter[] = ['B', 'C', 'D', 'A'];
        normalized.forEach((q, idx) => {
          const joined = `${q.options.A} ${q.options.B} ${q.options.C} ${q.options.D} ${q.explanation}`.toLowerCase();
          const hasPositionalRef = /(all of|none of|both |सभी|कोई नहीं|दोनों|option a|\(a\))/.test(joined);
          const targetSlot = slots[idx % slots.length];
          if (!hasPositionalRef && targetSlot !== 'A') {
            const origA = q.options.A;
            q.options.A = q.options[targetSlot];
            q.options[targetSlot] = origA;
            q.correctOption = targetSlot;
          }
        });
      }

      chargeFreeQuota();
      res.json({
        quizTitle: cleanStr(parsed.quizTitle, 120) || 'Scanned Copy MCQ Set',
        subjectTag: cleanStr(parsed.subjectTag, 80) || 'Photo Scan · Set 01',
        questions: normalized,
      });
      return;
    }

    if (mode === 'pdf_exact' || mode === 'pdf_create') {
      const subjectKey = cleanStr(body.subject, 40).toLowerCase() || 'all';
      const docStyle = cleanStr(body.docStyle, 40).toLowerCase() || 'notes';
      const classLevel = cleanStr(body.classLevel, 60);

      const subjectGuidanceMap: Record<string, string> = {
        maths:
          'Subject focus: Mathematics — use crisp Unicode equations, clean fractions like 3/4 or (a+b)/c, step-by-step derivations on separate lines (\\n), formulas, and solved/practice numericals.',
        science:
          'Subject focus: Science (Physics / Chemistry / Biology) — use Unicode chemical formulas (H₂O, H₂SO₄, CO₂, CaCO₃, →, ⇌), SI units, laws, definitions, labeled concepts, and numericals.',
        hindi:
          'Subject focus: Hindi / Sanskrit — write pure Devanagari with accurate matras, vyakaran rules, examples, shlokas/meanings, nibandh/patra structure, or Q&A.',
        english:
          'Subject focus: English (Grammar / Literature / Writing) — structure grammar rules with clear examples, comprehension passages, letter/essay formats, or Q&A cleanly.',
        sst_gk:
          'Subject focus: Social Studies / History / Geography / Polity / GK — organize dates, events, constitutional articles, key facts, bullet points, and exam Q&A cleanly.',
        commerce:
          'Subject focus: Commerce / Accountancy / Economics — present accounting terms, journal/ledger concepts, economic laws, formulas, and case Q&A clearly.',
        computer:
          'Subject focus: Computer Science / IT / Coding — include clear definitions, syntax/code snippets on clean lines, shortcuts, and exam Q&A.',
        all: 'Support ANY school or competitive subject faithfully (Maths, Science, Physics, Chemistry, Biology, Hindi, Sanskrit, English, Social Studies, GK, Commerce, Computer Science, Reasoning).',
      };
      const subjectGuidance = subjectGuidanceMap[subjectKey] || subjectGuidanceMap.all;

      let promptText = '';
      let sysInstr = '';

      if (mode === 'pdf_create' && rawSourceText.length >= 2) {
        // Format messy teacher-pasted text of ANY subject into clean printable PDF blocks
        promptText = [
          'Organize and format the following teacher-provided text into a clean, complete, print-ready A4 PDF document WITHOUT dropping any lines, formulas, examples, or questions.',
          subjectGuidance,
          'STRICT FORMATTING RULES:',
          '1. Main section titles -> type="heading" (put title in heading).',
          '2. Notes, definitions, formulas, tables, letters, poems, passages, and Q&A -> type="text". Put the question/topic in heading, FULL explanation/steps/text in body (use \\n between lines/steps), bullet items in bullets[], and key formula/final answer in callout.',
          '3. Multiple Choice Questions (with options A/B/C/D) -> type="mcq" (MUST fill question, optionA, optionB, optionC, optionD, correctOption, explanation).',
          '4. NEVER leave a content block half-empty or drop equations/answers from the source text.',
          '5. NEVER output LaTeX (NO \\frac, NO \\sqrt, NO $). Use Unicode math/chem (² ³ ⁴ ₀ ₁ ₂ ₃ ₄ √ × ÷ ± ≤ ≥ ≠ ≈ → ⇌ π θ °).',
          getLanguageInstruction(languageHint),
          topicPrompt ? `Extra instruction: ${topicPrompt}` : '',
          `SOURCE TEXT TO FORMAT:\n${rawSourceText}`,
        ]
          .filter(Boolean)
          .join('\n');
        sysInstr =
          'You are an expert Indian DTP typist. Convert rough teacher notes/questions into complete, well-formatted PDF blocks with zero omitted facts and clean Unicode math.';
      } else if (mode === 'pdf_create' || images.length === 0) {
        // 1-Click Subject + Topic PDF Generation
        const styleMap: Record<string, string> = {
          notes:
            'Create complete, detailed Chapter / Revision Notes: 1-2 section headings (type="heading"), 4-6 rich study blocks (type="text") with full definitions, ALL key formulas/tables/rules written explicitly line-by-line in bullets[] or body (\\n separated) plus a worked example/formula in callout, and 2-3 complete 4-option practice MCQs (type="mcq") at the end.',
          exam_paper:
            'Create a complete printable Question Paper: Section A heading + 5 complete MCQs (type="mcq", marks="1 Mark", all 4 options A/B/C/D + correctOption + explanation), and Section B heading + 4-5 Short/Long Questions with complete model answers/solutions (type="text", question in heading, full answer/steps in body & bullets, final answer in callout, marks="3 Marks" or "5 Marks").',
          mcq_test:
            'Create a complete MCQ Practice Test: 1 section heading (type="heading") + 8-10 complete 4-option MCQs (type="mcq", MUST include question, optionA, optionB, optionC, optionD, correctOption A/B/C/D, concise explanation, marks="1 Mark").',
          qa_sheet:
            'Create a complete Question & Answer Sheet: 5-7 Short & Long Q&A blocks (type="text": Question in heading, full detailed Answer/Steps in body + bullets[], key point or Final Answer in callout, marks="2 Marks"/"3 Marks"/"5 Marks").',
          formula_sheet:
            'Create a complete One-Page Formula / Rules Revision Sheet: 2-3 sub-headings (type="heading") + 4-6 dense blocks (type="text") listing EVERY formula, identity, standard value row, or grammar rule explicitly inside bullets[] and body, with key exam trick/summary in callout.',
        };
        const styleInstruction = styleMap[docStyle] || styleMap.notes;

        promptText = [
          'Generate a COMPLETE, ready-to-print A4 study/exam PDF on the requested topic.',
          classLevel ? `Target Class / Exam Level: ${classLevel}` : '',
          subjectGuidance,
          styleInstruction,
          'CRITICAL COMPLETENESS & FORMATTING RULES (MUST OBEY):',
          '1. NEVER write empty teaser/placeholder sentences like "Here are the formulas:" or "Memorize these standard values:" with empty body/bullets! Every type="text" block MUST actually write out ALL formulas, ALL table values (e.g., "0°: sin=0, cos=1, tan=0"), and ALL solved step-by-step calculations inside body and/or bullets[] and callout.',
          '2. Every practice MCQ MUST use type="mcq" and fill ALL 4 options (optionA, optionB, optionC, optionD), correctOption ("A"|"B"|"C"|"D"), and explanation. Never output an MCQ as type="text" without options.',
          '3. Every solved problem or Q&A (type="text") MUST include the complete step-by-step solution in body (\\n separated) and final answer in callout.',
          '4. Output clean Unicode math and chemical formulas ONLY (² ³ ₀ ₁ ₂ √ × ÷ ± ≤ ≥ ≠ ≈ → ⇌ π θ ∠ △ °, fractions like 3/4 or √3/2) — NEVER use LaTeX ($...$, \\frac, \\sqrt).',
          getLanguageInstruction(languageHint),
          `TOPIC / REQUEST: ${topicPrompt}`,
        ]
          .filter(Boolean)
          .join('\n');
        sysInstr =
          'You are a senior Indian school & competitive exam educator and DTP typesetter. Always output complete, rich, exam-accurate content with every formula, table row, step-by-step solution, and MCQ option fully written out—never output placeholder intro sentences.';
      } else {
        // Verbatim Image Scan / MCQ Paper Scan for PDF (mode === 'pdf_exact' with images)
        const pageNumber = Number(body.pageNumber) || 0;
        const totalPages = Number(body.totalPages) || 0;
        const hasFilterInstruction = topicPrompt.length >= 2;
        const isMcqPdfMode = body.pdfFocus === 'mcq';

        const contentFocus = isMcqPdfMode
          ? 'Output an MCQ Question Paper: transcribe existing MCQs verbatim, OR if the image shows theory/notes/formulas without options, convert key points in the image into concise, classroom-ready 4-option MCQs (type="mcq"). For EVERY MCQ block (type="mcq"), ALWAYS fill question (concise <= 220 chars), optionA, optionB, optionC, optionD, verify and set the exact right answer in `correctOption` ("A"|"B"|"C"|"D"), and write a short 1-sentence `explanation` (vary right answers naturally across A, B, C, D).'
          : 'Preserve visible items verbatim — headings, instructions, definitions, notes, bullet points, numbered lists, Maths problems & worked steps, Chemistry equations, Physics numericals, tables (as "Col1 | Col2"), fill-in-the-blanks, Q&A, examples, and MCQs (with verified correctOption A/B/C/D).';

        if (hasFilterInstruction) {
          const pageContext =
            pageNumber > 0 && totalPages > 1
              ? `This image is Page ${pageNumber} of ${totalPages}. Apply the mandatory filter instruction below ONLY to this page (return "" for docTitle/subtitle if this is a continuation page or has no matching header).`
              : 'Apply the mandatory filter instruction below strictly to the uploaded image.';

          promptText = [
            `MANDATORY USER INSTRUCTION (HIGHEST PRIORITY — STRICT SELECTION RULE): "${topicPrompt}"`,
            'CRITICAL: Do NOT dump the entire page if the instruction selects a specific part!',
            '- If the user asks to start from a specific section/experiment/exercise/question (for example: "prayog 5 se", "Experiment 5 se", "from Q3", "abhyas 2 se", "question 4 se pdf banao", "only section B", "sirf Q1 to Q5", "keval paribhasha"): FIRST locate that exact starting marker/heading/item on the page. COMPLETELY EXCLUDE everything before or outside that requested portion.',
            '- If this page ONLY contains content BEFORE the requested starting point (or has NOTHING matching the user instruction), return an EMPTY blocks array [] and empty docTitle "".',
            isMcqPdfMode
              ? '- Inside the requested/selected portion ONLY, output complete type="mcq" blocks with all 4 options (A/B/C/D), verified `correctOption`, and `explanation`.'
              : '- Once inside the requested/selected portion, transcribe THAT requested portion 100% verbatim top-to-bottom without omitting steps, equations, or questions inside it.',
            pageContext,
            contentFocus,
            isMcqPdfMode
              ? '1. Section headings -> type="heading". Every question -> type="mcq" (MUST fill question, optionA, optionB, optionC, optionD, correctOption "A"|"B"|"C"|"D", explanation).'
              : '1. Headings -> type="heading". Paragraphs, Q&A, Maths steps, formulas, tables, fill-in-blanks -> type="text" (heading + \\n separated body + bullets[] + callout). 4-option MCQs -> type="mcq".',
            '2. Clean Unicode math/chem ONLY (² ³ ₀ ₁ ₂ √ × ÷ ± ≤ ≥ ≠ ≈ → ⇌ π θ °, fractions 3/4) — NO LaTeX (\\frac, \\sqrt, $).',
            getLanguageInstruction(languageHint),
          ]
            .filter(Boolean)
            .join('\n');
          sysInstr = isMcqPdfMode
            ? 'Ultra-accurate Indian educator and MCQ paper builder. STRICTLY obey the user selection/filter instruction FIRST, return empty blocks [] if nothing on the page matches, and output complete 4-option MCQs with verified correctOption ("A"|"B"|"C"|"D") and explanation.'
            : 'Ultra-accurate Indian OCR & selective DTP typist. ALWAYS obey the user selection/filter instruction FIRST—exclude everything before or outside the requested section/question range, return empty blocks [] if nothing on the page matches, and transcribe ONLY the matching portion verbatim into clean Unicode PDF blocks.';
        } else {
          const pageContext =
            pageNumber > 0 && totalPages > 1
              ? `This image is Page ${pageNumber} of ${totalPages}. Process this page from top to bottom (return "" for docTitle/subtitle if this continuation page has no top title).`
              : 'Process ALL content visible on the uploaded image(s) from top to bottom.';

          promptText = [
            isMcqPdfMode
              ? 'IMAGE TO PRINTABLE MCQ QUESTION PAPER (WITH AUTO-SELECTED RIGHT ANSWERS):'
              : '100% VERBATIM OCR FOR PRINTABLE PDF (NO OMISSIONS):',
            pageContext,
            contentFocus,
            isMcqPdfMode
              ? '1. Section title -> type="heading". Every question MUST be type="mcq" with concise question, 4 clean options (optionA..D), factually verified correctOption ("A"|"B"|"C"|"D"), and 1-sentence explanation.'
              : '1. Copy EVERY visible line top-to-bottom (left column then right column if 2-col). Never skip, summarize, paraphrase, or invent unprinted content.',
            isMcqPdfMode
              ? '2. Do NOT output MCQs as type="text" without options — ALWAYS provide optionA, optionB, optionC, optionD and correctOption.'
              : '2. Headings -> type="heading". Paragraphs, Q&A, Maths steps, formulas, tables, fill-in-blanks -> type="text" (heading + \\n separated body + bullets[] + callout). 4-option MCQs -> type="mcq".',
            '3. Clean Unicode math/chem ONLY (² ³ ₀ ₁ ₂ √ × ÷ ± ≤ ≥ ≠ ≈ → ⇌ π θ °, fractions 3/4) — NO LaTeX (\\frac, \\sqrt, $).',
            getLanguageInstruction(languageHint),
          ]
            .filter(Boolean)
            .join('\n');
          sysInstr = isMcqPdfMode
            ? 'Ultra-accurate Indian educator & MCQ DTP typist. Extract existing MCQs OR convert theory/notes images into clean 4-option MCQs, and ALWAYS verify and set the true right answer letter in correctOption ("A"|"B"|"C"|"D") with a concise explanation.'
            : 'Ultra-accurate Indian OCR & DTP typist. Transcribe every line verbatim into Unicode PDF blocks without summarizing, skipping, LaTeX, or hallucinating.';
        }
      }

      const isMcqPdfPaper = mode === 'pdf_exact' && body.pdfFocus === 'mcq';
      const pdfResponseSchema = isMcqPdfPaper
        ? {
            type: Type.OBJECT,
            properties: {
              docTitle: {
                type: Type.STRING,
                description: 'Clear document/chapter title.',
              },
              subtitle: {
                type: Type.STRING,
                description: 'Subject / chapter / class subtitle, or empty string "".',
              },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    optionA: { type: Type.STRING },
                    optionB: { type: Type.STRING },
                    optionC: { type: Type.STRING },
                    optionD: { type: Type.STRING },
                    correctOption: {
                      type: Type.STRING,
                      enum: ['A', 'B', 'C', 'D'],
                      description:
                        'Exact uppercase letter ("A", "B", "C", or "D") of the verified right answer.',
                    },
                    explanation: { type: Type.STRING },
                    marks: { type: Type.STRING },
                  },
                  required: [
                    'question',
                    'optionA',
                    'optionB',
                    'optionC',
                    'optionD',
                    'correctOption',
                    'explanation',
                  ],
                },
              },
            },
            required: ['docTitle', 'questions'],
          }
        : {
            type: Type.OBJECT,
            properties: {
              docTitle: {
                type: Type.STRING,
                description: 'Clear document/chapter title.',
              },
              subtitle: {
                type: Type.STRING,
                description: 'Subject / chapter / class subtitle, or empty string "".',
              },
              blocks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: {
                      type: Type.STRING,
                      enum: ['heading', 'text', 'mcq'],
                      description: 'Must be "heading", "text", or "mcq".',
                    },
                    heading: {
                      type: Type.STRING,
                      description:
                        'Section title (for heading) or Question/Subtopic title (for text).',
                    },
                    body: {
                      type: Type.STRING,
                      description:
                        'FULL detailed content, definition, formula rows, answer, or step-by-step solution separated by \\n (NEVER just a 1-line teaser).',
                    },
                    bullets: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Concrete bullet points, formulas, or table rows.',
                    },
                    callout: {
                      type: Type.STRING,
                      description: 'Key formula, rule, or Final Answer highlight box.',
                    },
                    marks: {
                      type: Type.STRING,
                      description: 'Marks like "1 Mark", "3 Marks", "5 Marks" or "".',
                    },
                    question: { type: Type.STRING },
                    optionA: { type: Type.STRING },
                    optionB: { type: Type.STRING },
                    optionC: { type: Type.STRING },
                    optionD: { type: Type.STRING },
                    correctOption: {
                      type: Type.STRING,
                      enum: ['A', 'B', 'C', 'D'],
                      description:
                        'Exact uppercase letter ("A", "B", "C", or "D") of the verified correct MCQ answer.',
                    },
                    explanation: { type: Type.STRING },
                  },
                  required: ['type'],
                },
              },
            },
            required: ['docTitle', 'blocks'],
          };

      const hasFilterInstruction = mode === 'pdf_exact' && images.length > 0 && topicPrompt.length >= 2;
      const totalPages = Number(body.totalPages) || 0;

      const pdfExtractionResult = await generateWithFastFallback({
        hasImages: images.length > 0,
        run: async (model, thinkingLevel) => {
          const response = await ai.models.generateContent({
            model,
            contents: {
              parts: [...imageParts, { text: promptText }],
            },
            config: {
              thinkingConfig: { thinkingLevel },
              systemInstruction: sysInstr,
              responseMimeType: 'application/json',
              responseSchema: pdfResponseSchema,
            },
          });

          const rawText = (response.text || '').trim();
          const parsed = parseModelJson<{
            docTitle?: unknown;
            subtitle?: unknown;
            blocks?: unknown;
            questions?: unknown;
          }>(rawText);
          const baseTs = Date.now();
          const mcqQuestionList = isMcqPdfPaper && Array.isArray(parsed.questions) ? parsed.questions : [];
          const rawBlocks = isMcqPdfPaper
            ? mcqQuestionList.map((q) => ({ ...(typeof q === 'object' && q ? q : {}), type: 'mcq' }))
            : Array.isArray(parsed.blocks)
            ? parsed.blocks
            : [];
          const normalizedBlocks = rawBlocks
            .slice(0, 150)
            .map((item, idx) => {
              const row = (item || {}) as Record<string, unknown>;
              const bType = String(row.type || 'text').toLowerCase();

              if (bType === 'heading') {
                const text = normalizeMathUnicode(cleanStr(row.heading ?? row.text, 500));
                if (!text) return null;
                return {
                  id: `pdf-blk-${baseTs}-${idx + 1}`,
                  type: 'heading' as const,
                  text,
                  align: 'left' as const,
                };
              }

              if (bType === 'mcq') {
                const question = normalizeMathUnicode(cleanParagraph(row.question ?? row.heading, 1600));
                const optionA = stripOptionLabelPrefix(
                  normalizeMathUnicode(cleanStr(row.optionA, 600)),
                  'A'
                );
                const optionB = stripOptionLabelPrefix(
                  normalizeMathUnicode(cleanStr(row.optionB, 600)),
                  'B'
                );
                const optionC =
                  stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionC, 600)), 'C') || '-';
                const optionD =
                  stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionD, 600)), 'D') || '-';
                if (question && optionA && optionB) {
                  const explanation = normalizeMathUnicode(cleanParagraph(row.explanation, 1500));
                  const correctOption = resolveCorrectOption(
                    row.correctOption,
                    { A: optionA, B: optionB, C: optionC, D: optionD },
                    explanation
                  );
                  return {
                    id: `pdf-blk-${baseTs}-${idx + 1}`,
                    type: 'mcq' as const,
                    question,
                    optionA,
                    optionB,
                    optionC,
                    optionD,
                    correctOption,
                    explanation,
                    marks: cleanStr(row.marks, 40),
                  };
                }
              }

              const rawHeading = normalizeMathUnicode(cleanParagraph(row.heading, 1200));
              const rawQuestion = normalizeMathUnicode(cleanParagraph(row.question, 1200));
              const heading = rawHeading || rawQuestion;
              let bodyText = normalizeMathUnicode(cleanParagraph(row.body ?? row.text, 12000));
              if (rawHeading && rawQuestion && rawHeading !== rawQuestion) {
                bodyText = bodyText ? `${rawQuestion}\n${bodyText}` : rawQuestion;
              }
              const bullets = Array.isArray(row.bullets)
                ? row.bullets
                    .slice(0, 60)
                    .map((b) => normalizeMathUnicode(cleanParagraph(b, 1200)))
                    .filter(Boolean)
                : [];
              const callout = normalizeMathUnicode(cleanParagraph(row.callout, 1500));
              const marks = cleanStr(row.marks, 40);

              if (!heading && !bodyText && bullets.length === 0 && !callout) return null;
              return {
                id: `pdf-blk-${baseTs}-${idx + 1}`,
                type: 'text' as const,
                heading,
                body: bodyText,
                bullets,
                callout,
                marks,
              };
            })
            .filter((b): b is NonNullable<typeof b> => b !== null);

          const mergedBlocks: typeof normalizedBlocks = [];
          for (const blk of normalizedBlocks) {
            const prev = mergedBlocks[mergedBlocks.length - 1];
            if (
              prev &&
              prev.type === 'text' &&
              blk.type === 'text' &&
              prev.heading &&
              !blk.heading &&
              prev.bullets.length === 0 &&
              !prev.callout &&
              (!prev.body || (mode === 'pdf_create' && prev.body.length <= 220))
            ) {
              prev.body = [prev.body, blk.body].filter(Boolean).join('\n');
              prev.bullets = blk.bullets;
              prev.callout = blk.callout;
              if (!prev.marks && blk.marks) prev.marks = blk.marks;
              continue;
            }
            mergedBlocks.push(blk);
          }

          if (mergedBlocks.length === 0 && !(hasFilterInstruction && totalPages > 1)) {
            throw new Error('Empty JSON PDF blocks from AI');
          }
          return { parsed, mergedBlocks };
        },
      }).catch((err) => {
        if (err instanceof Error && err.message.includes('Empty JSON PDF blocks')) {
          return null;
        }
        throw err;
      });

      if (!pdfExtractionResult || pdfExtractionResult.mergedBlocks.length === 0) {
        if (pdfExtractionResult && hasFilterInstruction && totalPages > 1) {
          chargeFreeQuota();
          res.json({
            docTitle: '',
            subtitle: '',
            blocks: [],
            filteredOut: true,
          });
          return;
        }
        res.status(422).json({
          error: hasFilterInstruction
            ? `Uploaded photo par "${topicPrompt}" se matching content nahi mila. Photo ya instruction check karein.`
            : 'PDF content taiyar nahi ho paya. Thoda aur clear topic ya photo try karein.',
        });
        return;
      }

      const { parsed, mergedBlocks } = pdfExtractionResult;
      const mcqBlocks = mergedBlocks.filter(
        (b): b is Extract<(typeof mergedBlocks)[number], { type: 'mcq' }> => b.type === 'mcq'
      );
      if (mcqBlocks.length >= 3 && mcqBlocks.every((q) => q.correctOption === 'A')) {
        const slots: OptionLetter[] = ['B', 'C', 'D', 'A'];
        mcqBlocks.forEach((q, idx) => {
          const joined = `${q.optionA} ${q.optionB} ${q.optionC} ${q.optionD} ${q.explanation}`.toLowerCase();
          const hasPositionalRef = /(all of|none of|both |सभी|कोई नहीं|दोनों|option a|\(a\))/.test(joined);
          const targetSlot = slots[idx % slots.length];
          if (!hasPositionalRef && targetSlot !== 'A') {
            const origA = q.optionA;
            const targetKey = `option${targetSlot}` as 'optionB' | 'optionC' | 'optionD';
            q.optionA = q[targetKey];
            q[targetKey] = origA;
            q.correctOption = targetSlot;
          }
        });
      }

      const defaultDocTitle =
        mode === 'pdf_exact' ? '' : topicPrompt.slice(0, 80) || 'Study Document';

      chargeFreeQuota();
      res.json({
        docTitle: normalizeMathUnicode(cleanStr(parsed.docTitle, 200)) || defaultDocTitle,
        subtitle: normalizeMathUnicode(cleanStr(parsed.subtitle, 160)),
        blocks: mergedBlocks,
      });
      return;
    }

    // mode === 'notes' (Theory, Long Question-Answer, Short Question-Answer — NEVER MCQs)
    const noteCategory =
      body.noteCategory === 'long_qa' || body.noteCategory === 'short_qa'
        ? body.noteCategory
        : 'theory';
    const categoryLabel =
      noteCategory === 'long_qa'
        ? 'Long Question-Answer'
        : noteCategory === 'short_qa'
        ? 'Short Question-Answer'
        : 'Theory / Study Notes';

    const hasNotesImageFilter = images.length > 0 && topicPrompt.length >= 2;
    const notesPrompt =
      images.length > 0
        ? [
            hasNotesImageFilter
              ? `MANDATORY USER INSTRUCTION (HIGHEST PRIORITY): "${topicPrompt}"\nSTRICTLY select and transcribe ONLY the section/experiment/question range requested in this instruction, EXCLUDING everything before or outside it.`
              : '',
            'CRITICAL INSTRUCTION: Read and transcribe the EXACT written content from the uploaded image(s) faithfully, in exact top-to-bottom order across all pages.',
            'Whatever theory, heading, question (long question or short question), answer, definition, bullet point, formula, or example is written in the selected portion MUST appear verbatim in the output.',
            'DO NOT invent new topics, DO NOT add outside examples or extra exam tips that are not written on the uploaded pages, and DO NOT convert the content into MCQs (A/B/C/D).',
            'If a page shows Questions and Answers, put each Question in section.heading and its exact Answer text in section.summary / section.bulletPoints.',
            'If a page has an introductory heading/definition at the top, place it in title/overview or the first section without changing the author wording.',
            'If overview or examTip is not explicitly written on the page, return an empty string "" for that field so only the image content appears in preview and PDF.',
            getLanguageInstruction(languageHint),
          ]
            .filter(Boolean)
            .join('\n')
        : [
            `Create clean, classroom-ready ${categoryLabel} content for the requested topic/question (NO MCQs, NO A/B/C/D options).`,
            noteCategory === 'long_qa'
              ? 'Structure it as a detailed Long Question & Answer with clear sub-headings, thorough explanation paragraphs, key points, formula/facts if relevant, and examples.'
              : noteCategory === 'short_qa'
              ? 'Structure it as crisp, high-scoring Short Questions & Answers or concise exam points.'
              : 'Organize the theory clearly into logical headings, definitions, bullet points, formulas, and examples.',
            getLanguageInstruction(languageHint),
            topicPrompt ? `Topic / Question: ${topicPrompt}` : '',
          ]
            .filter(Boolean)
            .join('\n');

    const notesResult = await generateWithFastFallback({
      hasImages: images.length > 0,
      run: async (model, thinkingLevel) => {
        const response = await ai.models.generateContent({
          model,
          contents: {
            parts: [...imageParts, { text: notesPrompt }],
          },
          config: {
            thinkingConfig: { thinkingLevel },
            systemInstruction:
              images.length > 0
                ? 'You are an ultra-accurate Indian DTP typist and transcriber. When given notebook/book photos, strictly follow any user filter instruction first, and preserve the exact written words, questions, answers, theory paragraphs, headings, and formulas faithfully for slides and printable PDF without adding unrequested filler or MCQs.'
                : 'You are a senior Indian school/coaching subject teacher and DTP editor writing clear Theory, Long Question-Answer, and Short Question-Answer study material (never MCQs).',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Main heading or topic title from the page/prompt.' },
                subject: { type: Type.STRING, description: 'Subject, chapter, or Q&A label.' },
                overview: {
                  type: Type.STRING,
                  description:
                    'Top introductory text if explicitly present on the image or prompt overview; otherwise empty string "".',
                },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      bulletPoints: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      keyFormulaOrFact: { type: Type.STRING },
                      example: { type: Type.STRING },
                    },
                    required: ['heading', 'summary', 'bulletPoints'],
                  },
                },
                examTip: {
                  type: Type.STRING,
                  description: 'Note/Tip only if written on the page or requested; otherwise empty string "".',
                },
              },
              required: ['title', 'subject', 'overview', 'sections'],
            },
          },
        });

        const rawText = (response.text || '').trim();
        const parsed = parseModelJson<RawNotesPayload>(rawText);
        const rawSections = Array.isArray(parsed.sections) ? parsed.sections : [];
        const baseTs = Date.now();
        const sections = rawSections
          .slice(0, 40)
          .map((sec, idx) => {
            const s = (sec || {}) as RawNoteSection;
            const heading = cleanStr(s.heading, 400);
            const summary = cleanParagraph(s.summary, 5000);
            const bullets = Array.isArray(s.bulletPoints)
              ? s.bulletPoints
                  .slice(0, 30)
                  .map((b) => cleanStr(b, 900))
                  .filter(Boolean)
              : [];
            if (!heading && !summary && bullets.length === 0) return null;
            return {
              id: `sec-${baseTs}-${idx + 1}`,
              heading: heading || `Section ${idx + 1}`,
              summary,
              bulletPoints: bullets,
              keyFormulaOrFact: cleanStr(s.keyFormulaOrFact, 800),
              example: cleanStr(s.example, 1000),
            };
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);

        const cleanOverview = cleanParagraph(parsed.overview, 3000);
        if (sections.length === 0 && !cleanOverview) {
          throw new Error('Empty JSON notes payload from AI');
        }
        return { parsed, sections, cleanOverview, baseTs };
      },
    }).catch((err) => {
      if (err instanceof Error && err.message.includes('Empty JSON notes payload')) {
        return null;
      }
      throw err;
    });

    if (!notesResult) {
      res.status(422).json({
        error: 'Image ya text se content read nahi ho paya. Photo thodi aur clear upload karein ya topic likhein.',
      });
      return;
    }

    const { parsed, sections, cleanOverview, baseTs } = notesResult;
    chargeFreeQuota();
    res.json({
      note: {
        id: `topic-${baseTs}`,
        title: cleanStr(parsed.title, 200) || topicPrompt || categoryLabel,
        subject: cleanStr(parsed.subject, 140) || categoryLabel,
        overview: cleanOverview,
        sections,
        examTip: cleanStr(parsed.examTip, 600),
      },
    });
  } catch (err) {
    console.error('Extract API error:', err);
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 500;
    const rawMsg = err instanceof Error ? err.message : String(err);

    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'AI quota abhi busy/exceeded hai. Thodi der baad try karein ya API quota check karein.',
      });
      return;
    }
    if (status === 503 || rawMsg.includes('UNAVAILABLE')) {
      res.status(503).json({
        error: 'AI server par abhi zyada load hai. 5 second ruk kar dubara Generate dabayein.',
      });
      return;
    }
    if (
      status === 401 ||
      status === 403 ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED')
    ) {
      res.status(403).json({
        error: 'Gemini API key permission issue. Settings > Secrets (ya Render Environment Variables) me GEMINI_API_KEY check karein.',
      });
      return;
    }
    if (rawMsg.toLowerCase().includes('timed out')) {
      res.status(504).json({
        error: 'AI response me zyada samay lag gaya. Thoda chhota topic ya kam photos ke saath dubara try karein.',
      });
      return;
    }
    res.status(500).json({
      error: 'Photo/Topic read karne me temporary server error aaya. Dobara try karein.',
    });
  }
}

const VVI_SUBJECT_TYPES: Record<string, string[]> = {
  Physics: ['MCQ', 'Short Question', 'Long Question'],
  Chemistry: ['MCQ', 'Short Question', 'Long Question'],
  Biology: ['MCQ', 'Short Question', 'Long Question'],
  Maths: ['MCQ', 'Short Question', 'Long Question', 'Numerical / Problem'],
  English: ['MCQ', 'Short Question', 'Essay', 'Letter', 'Application'],
  Hindi: ['MCQ', 'Short Question', 'Nibandh', 'Patra', 'Kahani'],
  Urdu: ['MCQ', 'Short Question', 'Mazmoon (Essay)', 'Khat (Letter)', 'Tarjuma (Translation)'],
  SST: ['MCQ', 'Short Question', 'Long Question', 'Map Work'],
  Sanskrit: ['MCQ', 'Short Question', 'Long Question', 'Anuvad'],
};

function parseMarkValue(marksText: string): number {
  const m = marksText.match(/\d+/);
  return m ? Number(m[0]) : 1;
}

function getDefaultMarksForType(qType: string, board: string): string {
  const lower = qType.toLowerCase();
  if (lower === 'mcq') return '1 Mark';
  if (lower.includes('short')) return board === 'CBSE' ? '2 Marks' : '2 Marks';
  if (lower.includes('long')) return '5 Marks';
  if (lower.includes('numerical')) return '3 Marks';
  if (lower.includes('essay') || lower.includes('nibandh') || lower.includes('mazmoon')) {
    return board === 'Bihar Board' ? '10 Marks' : '5 Marks';
  }
  if (lower.includes('letter') || lower.includes('application') || lower.includes('patra') || lower.includes('khat') || lower.includes('kahani')) {
    return '5 Marks';
  }
  if (lower.includes('map')) return '5 Marks';
  if (lower.includes('anuvad') || lower.includes('tarjuma')) return '4 Marks';
  return '2 Marks';
}

function normalizeChancePercent(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 90;
  return Math.max(86, Math.min(98, Math.round(num)));
}

function getVviLanguageRule(subject: string, board: string, medium: string): string {
  if (subject === 'Urdu') {
    return 'CRITICAL SCRIPT RULE: Write ALL Urdu questions and MCQ options in pure authentic Urdu Perso-Arabic script (اردو نستعلیق / UTF-8 Urdu characters). Keep marks ("1 Mark", "2 Marks", "5 Marks") in English and write reason2027 as 1 crisp Hinglish line (Roman script, e.g. "Is topic se pichle 2 saal se sawal nahi aaya, 2027 me pakka aane ka chance hai").';
  }
  if (subject === 'Hindi') {
    return 'CRITICAL SCRIPT RULE: Write ALL Hindi questions (including MCQ, Short Question, Nibandh, Patra, Kahani) in pure natural Hindi Devanagari script. Write reason2027 as 1 crisp Hinglish line (e.g. "Ye har 2 saal me repeat hota hai aur high-weightage topic hai").';
  }
  if (subject === 'Sanskrit') {
    return 'CRITICAL SCRIPT RULE: Write Sanskrit questions, shloka prompts, vyakaran, and Anuvad sentences in authentic Sanskrit Devanagari (mixing Hindi instructions for Anuvad/Long/Short questions just like official BSEB/CBSE Sanskrit question papers). Write reason2027 as 1 crisp Hinglish line.';
  }
  if (subject === 'English') {
    return 'CRITICAL SCRIPT RULE: Write ALL questions, essays, letters, applications, and MCQ options in crisp academic English. Write reason2027 as 1 crisp Hinglish line (e.g. "Is topic se pichle 2 saal se question nahi aaya, 2027 me aane ka high chance hai").';
  }
  if (medium === 'hindi') {
    return `Write ALL questions and MCQ options in pure Hindi (Devanagari script) matching ${board} Hindi-medium exam papers. Write reason2027 as 1 crisp Hinglish line.`;
  }
  if (medium === 'english') {
    return `Write ALL questions and MCQ options in crisp academic English matching ${board} English-medium exam papers. Write reason2027 as 1 crisp Hinglish line.`;
  }
  if (medium === 'bilingual') {
    return `Write questions clearly in Bilingual format (English + Hindi in brackets/next line) or standard ${board} exam terminology. Write reason2027 as 1 crisp Hinglish line.`;
  }
  return board === 'Bihar Board'
    ? 'For Bihar Board (BSEB), write questions in crisp Hindi (Devanagari) with key scientific/math terms in English brackets where standard in BSEB exams. Write reason2027 as 1 crisp Hinglish line.'
    : 'For CBSE (NCERT), write questions in crisp academic English matching latest CBSE Board sample & PYQ papers. Write reason2027 as 1 crisp Hinglish line.';
}

async function handleGenerateVviQuestions(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  if (!checkRateLimit(ip)) {
    res.status(429).json({
      error: 'Bahut zyada requests aayi hain. Kripya 1-2 minute baad dobara koshish karein.',
    });
    return;
  }

  const serverCfg = await fetchServerAppConfig();
  if (!serverCfg.vviStudioEnabled) {
    res.status(403).json({
      error: 'Board VVI / PYQ Section abhi Admin dwara band kiya gaya hai.',
    });
    return;
  }

  const authUser: VerifiedFirebaseUser | null = await verifyFirebaseIdToken(
    req.headers.authorization
  );
  let entitlement: UserEntitlement | null = null;
  let lockedUid: string | null = null;

  if (serverCfg.vviProRequired) {
    if (!authUser) {
      res.status(401).json({
        error: 'Board VVI / PYQ chalane ke liye pehle Google Account se Sign In karein.',
      });
      return;
    }
    if (vviInFlightUids.has(authUser.uid)) {
      res.status(429).json({
        error: 'Aapka ek VVI paper pehle se generate ho raha hai. Kripya intezar karein.',
      });
      return;
    }
    try {
      entitlement = await fetchUserEntitlementServer(authUser.uid, authUser.idToken);
    } catch {
      res.status(503).json({
        error: 'Account credits verify karne me temporary dikkat aayi. Dubara try karein.',
      });
      return;
    }
    if (!entitlement.exists || entitlement.vviCredits < 1) {
      res.status(403).json({
        error:
          'Aapke account me VVI Subject Credit nahi bacha hai. Kripya ₹29 (1 Subject) ya ₹99 (5+1 Free) Pro Plan lein.',
      });
      return;
    }
    vviInFlightUids.add(authUser.uid);
    lockedUid = authUser.uid;
  }

  const ai = getGenAiClient();
  if (!ai) {
    if (lockedUid) vviInFlightUids.delete(lockedUid);
    res.status(503).json({
      error: 'AI service key configure nahi hai. Settings > Secrets panel me GEMINI_API_KEY check karein.',
    });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const board = body.board === 'CBSE' ? 'CBSE' : 'Bihar Board';
  const rawClass = String(body.classLevel || '10').trim();
  const classLevel = ['9', '10', '11', '12'].includes(rawClass) ? rawClass : '10';
  const rawSubject = cleanStr(body.subject, 30);
  const subject = Object.prototype.hasOwnProperty.call(VVI_SUBJECT_TYPES, rawSubject)
    ? rawSubject
    : 'Physics';
  const allowedTypes = VVI_SUBJECT_TYPES[subject];

  const isAllChapters = Boolean(body.isAllChapters);
  const chapterInput = cleanStr(body.chapter, 160);
  const chapterLabel =
    isAllChapters || !chapterInput ? 'All Chapters (Complete Syllabus)' : chapterInput;

  const rawCount = Number(body.count);
  const count = Number.isFinite(rawCount)
    ? Math.max(1, Math.min(50, Math.round(rawCount)))
    : 10;

  const requestedTypesRaw = Array.isArray(body.questionTypes) ? body.questionTypes : [];
  const validSelectedTypes = requestedTypesRaw
    .map((t) => cleanStr(t, 40))
    .filter((t) => allowedTypes.includes(t));
  const selectedTypes = validSelectedTypes.length > 0 ? validSelectedTypes : allowedTypes;

  const mediumRaw = cleanStr(body.medium, 20).toLowerCase();
  const medium = ['auto', 'english', 'hindi', 'bilingual'].includes(mediumRaw) ? mediumRaw : 'auto';

  const excludeRaw = Array.isArray(body.excludeQuestions) ? body.excludeQuestions : [];
  const excludeList = excludeRaw
    .map((s) => cleanStr(s, 140))
    .filter(Boolean)
    .slice(-30);

  const variationSeed = cleanStr(body.variationSeed, 40) || String(Date.now());

  const promptText = [
    `Generate EXACTLY ${count} High-Probability Questions predicted to appear in the 2027 ${board} Board Exam — QUESTIONS ONLY, NO ANSWERS!`,
    'SINGLE STRICT RULE — 2027 BOARD EXAM (>85% CHANCE ONLY):',
    'Select ONLY questions that have MORE THAN 85% probability (chancePercent between 86 and 98) of appearing in the 2027 Board Exam. It does NOT matter whether a question was asked previously or is newly framed from a high-probability topic — DO NOT include any low-chance or 50-50 filler question!',
    '',
    'TARGET EXAM SPECIFICATION:',
    `- Board: ${board}`,
    `- Class: Class ${classLevel}`,
    `- Subject: ${subject}`,
    `- Chapter Scope: ${chapterLabel}`,
    `- Allowed Question Types (ONLY pick from these): ${selectedTypes.join(', ')}`,
    `- Variation Seed / Fresh Set ID: ${variationSeed}`,
    '',
    'HOW TO SELECT EACH QUESTION (4-POINT ANALYSIS):',
    `1. Analyze the last 5–7 years PYQ Pattern of ${board} Class ${classLevel} ${subject} (2019–2026 trends).`,
    '2. Give top priority to Chapters / Topics that have NOT been asked in the last 2–3 years (due for 2027).',
    '3. Give top priority to the highest-weightage core topics in the official Board syllabus.',
    '4. Study what question patterns/formats the Board repeats every year or alternate year.',
    '',
    'OUTPUT FIELDS FOR EVERY QUESTION:',
    `- \`questionType\`: MUST match one of [${selectedTypes.join(', ')}] (distribute proportionally across selected types).`,
    `- \`marks\`: Official ${board} marks string ("1 Mark" for MCQ, "2 Marks", "3 Marks", "5 Marks", etc.).`,
    '- `chancePercent`: Integer strictly between 86 and 98 (representing >85% chance in 2027 Board Exam).',
    '- `reason2027`: Crisp 1-line Hinglish reason explaining WHY this question has high chance in 2027 (e.g., "Is topic se pichle 2 saal se question nahi aaya, is baar pakka aane ka chance hai" or "Ye har 2 saal me repeat hota hai aur high-weightage topic hai").',
    '- `questionText`: Clean, complete Board exam question (WITHOUT "Q1." prefix). For Essay/Nibandh/Mazmoon/Letter/Application/Patra/Khat/Kahani/Map Work/Anuvad/Tarjuma, write realistic Board prompts.',
    '- `optionA`, `optionB`, `optionC`, `optionD`: Fill ALL 4 realistic exam options ONLY when `questionType === "MCQ"` (WITHOUT "(A)" prefixes). Leave empty "" for ALL non-MCQ types.',
    '- STRICT NO-ANSWER RULE: DO NOT include answers, solutions, hints, or correctOption anywhere.',
    '- Output clean Unicode math/chemistry symbols (² ³ ₀ ₁ ₂ √ × ÷ ± ≤ ≥ ≠ ≈ → ⇌ π θ °) — NEVER output raw LaTeX ($...$, \\frac, \\sqrt).',
    getVviLanguageRule(subject, board, medium),
    excludeList.length > 0
      ? `FRESHNESS RULE (DO NOT REPEAT): Generate DIFFERENT >85%-chance 2027 questions from these previously generated questions:\n- ${excludeList.join('\n- ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction = `You are a Chief Board Paper Forecaster & 7-Year PYQ Analyst for 2027 ${board} Board Exams (Class ${classLevel} ${subject}). Your ONLY rule: select strictly high-probability (>85% chance, 86–98%) 2027 Board Exam questions by analyzing 5–7 year PYQ trends, 2–3 year missing/due topics, highest-weightage syllabus chapters, and annual repeat patterns. Never include low-chance or 50-50 questions, and NEVER include answers.`;

  const timeoutMs = count > 25 ? 36000 : 26000;
  const attempts: Array<{ model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'; thinkingLevel: ThinkingLevel; backoffMs: number }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, backoffMs: 600 },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, backoffMs: 900 },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, backoffMs: 0 },
  ];

  const releaseLock = () => {
    if (lockedUid) {
      vviInFlightUids.delete(lockedUid);
      lockedUid = null;
    }
  };
  req.on('close', () => {
    if (!res.writableEnded) {
      releaseLock();
    }
  });

  try {
    let baseTs = Date.now();
    let normalizedQuestions: Array<{
      id: string;
      questionNumber: number;
      questionType: string;
      questionText: string;
      options?: { A: string; B: string; C: string; D: string };
      marks: string;
      chancePercent: number;
      chanceLabel: string;
      reason2027: string;
      topicTag: string;
    }> = [];
    let lastError: unknown;

    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      try {
        const result = await withTimeout(
          ai.models.generateContent({
            model: attempt.model,
            contents: promptText,
            config: {
              thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        questionType: {
                          type: Type.STRING,
                          enum: selectedTypes,
                        },
                        questionText: { type: Type.STRING },
                        optionA: { type: Type.STRING },
                        optionB: { type: Type.STRING },
                        optionC: { type: Type.STRING },
                        optionD: { type: Type.STRING },
                        marks: { type: Type.STRING },
                        chancePercent: {
                          type: Type.INTEGER,
                          description: 'Integer probability between 86 and 98 (>85% chance for 2027 Board Exam).',
                        },
                        reason2027: {
                          type: Type.STRING,
                          description: 'Crisp 1-line Hinglish reason why this question will come in 2027.',
                        },
                        topicTag: { type: Type.STRING },
                      },
                      required: [
                        'questionType',
                        'questionText',
                        'marks',
                        'chancePercent',
                        'reason2027',
                      ],
                    },
                  },
                },
                required: ['questions'],
              },
            },
          }),
          timeoutMs,
          attempt.model
        );
        const responseText = (result.text || '').trim();
        if (!responseText) {
          throw new Error('Empty AI response');
        }
        const parsed = parseModelJson<{ questions?: unknown }>(responseText);
        const rawList = Array.isArray(parsed.questions) ? parsed.questions : [];
        baseTs = Date.now();
        const mapped = rawList
          .slice(0, count)
          .map((item, idx) => {
            const row = (item || {}) as Record<string, unknown>;
            const rawType = cleanStr(row.questionType, 40);
            const qType =
              selectedTypes.find((t) => t.toLowerCase() === rawType.toLowerCase()) ||
              selectedTypes[idx % selectedTypes.length];

            const qText = normalizeMathUnicode(
              cleanParagraph(row.questionText, 1800).replace(/^Q\s*\d+[\.\:\)\-]\s*/i, '')
            );
            if (!qText) return null;

            const isMcq = qType === 'MCQ';
            const optA = isMcq
              ? stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionA, 320)), 'A')
              : '';
            const optB = isMcq
              ? stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionB, 320)), 'B')
              : '';
            const optC = isMcq
              ? stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionC, 320)), 'C')
              : '';
            const optD = isMcq
              ? stripOptionLabelPrefix(normalizeMathUnicode(cleanStr(row.optionD, 320)), 'D')
              : '';

            const finalType = isMcq && (!optA || !optB) ? (selectedTypes.find((t) => t !== 'MCQ') || 'Short Question') : qType;
            const marks = cleanStr(row.marks, 30) || getDefaultMarksForType(finalType, board);
            const chancePercent = normalizeChancePercent(row.chancePercent);
            const chanceLabel = `2027 me Aane ka Chance: ${chancePercent}%`;
            const reason2027 =
              cleanStr(row.reason2027, 240) ||
              'Syllabus ke high-weightage aur 2–3 saal ke repeat pattern ke hisab se 2027 me aane ka strong chance hai.';
            const topicTag = cleanStr(row.topicTag, 60);

            return {
              id: `vvi-${baseTs}-${idx + 1}`,
              questionNumber: idx + 1,
              questionType: finalType,
              questionText: qText,
              ...(finalType === 'MCQ'
                ? {
                    options: {
                      A: optA,
                      B: optB,
                      C: optC || 'None of these',
                      D: optD || 'All of these',
                    },
                  }
                : {}),
              marks,
              chancePercent,
              chanceLabel,
              reason2027,
              topicTag,
            };
          })
          .filter((q): q is NonNullable<typeof q> => q !== null)
          .map((q, idx) => ({ ...q, questionNumber: idx + 1 }));

        if (mapped.length === 0) {
          throw new Error('Empty JSON VVI list from AI');
        }
        normalizedQuestions = mapped;
        break;
      } catch (err) {
        lastError = err;
        const status =
          typeof err === 'object' && err !== null && 'status' in err
            ? Number((err as { status?: unknown }).status)
            : 0;
        if (i === attempts.length - 1 || status === 401 || status === 403 || !isTransientAiError(err)) {
          throw err;
        }
        if (attempt.backoffMs > 0) {
          await sleep(attempt.backoffMs);
        }
      }
    }

    if (normalizedQuestions.length === 0) {
      if (lastError) {
        throw lastError;
      }
      res.status(422).json({
        error: 'Board VVI questions generate nahi ho paye. Kripya dubara Generate click karein.',
      });
      return;
    }

    const totalMarkSum = normalizedQuestions.reduce(
      (sum, q) => sum + parseMarkValue(q.marks),
      0
    );

    const generatedPaper = {
      id: `vvi-paper-${baseTs}`,
      board,
      classLevel,
      subject,
      chapterLabel,
      isAllChapters,
      totalMarks: `${totalMarkSum} Marks`,
      medium,
      questions: normalizedQuestions,
      generatedAtIso: new Date().toISOString(),
    };

    if (serverCfg.vviProRequired && authUser && entitlement) {
      const savedHistory = await commitVviHistoryAndConsumeCreditServer({
        uid: authUser.uid,
        idToken: authUser.idToken,
        currentCredits: entitlement.vviCredits,
        userUpdateTime: entitlement.updateTime,
        paper: generatedPaper,
      });
      res.json({
        paper: savedHistory.paper,
        savedHistory,
      });
      return;
    }

    res.json({
      paper: generatedPaper,
    });
  } catch (err) {
    console.error('Board VVI API error:', err);
    if (res.headersSent) return;
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 500;
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (status === 429 || rawMsg.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'AI quota abhi busy/exceeded hai. Thodi der baad try karein.',
      });
      return;
    }
    if (status === 503 || rawMsg.includes('UNAVAILABLE')) {
      res.status(503).json({
        error: 'AI server par abhi zyada load hai. 5 second ruk kar dubara Generate dabayein.',
      });
      return;
    }
    if (
      status === 401 ||
      status === 403 ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED')
    ) {
      res.status(403).json({
        error: 'Gemini API key permission issue. Settings > Secrets (ya Render Environment Variables) me GEMINI_API_KEY check karein.',
      });
      return;
    }
    res.status(500).json({
      error: 'Board VVI questions generate karne me temporary error aaya. Dubara try karein.',
    });
  } finally {
    releaseLock();
  }
}

const FIXED_OG_URL = 'https://quizpatra.onrender.com/';
const FIXED_OG_IMAGE_URL = 'https://quizpatra.onrender.com/og-image.jpg';

interface LiveSharePreviewConfig {
  shareTitle: string;
  shareDescription: string;
}

async function getLiveSharePreviewConfig(forceRefresh = false): Promise<LiveSharePreviewConfig> {
  const cfg = await fetchServerAppConfig(forceRefresh);
  return {
    shareTitle: cfg.shareTitle,
    shareDescription: cfg.shareDescription,
  };
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectShareMetaIntoHtml(
  html: string,
  _req: Request,
  cfg: LiveSharePreviewConfig
): string {
  const safeTitle = escapeHtmlAttr(cfg.shareTitle);
  const safeDesc = escapeHtmlAttr(cfg.shareDescription);
  const safeUrl = escapeHtmlAttr(FIXED_OG_URL);
  const safeImg = escapeHtmlAttr(FIXED_OG_IMAGE_URL);

  let out = html;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);

  const replaceOrInsertMeta = (attrName: 'name' | 'property', key: string, content: string) => {
    const pattern = new RegExp(`<meta\\s+${attrName}=["']${key}["'][^>]*>`, 'i');
    const tag = `<meta ${attrName}="${key}" content="${content}" />`;
    if (pattern.test(out)) {
      out = out.replace(pattern, tag);
    } else {
      out = out.replace('</head>', `    ${tag}\n  </head>`);
    }
  };

  replaceOrInsertMeta('name', 'description', safeDesc);
  replaceOrInsertMeta('property', 'og:type', 'website');
  replaceOrInsertMeta('property', 'og:url', safeUrl);
  replaceOrInsertMeta('property', 'og:title', safeTitle);
  replaceOrInsertMeta('property', 'og:description', safeDesc);
  replaceOrInsertMeta('property', 'og:image', safeImg);
  replaceOrInsertMeta('property', 'og:image:width', '1200');
  replaceOrInsertMeta('property', 'og:image:height', '630');
  replaceOrInsertMeta('property', 'og:image:type', 'image/jpeg');
  replaceOrInsertMeta('name', 'twitter:card', 'summary_large_image');
  replaceOrInsertMeta('name', 'twitter:title', safeTitle);
  replaceOrInsertMeta('name', 'twitter:description', safeDesc);
  replaceOrInsertMeta('name', 'twitter:image', safeImg);

  return out;
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
      const origin = req.headers.origin;
      if (typeof origin === 'string' && origin.trim()) {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '')
            .split(',')[0]
            .trim()
            .toLowerCase();
          if (reqHost && originHost !== reqHost) {
            res.status(403).json({ error: 'Cross-origin API request blocked.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
      }
    }
    next();
  });

  app.use(express.json({ limit: '40mb' }));

  app.post('/api/extract-from-images', handleExtractFromImages);
  app.post('/api/generate-vvi-questions', handleGenerateVviQuestions);

  app.post('/api/share-preview-refresh', async (req: Request, res: Response) => {
    const authUser = await verifyFirebaseIdToken(req.headers.authorization);
    if (!isAdminVerifiedUser(authUser)) {
      res.status(403).json({ error: 'Admin verification required.' });
      return;
    }
    await getLiveSharePreviewConfig(true);
    res.json({ ok: true });
  });

  const handleServeShareImage = (_req: Request, res: Response) => {
    const candidates = [
      path.resolve(__dirname, 'public', 'og-image.jpg'),
      path.resolve(__dirname, 'dist', 'og-image.jpg'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const buf = fs.readFileSync(candidate);
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(buf);
        return;
      }
    }
    res.status(404).send('Share preview image not found.');
  };

  app.get('/og-image.jpg', handleServeShareImage);
  app.get('/api/share-image.jpg', handleServeShareImage);
  app.get('/api/share-image', handleServeShareImage);

  app.post('/api/export-pdf', async (req: Request, res: Response) => {
    try {
      const ip = getClientIp(req);
      const body = (req.body || {}) as {
        doc?: VectorPdfDocumentData;
        appConfig?: VectorAppConfig;
        isProActive?: boolean;
        maxAllowedPages?: number;
      };
      if (!body.doc || !Array.isArray(body.doc.blocks)) {
        res.status(400).json({ error: 'Invalid PDF document payload.' });
        return;
      }

      const [serverCfg, authUser] = await Promise.all([
        fetchServerAppConfig(),
        verifyFirebaseIdToken(req.headers.authorization),
      ]);
      let entitlement: UserEntitlement | null = null;
      if (authUser) {
        try {
          entitlement = await fetchUserEntitlementServer(authUser.uid, authUser.idToken);
        } catch {
          entitlement = null;
        }
      }

      let serverIsProActive = Boolean(entitlement?.isProActive);
      const isVviDocument = body.doc.mcqMode === 'vvi_no_answer';
      if (isVviDocument) {
        if (!serverCfg.vviProRequired) {
          serverIsProActive = true;
        } else if (authUser && entitlement) {
          const hasVviAccess =
            entitlement.isProActive ||
            entitlement.vviCredits > 0 ||
            (await hasUserVviHistoryServer(authUser.uid, authUser.idToken));
          if (!hasVviAccess) {
            res.status(403).json({ error: 'Board VVI PDF download ke liye VVI Pro Plan zaroori hai.' });
            return;
          }
          serverIsProActive = true;
        } else {
          res.status(401).json({ error: 'Board VVI PDF download ke liye Google Sign In zaroori hai.' });
          return;
        }
      }

      const effectiveAppConfig: VectorAppConfig = serverIsProActive
        ? {}
        : {
            watermarkText: serverCfg.watermarkText,
            watermarkLogoUrl: serverCfg.watermarkLogoUrl,
          };

      const { buffer: pdfBuffer, pageCount } = await buildVectorPdfResult({
        doc: body.doc,
        appConfig: effectiveAppConfig,
        isProActive: serverIsProActive,
      });

      if (!serverIsProActive) {
        const dailyPdfLimit = Math.max(1, Math.min(50, serverCfg.freePdfDailyPageLimit || 3));
        const quotaKey = authUser ? `uid:${authUser.uid}` : `ip:${ip}`;
        const usedOnServer = getDailyMapCount(freePdfPagesByKey, quotaKey);
        const serverRemaining = Math.max(0, dailyPdfLimit - usedOnServer);
        const clientMax =
          typeof body.maxAllowedPages === 'number' && Number.isFinite(body.maxAllowedPages)
            ? Math.max(0, Math.floor(body.maxAllowedPages))
            : dailyPdfLimit;
        const maxAllowed = Math.min(serverRemaining, clientMax);

        if (pageCount > maxAllowed) {
          const errorMsg =
            maxAllowed <= 0
              ? `Aaj ke ${dailyPdfLimit}/${dailyPdfLimit} Free PDF pages poore ho gaye hain. Kal dobara ${dailyPdfLimit} pages milenge ya unlimited PDF pages ke liye Pro Plan lein.`
              : maxAllowed >= dailyPdfLimit
              ? `Free Plan me daily sirf ${dailyPdfLimit} PDF pages hi free hain (is PDF me ${pageCount} pages hain). Unlimited pages ke liye Pro Plan lein.`
              : `Aaj sirf ${maxAllowed}/${dailyPdfLimit} Free PDF page bacha hai, jabki is PDF me ${pageCount} pages hain. Unlimited pages ke liye Pro Plan lein.`;
          res.status(403).json({
            code: 'FREE_PDF_PAGE_LIMIT',
            pageCount,
            maxAllowedPages: maxAllowed,
            dailyLimit: dailyPdfLimit,
            error: errorMsg,
          });
          return;
        }

        addDailyMapCount(freePdfPagesByKey, quotaKey, pageCount);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.setHeader('X-PDF-Page-Count', String(pageCount));
      res.setHeader('Access-Control-Expose-Headers', 'X-PDF-Page-Count');
      res.send(pdfBuffer);
    } catch (err) {
      console.error('Vector PDF export error:', err);
      res.status(500).json({ error: 'Vector PDF export failed.' });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.too.large'
    ) {
      res.status(413).json({
        error: 'Images ka size bahut bada hai. Ek baar me 1-5 clear photos upload karein.',
      });
      return;
    }
    next(err);
  });

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(async (req: Request, res: Response, next: NextFunction) => {
      const reqPath = req.path || '/';
      if (
        req.method !== 'GET' ||
        reqPath.startsWith('/api/') ||
        reqPath.startsWith('/@') ||
        reqPath.startsWith('/src/') ||
        reqPath.startsWith('/node_modules/') ||
        Boolean(path.extname(reqPath))
      ) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        const shareCfg = await getLiveSharePreviewConfig();
        const finalHtml = injectShareMetaIntoHtml(transformed, req, shareCfg);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(finalHtml);
      } catch (e) {
        next(e);
      }
    });
    app.use(vite.middlewares);
  } else {
    app.use('/api', (_req: Request, res: Response) => {
      res.status(404).json({ error: 'API route not found.' });
    });
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.use(async (req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        const rawHtml = fs.readFileSync(indexHtml, 'utf8');
        const shareCfg = await getLiveSharePreviewConfig();
        const finalHtml = injectShareMetaIntoHtml(rawHtml, req, shareCfg);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(finalHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`QuizPatra server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
