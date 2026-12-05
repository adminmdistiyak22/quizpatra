import React, { useRef, useState } from 'react';
import {
  Camera,
  Download,
  History,
  ImagePlus,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DEFAULT_APP_CONFIG } from '../constants/themes';
import {
  AppConfig,
  SolvedQuestionItem,
  SolvedQuestionResult,
  StudioSettings,
} from '../types';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import { buildMeraQuestionPdfFileName } from '../utils/pdfFileName';
import { resolveA4Palette } from '../utils/themePalette';
import {
  ExtendedPdfDocumentData,
  generateVectorPDF,
} from '../utils/vectorPdfClient';
import { SafeDiagramViewer } from './SafeDiagramViewer';

interface QuestionSolverStudioProps {
  appConfig?: AppConfig;
  studioSettings?: StudioSettings;
  isProActive?: boolean;
  onTrackExport?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const SOLVER_SUBJECT_HINTS = [
  'Auto Detect',
  'Physics',
  'Chemistry',
  'Biology',
  'Maths',
  'Hindi',
  'English',
  'Urdu',
  'SST',
  'Sanskrit',
] as const;

const ARABIC_URDU_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

function isUrduContent(subject: string, textParts: string[]): boolean {
  if (subject.trim().toLowerCase() === 'urdu') return true;
  return textParts.some((t) => ARABIC_URDU_REGEX.test(t || ''));
}

function getSolvedItems(result: SolvedQuestionResult): SolvedQuestionItem[] {
  if (Array.isArray(result.items) && result.items.length > 0) {
    return result.items;
  }
  return [
    {
      id: `${result.id}-item-1`,
      questionNumber: 1,
      detectedSubject: result.detectedSubject,
      questionSummary: result.questionSummary,
      answer: result.answer,
    },
  ];
}

export const QuestionSolverStudio: React.FC<QuestionSolverStudioProps> = ({
  appConfig = DEFAULT_APP_CONFIG,
  studioSettings,
  isProActive = true,
  onTrackExport,
  onNotify,
}) => {
  const [subjectHint, setSubjectHint] = useState<string>('Auto Detect');
  const [questionText, setQuestionText] = useState<string>('');
  const [images, setImages] = useState<string[]>([]);
  const [solving, setSolving] = useState<boolean>(false);
  const [result, setResult] = useState<SolvedQuestionResult | null>(null);
  const [recentList, setRecentList] = useState<SolvedQuestionResult[]>([]);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const addImageFiles = async (files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) {
      onNotify('error', 'Kripya sirf valid image file (JPG, PNG, WEBP) select karein.');
      return;
    }

    try {
      const compressed = await Promise.all(
        incoming.map((file) => compressImageDataUrl(file, 1200, 220000))
      );
      setImages((prev) => [...prev, ...compressed]);
    } catch {
      onNotify('error', 'Image process karne me problem aayi. Dusri photo try karein.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await addImageFiles(files);
    }
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      await addImageFiles(pastedImages);
    }
  };

  const handleRemoveImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleClear = () => {
    setQuestionText('');
    setImages([]);
    setResult(null);
  };

  const handleSolve = async () => {
    const trimmed = questionText.trim();
    if (trimmed.length < 2 && images.length === 0) {
      onNotify('error', 'Kripya Question paste karein ya Question ki Photo upload karein.');
      return;
    }

    setSolving(true);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 150000);

