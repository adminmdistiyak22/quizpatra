import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Crown,
  Download,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  PenLine,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { SAMPLE_QUESTIONS } from '../constants/themes';
import {
  AppConfig,
  OptionKey,
  QuizQuestion,
  SavedQuiz,
  SlideTransitionType,
  StudioSettings,
} from '../types';
import { parseBulkQuestions } from '../utils/bulkParser';
import { loadBulkDraft, saveBulkDraft } from '../utils/draftStorage';
import {
  AiLanguageHint,
  CompressedScanImage,
  compressImageForAi,
  extractMcqsFromImages,
  getUsedFreeAiScansToday,
  incrementFreeAiScansToday,
} from '../utils/photoScanClient';

interface QuizEditorPanelProps {
  questions: QuizQuestion[];
  activeIndex: number;
  setActiveIndex: (idx: number) => void;
  setQuestions: React.Dispatch<React.SetStateAction<QuizQuestion[]>>;
  settings: StudioSettings;
  setSettings: React.Dispatch<React.SetStateAction<StudioSettings>>;
  user: User | null;
  appConfig: AppConfig;
  isProActive: boolean;
  onOpenPlans: () => void;
  cloudQuizzes: SavedQuiz[];
  activeCloudQuizId: string | null;
  onSaveToCloud: () => Promise<void>;
  onLoadFromCloud: (quiz: SavedQuiz) => void;
  onDeleteFromCloud: (quizId: string) => Promise<void>;
  savingCloud: boolean;
  onRecordHistory?: (
    nextQuestions: QuizQuestion[],
    nextSettings: StudioSettings,
    sourceLabel: string
  ) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const SAMPLE_BULK_TEXT = `Q1. भारत का राष्ट्रीय पक्षी कौन सा है?
A) तोता
B) मोर
C) कबूतर
D) हंस
Ans: B
Explanation: मोर (Peacock) को 1963 में भारत का राष्ट्रीय पक्षी घोषित किया गया।

Q2. बिहार की राजधानी कहाँ है?
A) गया
B) मुजफ्फरपुर
C) पटना
D) भागलपुर
Ans: C`;

export const QuizEditorPanel: React.FC<QuizEditorPanelProps> = ({
  questions,
  activeIndex,
  setActiveIndex,
  setQuestions,
  settings,
  setSettings,
  user,
  appConfig,
  isProActive,
  onOpenPlans,
  cloudQuizzes,
  activeCloudQuizId,
  onSaveToCloud,
  onLoadFromCloud,
  onDeleteFromCloud,
  savingCloud,
  onRecordHistory,
  onNotify,
}) => {
  const [initialBulk] = useState(() => loadBulkDraft(SAMPLE_BULK_TEXT));
  const [tab, setTab] = useState<'single' | 'saved'>(
    initialBulk.tab === 'saved' ? 'saved' : 'single'
  );
  const [quizInputMode, setQuizInputMode] = useState<'manual' | 'text' | 'image'>(
    initialBulk.quizInputMode || 'manual'
  );
  const [bulkInput, setBulkInput] = useState(initialBulk.bulkInput);
  const [bulkMode, setBulkMode] = useState<'append' | 'replace'>(initialBulk.bulkMode);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Photo Upload -> MCQ Scan state
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [scanImages, setScanImages] = useState<CompressedScanImage[]>([]);
  const [scanPrompt, setScanPrompt] = useState('');
  const [scanLang, setScanLang] = useState<AiLanguageHint>('auto');
  const [scanInsertMode, setScanInsertMode] = useState<'replace' | 'append'>('replace');
  const [scanningPhotos, setScanningPhotos] = useState(false);
  const [usedScansToday, setUsedScansToday] = useState(() =>
    getUsedFreeAiScansToday(user?.uid)
  );

  const photoScanEnabled = appConfig.aiPhotoScanEnabled !== false;
  const aiPhotoProOnly = Boolean(appConfig.aiPhotoProOnly);
  const freeDailyLimit = Math.max(1, Math.min(100, Number(appConfig.aiPhotoFreeDailyLimit) || 5));

  useEffect(() => {
    setUsedScansToday(getUsedFreeAiScansToday(user?.uid));
  }, [user?.uid]);

  useEffect(() => {
    if (!photoScanEnabled && quizInputMode === 'image') {
      setQuizInputMode('manual');
    }
  }, [photoScanEnabled, quizInputMode]);

  useEffect(() => {
    saveBulkDraft({ bulkInput, bulkMode, tab, quizInputMode });
  }, [bulkInput, bulkMode, tab, quizInputMode]);

  const activeQ = questions[activeIndex] || questions[0];

  const updateActiveQuestion = (patch: Partial<QuizQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, idx) => (idx === activeIndex ? { ...q, ...patch } : q))
    );
  };

  const updateOption = (key: OptionKey, val: string) => {
    if (!activeQ) return;
    updateActiveQuestion({
      options: { ...activeQ.options, [key]: val },
    });
  };

  const addQuestion = () => {
    const nextQ: QuizQuestion = {
      id: `q-${Date.now()}`,
      question: 'यहाँ अपना नया प्रश्न लिखें...',
      options: {
        A: 'विकल्प A',
        B: 'विकल्प B',
        C: 'विकल्प C',
        D: 'विकल्प D',
      },
      correctOption: 'A',
      explanation: '',
    };
    setQuestions((prev) => {
      const updated = [...prev, nextQ];
      setActiveIndex(updated.length - 1);
      return updated;
    });
  };

  const removeQuestion = (idx: number) => {
    setQuestions((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) {
        setActiveIndex(0);
      } else if (activeIndex >= next.length) {
        setActiveIndex(next.length - 1);
      }
      return next;
    });
  };

  const handleClearAllQuestions = () => {
    setQuestions([]);
    setActiveIndex(0);
    setBulkInput('');
    onNotify('info', 'Sabhi questions clear ho gaye.');
  };

  const parsedBulkPreview = parseBulkQuestions(bulkInput);

  const handleParseBulk = () => {
    const parsed = parsedBulkPreview;
    if (parsed.length === 0) {
      onNotify('error', 'Koi valid MCQ nahi mila. Format check karein: Q1. ... A) ... B) ... Ans: A');
      return;
    }
    let nextQuestions: QuizQuestion[];
    if (bulkMode === 'replace') {
      nextQuestions = parsed;
      setQuestions(nextQuestions);
      setActiveIndex(0);
    } else {
      const firstNewIndex = questions.length;
      nextQuestions = [...questions, ...parsed];
      setQuestions(nextQuestions);
      setActiveIndex(firstNewIndex);
    }
    setQuizInputMode('manual');
    setTab('single');
    onRecordHistory?.(nextQuestions, settings, 'Write / Bulk Paste');
    onNotify('success', `${parsed.length} questions convert hokar Live Preview par aa gaye!`);
  };

  const handleLoadSample = () => {
    setQuestions(SAMPLE_QUESTIONS);
    setActiveIndex(0);
    onNotify('info', 'Sample Hindi & GK Quiz load ho gaya.');
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ settings, questions }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(settings.quizTitle || 'quizpatra-backup').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify('success', 'Quiz backup file (.json) download ho gayi.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.questions) && parsed.questions.length > 0) {
          setQuestions(parsed.questions);
          if (parsed.settings) {
            setSettings((prev) => ({ ...prev, ...parsed.settings }));
          }
          setActiveIndex(0);
          onNotify('success', `${parsed.questions.length} questions backup se load ho gaye.`);
        } else {
          onNotify('error', 'Invalid QuizPatra backup file.');
        }
      } catch {
        onNotify('error', 'File read karne me problem aayi.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSelectScanPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 5 - scanImages.length);
    if (remainingSlots === 0) {
      onNotify('info', 'Ek baar me maximum 5 copy/book photos upload kar sakte hain.');
      return;
    }

    const picked = files.slice(0, remainingSlots);
    try {
      const compressed = await Promise.all(picked.map((f) => compressImageForAi(f, 1500)));
      setScanImages((prev) => [...prev, ...compressed].slice(0, 5));
      onNotify('success', `${compressed.length} photo scan ke liye ready hai!`);
    } catch {
      onNotify('error', 'Kuch photo load karne me dikkat aayi.');
    }
  };

  const handleExtractFromPhotos = async () => {
    if (scanningPhotos) return;
    if (!photoScanEnabled) {
      onNotify('info', 'Photo Scan abhi Admin dwara band kiya gaya hai.');
      return;
    }
    if (!isProActive && aiPhotoProOnly) {
      onNotify('info', 'Photo Scan abhi sirf Pro Plan users ke liye active hai.');
      onOpenPlans();
      return;
    }
    if (!isProActive && usedScansToday >= freeDailyLimit) {
      onNotify(
        'info',
        `Aaj ka ${freeDailyLimit} Free Photo Scan limit poora ho gaya. Unlimited scan ke liye Pro Plan lein.`
      );
      onOpenPlans();
      return;
    }
    if (scanImages.length === 0 && scanPrompt.trim().length < 3) {
      onNotify('error', 'Kam se kam 1 copy/book photo upload karein ya topic likhein.');
      return;
    }

    setScanningPhotos(true);
    try {
      const result = await extractMcqsFromImages({
        images: scanImages,
        topicPrompt: scanPrompt.trim(),
        languageHint: scanLang,
      });

      if (!isProActive) {
        setUsedScansToday(incrementFreeAiScansToday(user?.uid));
      }

      let nextQuestions: QuizQuestion[];
      let nextSettings = settings;
      if (scanInsertMode === 'replace') {
        nextQuestions = result.questions;
        nextSettings = {
          ...settings,
          quizTitle: result.quizTitle || settings.quizTitle,
          subjectTag: result.subjectTag || settings.subjectTag,
        };
        setQuestions(nextQuestions);
        setActiveIndex(0);
        setSettings(nextSettings);
      } else {
        const firstNewIndex = questions.length;
        nextQuestions = [...questions, ...result.questions];
        setQuestions(nextQuestions);
        setActiveIndex(firstNewIndex);
      }

      setQuizInputMode('manual');
      setTab('single');
      onRecordHistory?.(nextQuestions, nextSettings, 'AI Photo Scan');
      onNotify(
        'success',
        `${result.questions.length} MCQs (right answers auto-selected) photo se taiyar hokar Video & Typed PDF Studio me aa gaye!`
      );
    } catch (err) {
      onNotify('error', (err as Error).message || 'Photo scan failed.');
    } finally {
      setScanningPhotos(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl flex flex-col overflow-hidden">
      {/* Sub-Header Tabs */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg overflow-x-auto no-scrollbar max-w-full">
          <button
            type="button"
            onClick={() => {
              setTab('single');
              setQuizInputMode('manual');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              tab === 'single'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Quiz / MCQ ({questions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              tab === 'saved'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Cloud &amp; Backup
          </button>
        </div>

        <button
          type="button"
          onClick={handleLoadSample}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Sample Quiz
        </button>
      </div>

      {tab === 'single' && (
        <div className="p-4 space-y-4">
          {/* Quiz / MCQ Quick Input Options: Edit MCQ | 1. Write Text / Paste | 2. Image (Gallery / Camera) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setQuizInputMode('manual')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                quizInputMode === 'manual'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Manual / Edit MCQ
            </button>
            <button
              type="button"
              onClick={() => setQuizInputMode('text')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                quizInputMode === 'text'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              Write Text / Paste
            </button>
            {photoScanEnabled && (
              <button
                type="button"
                onClick={() => setQuizInputMode('image')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  quizInputMode === 'image'
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                Image (Gallery / Camera)
              </button>
            )}
          </div>

          {quizInputMode === 'manual' && (
            <div className="space-y-4">
          {/* Quiz Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Quiz / Video Title
              </label>
              <input
                type="text"
                value={settings.quizTitle}
                onChange={(e) => setSettings((s) => ({ ...s, quizTitle: e.target.value }))}
                placeholder="e.g. Bihar Board Class 12th VVI GK"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Subject / Set Subtitle
              </label>
              <input
                type="text"
                value={settings.subjectTag}
                onChange={(e) => setSettings((s) => ({ ...s, subjectTag: e.target.value }))}
                placeholder="e.g. Physics · Set 01"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Question Selector Strip */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {questions.map((q, idx) => {
                const slideSec = q.customTimerSeconds || settings.timerSeconds;
                const isCustom = typeof q.customTimerSeconds === 'number';
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`px-2.5 py-1 text-xs font-mono-tabular font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      idx === activeIndex
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    Q{idx + 1} · {slideSec}s{isCustom ? '*' : ''}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {questions.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllQuestions}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={addQuestion}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Q
              </button>
            </div>
          </div>

          {!activeQ ? (
            <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 space-y-3">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Abhi koi question nahi hai
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Naya question jodne ke liye Add Question, Write Text / Paste, ya Image (Gallery / Camera) par click karein.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={addQuestion}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Question
                </button>
                <button
                  type="button"
                  onClick={() => setQuizInputMode('text')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                >
                  <PenLine className="w-3.5 h-3.5" />
                  Write Text / Paste
                </button>
                {photoScanEnabled && (
                  <button
                    type="button"
                    onClick={() => setQuizInputMode('image')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Image Upload / Camera
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
          {/* Question Editor Form */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 font-mono-tabular">
                Editing Question {activeIndex + 1} of {questions.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveIndex(Math.max(0, activeIndex - 1))}
                  disabled={activeIndex <= 0}
                  title="Previous Question"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500 rounded-md transition-colors whitespace-nowrap disabled:opacity-35"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex(Math.min(questions.length - 1, activeIndex + 1))}
                  disabled={activeIndex >= questions.length - 1}
                  title="Next Question"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500 rounded-md transition-colors whitespace-nowrap disabled:opacity-35"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeQuestion(activeIndex)}
                  title="Delete Question"
                  className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              value={activeQ.question}
              onChange={(e) => updateActiveQuestion({ question: e.target.value })}
              placeholder="Hindi ya English me apna prashn likhein..."
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(['A', 'B', 'C', 'D'] as OptionKey[]).map((key) => {
                const isCorrect = activeQ.correctOption === key;
                return (
                  <div key={key} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateActiveQuestion({ correctOption: key })}
                      title={`Mark Option ${key} as Correct Answer`}
                      className={`w-8 h-9 rounded-lg text-xs font-bold shrink-0 border transition-colors ${
                        isCorrect
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500'
                      }`}
                    >
                      {key}
                    </button>
                    <input
                      type="text"
                      value={activeQ.options[key]}
                      onChange={(e) => updateOption(key, e.target.value)}
                      placeholder={`Option ${key}`}
                      className={`w-full px-2.5 py-2 text-sm rounded-lg border focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        isCorrect
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Sahi answer select karne ke liye A/B/C/D button par click karein</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                Correct: {activeQ.correctOption}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Explanation / Note (Solved PDF &amp; Answer Reveal ke liye optional)
              </label>
              <input
                type="text"
                value={activeQ.explanation || ''}
                onChange={(e) => updateActiveQuestion({ explanation: e.target.value })}
                placeholder="Short vyakhya ya trick likhein..."
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Per-Slide Timer Override */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Is Page (Q{activeIndex + 1}) ka Timer:
                </span>{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  {typeof activeQ.customTimerSeconds === 'number'
                    ? `Custom (${activeQ.customTimerSeconds}s)`
                    : `Default (${settings.timerSeconds}s)`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const curr = activeQ.customTimerSeconds ?? settings.timerSeconds;
                    updateActiveQuestion({ customTimerSeconds: Math.max(1, curr - 1) });
                  }}
                  className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  −
                </button>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={activeQ.customTimerSeconds ?? settings.timerSeconds}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(300, Number(e.target.value) || 1));
                    updateActiveQuestion({ customTimerSeconds: val });
                  }}
                  className="w-16 px-2 py-1 text-xs font-mono-tabular text-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const curr = activeQ.customTimerSeconds ?? settings.timerSeconds;
                    updateActiveQuestion({ customTimerSeconds: Math.min(300, curr + 1) });
                  }}
                  className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                >
                  +
                </button>
                {typeof activeQ.customTimerSeconds === 'number' && (
                  <button
                    type="button"
                    onClick={() => updateActiveQuestion({ customTimerSeconds: undefined })}
                    className="ml-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    Reset Default
                  </button>
                )}
              </div>
            </div>
            {/* Per-Question Animation Override */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Is Question (Q{activeIndex + 1}) ka Animation:
                  </span>{' '}
                  <span className="text-slate-500 dark:text-slate-400 capitalize">
                    {activeQ.customTransition
                      ? `Custom (${activeQ.customTransition})`
                      : `Default (${settings.slideTransition || 'slide'})`}
                  </span>
                </div>
                {activeQ.customTransition && (
                  <button
                    type="button"
                    onClick={() => updateActiveQuestion({ customTransition: undefined })}
                    className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    Reset Default
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateActiveQuestion({ customTransition: undefined })}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md border text-center transition-colors ${
                    !activeQ.customTransition
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                  }`}
                >
                  Default
                </button>
                {(
                  [
                    { id: 'slide', label: 'Slide' },
                    { id: 'fade', label: 'Fade' },
                    { id: 'zoom', label: 'Zoom' },
                    { id: 'wipe', label: 'Wipe' },
                    { id: 'none', label: 'None' },
                  ] as { id: SlideTransitionType; label: string }[]
                ).map((opt) => {
                  const selected = activeQ.customTransition === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateActiveQuestion({ customTransition: opt.id })}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md border text-center transition-colors ${
                        selected
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
            </>
          )}
            </div>
          )}

          {quizInputMode === 'text' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Yahan MCQ likhein ya paste karein. Format:{' '}
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                    Q1. ... A) ... B) ... C) ... D) ... Ans: B
                  </span>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono-tabular text-emerald-600 dark:text-emerald-400 font-semibold">
                    {parsedBulkPreview.length} Ready
                  </span>
                  {(bulkInput.trim().length > 0 || questions.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (bulkMode === 'replace' || bulkInput.trim().length === 0) {
                          handleClearAllQuestions();
                        } else {
                          setBulkInput('');
                        }
                      }}
                      className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={10}
                value={bulkInput}
                onChange={(e) => setBulkInput(e.target.value)}
                placeholder="Yahan apna MCQ question, 4 options (A, B, C, D) aur Ans likhein ya paste karein..."
                className="w-full px-3 py-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkMode"
                      checked={bulkMode === 'replace'}
                      onChange={() => setBulkMode('replace')}
                    />
                    Sirf Ye Questions Rakhein
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkMode"
                      checked={bulkMode === 'append'}
                      onChange={() => setBulkMode('append')}
                    />
                    Existing me jodein
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleParseBulk}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Convert to Slides
                </button>
              </div>
            </div>
          )}

          {quizInputMode === 'image' && photoScanEnabled && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Gallery / Camera Photo se MCQ Banayein
                  </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Apne handwritten notebook ya book ke 1–5 photo upload karein — type karne ki zaroorat nahi!
              </p>
            </div>
            {!isProActive && (
              <span className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-mono-tabular">
                {aiPhotoProOnly
                  ? 'Pro Only'
                  : `Today: ${usedScansToday}/${freeDailyLimit} Free`}
              </span>
            )}
          </div>

          {!isProActive && aiPhotoProOnly && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-amber-900 dark:text-amber-200 font-medium">
                Photo Scan feature Pro Plan par unlocked hai. Upgrade karke instant use karein.
              </span>
              <button
                type="button"
                onClick={onOpenPlans}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold rounded-lg"
              >
                <Crown className="w-3.5 h-3.5" />
                Upgrade Pro
              </button>
            </div>
          )}

          {/* Upload / Camera Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
              Gallery se Copy / Book Photos Chunein ({scanImages.length}/5)
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-semibold hover:border-indigo-500 transition-colors"
            >
              <Camera className="w-4 h-4" />
              Camera se Photo Khinchein
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleSelectScanPhotos}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleSelectScanPhotos}
              className="hidden"
            />
          </div>

          {/* Selected Images Thumbnails */}
          {scanImages.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {scanImages.map((img, i) => (
                <div
                  key={img.id}
                  className="relative group rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 aspect-[3/4]"
                >
                  <img
                    src={img.previewUrl}
                    alt={`Page ${i + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-950/80 text-white rounded">
                    P{i + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setScanImages((prev) => prev.filter((item) => item.id !== img.id))}
                    className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow"
                    title="Remove image"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Language & Optional Hint */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Output Language
              </label>
              <select
                value={scanLang}
                onChange={(e) => setScanLang(e.target.value as AiLanguageHint)}
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="auto">Auto (Copy/Book ki bhasha me)</option>
                <option value="hindi">Hindi (Devanagari Script)</option>
                <option value="english">English</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Extra Instruction / Chapter (Optional)
              </label>
              <input
                type="text"
                value={scanPrompt}
                onChange={(e) => setScanPrompt(e.target.value)}
                placeholder="e.g. Class 10 Physics · 10 MCQs banayein"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="scanInsertMode"
                  checked={scanInsertMode === 'replace'}
                  onChange={() => setScanInsertMode('replace')}
                />
                Naye MCQs se Replace karein
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="scanInsertMode"
                  checked={scanInsertMode === 'append'}
                  onChange={() => setScanInsertMode('append')}
                />
                Existing me jodein
              </label>
            </div>

            <button
              type="button"
              disabled={scanningPhotos || (scanImages.length === 0 && scanPrompt.trim().length < 3)}
              onClick={handleExtractFromPhotos}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {scanningPhotos ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Photo Read Ho Raha Hai...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Extract MCQs &amp; Build Slides
                </>
              )}
            </button>
          </div>
            </div>
          )}
        </div>
      )}

      {tab === 'saved' && (
        <div className="p-4 space-y-4">
          {/* Cloud Sync Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Cloud Sync (All Devices)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user
                    ? `Signed in as ${user.email}`
                    : 'Doosre mobile par sync karne ke liye Google se login karein.'}
                </p>
              </div>
              <button
                type="button"
                disabled={!user || savingCloud}
                onClick={onSaveToCloud}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Cloud className="w-3.5 h-3.5" />
                {savingCloud ? 'Saving...' : activeCloudQuizId ? 'Update Cloud' : 'Save to Cloud'}
              </button>
            </div>

            {user && (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {cloudQuizzes.length === 0 ? (
                  <div className="p-3 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                    Abhi koi quiz cloud me save nahi hai. Upar "Save to Cloud" par click karein.
                  </div>
                ) : (
                  cloudQuizzes.map((cq) => (
                    <div
                      key={cq.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {cq.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                          {cq.questions.length} Questions
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onLoadFromCloud(cq)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-md text-slate-700 dark:text-slate-200 hover:border-indigo-500"
                        >
                          <FolderOpen className="w-3 h-3" />
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFromCloud(cq.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
                          title="Delete saved quiz"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <hr className="border-slate-200 dark:border-slate-700" />

          {/* Offline File Backup */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Offline File Backup (.json)
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bina login ke bhi quiz ki file save karke WhatsApp par bhej sakte hain.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export Backup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportJson}
                className="hidden"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Draft browser me automatically save rehta hai.</span>
          </div>
        </div>
      )}
    </div>
  );
};
