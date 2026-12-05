import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Download,
  Eye,
  FileText,
  History,
  Layers,
  Loader2,
  Lock,
  LogIn,
  Palette,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BOARD_OPTIONS,
  BOARD_SUBJECT_OPTIONS,
  CLASS_LEVEL_OPTIONS,
  QUICK_COUNT_PRESETS,
  SUBJECT_CHAPTER_SUGGESTIONS,
  SUBJECT_QUESTION_TYPES,
} from '../constants/boardVvi';
import { getPlanPrice } from '../constants/themes';
import {
  formatDateTime,
  getUserVviCredits,
  saveVviHistoryAndConsumeCredit,
} from '../firebase';
import {
  AppConfig,
  BoardClassLevel,
  BoardLanguageMedium,
  BoardName,
  BoardSubject,
  BoardVviOutputMode,
  BoardVviPaper,
  CustomBrandTheme,
  PaidPlanId,
  SavedVviHistory,
  StudioSettings,
  UserProfile,
} from '../types';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import type { PdfFontSize } from '../utils/pdfStudioRenderer';
import {
  DEFAULT_CUSTOM_BRAND_THEME,
  getPresetDisplayName,
  resolveA4Palette,
} from '../utils/themePalette';
import { buildBoardVviPdfFileName } from '../utils/pdfFileName';
import { buildVviVectorDocument, generateVectorPDF } from '../utils/vectorPdfClient';
import { BrandThemeSelector } from './BrandThemeSelector';
import { SafeDiagramViewer } from './SafeDiagramViewer';

interface BoardVviStudioProps {
  user: User | null;
  profile: UserProfile | null;
  vviHistory: SavedVviHistory[];
  appConfig: AppConfig;
  studioSettings: StudioSettings;
  isProActive: boolean;
  onSignIn: () => Promise<void>;
  onOpenPlans: (planId?: PaidPlanId) => void;
  onTrackExport: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const VVI_BRANDING_STORAGE_KEY = 'quizpatra_vvi_branding_v1';

interface VviBrandingState {
  brandName: string;
  brandFooter: string;
  brandLogoUrl: string;
  themePresetId: string;
  customBrandTheme: CustomBrandTheme;
  customPageUrl: string;
  customPageOverlay: number;
}

function loadInitialVviBranding(studioSettings: StudioSettings): VviBrandingState {
  const fallback: VviBrandingState = {
    brandName: studioSettings.channelName || '',
    brandFooter: studioSettings.channelFooter || '',
    brandLogoUrl: studioSettings.channelLogoUrl || '',
    themePresetId: studioSettings.themeId || 'clean-paper',
    customBrandTheme: studioSettings.customBrandTheme || DEFAULT_CUSTOM_BRAND_THEME,
    customPageUrl: '',
    customPageOverlay: 70,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(VVI_BRANDING_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VviBrandingState>;
    return {
      brandName: typeof parsed.brandName === 'string' ? parsed.brandName : fallback.brandName,
      brandFooter:
        typeof parsed.brandFooter === 'string' ? parsed.brandFooter : fallback.brandFooter,
      brandLogoUrl:
        typeof parsed.brandLogoUrl === 'string' ? parsed.brandLogoUrl : fallback.brandLogoUrl,
      themePresetId:
        typeof parsed.themePresetId === 'string' && parsed.themePresetId
          ? parsed.themePresetId
          : fallback.themePresetId,
      customBrandTheme:
        parsed.customBrandTheme && typeof parsed.customBrandTheme === 'object'
          ? parsed.customBrandTheme
          : fallback.customBrandTheme,
      customPageUrl:
        typeof parsed.customPageUrl === 'string' ? parsed.customPageUrl : fallback.customPageUrl,
      customPageOverlay:
        typeof parsed.customPageOverlay === 'number'
          ? Math.max(15, Math.min(90, parsed.customPageOverlay))
          : fallback.customPageOverlay,
    };
  } catch {
    return fallback;
  }
}

export const BoardVviStudio: React.FC<BoardVviStudioProps> = ({
  user,
  profile,
  vviHistory,
  appConfig,
  studioSettings,
  isProActive,
  onSignIn,
  onOpenPlans,
  onTrackExport,
  onNotify,
}) => {
  const [board, setBoard] = useState<BoardName>('Bihar Board');
  const [classLevel, setClassLevel] = useState<BoardClassLevel>('10');
  const [subject, setSubject] = useState<BoardSubject>('Physics');
  const [chapterInput, setChapterInput] = useState('');
  const [isAllChapters, setIsAllChapters] = useState(true);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [customCountInput, setCustomCountInput] = useState<string>('10');
  const [selectedTypes, setSelectedTypes] = useState<string[]>(SUBJECT_QUESTION_TYPES.Physics);
  const [medium, setMedium] = useState<BoardLanguageMedium>('auto');
  const [outputMode, setOutputMode] = useState<BoardVviOutputMode>('only_question');

  const [branding, setBranding] = useState<VviBrandingState>(() =>
    loadInitialVviBranding(studioSettings)
  );
  const [showThemePanel, setShowThemePanel] = useState<boolean>(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const themeSectionRef = useRef<HTMLDivElement | null>(null);
  const [fontSize, setFontSize] = useState<PdfFontSize>('medium');

  const [paper, setPaper] = useState<BoardVviPaper | null>(null);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [showHistoryPanel, setShowHistoryPanel] = useState<boolean>(false);
  const [downloadingHistoryId, setDownloadingHistoryId] = useState<string | null>(null);
  const [previousQuestionHistory, setPreviousQuestionHistory] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const vviCredits = getUserVviCredits(profile);
  const vviProRequired = appConfig.vviProRequired !== false;
  const hasVviAccess = !vviProRequired || Boolean(user && user.emailVerified && vviCredits >= 1);
  const vvi1Price = getPlanPrice(appConfig, 'vvi1');
  const vvi6Price = getPlanPrice(appConfig, 'vvi6');
  const hasPaidVviAccess =
    !vviProRequired || isProActive || vviCredits > 0 || vviHistory.length > 0 || Boolean(activeHistoryId);

  useEffect(() => {
    try {
      localStorage.setItem(VVI_BRANDING_STORAGE_KEY, JSON.stringify(branding));
    } catch {
      // Ignore localStorage quota warnings
    }
  }, [branding]);

  const handleVviLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 300, 90000);
      setBranding((b) => ({ ...b, brandLogoUrl: dataUrl }));
      onNotify('success', 'Coaching logo Board VVI paper me lag gaya!');
    } catch {
      onNotify('error', 'Logo upload karne me dikkat aayi.');
    }
  };