      const res = await fetch('/api/solve-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionText: trimmed,
          subjectHint,
          images,
        }),
        signal: controller.signal,
      }).finally(() => window.clearTimeout(timer));

      const rawText = await res.text();
      let data: { error?: string; result?: SolvedQuestionResult } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = {};
      }

      if (!res.ok || !data.result) {
        if (
          res.status === 404 ||
          res.status === 405 ||
          rawText.trim().startsWith('<!doctype') ||
          rawText.trim().startsWith('<html')
        ) {
          throw new Error(
            'Backend API server active nahi hai (Static hosting par AI features nahi chalte). Render par Web Service deploy karein aur GEMINI_API_KEY set karein.'
          );
        }
        throw new Error(data.error || `Server error (${res.status}). Dubara koshish karein.`);
      }

      const solvedItems = getSolvedItems(data.result);
      setResult(data.result);
      setRecentList((prev) => [data.result!, ...prev.filter((r) => r.id !== data.result!.id)].slice(0, 6));
      onNotify(
        'success',
        solvedItems.length > 1
          ? `${solvedItems.length} Questions ke sahi & short answers taiyar hain.`
          : 'Sahi & short answer taiyar hai.'
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request timeout ho gayi. Kripya dubara try karein.'
          : err instanceof Error
          ? err.message
          : 'Answer nikalne me problem aayi.';
      onNotify('error', msg);
    } finally {
      setSolving(false);
    }
  };

  const handleDownloadPdf = async (item: SolvedQuestionResult) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(item.id);
    try {
      const solvedItems = getSolvedItems(item);
      const isUrdu = solvedItems.some((qItem) =>
        isUrduContent(qItem.detectedSubject || item.detectedSubject, [
          qItem.questionSummary,
          qItem.answer.kyaHai,
          ...qItem.answer.kaiseHotaHai,
          qItem.answer.exampleOrFormula,
        ])
      );
      const themeId = studioSettings?.themeId || 'clean-paper';
      const colorTheme = 'indigo' as const;
      const doc: ExtendedPdfDocumentData = {
        instituteName: studioSettings?.channelName?.trim() || 'Bihar Board 12th NCERT Verified',
        docTitle: `${item.detectedSubject} — Question & Answer`,
        subtitle: `${solvedItems.length} ${solvedItems.length === 1 ? 'Question' : 'Questions'} · Short & Accurate Answer`,
        batchOrClass: 'Class 12',
        dateText: '',
        timeLimit: '',
        maxMarks: 'NCERT Verified',
        footerText:
          studioSettings?.channelFooter?.trim() || 'Question Paste & Photo Answer Studio',
        logoUrl: isProActive ? studioSettings?.channelLogoUrl || '' : '',
        layoutMode: '1col',
        colorTheme,
        themePresetId: themeId,
        customBrandTheme: studioSettings?.customBrandTheme,
        customPalette: resolveA4Palette(themeId, studioSettings?.customBrandTheme, colorTheme),
        customBgImageUrl: isProActive ? studioSettings?.customBgUrl || '' : '',
        customBgOverlayOpacity: Math.max(
          15,
          Math.min(90, Number(studioSettings?.customBgOverlayOpacity ?? 70))
        ),
        fontSize: 'medium',
        mcqMode: 'vvi_no_answer',
        showQuestionNumbers: false,
        isRtlDocument: isUrdu,
        boardMeta: {
          boardName: 'Bihar Board',
          className: 'Class 12',
          subjectName: item.detectedSubject,
          chapterName: 'Question & Answer',
          totalMarks: `${solvedItems.length} Qs`,
        },
        blocks: solvedItems.map((qItem, idx) => ({
          id: qItem.id || `${item.id}-${idx + 1}`,
          type: 'text' as const,
          heading: `${idx + 1}. ${qItem.questionSummary}`,
          body: '',
          bullets: [],
          callout: '',
          questionTypeLabel: qItem.detectedSubject || item.detectedSubject,
          marks: 'NCERT Verified',
          vviAnswer: qItem.answer,
        })),
      };

      const pdfBlob = await generateVectorPDF({
        doc,
        appConfig,
        isProActive,
      });

      const fileName = buildMeraQuestionPdfFileName(item, { subjectHint });
      const url = URL.createObjectURL(pdfBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);

      onTrackExport?.();
      onNotify('success', 'Question & Answer PDF download ho gaya!');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Answer PDF download karne me problem aayi.';
      onNotify('error', msg);
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const renderSolvedItem = (qItem: SolvedQuestionItem, idx: number, totalCount: number) => {
    const ans = qItem.answer;
    const isUrdu = isUrduContent(qItem.detectedSubject, [
      qItem.questionSummary,
      ans.kyaHai,
      ...ans.kaiseHotaHai,
      ans.exampleOrFormula,
    ]);
    const rawKeyword = (ans.mainKeyword || '').trim();
    const highlightKeyword = (txt: string) => {
      if (!rawKeyword || rawKeyword.length < 2 || !txt) return txt;
      const escapeReg = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const keyRegex = new RegExp(`(${escapeReg(rawKeyword)})`, 'gi');
      const parts = txt.split(keyRegex);
      return parts.map((part, i) => {
        if (part.toLowerCase() !== rawKeyword.toLowerCase()) {
          return <React.Fragment key={i}>{part}</React.Fragment>;
        }
        const prevChar = i > 0 ? parts[i - 1].slice(-1) : '';
        const nextChar = i + 1 < parts.length ? parts[i + 1].charAt(0) : '';
        const touchesWord =
          /[A-Za-z0-9\u0900-\u097f]/.test(prevChar) ||
          /[A-Za-z0-9\u0900-\u097f]/.test(nextChar);
        return touchesWord ? (
          <React.Fragment key={i}>{part}</React.Fragment>
        ) : (
          <mark
            key={i}
            className="bg-yellow-200 text-slate-900 px-1 py-0.5 rounded font-semibold"
          >
            {part}
          </mark>
        );
      });
    };
    const flowingAnswerText = [
      ans.kyaHai,
      ...(Array.isArray(ans.kaiseHotaHai) ? ans.kaiseHotaHai : []),
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(' ');

    return (
      <div
        key={qItem.id || idx}
        className={totalCount > 1 ? 'space-y-2.5 pt-3 first:pt-0 border-t first:border-t-0 border-slate-100 dark:border-slate-800' : 'space-y-3'}
      >
        <div
          dir={isUrdu ? 'rtl' : 'ltr'}
          className={`p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-slate-900 dark:text-slate-100 ${
            isUrdu ? 'font-urdu text-right text-base leading-loose' : 'text-sm font-medium leading-relaxed'
          }`}
        >
          <span className="font-bold text-indigo-700 dark:text-indigo-400 me-1.5">
            {idx + 1}.
          </span>
          {qItem.questionSummary}
        </div>

        <div
          dir={isUrdu ? 'rtl' : 'ltr'}
          className={`rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-4 space-y-2 text-slate-800 ${
            isUrdu ? 'font-urdu text-right text-[16px] leading-loose' : 'text-[14px] leading-relaxed'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-indigo-900 text-xs uppercase tracking-wide">
              {idx + 1}. Answer:
            </span>
          </div>

          {flowingAnswerText && (
            <p className="text-slate-800 leading-relaxed">
              {highlightKeyword(flowingAnswerText)}
            </p>
          )}

          {ans.formulaText && (
            <p className="text-blue-700 font-semibold">
              Formula: {ans.formulaText}
            </p>
          )}

          {ans.exampleText ? (
            <p className="text-emerald-700 font-semibold">
              Example: {ans.exampleText}
            </p>
          ) : !ans.formulaText && ans.exampleOrFormula ? (
            <p className="text-emerald-700 font-semibold">
              {ans.exampleOrFormula}
            </p>
          ) : null}

          {ans.samjhoText && (
            <p className="text-xs text-slate-600 pt-0.5 leading-relaxed">
              <span className="font-bold text-slate-800 me-1">Samjho:</span>
              {ans.samjhoText}
            </p>
          )}

          {ans.needsDiagram && ans.diagramSvg && (
            <SafeDiagramViewer
              svg={ans.diagramSvg}
              title={ans.diagramTitle}
              highlightPart={ans.diagramHighlightPart}
            />
          )}
        </div>
      </div>
    );
  };

  const renderSolvedCard = (item: SolvedQuestionResult) => {
    const solvedItems = getSolvedItems(item);

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
              {item.detectedSubject}
            </span>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Bihar Board 12th NCERT Verified · {solvedItems.length}{' '}
              {solvedItems.length === 1 ? 'Question' : 'Questions'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadPdf(item)}
            disabled={downloadingPdfId === item.id}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white shadow-sm transition-colors"
          >
            {downloadingPdfId === item.id ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>PDF Ban Raha Hai...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span>PDF Download</span>
              </>
            )}
          </button>
        </div>

        <div className="space-y-4">
          {solvedItems.map((qItem, idx) => renderSolvedItem(qItem, idx, solvedItems.length))}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
            Question Paste &amp; Photo Answer Studio
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ek saath jitne chahe utne questions (alag-alag line me) ya jitni chahe utni photos / camera se dekar short aur 100% sahi NCERT answers paayein aur PDF download karein.
          </p>
        </div>
        {(questionText || images.length > 0 || result) && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Naya Question</span>
          </button>
        )}
      </div>

      {/* Input Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
        {/* Subject Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            Subject (Optional — Auto Detect ya Subject chunein)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {SOLVER_SUBJECT_HINTS.map((subj) => (
              <button
                key={subj}
                type="button"
                onClick={() => setSubjectHint(subj)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  subjectHint === subj
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                {subj}
              </button>
            ))}
          </div>
        </div>

        {/* Question Paste Textarea (Multiple Questions on Separate Lines) */}
        <div className="space-y-1.5">
          <label
            htmlFor="solver-question-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300"
          >
            Questions Paste ya Type Karein — Jitne chahe utne alag-alag line me likhein (Hindi / English / Urdu / Formula)
          </label>
          <textarea
            id="solver-question-input"
            dir="auto"
            rows={6}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            onPaste={handlePaste}
            placeholder={
              'Har line me ek question likhein ya paste karein (jitne chahe utne questions):\n1. Ohm ka niyam kya hai?\n2. Vidyut Flux kise kehte hai?\n3. Gauss ka pramey likhein...'
            }
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
          />
        </div>

        {/* Image Upload (Unlimited) + Camera & Previews */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Ya Questions ki Photos Upload / Camera se Khinchein ({images.length} selected)
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={solving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 disabled:opacity-50"
              >
                <ImagePlus className="w-4 h-4" />
                <span>Photo Upload ({images.length})</span>
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={solving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-500 disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>Camera</span>
              </button>
            </div>
          </div>

          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 pt-1">
              {images.map((imgSrc, idx) => (
                <div
                  key={idx}
                  className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 flex items-center gap-2.5"
                >
                  <img
                    src={imgSrc}
                    alt={`Uploaded question ${idx + 1}`}
                    className="w-14 h-14 object-contain rounded-lg bg-white border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                      Photo #{idx + 1}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ready
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(idx)}
                    aria-label="Remove image"
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Submit Button */}
        <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Style: Board Topper Flow ·{' '}
            <span className="bg-yellow-200 text-slate-900 px-1 rounded font-semibold">Keyword</span>{' '}
            · <span className="text-blue-700 dark:text-blue-400 font-semibold">Formula</span> ·{' '}
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Example</span>
          </div>

          <button
            type="button"
            onClick={handleSolve}
            disabled={solving || (questionText.trim().length < 2 && images.length === 0)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 shadow-sm transition-colors"
          >
            {solving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sabhi Questions Analyze Ho Rahe Hain...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Sahi Answer Nikalein</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Result */}
      {result && renderSolvedCard(result)}

      {/* Session Recent List */}
      {recentList.length > 1 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
            <History className="w-4 h-4 text-indigo-600" />
            <span>Is Session ke Recent Solved Questions</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {recentList.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setResult(item)}
                className={`text-left p-2.5 rounded-xl border text-xs transition-colors ${
                  result?.id === item.id
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="font-bold text-indigo-700 dark:text-indigo-400 mb-0.5">
                  {item.detectedSubject}
                </div>
                <div className="text-slate-700 dark:text-slate-200 line-clamp-1">
                  {item.questionSummary}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
