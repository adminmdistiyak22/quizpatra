import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  Eraser,
  ExternalLink,
  FileDown,
  History,
  ImagePlus,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Palette,
  Pause,
  PenLine,
  PenTool,
  Play,
  Plus,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { SAMPLE_TOPIC_NOTE, THEME_PRESETS } from '../constants/themes';
import {
  AppConfig,
  AspectRatioMode,
  StudioSettings,
  TopicNoteDocument,
  TopicNoteSection,
} from '../types';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import {
  loadInitialNotesSettings,
  loadInitialTopicNote,
  saveNotesSettingsDraft,
  saveTopicNoteDraft,
} from '../utils/draftStorage';
import {
  buildTopicSlides,
  exportNotesVideoBlob,
  generateNotesPdfBlob,
  renderNoteSlideToCanvas,
} from '../utils/notesRenderer';
import {
  AiLanguageHint,
  CompressedScanImage,
  compressImageForAi,
  extractTopicNotesFromInput,
  getRemainingFreePdfPagesToday,
  getUsedFreeAiScansToday,
  incrementFreeAiScansToday,
} from '../utils/photoScanClient';
import { FreePdfLimitError } from '../utils/vectorPdfClient';
import { parseTheoryTextToNote, TheoryContentType } from '../utils/theoryParser';
import { BrandThemeSelector } from './BrandThemeSelector';
import { StudioHistoryPanel } from './StudioHistoryPanel';
import { VectorNoteSlidePreview } from './VectorNoteSlidePreview';
import {
  NotesHistoryItem,
  buildNotesFingerprint,
  loadStudioHistory,
  removeStudioHistoryEntry,
  saveStudioHistoryEntry,
} from '../utils/studioHistoryStorage';

interface NotesTopicStudioProps {
  user: User | null;
  appConfig: AppConfig;
  studioSettings: StudioSettings;
  isProActive: boolean;
  onOpenPlans: () => void;
  onTrackExport: () => void;
  onShareWebsite: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const NotesTopicStudio: React.FC<NotesTopicStudioProps> = ({
  user,
  appConfig,
  studioSettings,
  isProActive,
  onOpenPlans,
  onTrackExport,
  onShareWebsite,
  onNotify,
}) => {
  const [note, setNote] = useState<TopicNoteDocument>(() => loadInitialTopicNote());
  const [notesSettings, setNotesSettings] = useState<StudioSettings>(() =>
    loadInitialNotesSettings(studioSettings)
  );
  const [leftTab, setLeftTab] = useState<'content' | 'design'>('content');
  const [inputMode, setInputMode] = useState<'edit' | 'text' | 'image'>('edit');
  const [slideIndex, setSlideIndex] = useState(0);

  // Theory / Long Q / Short Q Write & Paste state
  const [contentType, setContentType] = useState<TheoryContentType>('theory');
  const [pastedTheoryText, setPastedTheoryText] = useState('');
  const [insertMode, setInsertMode] = useState<'replace' | 'append'>('replace');

  // Image Gallery / Camera + AI Topic input state
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const chLogoRef = useRef<HTMLInputElement | null>(null);
  const notesCustomBgRef = useRef<HTMLInputElement | null>(null);
  const [scanImages, setScanImages] = useState<CompressedScanImage[]>([]);
  const [topicPrompt, setTopicPrompt] = useState('');
  const [languageHint, setLanguageHint] = useState<AiLanguageHint>('auto');
  const [generatingNotes, setGeneratingNotes] = useState(false);
  const [usedScansToday, setUsedScansToday] = useState(() =>
    getUsedFreeAiScansToday(user?.uid)
  );

  // Preview playback & exports
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState({
    currentSlide: 1,
    totalSlides: 1,
    elapsedSec: 0,
    percent: 0,
  });
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [exportedVideoExt, setExportedVideoExt] = useState('webm');
  const exportAbortRef = useRef<AbortController | null>(null);
  const [proGateAction, setProGateAction] = useState<(() => void) | null>(null);
  const [notesHistory, setNotesHistory] = useState<NotesHistoryItem[]>([]);
  const [showNotesHistory, setShowNotesHistory] = useState(false);
  const [downloadingHistoryId, setDownloadingHistoryId] = useState<string | null>(null);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);

  // Fullscreen Live Teaching Board
  const [liveBoardOpen, setLiveBoardOpen] = useState(false);
  const liveSlideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [penColor, setPenColor] = useState('#EF4444');
  const [penMode, setPenMode] = useState<'pen' | 'eraser'>('pen');
  const [penSize, setPenSize] = useState(5);
  const [eraserSize, setEraserSize] = useState(28);
  const [eraserCursor, setEraserCursor] = useState<{
    x: number;
    y: number;
    diameterPx: number;
    visible: boolean;
  } | null>(null);
  const [penCursor, setPenCursor] = useState<{
    x: number;
    y: number;
    nibPx: number;
    visible: boolean;
  } | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [micChecking, setMicChecking] = useState(false);
  const [micNotice, setMicNotice] = useState<{
    message: string;
    isIframeBlocked: boolean;
  } | null>(null);
  const [liveRecording, setLiveRecording] = useState(false);
  const liveRecorderRef = useRef<MediaRecorder | null>(null);
  const liveAnimRef = useRef<number | null>(null);

  const photoScanEnabled = appConfig.aiPhotoScanEnabled !== false;
  const aiPhotoProOnly = Boolean(appConfig.aiPhotoProOnly);
  const notesPdfProOnly = Boolean(appConfig.notesPdfProOnly);
  const freeDailyLimit = Math.max(1, Math.min(100, Number(appConfig.aiPhotoFreeDailyLimit) || 5));

  const slides = useMemo(() => buildTopicSlides(note), [note]);
  const safeSlideIndex = slides.length === 0 ? 0 : Math.min(slideIndex, slides.length - 1);
  const activeSlide = slides[safeSlideIndex];
  const isPortrait = notesSettings.aspectRatio === '9:16';
  const hasNoteBody = Boolean(
    note.title.trim() ||
      note.subject.trim() ||
      note.overview.trim() ||
      note.sections.length > 0 ||
      (note.examTip || '').trim()
  );
  const hasAnyContent = Boolean(
    hasNoteBody ||
      pastedTheoryText.trim() ||
      scanImages.length > 0 ||
      topicPrompt.trim()
  );

  const usingProTheme = useMemo(() => {
    if (notesSettings.customBgUrl) return true;
    if (notesSettings.themeId === 'custom-brand') return true;
    const preset = THEME_PRESETS.find((t) => t.id === notesSettings.themeId);
    return preset?.tier === 'pro';
  }, [notesSettings.customBgUrl, notesSettings.themeId]);

  useEffect(() => {
    saveTopicNoteDraft(note);
  }, [note]);

  useEffect(() => {
    saveNotesSettingsDraft(notesSettings);
  }, [notesSettings]);

  useEffect(() => {
    setUsedScansToday(getUsedFreeAiScansToday(user?.uid));
  }, [user?.uid]);