  const handleUploadCustomPageFromGallery = async (file: File) => {
    try {
      const dataUrl = await compressImageDataUrl(file, 1200, 180000);
      setBranding((b) => ({ ...b, customPageUrl: dataUrl }));
      onNotify('success', 'Gallery se custom theme / page upload ho gaya!');
    } catch {
      onNotify('error', 'Gallery se image upload karne me dikkat aayi.');
    }
  };

  const availableTypes = useMemo(() => SUBJECT_QUESTION_TYPES[subject], [subject]);
  const chapterSuggestions = useMemo(() => SUBJECT_CHAPTER_SUGGESTIONS[subject], [subject]);
  const showMediumSelector = useMemo(
    () => ['Physics', 'Chemistry', 'Maths', 'Biology', 'SST'].includes(subject),
    [subject]
  );

  const handleSubjectChange = (nextSubject: BoardSubject) => {
    setSubject(nextSubject);
    setSelectedTypes(SUBJECT_QUESTION_TYPES[nextSubject]);
    setChapterInput('');
  };

  const handleToggleType = (qType: string) => {
    setSelectedTypes((prev) => {
      if (prev.includes(qType)) {
        if (prev.length === 1) {
          onNotify('info', 'Kam se kam 1 Question Type selected rehna chahiye.');
          return prev;
        }
        return prev.filter((item) => item !== qType);
      }
      return [...prev, qType];
    });
  };

  const handleSelectAllTypes = () => {
    setSelectedTypes(availableTypes);
  };

  const handleSelectCountPreset = (count: number) => {
    setQuestionCount(count);
    setCustomCountInput(String(count));
  };

  const handleCustomCountChange = (val: string) => {
    const cleaned = val.replace(/[^0-9]/g, '');
    setCustomCountInput(cleaned);
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed >= 1) {
      setQuestionCount(Math.min(50, parsed));
    }
  };

  const handleGenerate = async (isRegenerate = false) => {
    if (generating) return;

    if (vviProRequired) {
      if (!user || !user.emailVerified) {
        onNotify('info', 'Board VVI / PYQ chalane ke liye pehle Google Account se Sign In karein.');
        await onSignIn();
        return;
      }

      if (vviCredits < 1) {
        onNotify(
          'error',
          `Board VVI / PYQ bina VVI Pro Plan ke nahi chalega. ₹${vvi1Price} (1 Subject) ya ₹${vvi6Price} (5+1 Free) plan lein.`
        );
        onOpenPlans('vvi1');
        return;
      }
    }

    const safeCount = Math.max(1, Math.min(50, Number(customCountInput) || questionCount || 10));
    setQuestionCount(safeCount);
    setCustomCountInput(String(safeCount));

    if (!isAllChapters && chapterInput.trim().length < 2) {
      onNotify(
        'error',
        'Chapter ka naam likhein ya "All Chapters" option select karein.'
      );
      return;
    }

    const activeTypes = selectedTypes.filter((t) => availableTypes.includes(t));
    const typesToSend = activeTypes.length > 0 ? activeTypes : availableTypes;

    const excludeQuestions = isRegenerate
      ? [
          ...previousQuestionHistory,
          ...(paper?.questions.map((q) => q.questionText) || []),
        ].slice(-30)
      : [];

    setGenerating(true);
    try {
      const controller = new AbortController();
      const timeoutMs = outputMode === 'question_answer' ? 210000 : safeCount > 25 ? 140000 : 100000;
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);

      const payloadBody = JSON.stringify({
        board,
        classLevel,
        subject,
        chapter: isAllChapters ? '' : chapterInput.trim(),
        isAllChapters,
        count: safeCount,
        questionTypes: typesToSend,
        medium: showMediumSelector ? medium : 'auto',
        outputMode,
        excludeQuestions,
        variationSeed: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });

      const buildVviHeaders = async (forceRefresh = false): Promise<Record<string, string>> => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          try {
            const idToken = await user.getIdToken(forceRefresh);
            if (idToken) {
              headers.Authorization = `Bearer ${idToken}`;
            }
          } catch {
            // Proceed; server enforces auth when vviProRequired is active
          }
        }
        return headers;
      };

      let res: Response;
      try {
        let headers = await buildVviHeaders(false);
        res = await fetch('/api/generate-vvi-questions', {
          method: 'POST',
          headers,
          body: payloadBody,
          signal: controller.signal,
        });
        if (res.status === 401 && user) {
          headers = await buildVviHeaders(true);
          res = await fetch('/api/generate-vvi-questions', {
            method: 'POST',
            headers,
            body: payloadBody,
            signal: controller.signal,
          });
        }
      } finally {
        window.clearTimeout(timer);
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

      const data = (await res.json().catch(() => ({}))) as {
        paper?: BoardVviPaper;
        savedHistory?: SavedVviHistory;
        error?: string;
      };

      if (!res.ok || !data.paper) {
        throw new Error(
          data.error || 'Board VVI questions generate nahi ho paye. Dobara koshish karein.'
        );
      }

      if (vviProRequired && user && user.emailVerified) {
        const savedHistory =
          data.savedHistory || (await saveVviHistoryAndConsumeCredit(user.uid, data.paper));
        setPaper(savedHistory.paper);
        setActiveHistoryId(savedHistory.id);
        setShowHistoryPanel(false);
        setPreviousQuestionHistory((prev) =>
          [...prev, ...savedHistory.paper.questions.map((q) => q.questionText)].slice(-40)
        );
        onNotify(
          'success',
          `${savedHistory.board} Class ${savedHistory.classLevel} ${savedHistory.subject} ke ${savedHistory.questionCount} VVI Questions taiyar hain aur History me save ho gaye! (1 Subject Credit use hua)`
        );
      } else {
        setPaper(data.paper);
        setActiveHistoryId(null);
        setShowHistoryPanel(false);
        setPreviousQuestionHistory((prev) =>
          [...prev, ...data.paper!.questions.map((q) => q.questionText)].slice(-40)
        );
        onNotify(
          'success',
          `${data.paper.board} Class ${data.paper.classLevel} ${data.paper.subject} ke ${data.paper.questions.length} VVI Questions taiyar hain!`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request timeout ho gayi. Kam questions (10 ya 20) try karein ya dobara click karein.'
          : err instanceof Error
          ? err.message
          : 'Board VVI questions generate karne me error aaya.';
      onNotify('error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleRemoveQuestion = (qId: string) => {
    setPaper((prev) => {
      if (!prev) return null;
      const remaining = prev.questions
        .filter((q) => q.id !== qId)
        .map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
      const totalMarksNum = remaining.reduce((sum, q) => {
        const m = q.marks.match(/\d+/);
        return sum + (m ? Number(m[0]) : 1);
      }, 0);
      return {
        ...prev,
        questions: remaining,
        totalMarks: `${totalMarksNum} Marks`,
      };
    });
  };

  const handleClearPaper = () => {
    setPaper(null);
    setActiveHistoryId(null);
    setPreviousQuestionHistory([]);
    onNotify('info', 'Board VVI Paper preview clear kar diya gaya (Aapka paper History me safe hai).');
  };

  const handleViewFromHistory = (item: SavedVviHistory) => {
    setPaper(item.paper);
    setActiveHistoryId(item.id);
    setShowHistoryPanel(false);
    onNotify(
      'info',
      `History se "${item.board} Class ${item.classLevel} ${item.subject}" load ho gaya!`
    );
  };

  const handleDownloadVectorPdf = async (
    targetPaper: BoardVviPaper | null = paper,
    historyItemId?: string
  ) => {
    if (!targetPaper || targetPaper.questions.length === 0) {
      onNotify('error', 'Pehle Board VVI Questions generate ya History se open karein.');
      return;
    }

    if (historyItemId) {
      setDownloadingHistoryId(historyItemId);
    } else {
      setExportingPdf(true);
    }
    try {
      const vectorDoc = buildVviVectorDocument({
        paper: targetPaper,
        settings: studioSettings,
        isProActive: hasPaidVviAccess,
        themePresetId: branding.themePresetId,
        customBrandTheme: branding.customBrandTheme,
        customBgImageUrl: branding.customPageUrl,
        customBgOverlayOpacity: branding.customPageOverlay,
        brandName: branding.brandName,
        brandFooter: branding.brandFooter,
        brandLogoUrl: branding.brandLogoUrl,
        fontSize,
      });
      const pdfBlob = await generateVectorPDF({
        doc: vectorDoc,
        appConfig,
        isProActive: hasPaidVviAccess,
      });

      const fileName = buildBoardVviPdfFileName(targetPaper, { selectedTypes });

      const url = URL.createObjectURL(pdfBlob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);

      onTrackExport();
      onNotify(
        'success',
        '100% Vector Selectable VVI Questions PDF download ho gaya!'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'VVI Vector PDF export karne me error aaya.';
      onNotify('error', msg);
    } finally {
      if (historyItemId) {
        setDownloadingHistoryId(null);
      } else {
        setExportingPdf(false);
      }
    }
  };

  const palette = resolveA4Palette(
    branding.themePresetId,
    branding.customBrandTheme,
    'indigo'
  );
  const activeThemeLabel = branding.customPageUrl
    ? 'Gallery Custom Page'
    : getPresetDisplayName(branding.themePresetId, 'indigo');
  const activeSizeLabel =
    fontSize === 'compact'
      ? 'A4 · Compact (Small)'
      : fontSize === 'large'
      ? 'A4 · Large (Bold)'
      : 'A4 · Standard (Medium)';
  const isUrduPaper = (paper?.subject || subject) === 'Urdu';
  const previewTextSizeClass =
    fontSize === 'compact'
      ? 'text-[13px]'
      : fontSize === 'large'
      ? 'text-[16px]'
      : 'text-[14.5px]';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
            2027 Board Exam High-Chance Question Bank
          </span>
          <span aria-hidden="true">·</span>
          <span>Bihar Board &amp; CBSE · Sirf 85%+ Chance Wale Questions (Only Question / Question &amp; Answer · Vector PDF)</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* VVI Credits Pill */}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold font-mono-tabular ${
              hasVviAccess
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {hasVviAccess ? <Crown className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {!vviProRequired
              ? 'Free Access Active'
              : user
              ? `${vviCredits} Subject Credit${vviCredits === 1 ? '' : 's'} Left`
              : 'VVI Pro Plan Required'}
          </span>

          {/* Persistent History Toggle Button */}
          <button
            type="button"
            onClick={() => setShowHistoryPanel((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors ${
              showHistoryPanel
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            History ({vviHistory.length})
          </button>

          {paper && paper.questions.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => handleGenerate(true)}
                disabled={generating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                {vviProRequired ? 'New Set (1 Credit)' : 'New Set'}
              </button>
              <button
                type="button"
                onClick={handleClearPaper}
                disabled={generating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-60 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {/* Pro Plan Gate Notice when user has 0 credits or isn't signed in */}
      {!hasVviAccess && (
        <div className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              Board VVI / PYQ chalane ke liye VVI Pro Plan zaroori hai
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              1 Subject sirf <strong>1 baar</strong> generate hoga (₹{vvi1Price} me 1 Subject, ya ₹{vvi6Price} me 5 Subjects + 1 Subject FREE = Total 6). Generate karne ke baad aapka VVI paper hamesha <strong>History</strong> me save rahega jahan se kabhi bhi dekh aur PDF download kar sakte hain.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!user ? (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Google Sign In
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onOpenPlans('vvi1')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:opacity-90 text-white text-xs font-bold transition-opacity"
            >
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              1 Subject (₹{vvi1Price})
            </button>
            <button
              type="button"
              onClick={() => onOpenPlans('vvi6')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              5+1 Free (₹{vvi6Price})
            </button>
          </div>
        </div>
      )}

      {/* Persistent VVI History Drawer / Panel */}
      {showHistoryPanel && (
        <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/80 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Saved Board VVI / PYQ History ({vviHistory.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Website band hone ya kat jane par bhi aapke sabhi generated VVI papers yahan surakshit rehte hain — bina naya credit kharch kiye View ya PDF Download karein.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHistoryPanel(false)}
              className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              Close
            </button>
          </div>

          {!user ? (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Apni saved VVI history dekhne ke liye Google Sign In karein.
              </span>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          ) : vviHistory.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
              Abhi tak koi VVI paper generate nahi hua hai. Generate karne ke baad har subject ka paper yahan hamesha ke liye save ho jayega.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
              {vviHistory.map((item) => {
                const isSelected = activeHistoryId === item.id;
                const isDownloading = downloadingHistoryId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-500'
                        : 'bg-slate-50/70 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {item.board} · Class {item.classLevel} · {item.subject}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
                          {formatDateTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        {item.chapterLabel} · {item.questionCount} Questions · {item.totalMarks}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleViewFromHistory(item)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Dekhein
                      </button>
                      <button
                        type="button"
                        disabled={isDownloading}
                        onClick={() => handleDownloadVectorPdf(item.paper, item.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        Download PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Two-Zone Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Zone: Board & Subject Controls */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5 shadow-sm">
          {/* 1. Board Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              1. Board Chunein
            </label>
            <div className="grid grid-cols-2 gap-2">
              {BOARD_OPTIONS.map((opt) => {
                const active = board === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBoard(opt.value)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div
                      className={`text-[10px] mt-0.5 ${
                        active ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {opt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Class Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              2. Class Chunein
            </label>
            <div className="grid grid-cols-4 gap-2">
              {CLASS_LEVEL_OPTIONS.map((cls) => {
                const active = classLevel === cls;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setClassLevel(cls)}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    Class {cls}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Subject Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              3. Subject Chunein (Dynamic Question Pattern)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BOARD_SUBJECT_OPTIONS.map((item) => {
                const active = subject === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => handleSubjectChange(item.value)}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition-all text-center truncate ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Chapter Selector + All Chapters */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="vvi-chapter-input"
                className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400"
              >
                4. Chapter
              </label>
              <button
                type="button"
                onClick={() => setIsAllChapters((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                  isAllChapters
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                All Chapters (Full Syllabus)
              </button>
            </div>

            {!isAllChapters ? (
              <div className="space-y-2">
                <input
                  id="vvi-chapter-input"
                  type="text"
                  value={chapterInput}
                  onChange={(e) => setChapterInput(e.target.value)}
                  placeholder={`${subject} chapter ka naam likhein...`}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  {chapterSuggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setChapterInput(sug)}
                      className="px-2 py-1 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors text-left"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                Complete {subject} Syllabus (All Chapters) me se sirf 2027 Board Exam me 85%+ chance wale high-weightage questions aayenge. Specific chapter ke liye upar button off karein.
              </div>
            )}
          </div>

          {/* 5. Question Count */}
          <div className="space-y-2">
            <label
              htmlFor="vvi-custom-count"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              5. Kitne Question Chahiye?
            </label>
            <div className="grid grid-cols-4 gap-2">
              {QUICK_COUNT_PRESETS.map((preset) => {
                const active = questionCount === preset && customCountInput === String(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSelectCountPreset(preset)}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    Top {preset}
                  </button>
                );
              })}
              <input
                id="vvi-custom-count"
                type="text"
                inputMode="numeric"
                value={customCountInput}
                onChange={(e) => handleCustomCountChange(e.target.value)}
                placeholder="Custom"
                aria-label="Custom question count (1 to 50)"
                className="py-2 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Custom number 1 se 50 tak likh sakte hain (Selected: <strong className="text-slate-800 dark:text-slate-200">{questionCount} Questions</strong>).
            </p>
          </div>

          {/* 6. Dynamic Subject Question Types */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                6. Question Type ({subject} Pattern)
              </label>
              <button
                type="button"
                onClick={handleSelectAllTypes}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Select All ({availableTypes.length})
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {availableTypes.map((qType) => {
                const active = selectedTypes.includes(qType);
                return (
                  <button
                    key={qType}
                    type="button"
                    onClick={() => handleToggleType(qType)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {qType}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Language Medium for Science/Maths/SST */}
          {showMediumSelector && (
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Paper Medium
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { value: 'auto', label: 'Board Auto' },
                    { value: 'hindi', label: 'Hindi' },
                    { value: 'english', label: 'English' },
                    { value: 'bilingual', label: 'Bilingual' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMedium(m.value)}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-all ${
                      medium === m.value
                        ? 'bg-slate-900 dark:bg-indigo-500 text-white border-slate-900 dark:border-indigo-500'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Kya Chahiye? (Only Question vs Question & Answer) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Kya Chahiye?
            </label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Kya Chahiye?">
              {(
                [
                  { value: 'only_question', label: 'Only Question' },
                  { value: 'question_answer', label: 'Question & Answer' },
                ] as const
              ).map((opt) => {
                const isSelected = outputMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setOutputMode(opt.value)}
                    className={`py-2 px-3 rounded-xl border text-left text-xs font-semibold flex items-center gap-2 transition-all ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 border-indigo-600 ring-1 ring-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'border-indigo-600 dark:border-indigo-400'
                          : 'border-slate-400 dark:border-slate-500'
                      }`}
                    >
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                      )}
                    </span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Generate Button */}
          <button
            type="button"
            onClick={() => handleGenerate(false)}
            disabled={generating}
            className={`w-full py-3 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60 ${
              hasVviAccess
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                : 'bg-slate-900 dark:bg-amber-600 hover:opacity-95 text-white'
            }`}
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                2027 Board High-Chance (85%+) Questions Analyze Ho Rahe Hain...
              </>
            ) : !vviProRequired ? (
              <>
                <Sparkles className="w-4 h-4" />
                Generate Top {questionCount} VVI Questions
              </>
            ) : !user ? (
              <>
                <LogIn className="w-4 h-4" />
                Google Sign In Karein (VVI Pro Required)
              </>
            ) : hasVviAccess ? (
              <>
                <Sparkles className="w-4 h-4" />
                Generate Top {questionCount} Questions (1 Credit Use Hoga)
              </>
            ) : (
              <>
                <Lock className="w-4 h-4 text-amber-300" />
                VVI Pro Plan Lein (₹{vvi1Price} / ₹{vvi6Price}) — 1 Subject = 1 Baar
              </>
            )}
          </button>

          {/* Collapsible Theme, Brand Logo & Coaching Name (Same MCQ Theme Style + Custom Brand) */}
          <div
            ref={themeSectionRef}
            className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setShowThemePanel((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60 text-left"
            >
              <div className="min-w-0">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  Theme, Brand Logo &amp; Coaching Name
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {branding.brandName.trim() || 'Coaching Name'} · Theme: {activeThemeLabel}
                </p>
              </div>
              {showThemePanel ? (
                <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
              )}
            </button>

            {showThemePanel && (
              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Coaching / Teacher Name
                    </label>
                    <input
                      type="text"
                      value={branding.brandName}
                      onChange={(e) =>
                        setBranding((b) => ({ ...b, brandName: e.target.value }))
                      }
                      placeholder="e.g. Target Topper Academy"
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Footer / Telegram Text
                    </label>
                    <input
                      type="text"
                      value={branding.brandFooter}
                      onChange={(e) =>
                        setBranding((b) => ({ ...b, brandFooter: e.target.value }))
                      }
                      placeholder="e.g. Join Telegram: @YourCoaching"
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-2">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleVviLogoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {branding.brandLogoUrl ? 'Change Logo' : 'Upload Logo'}
                      </button>
                      {branding.brandLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setBranding((b) => ({ ...b, brandLogoUrl: '' }))}
                          className="text-xs text-rose-600 hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {branding.brandLogoUrl && (
                      <img
                        src={branding.brandLogoUrl}
                        alt="Coaching logo"
                        className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Theme (MCQ Style + Gallery Custom Page Upload)
                  </label>
                  <BrandThemeSelector
                    selectedThemeId={branding.themePresetId}
                    customBrandTheme={branding.customBrandTheme}
                    isProActive={hasPaidVviAccess}
                    hasCustomBgImage={Boolean(branding.customPageUrl)}
                    customMode="gallery"
                    customPageUrl={branding.customPageUrl}
                    customPageOverlay={branding.customPageOverlay}
                    onUploadCustomPage={handleUploadCustomPageFromGallery}
                    onRemoveCustomPage={() =>
                      setBranding((b) => ({ ...b, customPageUrl: '' }))
                    }
                    onChangeCustomPageOverlay={(opacity) =>
                      setBranding((b) => ({ ...b, customPageOverlay: opacity }))
                    }
                    onSelectPreset={(themeId) =>
                      setBranding((b) => ({ ...b, themePresetId: themeId, customPageUrl: '' }))
                    }
                    onSelectCustomBrand={(nextBrand) =>
                      setBranding((b) => ({
                        ...b,
                        themePresetId: 'custom-brand',
                        customBrandTheme: nextBrand,
                      }))
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Zone: Clean HTML Board Paper Preview & Vector PDF Export */}
        <div className="lg:col-span-7 space-y-3">
          {/* Preview Controls + Vector PDF Download Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowThemePanel(true);
                  themeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:border-indigo-500 transition-colors"
              >
                {branding.customPageUrl ? (
                  <img
                    src={branding.customPageUrl}
                    alt="Custom Page"
                    className="w-4 h-4 rounded-sm border border-black/15 object-cover shrink-0"
                  />
                ) : (
                  <span
                    className="w-3.5 h-3.5 rounded-sm border border-black/15 shrink-0"
                    style={{ backgroundColor: palette.accent }}
                  />
                )}
                <span>Theme: {activeThemeLabel}</span>
                <span className="text-indigo-600 dark:text-indigo-400">Customize</span>
              </button>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Page Size:
                </span>
                {(['compact', 'medium', 'large'] as PdfFontSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontSize(sz)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-lg border capitalize transition-colors ${
                      fontSize === sz
                        ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleDownloadVectorPdf()}
              disabled={exportingPdf || !paper || paper.questions.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors whitespace-nowrap"
            >
              {exportingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Vector PDF Ban Raha Hai...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Download VVI Questions PDF
                </>
              )}
            </button>
          </div>

          {/* Active Theme & Page Size Preview Status Strip */}
          <div className="px-3.5 py-2 rounded-xl bg-slate-100/90 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-medium">
              {branding.customPageUrl ? (
                <img
                  src={branding.customPageUrl}
                  alt="Applied Gallery Page"
                  className="w-4 h-5 rounded-sm object-cover border border-slate-300"
                />
              ) : (
                <span
                  className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: palette.accent }}
                />
              )}
              <span>
                Applied Theme: <strong className="font-bold">{activeThemeLabel}</strong>
              </span>
            </div>
            <div className="text-slate-600 dark:text-slate-300 font-medium font-mono-tabular">
              Page Size: <strong className="font-bold">{activeSizeLabel}</strong>
            </div>
          </div>

          {/* Crisp Selectable HTML A4 Board Paper Preview (ZERO Canvas Rasterization) */}
          {paper && paper.questions.length > 0 ? (
            <div className="relative bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-md overflow-hidden select-text">
              {/* Optional Gallery-Uploaded Custom Page Background + Readability Overlay */}
              {branding.customPageUrl && (
                <>
                  <img
                    src={branding.customPageUrl}
                    alt=""
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundColor: `rgba(255, 255, 255, ${branding.customPageOverlay / 100})`,
                    }}
                  />
                </>
              )}

              {/* Top Accent Bar */}
              <div className="relative z-10 h-2 w-full" style={{ backgroundColor: palette.accent }} />

              {/* Official Board Paper Header */}
              <div className="relative z-10 p-5 sm:p-6 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {branding.brandLogoUrl && (
                      <img
                        src={branding.brandLogoUrl}
                        alt="Coaching Logo"
                        className="w-12 h-12 rounded-lg object-contain border border-slate-200 shrink-0 bg-white p-0.5"
                      />
                    )}
                    <div className="min-w-0">
                      <p
                        className="text-xs font-extrabold uppercase tracking-wider"
                        style={{ color: palette.accent }}
                      >
                        {branding.brandName.trim() || `${paper.board} 2027 Predictor`}
                      </p>
                      <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5">
                        {paper.board} Class {paper.classLevel} — {paper.subject} (2027 VVI Questions)
                      </h2>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0">
                    {paper.outputMode === 'question_answer' || paper.questions.some((q) => Boolean(q.answer))
                      ? '85%+ Chance · Question & Answer'
                      : '85%+ Chance · Questions Only'}
                  </span>
                </div>

                {/* Structured Board Metadata Strip */}
                <div
                  className="rounded-xl p-3 border grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs"
                  style={{
                    backgroundColor: palette.accentSoft,
                    borderColor: palette.border,
                  }}
                >
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Board
                    </span>
                    <span className="font-bold text-slate-900">{paper.board}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Class
                    </span>
                    <span className="font-bold text-slate-900">Class {paper.classLevel}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Subject
                    </span>
                    <span className="font-bold text-slate-900">{paper.subject}</span>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Chapter
                    </span>
                    <span className="font-bold text-slate-900 break-words">{paper.chapterLabel}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Total Marks
                    </span>
                    <span className="font-bold text-slate-900 font-mono-tabular">
                      {paper.totalMarks} ({paper.questions.length} Qs)
                    </span>
                  </div>
                </div>
              </div>

              {/* Questions Body (Clean HTML Vector Text) */}
              <div className="relative z-10 p-5 sm:p-6 space-y-4">
                {paper.questions.map((q) => {
                  const isMcq = q.questionType === 'MCQ' && Boolean(q.options);
                  return (
                    <article
                      key={q.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-2.5 hover:border-slate-300 transition-colors"
                    >
                      {/* Tag Row: Type + Marks + 2027 Chance % */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                            {q.questionType}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-800 border border-slate-200 font-mono-tabular">
                            {q.marks}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono-tabular">
                            {q.chanceLabel || `2027 me Aane ka Chance: ${q.chancePercent}%`}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(q.id)}
                            title="Question hatayein"
                            aria-label={`Remove Question ${q.questionNumber}`}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Question Stem */}
                      <div
                        dir={isUrduPaper ? 'rtl' : 'ltr'}
                        className={`font-semibold text-slate-900 whitespace-pre-line ${previewTextSizeClass} ${
                          isUrduPaper ? 'font-urdu text-right text-[17px]' : 'leading-relaxed'
                        }`}
                      >
                        <span className="font-bold text-indigo-800 me-1.5">
                          Q{q.questionNumber}.
                        </span>
                        {q.questionText}
                      </div>

                      {/* MCQ Options (NO Answer Highlight) */}
                      {isMcq && q.options && (
                        <div
                          dir={isUrduPaper ? 'rtl' : 'ltr'}
                          className={`grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 ${
                            isUrduPaper ? 'font-urdu text-right text-[15px]' : 'text-sm'
                          }`}
                        >
                          {(['A', 'B', 'C', 'D'] as const).map((optKey) => (
                            <div
                              key={optKey}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800"
                            >
                              <span className="font-bold text-slate-900 me-1.5">({optKey})</span>
                              <span>{q.options?.[optKey]}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Question & Answer Mode: Board-Topper Single-Flow Easy Hindi Answer */}
                      {q.answer && (() => {
                        const ans = q.answer;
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
                            dir={isUrduPaper ? 'rtl' : 'ltr'}
                            className={`rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-3.5 space-y-1.5 text-slate-800 ${
                              isUrduPaper ? 'font-urdu text-right text-[15px]' : 'text-[13px] leading-relaxed'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-indigo-900 text-xs uppercase tracking-wide">
                                Answer:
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
                        );
                      })()}

                      {/* 1-Line Reason Why Predicted for 2027 */}
                      {q.reason2027 && (
                        <div className="px-3 py-2 rounded-lg bg-slate-100/90 border-l-2 border-emerald-600 text-xs text-slate-700 leading-snug">
                          <span className="font-bold text-emerald-800 me-1">Reason:</span>
                          {q.reason2027}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  2027 Board Exam High-Chance Questions Yahan Dikhenge
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Left panel se <strong>Board</strong>, <strong>Class</strong>, <strong>Subject</strong>, <strong>Question Types</strong> aur <strong>Kya Chahiye? (Only Question / Question &amp; Answer)</strong> chunein. AI pichle 5–7 saal ka PYQ pattern, 2–3 saal se missing topics, aur sabse zyada weightage wale chapters analyze karke sirf <strong>85%+ Chance</strong> wale questions dega.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <Layers className="w-3.5 h-3.5 text-indigo-500" />
                  85%+ 2027 High-Chance Filter
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <FileText className="w-3.5 h-3.5 text-emerald-500" />
                  100% Vector Selectable PDF (Devanagari + Nastaliq Urdu)
                </span>
              </div>

              {vviHistory.length > 0 && (
                <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 text-left space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      Aapke Saved VVI History Papers ({vviHistory.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowHistoryPanel(true)}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      All History →
                    </button>
                  </div>
                  <div className="space-y-2">
                    {vviHistory.slice(0, 3).map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {item.board} Class {item.classLevel} · {item.subject}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.chapterLabel} · {item.questionCount} Qs · {formatDateTime(item.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleViewFromHistory(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold"
                          >
                            <Eye className="w-3 h-3" />
                            Dekhein
                          </button>
                          <button
                            type="button"
                            disabled={downloadingHistoryId === item.id}
                            onClick={() => handleDownloadVectorPdf(item.paper, item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-semibold"
                          >
                            {downloadingHistoryId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            PDF
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