  useEffect(() => {
    let cancelled = false;
    loadStudioHistory('notes').then((list) => {
      if (!cancelled) setNotesHistory(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const recordNotesHistorySnapshot = async (
    targetNote: TopicNoteDocument,
    targetSettings: StudioSettings,
    sourceLabel: string
  ) => {
    const hasContent = Boolean(
      targetNote.title.trim() ||
        targetNote.overview.trim() ||
        targetNote.sections.length > 0
    );
    if (!hasContent) return;
    const nowIso = new Date().toISOString();
    const item: NotesHistoryItem = {
      id: `notes-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: targetNote.title.trim() || targetNote.sections[0]?.heading || 'Untitled Topic Notes',
      subject: targetNote.subject.trim() || 'Theory & Notes',
      sectionCount: targetNote.sections.length,
      source: sourceLabel,
      fingerprint: buildNotesFingerprint(targetNote),
      note: targetNote,
      notesSettings: targetSettings,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const updated = await saveStudioHistoryEntry('notes', item);
    setNotesHistory(updated);
    if (updated[0]) setActiveHistoryId(updated[0].id);
  };

  useEffect(() => {
    if (!photoScanEnabled && inputMode === 'image') {
      setInputMode('edit');
    }
  }, [photoScanEnabled, inputMode]);

  // Render live teaching board slide when Teaching Board is open
  useEffect(() => {
    if (!liveBoardOpen) return;
    const w = isPortrait ? 720 : 1280;
    const h = isPortrait ? 1280 : 720;

    const canvas = liveSlideCanvasRef.current;
    if (canvas) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      if (ctx && activeSlide) {
        renderNoteSlideToCanvas(ctx, {
          width: w,
          height: h,
          slide: activeSlide,
          slideIndex: safeSlideIndex,
          totalSlides: slides.length,
          topicTitle: note.title,
          subjectTag: note.subject,
          entranceProgress: 1,
          settings: notesSettings,
          appConfig,
          isProActive,
          forExport: false,
        });
      }
    }
    if (inkCanvasRef.current && (inkCanvasRef.current.width !== w || inkCanvasRef.current.height !== h)) {
      inkCanvasRef.current.width = w;
      inkCanvasRef.current.height = h;
    }
  }, [
    activeSlide,
    safeSlideIndex,
    slides.length,
    note.title,
    note.subject,
    notesSettings,
    appConfig,
    isProActive,
    isPortrait,
    liveBoardOpen,
  ]);

  // Auto-play slides
  useEffect(() => {
    if (!autoPlaying || slides.length <= 1) return;
    const stepMs = Math.max(4, Math.min(45, notesSettings.timerSeconds || 12)) * 1000;
    const timer = window.setTimeout(() => {
      if (safeSlideIndex < slides.length - 1) {
        setSlideIndex(safeSlideIndex + 1);
      } else {
        setAutoPlaying(false);
        onNotify('info', 'Sabhi topic slides preview complete ho gaya.');
      }
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [autoPlaying, safeSlideIndex, slides.length, notesSettings.timerSeconds, onNotify]);

  const handleSelectImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const slots = Math.max(0, 6 - scanImages.length);
    if (slots === 0) {
      onNotify('info', 'Ek baar me maximum 6 copy/book pages upload kar sakte hain.');
      return;
    }
    try {
      const compressed = await Promise.all(files.slice(0, slots).map((f) => compressImageForAi(f, 1500)));
      setScanImages((prev) => [...prev, ...compressed].slice(0, 6));
      onNotify('success', `${compressed.length} note photo ready hai!`);
    } catch {
      onNotify('error', 'Photo process karne me problem aayi.');
    }
  };

  const applyGeneratedOrParsedNote = (incoming: TopicNoteDocument, sourceLabel: string) => {
    let nextNote: TopicNoteDocument;
    if (insertMode === 'append' && note.sections.length > 0) {
      const firstNewSlideIndex = buildTopicSlides(note).length;
      nextNote = {
        ...note,
        title: note.title || incoming.title,
        subject: note.subject || incoming.subject,
        overview: note.overview || incoming.overview,
        sections: [...note.sections, ...incoming.sections],
        examTip: note.examTip || incoming.examTip,
      };
      setNote(nextNote);
      setSlideIndex(firstNewSlideIndex);
    } else {
      nextNote = incoming;
      setNote(nextNote);
      setSlideIndex(0);
    }
    setInputMode('edit');
    setLeftTab('content');
    void recordNotesHistorySnapshot(nextNote, notesSettings, sourceLabel);
    onNotify(
      'success',
      `${sourceLabel}: ${incoming.sections.length} section preview & PDF ke liye taiyar hain!`
    );
  };

  const handleConvertPastedTheory = () => {
    const parsed = parseTheoryTextToNote(pastedTheoryText, {
      contentType,
    });
    if (!parsed) {
      onNotify('error', 'Kripya pehle apna theory text, long question ya short question likhein/paste karein.');
      return;
    }
    applyGeneratedOrParsedNote(parsed, 'Exact text');
  };

  const handleGenerateNotes = async (fromTextTabPrompt?: string) => {
    if (generatingNotes) return;
    const effectivePrompt = (fromTextTabPrompt ?? topicPrompt).trim();
    const isFromImageMode = fromTextTabPrompt === undefined;
    if (!photoScanEnabled) {
      onNotify('info', 'AI Scan / Generator abhi Admin dwara band hai.');
      return;
    }
    if (!isProActive && aiPhotoProOnly) {
      onNotify('info', 'AI Image Scan / Generator abhi sirf Pro Plan par available hai.');
      onOpenPlans();
      return;
    }
    if (!isProActive && usedScansToday >= freeDailyLimit) {
      onNotify(
        'info',
        `Aaj ka ${freeDailyLimit} Free Scan limit poora ho gaya. Unlimited ke liye Pro Plan lein.`
      );
      onOpenPlans();
      return;
    }
    if (isFromImageMode && scanImages.length === 0) {
      onNotify('error', 'Kam se kam 1 copy/book photo gallery ya camera se upload karein.');
      return;
    }
    if (!isFromImageMode && effectivePrompt.length < 3) {
      onNotify('error', 'Kam se kam topic ya question likhein (jaise "What is Light?").');
      return;
    }

    setGeneratingNotes(true);
    try {
      const generated = await extractTopicNotesFromInput({
        images: isFromImageMode ? scanImages : [],
        topicPrompt: effectivePrompt,
        languageHint,
        noteCategory: contentType,
      });
      if (!isProActive) {
        setUsedScansToday(incrementFreeAiScansToday(user?.uid));
      }
      applyGeneratedOrParsedNote(
        generated,
        isFromImageMode ? 'Image exact text' : 'Topic notes'
      );
    } catch (err) {
      onNotify('error', (err as Error).message || 'Content read karne me error aaya.');
    } finally {
      setGeneratingNotes(false);
    }
  };

  const addSection = () => {
    const newSec: TopicNoteSection = {
      id: `sec-${Date.now()}`,
      heading: `${note.sections.length + 1}. Naya Topic Heading`,
      summary: 'Is concept ka short introduction yahan likhein...',
      bulletPoints: ['Pehla mahatvapurna point', 'Doosra mahatvapurna point'],
      keyFormulaOrFact: '',
      example: '',
    };
    setNote((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    onNotify('info', 'Naya section add ho gaya.');
  };

  const updateSection = (secId: string, patch: Partial<TopicNoteSection>) => {
    setNote((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === secId ? { ...s, ...patch } : s)),
    }));
  };

  const removeSection = (secId: string) => {
    setNote((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.id !== secId),
    }));
  };

  const handleClearAllNotes = () => {
    setAutoPlaying(false);
    setSlideIndex(0);
    setPastedTheoryText('');
    setScanImages([]);
    setTopicPrompt('');
    setNote({
      id: `note-${Date.now()}`,
      title: '',
      subject: '',
      overview: '',
      sections: [],
      examTip: '',
    });
    onNotify('info', 'Theory & Notes ka sabhi content ek baar me clear ho gaya.');
  };

  const handleDownloadNotesPdf = async (overrideFreeTheme = false) => {
    if (exportingPdf) return;
    if (!hasNoteBody) {
      onNotify('info', 'Pehle Theory & Notes content add karein ya Sample Topic load karein.');
      return;
    }
    if (!isProActive && notesPdfProOnly) {
      onNotify('info', 'High-Quality Notes PDF download abhi Pro Plan ke liye reserved hai.');
      onOpenPlans();
      return;
    }
    if (!isProActive && usingProTheme && !overrideFreeTheme) {
      setProGateAction(() => () => {
        void handleDownloadNotesPdf(true);
      });
      return;
    }
    const effectiveSettings = overrideFreeTheme
      ? { ...notesSettings, themeId: 'classic-slate', customBgUrl: '' }
      : notesSettings;

    setExportingPdf(true);
    try {
      const blob = await generateNotesPdfBlob({
        note,
        settings: effectiveSettings,
        appConfig,
        isProActive,
        userId: user?.uid,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (note.title || 'study-notes').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}-typed-notes.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      void recordNotesHistorySnapshot(note, effectiveSettings, 'PDF Export');
      if (!isProActive) {
        const pdfLimit = Math.max(1, Math.min(50, Math.round(Number(appConfig.freePdfDailyPageLimit) || 3)));
        const left = getRemainingFreePdfPagesToday(user?.uid, pdfLimit);
        onNotify(
          'success',
          `High-Quality DTP Typed Notes PDF download ho gayi! (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`
        );
      } else {
        onNotify('success', 'High-Quality DTP Typed Notes PDF download ho gayi!');
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        onNotify('info', err.message);
        onOpenPlans();
      } else {
        onNotify('error', (err as Error).message || 'Notes PDF banane me problem aayi.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handleLoadHistoryItem = (id: string) => {
    const found = notesHistory.find((h) => h.id === id);
    if (!found) return;
    setAutoPlaying(false);
    setNote(found.note);
    setNotesSettings(found.notesSettings);
    setSlideIndex(0);
    setLeftTab('content');
    setInputMode('edit');
    setActiveHistoryId(found.id);
    setShowNotesHistory(false);
    onNotify('success', `"${found.title}" History se load ho gaya!`);
  };

  const handleDownloadHistoryPdf = async (id: string) => {
    if (downloadingHistoryId) return;
    const found = notesHistory.find((h) => h.id === id);
    if (!found) return;
    if (!isProActive && notesPdfProOnly) {
      onNotify('info', 'High-Quality Notes PDF download abhi Pro Plan ke liye reserved hai.');
      onOpenPlans();
      return;
    }
    const itemUsesProTheme = Boolean(
      found.notesSettings.customBgUrl ||
        found.notesSettings.themeId === 'custom-brand' ||
        THEME_PRESETS.find((t) => t.id === found.notesSettings.themeId)?.tier === 'pro'
    );
    const effectiveSettings =
      !isProActive && itemUsesProTheme
        ? { ...found.notesSettings, themeId: 'classic-slate', customBgUrl: '' }
        : found.notesSettings;

    setDownloadingHistoryId(id);
    try {
      const blob = await generateNotesPdfBlob({
        note: found.note,
        settings: effectiveSettings,
        appConfig,
        isProActive,
        userId: user?.uid,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (found.note.title || 'study-notes').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}-typed-notes.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      if (!isProActive) {
        const pdfLimit = Math.max(1, Math.min(50, Math.round(Number(appConfig.freePdfDailyPageLimit) || 3)));
        const left = getRemainingFreePdfPagesToday(user?.uid, pdfLimit);
        onNotify(
          'success',
          `Notes PDF History se download ho gayi! (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`
        );
      } else {
        onNotify('success', 'Notes PDF History se download ho gayi!');
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        onNotify('info', err.message);
        onOpenPlans();
      } else {
        onNotify('error', (err as Error).message || 'Notes PDF banane me problem aayi.');
      }
    } finally {
      setDownloadingHistoryId(null);
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    const updated = await removeStudioHistoryEntry('notes', id);
    setNotesHistory(updated);
    if (activeHistoryId === id) setActiveHistoryId(null);
    onNotify('info', 'History entry delete ho gayi.');
  };

  const handleExportNotesVideo = async (overrideFreeTheme = false) => {
    if (exportingVideo) return;
    if (slides.length === 0) {
      onNotify('info', 'Pehle notes sections add karein.');
      return;
    }
    if (!isProActive && usingProTheme && !overrideFreeTheme) {
      setProGateAction(() => () => {
        void handleExportNotesVideo(true);
      });
      return;
    }
    const effectiveSettings = overrideFreeTheme
      ? { ...notesSettings, themeId: 'classic-slate', customBgUrl: '' }
      : notesSettings;

    if (exportedVideoUrl) {
      URL.revokeObjectURL(exportedVideoUrl);
      setExportedVideoUrl(null);
    }
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportingVideo(true);
    setVideoProgress({
      currentSlide: 1,
      totalSlides: slides.length,
      elapsedSec: 0,
      percent: 0,
    });
    try {
      const { blob, extension } = await exportNotesVideoBlob({
        note,
        slides,
        settings: effectiveSettings,
        appConfig,
        isProActive,
        onProgress: setVideoProgress,
        signal: controller.signal,
      });
      const url = URL.createObjectURL(blob);
      setExportedVideoUrl(url);
      setExportedVideoExt(extension);
      onTrackExport();
      void recordNotesHistorySnapshot(note, effectiveSettings, 'Video Export');
      onNotify('success', 'Topic Teaching Video taiyar hai! Download karein.');
    } catch (err) {
      if ((err as Error).message !== 'Video export cancelled') {
        onNotify('error', (err as Error).message || 'Video export karne me dikkat aayi.');
      }
    } finally {
      setExportingVideo(false);
    }
  };

  // Ink drawing handlers
  const clearInk = () => {
    const c = inkCanvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  };

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = inkCanvasRef.current!;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
      cssX: e.clientX - rect.left,
      cssY: e.clientY - rect.top,
      scale: rect.width / Math.max(1, c.width),
    };
  };

  const updateEraserIndicator = (cssX: number, cssY: number, scale: number, sizeVal = eraserSize) => {
    const diameterPx = Math.max(22, Math.round(sizeVal * scale));
    setEraserCursor({ x: cssX, y: cssY, diameterPx, visible: true });
  };

  const updatePenIndicator = (cssX: number, cssY: number, scale: number, sizeVal = penSize) => {
    const nibPx = Math.max(6, Math.round(sizeVal * scale));
    setPenCursor({ x: cssX, y: cssY, nibPx, visible: true });
  };

  const activatePenMode = (nextColor = penColor, nextSize = penSize) => {
    setPenMode('pen');
    setPenColor(nextColor);
    setEraserCursor(null);
    const c = inkCanvasRef.current;
    if (c) {
      const rect = c.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const scale = rect.width / Math.max(1, c.width);
        setPenCursor((prev) => ({
          x: prev?.x ?? rect.width / 2,
          y: prev?.y ?? rect.height / 2,
          nibPx: Math.max(6, Math.round(nextSize * scale)),
          visible: true,
        }));
      }
    }
  };

  const activateEraserMode = (nextSize = eraserSize) => {
    setPenMode('eraser');
    setPenCursor(null);
    const c = inkCanvasRef.current;
    if (c) {
      const rect = c.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const scale = rect.width / Math.max(1, c.width);
        setEraserCursor((prev) => ({
          x: prev?.x ?? rect.width / 2,
          y: prev?.y ?? rect.height / 2,
          diameterPx: Math.max(22, Math.round(nextSize * scale)),
          visible: true,
        }));
      }
    }
  };

  const onInkDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = inkCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const { x, y, cssX, cssY, scale } = getPointerCoords(e);
    if (penMode === 'eraser') {
      updateEraserIndicator(cssX, cssY, scale);
    } else {
      updatePenIndicator(cssX, cssY, scale);
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (penMode === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = eraserSize;
      ctx.lineTo(x + 0.01, y + 0.01);
      ctx.stroke();
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penSize;
      ctx.lineTo(x + 0.01, y + 0.01);
      ctx.stroke();
    }
    setIsDrawing(true);
  };

  const onInkMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = inkCanvasRef.current;
    if (!c) return;
    const { x, y, cssX, cssY, scale } = getPointerCoords(e);
    if (penMode === 'eraser') {
      updateEraserIndicator(cssX, cssY, scale);
    } else {
      updatePenIndicator(cssX, cssY, scale);
    }
    if (!isDrawing) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const onInkUp = () => setIsDrawing(false);

  const onInkLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setIsDrawing(false);
    if (e.pointerType !== 'touch') {
      setEraserCursor((prev) => (prev ? { ...prev, visible: false } : null));
      setPenCursor((prev) => (prev ? { ...prev, visible: false } : null));
    }
  };

  const startOrStopLiveRecording = async () => {
    if (liveRecording && liveRecorderRef.current) {
      liveRecorderRef.current.stop();
      setLiveRecording(false);
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
      return;
    }
    const slideC = liveSlideCanvasRef.current;
    const inkC = inkCanvasRef.current;
    if (!slideC || !inkC) return;

    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      onNotify('error', 'Aapka browser Live Recording support nahi karta. Chrome ya Edge try karein.');
      return;
    }

    const comp = document.createElement('canvas');
    comp.width = slideC.width;
    comp.height = slideC.height;
    comp.style.position = 'fixed';
    comp.style.left = '-99999px';
    comp.style.top = '0px';
    comp.style.opacity = '0.01';
    comp.style.pointerEvents = 'none';
    document.body.appendChild(comp);
    const compCtx = comp.getContext('2d');
    if (!compCtx) {
      comp.remove();
      onNotify('error', 'Live canvas initialize nahi ho paya.');
      return;
    }

    const drawLoop = () => {
      compCtx.clearRect(0, 0, comp.width, comp.height);
      compCtx.drawImage(slideC, 0, 0);
      compCtx.drawImage(inkC, 0, 0);
      liveAnimRef.current = requestAnimationFrame(drawLoop);
    };
    drawLoop();

    const videoStream = comp.captureStream(30);
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    let micStream: MediaStream | null = null;
    if (micEnabled) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tracks.push(...micStream.getAudioTracks());
      } catch {
        onNotify('error', 'Mic permission nahi mili — video bina audio ke record hoga.');
      }
    }

    const stream = new MediaStream(tracks);
    const mimeCandidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    let rec: MediaRecorder;
    try {
      rec = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime, videoBitsPerSecond: 3500000 })
        : new MediaRecorder(stream);
    } catch {
      try {
        rec = new MediaRecorder(stream);
      } catch {
        if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
        micStream?.getTracks().forEach((t) => t.stop());
        videoStream.getVideoTracks().forEach((t) => t.stop());
        comp.remove();
        onNotify('error', 'Video recorder start nahi ho paya.');
        return;
      }
    }
    const chunks: BlobPart[] = [];
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onerror = () => {
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
      micStream?.getTracks().forEach((t) => t.stop());
      videoStream.getVideoTracks().forEach((t) => t.stop());
      comp.remove();
      setLiveRecording(false);
      onNotify('error', 'Live recording me error aaya. Dobara try karein.');
    };
    rec.onstop = () => {
      if (liveAnimRef.current) cancelAnimationFrame(liveAnimRef.current);
      micStream?.getTracks().forEach((t) => t.stop());
      videoStream.getVideoTracks().forEach((t) => t.stop());
      comp.remove();
      const finalMime = rec.mimeType || selectedMime || 'video/webm';
      const blob = new Blob(chunks, { type: finalMime });
      if (!blob.size) {
        onNotify('error', 'Live recording empty rahi. Thodi der record karke dubara save karein.');
        return;
      }
      const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(note.title || 'topic-class').replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      void recordNotesHistorySnapshot(note, notesSettings, 'Live Class');
      onNotify('success', 'Topic Live Class video download ho gaya!');
    };

    liveRecorderRef.current = rec;
    rec.start(300);
    setLiveRecording(true);
    onNotify('info', 'Topic Live Class Recording shuru ho gayi!');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 text-sm">
            <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Theory, Long &amp; Short Answer Studio (No MCQ)
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            {note.sections.length} Sections · {slides.length} Slides
          </span>
          <span aria-hidden="true">·</span>
          <span>{isProActive ? 'Pro Active (No Watermark)' : 'Free Plan (With Watermark)'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNotesHistory((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showNotesHistory
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            History ({notesHistory.length})
          </button>
          {!isProActive && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/25 whitespace-nowrap shrink-0"
            >
              <Crown className="w-3.5 h-3.5" />
              Go Pro (₹{appConfig.plan1DayPrice})
            </button>
          )}
          <button
            type="button"
            onClick={onShareWebsite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
        </div>
      </div>

      {showNotesHistory && (
        <StudioHistoryPanel
          title="Saved Theory & Notes History"
          subtitle="Website band hone ya naya topic banane par bhi aapka purana kaam yahan surakshit rehta hai — kabhi bhi Load karein ya Typed PDF download karein."
          items={notesHistory.map((item) => ({
            id: item.id,
            title: item.title,
            metaLine: `${item.subject} · ${item.sectionCount} Sections`,
            source: item.source,
            updatedAt: item.updatedAt,
            isActive: activeHistoryId === item.id,
          }))}
          emptyText="Abhi tak Theory & Notes me koi history save nahi hai. Naya note generate karein, paste karein, PDF export karein ya 'Save Current' par click karein."
          canSaveCurrent={hasNoteBody}
          onSaveCurrent={() => {
            void recordNotesHistorySnapshot(note, notesSettings, 'Manual Save').then(() => {
              onNotify('success', 'Current Theory & Notes History me save ho gaya!');
            });
          }}
          onClose={() => setShowNotesHistory(false)}
          onLoadItem={handleLoadHistoryItem}
          onDownloadItem={(id) => void handleDownloadHistoryPdf(id)}
          downloadLabel="Download PDF"
          downloadingId={downloadingHistoryId}
          onDeleteItem={(id) => void handleDeleteHistoryItem(id)}
        />
      )}

      {/* Main Two-Zone Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Theory / Long-Short Q&A (Edit | Write Text / Paste | Image) & Theme */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
          <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg overflow-x-auto no-scrollbar max-w-full">
              <button
                type="button"
                onClick={() => {
                  setLeftTab('content');
                  setInputMode('edit');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  leftTab === 'content'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Theory / Q&amp;A ({note.sections.length})
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('design')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  leftTab === 'design'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                Theme &amp; Logo
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {hasAnyContent && (
                <button
                  type="button"
                  onClick={handleClearAllNotes}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  title="Sabhi title, overview, sections aur text ek baar me clear karein"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setNote(SAMPLE_TOPIC_NOTE);
                  setSlideIndex(0);
                  setLeftTab('content');
                  setInputMode('edit');
                  onNotify('info', 'Sample "What is Light?" theory notes load ho gaya.');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Sample Topic
              </button>
            </div>
          </div>

          {leftTab === 'content' && (
            <div className="p-4 space-y-4">
              {/* 3 Clear Input Modes: Edit Content | Write Text / Paste | Image (Gallery / Camera) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setInputMode('edit')}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    inputMode === 'edit'
                      ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Edit Content
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('text')}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    inputMode === 'text'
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
                    onClick={() => setInputMode('image')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      inputMode === 'image'
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Image (Gallery / Camera)
                  </button>
                )}
              </div>

              {inputMode === 'text' && (
                <div className="space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Theory, Long Question ya Short Question Likhein / Paste Karein
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Isme koi MCQ nahi banega — jo text aap likhenge ya paste karenge wahi exact slides preview aur typed PDF me aayega.
                    </p>
                  </div>

                  {/* Content Format Selector */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'theory', label: 'Theory / Notes' },
                        { id: 'long_qa', label: 'Long Question' },
                        { id: 'short_qa', label: 'Short Question' },
                      ] as { id: TheoryContentType; label: string }[]
                    ).map((ct) => (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => setContentType(ct.id)}
                        className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors ${
                          contentType === ct.id
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {ct.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={9}
                    value={pastedTheoryText}
                    onChange={(e) => setPastedTheoryText(e.target.value)}
                    placeholder={`Example (Long / Short Q&A ya Theory):\nTitle: Prakash kya hai?\n\nQ1. प्रकाश (Light) किसे कहते हैं? इसके मुख्य गुण लिखिए।\nAns: प्रकाश एक प्रकार की ऊर्जा है जो हमारी आँखों में देखने की संवेदना उत्पन्न करती है।\n- यह सीधी रेखा में गमन करता है।\n- निर्वात में प्रकाश की चाल 3×10^8 m/s होती है।\n\nYa sirf topic naam likh kar "AI se Answer Likhein" dabayein.`}
                    className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          name="theoryInsertMode"
                          checked={insertMode === 'replace'}
                          onChange={() => setInsertMode('replace')}
                        />
                        Naye Content se Replace
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          name="theoryInsertMode"
                          checked={insertMode === 'append'}
                          onChange={() => setInsertMode('append')}
                        />
                        Existing me Jodein
                      </label>
                    </div>
                    {pastedTheoryText.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPastedTheoryText('')}
                        className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Clear Text
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {photoScanEnabled && (
                      <button
                        type="button"
                        disabled={generatingNotes || pastedTheoryText.trim().length < 3}
                        onClick={() => handleGenerateNotes(pastedTheoryText)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 disabled:opacity-45 text-slate-800 dark:text-slate-200 rounded-lg"
                      >
                        {generatingNotes ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                        )}
                        AI se Answer Likhein
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={pastedTheoryText.trim().length === 0}
                      onClick={handleConvertPastedTheory}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white rounded-lg transition-colors whitespace-nowrap ml-auto"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Convert Text &rarr; Preview &amp; PDF
                    </button>
                  </div>
                </div>
              )}

              {inputMode === 'image' && photoScanEnabled && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Copy / Book Image se Exact Theory, Long &amp; Short Q&amp;A Banayein
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Jo text aapke image me likha hoga wahi exact words Live Preview, Video aur downloaded Typed PDF me dikhenge (No MCQ).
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
                        Photo Scan feature abhi Pro Plan users ke liye active hai.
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => galleryRef.current?.click()}
                      className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border-2 border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/25 text-indigo-700 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                    >
                      <ImagePlus className="w-4 h-4" />
                      Gallery se Photos Chunein ({scanImages.length}/6)
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraRef.current?.click()}
                      className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-semibold hover:border-indigo-500"
                    >
                      <Camera className="w-4 h-4" />
                      Camera se Photo Khinchein
                    </button>
                    <input
                      ref={galleryRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleSelectImages}
                      className="hidden"
                    />
                    <input
                      ref={cameraRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleSelectImages}
                      className="hidden"
                    />
                  </div>

                  {scanImages.length > 0 && (
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {scanImages.map((img, i) => (
                        <div
                          key={img.id}
                          className="relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 aspect-[3/4] bg-slate-100 dark:bg-slate-900"
                        >
                          <img src={img.previewUrl} alt={`Note ${i + 1}`} className="w-full h-full object-cover" />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-950/80 text-white rounded">
                            P{i + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setScanImages((prev) => prev.filter((item) => item.id !== img.id))}
                            className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Extra Instruction (Optional — khali chhodein agar sirf image ka text chahiye)
                    </label>
                    <input
                      type="text"
                      value={topicPrompt}
                      onChange={(e) => setTopicPrompt(e.target.value)}
                      placeholder="e.g. Chapter 1 Physics Notes (optional)"
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        name="imgInsertMode"
                        checked={insertMode === 'replace'}
                        onChange={() => setInsertMode('replace')}
                      />
                      Naye Content se Replace
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="radio"
                        name="imgInsertMode"
                        checked={insertMode === 'append'}
                        onChange={() => setInsertMode('append')}
                      />
                      Existing me Jodein
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <select
                      value={languageHint}
                      onChange={(e) => setLanguageHint(e.target.value as AiLanguageHint)}
                      className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    >
                      <option value="auto">Auto (Image ki bhasha me)</option>
                      <option value="hindi">Hindi (Devanagari)</option>
                      <option value="english">English</option>
                    </select>

                    <button
                      type="button"
                      disabled={generatingNotes || scanImages.length === 0}
                      onClick={() => handleGenerateNotes()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      {generatingNotes ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Image Text Read Ho Raha Hai...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          Scan Image &rarr; Preview &amp; PDF
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {inputMode === 'edit' && (
                <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Topic Title
                  </label>
                  <input
                    type="text"
                    value={note.title}
                    onChange={(e) => setNote((n) => ({ ...n, title: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Subject / Chapter Subtitle
                  </label>
                  <input
                    type="text"
                    value={note.subject}
                    onChange={(e) => setNote((n) => ({ ...n, subject: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Topic Overview / Definition (Intro Slide &amp; PDF Top Box)
                </label>
                <textarea
                  rows={2}
                  value={note.overview}
                  onChange={(e) => setNote((n) => ({ ...n, overview: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Topic Sections ({note.sections.length})
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {hasAnyContent && (
                    <button
                      type="button"
                      onClick={handleClearAllNotes}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addSection}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Section
                  </button>
                </div>
              </div>

              {note.sections.length === 0 ? (
                <div className="p-5 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 space-y-3">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Abhi koi theory section nahi hai
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Naya notes/question jodne ke liye Add Section, Write Text / Paste, ya Image (Gallery / Camera) par click karein.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={addSection}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Section
                    </button>
                    <button
                      type="button"
                      onClick={() => setInputMode('text')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      Write Text / Paste
                    </button>
                    {photoScanEnabled && (
                      <button
                        type="button"
                        onClick={() => setInputMode('image')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Image Scan
                      </button>
                    )}
                  </div>
                </div>
              ) : (
              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {note.sections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                        Section {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSection(sec.id)}
                        className="p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                        title="Delete section"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={sec.heading}
                      onChange={(e) => updateSection(sec.id, { heading: e.target.value })}
                      placeholder="Section heading..."
                      className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                    <textarea
                      rows={2}
                      value={sec.summary}
                      onChange={(e) => updateSection(sec.id, { summary: e.target.value })}
                      placeholder="Short summary paragraph..."
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                    />
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Bullet Points (har line ek alag bullet banega)
                      </label>
                      <textarea
                        rows={3}
                        value={sec.bulletPoints.join('\n')}
                        onChange={(e) =>
                          updateSection(sec.id, {
                            bulletPoints: e.target.value.split('\n'),
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={sec.keyFormulaOrFact || ''}
                        onChange={(e) =>
                          updateSection(sec.id, { keyFormulaOrFact: e.target.value })
                        }
                        placeholder="Key Formula / Fact (optional)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={sec.example || ''}
                        onChange={(e) => updateSection(sec.id, { example: e.target.value })}
                        placeholder="Real-life Example (optional)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                ))}
              </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Exam Tip / Quick Revision Note (Optional)
                </label>
                <input
                  type="text"
                  value={note.examTip || ''}
                  onChange={(e) => setNote((n) => ({ ...n, examTip: e.target.value }))}
                  placeholder="Board Exam / Revision tip..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
                </div>
              )}
            </div>
          )}

          {leftTab === 'design' && (
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: '16:9', label: 'YouTube (16:9)' },
                    { id: '9:16', label: 'Shorts / Reels (9:16)' },
                  ] as { id: AspectRatioMode; label: string }[]
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setNotesSettings((s) => ({ ...s, aspectRatio: fmt.id }))}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      notesSettings.aspectRatio === fmt.id
                        ? 'bg-indigo-600 border-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Slide &amp; Notes Theme (MCQ Style + Custom Brand Theme)
                </label>
                <BrandThemeSelector
                  selectedThemeId={notesSettings.themeId}
                  customBrandTheme={notesSettings.customBrandTheme}
                  isProActive={isProActive}
                  showTierBadges
                  showSurfaceToggle
                  hasCustomBgImage={Boolean(notesSettings.customBgUrl)}
                  onSelectPreset={(themeId) =>
                    setNotesSettings((s) => ({ ...s, themeId, customBgUrl: '' }))
                  }
                  onSelectCustomBrand={(nextBrand) =>
                    setNotesSettings((s) => ({
                      ...s,
                      themeId: 'custom-brand',
                      customBgUrl: '',
                      customBrandTheme: nextBrand,
                    }))
                  }
                />
              </div>

              {/* Custom Background Page Upload (same as MCQ Studio) */}
              <div className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Custom Background Page Upload
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => notesCustomBgRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      {notesSettings.customBgUrl ? 'Change Page' : 'Upload Page'}
                    </button>
                    {notesSettings.customBgUrl && (
                      <button
                        type="button"
                        onClick={() => setNotesSettings((s) => ({ ...s, customBgUrl: '' }))}
                        className="text-xs text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    ref={notesCustomBgRef}
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const dataUrl = await compressImageDataUrl(file, 1440, 220000);
                      setNotesSettings((s) => ({ ...s, customBgUrl: dataUrl }));
                      onNotify('success', 'Custom background page upload ho gaya!');
                    }}
                    className="hidden"
                  />
                </div>
                {notesSettings.customBgUrl && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300">
                        Overlay: {notesSettings.customBgOverlayOpacity}%
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setNotesSettings((s) => ({ ...s, customTextMode: 'light' }))
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            notesSettings.customTextMode === 'light'
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          Light Text
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setNotesSettings((s) => ({ ...s, customTextMode: 'dark' }))
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                            notesSettings.customTextMode === 'dark'
                              ? 'bg-white text-slate-900 border border-slate-300'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          Dark Text
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={notesSettings.customBgOverlayOpacity}
                      onChange={(e) =>
                        setNotesSettings((s) => ({
                          ...s,
                          customBgOverlayOpacity: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-indigo-600"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Channel / Coaching Name
                  </label>
                  <input
                    type="text"
                    value={notesSettings.channelName}
                    onChange={(e) =>
                      setNotesSettings((s) => ({ ...s, channelName: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Slide Duration (Video Export): {notesSettings.timerSeconds}s
                  </label>
                  <input
                    type="range"
                    min={5}
                    max={40}
                    value={notesSettings.timerSeconds}
                    onChange={(e) =>
                      setNotesSettings((s) => ({ ...s, timerSeconds: Number(e.target.value) }))
                    }
                    className="w-full accent-indigo-600 mt-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Footer CTA Line
                </label>
                <input
                  type="text"
                  value={notesSettings.channelFooter}
                  onChange={(e) =>
                    setNotesSettings((s) => ({ ...s, channelFooter: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => chLogoRef.current?.click()}
                    className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                  >
                    {notesSettings.channelLogoUrl ? 'Change Channel Logo' : 'Upload Channel Logo (Pro)'}
                  </button>
                  {notesSettings.channelLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setNotesSettings((s) => ({ ...s, channelLogoUrl: '' }))}
                      className="text-xs text-rose-600 hover:underline"
                    >
                      Remove Logo
                    </button>
                  )}
                </div>
                {notesSettings.channelLogoUrl && (
                  <img
                    src={notesSettings.channelLogoUrl}
                    alt="Channel logo preview"
                    className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700"
                  />
                )}
                <input
                  ref={chLogoRef}
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const dataUrl = await compressImageDataUrl(file, 256, 120000);
                    setNotesSettings((s) => ({ ...s, channelLogoUrl: dataUrl }));
                  }}
                  className="hidden"
                />
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Live Slide Preview + Live Board + Video & Typed PDF Export */}
        <div className="lg:col-span-7 lg:sticky lg:top-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Live Notes Slide Preview
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                Slide {slides.length === 0 ? 0 : safeSlideIndex + 1} / {slides.length}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                {isPortrait ? '9:16 Shorts' : '16:9 YouTube'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                <button
                  type="button"
                  onClick={() => setNotesSettings((s) => ({ ...s, aspectRatio: '16:9' }))}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    !isPortrait
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  16:9
                </button>
                <button
                  type="button"
                  onClick={() => setNotesSettings((s) => ({ ...s, aspectRatio: '9:16' }))}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    isPortrait
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  9:16
                </button>
              </div>

              <button
                type="button"
                disabled={!activeSlide}
                onClick={() => setLiveBoardOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Open Teaching Board (Pen &amp; Mic)
              </button>
            </div>
          </div>

          <div className="w-full bg-slate-950 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 flex items-center justify-center p-2 sm:p-3">
            <VectorNoteSlidePreview
              slide={activeSlide}
              slideIndex={safeSlideIndex}
              totalSlides={slides.length}
              topicTitle={note.title}
              subjectTag={note.subject}
              settings={notesSettings}
              appConfig={appConfig}
              isProActive={isProActive}
            />
          </div>

          {/* Slide Navigation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeSlideIndex === 0}
                onClick={() => {
                  setAutoPlaying(false);
                  setSlideIndex(Math.max(0, safeSlideIndex - 1));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={safeSlideIndex >= slides.length - 1}
                onClick={() => {
                  setAutoPlaying(false);
                  setSlideIndex(Math.min(slides.length - 1, safeSlideIndex + 1));
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={slides.length <= 1}
              onClick={() => setAutoPlaying((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-40 ${
                autoPlaying
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              {autoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {autoPlaying ? 'Stop Auto Play' : 'Auto Play Slides'}
            </button>
          </div>

          {/* Export Actions */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleDownloadNotesPdf(false)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl transition-colors"
            >
              <FileDown className="w-4 h-4" />
              {exportingPdf
                ? 'Creating Typed PDF...'
                : !isProActive && notesPdfProOnly
                ? 'Typed Study Notes PDF (Pro)'
                : 'Download High-Quality Typed Notes PDF'}
            </button>

            <button
              type="button"
              disabled={exportingVideo || slides.length === 0}
              onClick={() => void handleExportNotesVideo(false)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl transition-colors"
            >
              <Video className="w-4 h-4" />
              {exportingVideo
                ? `Rendering ${videoProgress.percent}%`
                : `Export ${notesSettings.aspectRatio} Topic Video`}
            </button>
          </div>

          {exportingVideo && (
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-indigo-900 dark:text-indigo-200">
                  Rendering Slide {videoProgress.currentSlide} / {videoProgress.totalSlides} ({videoProgress.percent}%)
                </span>
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="text-rose-600 font-semibold hover:underline"
                >
                  Cancel
                </button>
              </div>
              <div className="w-full h-2 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{ width: `${videoProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {exportedVideoUrl && !exportingVideo && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                Topic Video Ready (.{exportedVideoExt})
              </span>
              <a
                href={exportedVideoUrl}
                download={`${(note.title || 'topic-notes').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${exportedVideoExt}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                Save Video
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Live Teaching Board for Topic Notes */}
      {liveBoardOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
          <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">Topic Live Teaching Board</span>
              <span className="text-xs text-slate-400 font-mono-tabular">
                Slide {safeSlideIndex + 1}/{slides.length}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => activatePenMode()}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border mr-0.5 ${
                  penMode === 'pen'
                    ? 'bg-slate-800 border-white text-white'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
                title="Pen Mode chalu karein"
              >
                <PenTool className="w-3.5 h-3.5" />
                Pen
              </button>
              {['#EF4444', '#F59E0B', '#10B981', '#38BDF8', '#FFFFFF'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => activatePenMode(col)}
                  className={`w-6 h-6 rounded-full border-2 ${
                    penMode === 'pen' && penColor === col ? 'border-white scale-110' : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: col }}
                  title={`Color ${col}`}
                />
              ))}
              <label
                title="Custom Pen Color"
                className={`relative w-6 h-6 rounded-full border-2 cursor-pointer overflow-hidden flex items-center justify-center shrink-0 ${
                  penMode === 'pen' &&
                  !['#EF4444', '#F59E0B', '#10B981', '#38BDF8', '#FFFFFF'].includes(penColor)
                    ? 'border-white scale-110'
                    : 'border-slate-500'
                }`}
                style={{
                  background:
                    'conic-gradient(#ef4444, #f59e0b, #10b981, #38bdf8, #8b5cf6, #ec4899, #ef4444)',
                }}
              >
                <input
                  type="color"
                  value={penColor}
                  onChange={(e) => activatePenMode(e.target.value)}
                  aria-label="Custom Pen Color"
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>

              {penMode === 'pen' && (
                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(2, penSize - 1);
                      setPenSize(next);
                      activatePenMode(penColor, next);
                    }}
                    className="w-4 h-4 rounded bg-slate-700 hover:bg-slate-600 font-bold flex items-center justify-center"
                    title="Pen patla karein"
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min={2}
                    max={24}
                    value={penSize}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setPenSize(next);
                      activatePenMode(penColor, next);
                    }}
                    aria-label="Pen Size"
                    className="w-16 sm:w-20 accent-indigo-500 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(24, penSize + 1);
                      setPenSize(next);
                      activatePenMode(penColor, next);
                    }}
                    className="w-4 h-4 rounded bg-slate-700 hover:bg-slate-600 font-bold flex items-center justify-center"
                    title="Pen mota karein"
                  >
                    +
                  </button>
                  <span className="font-mono-tabular w-7 text-right">{penSize}px</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => activateEraserMode()}
                className={`px-2.5 py-1 text-xs rounded-md border ${
                  penMode === 'eraser'
                    ? 'bg-slate-700 border-white text-white'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Eraser className="w-3.5 h-3.5 inline mr-1" />
                Eraser
              </button>

              {penMode === 'eraser' && (
                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(10, eraserSize - 4);
                      setEraserSize(next);
                      activateEraserMode(next);
                    }}
                    className="w-4 h-4 rounded bg-slate-700 hover:bg-slate-600 font-bold flex items-center justify-center"
                    title="Eraser chota karein"
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    value={eraserSize}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setEraserSize(next);
                      activateEraserMode(next);
                    }}
                    aria-label="Eraser Size"
                    className="w-16 sm:w-20 accent-rose-400 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(90, eraserSize + 4);
                      setEraserSize(next);
                      activateEraserMode(next);
                    }}
                    className="w-4 h-4 rounded bg-slate-700 hover:bg-slate-600 font-bold flex items-center justify-center"
                    title="Eraser bada karein"
                  >
                    +
                  </button>
                  <span className="font-mono-tabular w-8 text-right">{eraserSize}px</span>
                </div>
              )}

              <button
                type="button"
                onClick={clearInk}
                className="px-2.5 py-1 text-xs rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                Clear Ink
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (micChecking) return;
                  if (micEnabled) {
                    setMicEnabled(false);
                    setMicNotice(null);
                    return;
                  }
                  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    const msg = 'Is browser me microphone supported nahi hai.';
                    setMicNotice({ message: msg, isIframeBlocked: false });
                    onNotify('error', msg);
                    return;
                  }
                  setMicChecking(true);
                  setMicNotice(null);
                  try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    stream.getTracks().forEach((t) => t.stop());
                    setMicEnabled(true);
                    onNotify('success', 'Mic ON ho gaya! Record Class me aapki aawaz record hogi.');
                  } catch (err) {
                    setMicEnabled(false);
                    const errorName = err instanceof DOMException ? err.name : '';
                    const errorMsg = err instanceof Error ? err.message.toLowerCase() : '';
                    const inIframe = (() => {
                      try {
                        return window.self !== window.top;
                      } catch {
                        return true;
                      }
                    })();
                    const isIframeBlocked =
                      inIframe &&
                      (errorName === 'NotAllowedError' ||
                        errorMsg.includes('policy') ||
                        errorMsg.includes('denied'));
                    if (isIframeBlocked) {
                      setMicNotice({
                        message:
                          'Preview frame me Mic block hai. Direct Tab me kholne par Mic ON ho jayega, ya bina mic ke Record Class chalayein.',
                        isIframeBlocked: true,
                      });
                    } else {
                      setMicNotice({
                        message: 'Browser address bar ke lock icon se Mic permission Allow karein.',
                        isIframeBlocked: false,
                      });
                    }
                  } finally {
                    setMicChecking(false);
                  }
                }}
                disabled={liveRecording || micChecking}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border ${
                  micEnabled
                    ? 'bg-emerald-950/60 border-emerald-600 text-emerald-300'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                {micChecking ? 'Checking...' : micEnabled ? 'Mic On' : 'Mic Off'}
              </button>

              <button
                type="button"
                onClick={startOrStopLiveRecording}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg ${
                  liveRecording
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                }`}
              >
                {liveRecording ? <Square className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
                {liveRecording ? 'Stop & Save Video' : 'Record Class'}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (liveRecording) startOrStopLiveRecording();
                  setMicNotice(null);
                  setEraserCursor(null);
                  setPenCursor(null);
                  setLiveBoardOpen(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {micNotice && !micEnabled && (
            <div className="px-4 py-2 bg-amber-950/70 border-b border-amber-700/60 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>{micNotice.message}</span>
              <div className="flex items-center gap-2 shrink-0">
                {micNotice.isIframeBlocked && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Direct Tab me Mic Chalu Karein
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setMicNotice(null)}
                  className="p-1 rounded text-amber-300 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            <div
              className={`relative rounded-xl overflow-hidden shadow-2xl border border-slate-800 ${
                isPortrait ? 'h-full max-h-[82vh] aspect-[9/16]' : 'w-full max-w-5xl aspect-video'
              }`}
            >
              <canvas ref={liveSlideCanvasRef} className="w-full h-full block" />
              <canvas
                ref={inkCanvasRef}
                onPointerDown={onInkDown}
                onPointerMove={onInkMove}
                onPointerUp={onInkUp}
                onPointerLeave={onInkLeave}
                className="absolute inset-0 w-full h-full touch-none cursor-none"
              />
              {penMode === 'pen' && penCursor?.visible && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${penCursor.x}px`,
                    top: `${penCursor.y}px`,
                  }}
                >
                  <div
                    className="rounded-full border border-white shadow-[0_0_0_1.5px_rgba(15,23,42,0.85)]"
                    style={{
                      width: `${penCursor.nibPx}px`,
                      height: `${penCursor.nibPx}px`,
                      backgroundColor: penColor,
                    }}
                  />
                  <div className="absolute left-full top-full -ml-0.5 -mt-0.5 rounded-full bg-slate-900/90 border border-white/90 p-1 shadow-md">
                    <PenTool className="w-3 h-3 text-white" />
                  </div>
                </div>
              )}
              {penMode === 'eraser' && eraserCursor?.visible && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-white/25 shadow-[0_0_0_1.5px_rgba(15,23,42,0.85)] flex items-center justify-center"
                  style={{
                    left: `${eraserCursor.x}px`,
                    top: `${eraserCursor.y}px`,
                    width: `${eraserCursor.diameterPx}px`,
                    height: `${eraserCursor.diameterPx}px`,
                  }}
                >
                  <Eraser className="w-3.5 h-3.5 text-slate-900 drop-shadow-[0_1px_1px_rgba(255,255,255,0.95)]" />
                </div>
              )}
            </div>
          </div>

          <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={safeSlideIndex === 0}
              onClick={() => {
                clearInk();
                setSlideIndex(Math.max(0, safeSlideIndex - 1));
              }}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg disabled:opacity-40"
            >
              Prev Slide
            </button>
            <button
              type="button"
              disabled={safeSlideIndex >= slides.length - 1}
              onClick={() => {
                clearInk();
                setSlideIndex(Math.min(slides.length - 1, safeSlideIndex + 1));
              }}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg disabled:opacity-40"
            >
              Next Slide
            </button>
          </div>
        </div>
      )}

      {/* Pro Theme Gate Modal */}
      {proGateAction && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Pro Background / Theme Selected
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Custom Background Page upload aur Pro Themes ke saath export karne ke liye Paid Plan
                  (sirf ₹{appConfig.plan1DayPrice} se shuru) zaroori hai. Ya aap Free theme par
                  export kar sakte hain.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const fn = proGateAction;
                  setNotesSettings((s) => ({ ...s, themeId: 'classic-slate', customBgUrl: '' }));
                  setProGateAction(null);
                  setTimeout(() => fn(), 40);
                }}
                className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg"
              >
                Free Theme me Export Karein
              </button>
              <button
                type="button"
                onClick={() => {
                  setProGateAction(null);
                  onOpenPlans();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
              >
                <Crown className="w-3.5 h-3.5" />
                Upgrade Plans (₹{appConfig.plan1DayPrice})
              </button>
              <button
                type="button"
                onClick={() => setProGateAction(null)}
                className="px-3 py-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
