import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Crown,
  Download,
  Edit3,
  Eye,
  FileText,
  Heading,
  History,
  Image as ImageIcon,
  LayoutGrid,
  ListChecks,
  Loader2,
  Palette,
  PenLine,
  Plus,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { THEME_PRESETS } from '../constants/themes';
import { AppConfig, StudioSettings } from '../types';
import { parseBulkQuestions } from '../utils/bulkParser';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import {
  PdfBlock,
  PdfDocumentData,
  PdfFontSize,
  PdfLayoutMode,
  createDefaultPdfDocument,
  generatePdfStudioBlob,
} from '../utils/pdfStudioRenderer';
import {
  getPresetDisplayName,
  resolveA4Palette,
  resolveAdminFreePdfConfig,
} from '../utils/themePalette';
import { BrandThemeSelector } from './BrandThemeSelector';
import { StudioHistoryPanel } from './StudioHistoryPanel';
import { VectorA4Preview } from './VectorA4Preview';
import {
  PdfHistoryItem,
  buildPdfFingerprint,
  loadStudioHistory,
  removeStudioHistoryEntry,
  saveStudioHistoryEntry,
} from '../utils/studioHistoryStorage';
import {
  AiLanguageHint,
  CompressedScanImage,
  ExtractedPdfBlockPayload,
  PdfDocStyle,
  PdfSubjectKey,
  compressImageForAi,
  createSubjectPdfBlocks,
  extractExactPdfBlocksFromImages,
  getRemainingFreePdfPagesToday,
  getUsedFreeAiScansToday,
  incrementFreeAiScansToday,
} from '../utils/photoScanClient';
import { FreePdfLimitError } from '../utils/vectorPdfClient';

interface PdfStudioProps {
  user: User | null;
  appConfig: AppConfig;
  studioSettings: StudioSettings;
  isProActive: boolean;
  onOpenPlans: () => void;
  onTrackExport: () => void;
  onShareWebsite?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const PDF_DRAFT_STORAGE_KEY = 'quizpatra_pdf_studio_draft_v1';

const SUBJECT_OPTIONS: Array<{
  key: PdfSubjectKey;
  label: string;
  samples: string[];
}> = [
  {
    key: 'all',
    label: 'All Subjects',
    samples: [
      'General Science & GK Revision Sheet',
      'Important Exam Q&A Practice Paper',
    ],
  },
  {
    key: 'maths',
    label: 'Maths',
    samples: [
      'Class 10 Trigonometry Formulas & 5 Solved Questions',
      'Percentage & Profit-Loss Short Tricks + Practice Set',
    ],
  },
  {
    key: 'science',
    label: 'Science (Phy/Chem/Bio)',
    samples: [
      'Chemical Reactions & Equations Important Notes & Balanced Eqs',
      'Human Digestive System & Life Processes Q&A',
      'Newton Laws of Motion & Numericals',
    ],
  },
  {
    key: 'hindi',
    label: 'Hindi / Sanskrit',
    samples: [
      'हिंदी व्याकरण — समास और संधि के नियम व उदाहरण',
      'प्रधानाचार्य को अवकाश के लिए प्रार्थना पत्र व निबंध',
    ],
  },
  {
    key: 'english',
    label: 'English',
    samples: [
      'English Tenses Complete Rules Chart & 10 Practice Questions',
      'Active & Passive Voice Rules + Formal Letter Format',
    ],
  },
  {
    key: 'sst_gk',
    label: 'Social / History / GK',
    samples: [
      '1857 की क्रांति और भारतीय स्वतंत्रता संग्राम मुख्य बिंदु',
      'Indian Constitution Important Articles & GK Test',
    ],
  },
  {
    key: 'commerce',
    label: 'Commerce / Eco',
    samples: [
      'Golden Rules of Accounting & Journal Entry Examples',
      'Law of Demand & Elasticity Revision Notes',
    ],
  },
  {
    key: 'computer',
    label: 'Computer / IT',
    samples: [
      'Computer Fundamentals, Memory & MS Office Shortcut Keys',
      'HTML & Python Basics Revision Sheet',
    ],
  },
];

const DOC_STYLE_OPTIONS: Array<{ key: PdfDocStyle; label: string }> = [
  { key: 'notes', label: 'Chapter Notes (Theory + Points)' },
  { key: 'exam_paper', label: 'Exam Paper (MCQ + Q&A)' },
  { key: 'mcq_test', label: 'MCQ Practice Test (A/B/C/D)' },
  { key: 'qa_sheet', label: 'Short & Long Q&A Sheet' },
  { key: 'formula_sheet', label: 'Formula / Rules Revision Sheet' },
];

function sanitizeLoadedBlocks(blocks: unknown[]): PdfBlock[] {
  const result: PdfBlock[] = [];
  blocks.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const b = raw as Record<string, unknown>;
    const id = typeof b.id === 'string' && b.id ? b.id : `pdf-blk-restored-${idx}`;
    const pageBreakBefore = Boolean(b.pageBreakBefore);
    if (b.type === 'heading') {
      result.push({
        id,
        type: 'heading',
        text: typeof b.text === 'string' ? b.text : '',
        align: b.align === 'center' ? 'center' : 'left',
        pageBreakBefore,
      });
    } else if (b.type === 'image') {
      result.push({
        id,
        type: 'image',
        imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
        caption: typeof b.caption === 'string' ? b.caption : '',
        pageBreakBefore,
      });
    } else if (b.type === 'mcq') {
      const corr = b.correctOption;
      result.push({
        id,
        type: 'mcq',
        question: typeof b.question === 'string' ? b.question : '',
        optionA: typeof b.optionA === 'string' ? b.optionA : '',
        optionB: typeof b.optionB === 'string' ? b.optionB : '',
        optionC: typeof b.optionC === 'string' ? b.optionC : '',
        optionD: typeof b.optionD === 'string' ? b.optionD : '',
        correctOption: corr === 'B' || corr === 'C' || corr === 'D' ? corr : 'A',
        explanation: typeof b.explanation === 'string' ? b.explanation : '',
        marks: typeof b.marks === 'string' ? b.marks : '',
        pageBreakBefore,
      });
    } else if (b.type === 'text') {
      result.push({
        id,
        type: 'text',
        heading: typeof b.heading === 'string' ? b.heading : '',
        body: typeof b.body === 'string' ? b.body : '',
        bullets: Array.isArray(b.bullets) ? b.bullets.map((item) => String(item ?? '')) : [],
        callout: typeof b.callout === 'string' ? b.callout : '',
        marks: typeof b.marks === 'string' ? b.marks : '',
        pageBreakBefore,
      });
    }
  });
  return result;
}

function loadInitialPdfDoc(studioSettings: StudioSettings): PdfDocumentData {
  const defaults = createDefaultPdfDocument(studioSettings);
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(PDF_DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PdfDocumentData>;
        if (parsed && Array.isArray(parsed.blocks)) {
          return {
            ...defaults,
            instituteName:
              typeof parsed.instituteName === 'string'
                ? parsed.instituteName
                : defaults.instituteName,
            docTitle:
              typeof parsed.docTitle === 'string' ? parsed.docTitle : defaults.docTitle,
            subtitle:
              typeof parsed.subtitle === 'string' ? parsed.subtitle : defaults.subtitle,
            batchOrClass:
              typeof parsed.batchOrClass === 'string'
                ? parsed.batchOrClass
                : defaults.batchOrClass,
            dateText:
              typeof parsed.dateText === 'string' ? parsed.dateText : defaults.dateText,
            timeLimit:
              typeof parsed.timeLimit === 'string' ? parsed.timeLimit : defaults.timeLimit,
            maxMarks:
              typeof parsed.maxMarks === 'string' ? parsed.maxMarks : defaults.maxMarks,
            footerText:
              typeof parsed.footerText === 'string' ? parsed.footerText : defaults.footerText,
            logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl : defaults.logoUrl,
            layoutMode: parsed.layoutMode === '2col' ? '2col' : '1col',
            colorTheme:
              parsed.colorTheme === 'classic' ||
              parsed.colorTheme === 'emerald' ||
              parsed.colorTheme === 'crimson'
                ? parsed.colorTheme
                : 'indigo',
            themePresetId:
              typeof parsed.themePresetId === 'string' && parsed.themePresetId
                ? parsed.themePresetId
                : defaults.themePresetId,
            customBrandTheme:
              parsed.customBrandTheme && typeof parsed.customBrandTheme === 'object'
                ? parsed.customBrandTheme
                : defaults.customBrandTheme,
            fontSize:
              parsed.fontSize === 'compact' || parsed.fontSize === 'large'
                ? parsed.fontSize
                : 'medium',
            mcqMode: parsed.mcqMode === 'solved' ? 'solved' : 'practice',
            showQuestionNumbers:
              typeof parsed.showQuestionNumbers === 'boolean'
                ? parsed.showQuestionNumbers
                : defaults.showQuestionNumbers,
            blocks: sanitizeLoadedBlocks(parsed.blocks),
          };
        }
      }
    } catch {
      // Fallback to default starter template
    }
  }
  return defaults;
}

function mapExtractedPayloadToBlocks(
  rawBlocks: ExtractedPdfBlockPayload[],
  baseTs: number
): PdfBlock[] {
  return rawBlocks.map((blk, idx) => {
    if (blk.type === 'heading') {
      return {
        id: `pdf-ex-${baseTs}-${idx}`,
        type: 'heading',
        text: blk.text || blk.heading || 'Section',
        align: blk.align || 'left',
      };
    }
    if (blk.type === 'mcq') {
      return {
        id: `pdf-ex-${baseTs}-${idx}`,
        type: 'mcq',
        question: blk.question || blk.heading || '',
        optionA: blk.optionA || '',
        optionB: blk.optionB || '',
        optionC: blk.optionC || '',
        optionD: blk.optionD || '',
        correctOption: blk.correctOption || 'A',
        explanation: blk.explanation || '',
        marks: blk.marks || '',
      };
    }
    return {
      id: `pdf-ex-${baseTs}-${idx}`,
      type: 'text',
      heading: blk.heading || '',
      body: blk.body || '',
      bullets: Array.isArray(blk.bullets) ? blk.bullets : [],
      callout: blk.callout || '',
      marks: blk.marks || '',
    };
  });
}

function hasExplicitMcqMarkers(text: string): boolean {
  const hasA = /(?:^|\s)(?:\([Aaकअ]\)|[Aaकअ]\s*[\)\.\:\-])\s+\S/m.test(text);
  const hasB = /(?:^|\s)(?:\([Bbखब]\)|[Bbखब]\s*[\)\.\:\-])\s+\S/m.test(text);
  return hasA && hasB;
}

function parseUniversalTextToPdfBlocks(
  rawText: string,
  formatHint: 'auto' | 'notes' | 'mcq',
  _fallbackTitle: string,
  _fallbackSubtitle: string
): { title?: string; subtitle?: string; blocks: PdfBlock[] } {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const baseTs = Date.now();
  if (!normalized) return { blocks: [] };

  // 1. Only convert to MCQs when user selected MCQs OR explicit A/B option markers are present
  if (formatHint === 'mcq' || (formatHint === 'auto' && hasExplicitMcqMarkers(normalized))) {
    const parsedMcqs = parseBulkQuestions(normalized);
    if (parsedMcqs.length > 0) {
      return {
        blocks: parsedMcqs.map((q, idx) => ({
          id: `pdf-pmcq-${baseTs}-${idx}`,
          type: 'mcq',
          question: q.question,
          optionA: q.options.A,
          optionB: q.options.B,
          optionC: q.options.C,
          optionD: q.options.D,
          correctOption: q.correctOption,
          explanation: q.explanation || '',
          marks: '1 Mark',
        })),
      };
    }
  }

  // 2. Extract optional Title: / Subject: header lines without altering remaining lines
  const rawLines = normalized.split('\n');
  let customTitle = '';
  let customSubject = '';
  const keptLines: string[] = [];
  for (const rawLine of rawLines) {
    const t = rawLine.trim();
    if (!customTitle && /^Title\s*[:\-]\s*(.+)$/i.test(t)) {
      customTitle = t.replace(/^Title\s*[:\-]\s*/i, '').trim();
      continue;
    }
    if (!customSubject && /^Subject\s*[:\-]\s*(.+)$/i.test(t)) {
      customSubject = t.replace(/^Subject\s*[:\-]\s*/i, '').trim();
      continue;
    }
    keptLines.push(rawLine);
  }

  const cleaned = keptLines.join('\n').trim();
  if (!cleaned) return { blocks: [] };

  // 3. Split into logical chunks: blank lines first; if single dense chunk, split on Q-markers or #headings
  let chunks = cleaned
    .split(/\n\s*\n+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const qBoundaryRegex =
    /^(?:#{1,3}\s+|(?:Q(?:ues(?:tion)?)?|प्र(?:श्न)?)\s*[\.\:\-]?\s*\d*\s*[\.\:\-\)]\s*|\d+\s*[\.\)]\s+)/i;

  if (chunks.length === 1 && cleaned.includes('\n')) {
    const lines = cleaned.split('\n');
    const boundaryCount = lines.filter((l) => qBoundaryRegex.test(l.trim())).length;
    if (boundaryCount >= 2) {
      const grouped: string[] = [];
      let current: string[] = [];
      for (const line of lines) {
        if (qBoundaryRegex.test(line.trim()) && current.length > 0) {
          grouped.push(current.join('\n').trim());
          current = [line];
        } else {
          current.push(line);
        }
      }
      if (current.length > 0) grouped.push(current.join('\n').trim());
      if (grouped.length > 1) chunks = grouped;
    }
  }

  const bulletLineRegex = /^(?:[-*•▪▫◦])\s+(.+)$/;
  const calloutPrefixRegex =
    /^(?:Formula|Note|Tip|Trick|Ans(?:wer)?|Key\s*(?:Point|Formula)|सूत्र|उत्तर|नोट)\s*[:\-]\s*(.+)$/i;

  const blocks: PdfBlock[] = chunks.map((chunk, idx) => {
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const firstLine = lines[0] || '';
    if (lines.length === 1 && /^#{1,3}\s+/.test(firstLine)) {
      return {
        id: `pdf-phd-${baseTs}-${idx}`,
        type: 'heading',
        text: firstLine.replace(/^#{1,3}\s+/, '').trim(),
        align: 'left',
      };
    }

    let heading = '';
    let contentLines = lines;

    if (/^#{1,3}\s+/.test(firstLine)) {
      heading = firstLine.replace(/^#{1,3}\s+/, '').trim();
      contentLines = lines.slice(1);
    } else if (
      lines.length > 1 &&
      firstLine.length <= 105 &&
      (firstLine.endsWith(':') ||
        firstLine.endsWith('?') ||
        /^(?:Q(?:ues(?:tion)?)?|प्र(?:श्न)?)\s*[\.\:\-]?\s*\d*/i.test(firstLine) ||
        (!firstLine.endsWith('.') && !firstLine.endsWith(',') && !firstLine.includes('=')))
    ) {
      heading = firstLine.replace(/:$/, '').trim();
      contentLines = lines.slice(1);
    }

    const bodyLines: string[] = [];
    const bullets: string[] = [];
    const callouts: string[] = [];

    for (const line of contentLines) {
      const cleanedAns = line.replace(/^(?:Ans(?:wer)?|Sol(?:ution)?|उत्तर|हल)\s*[\.\:\-]\s*/i, '');
      const bMatch = line.match(bulletLineRegex);
      if (bMatch) {
        bullets.push(bMatch[1].trim());
        continue;
      }
      const cMatch = line.match(calloutPrefixRegex);
      if (cMatch && contentLines.length > 1) {
        callouts.push(line);
        continue;
      }
      bodyLines.push(cleanedAns !== line ? cleanedAns : line);
    }

    // Preserve line breaks inside body so formulas, steps, poems, and letters stay intact
    return {
      id: `pdf-ptxt-${baseTs}-${idx}`,
      type: 'text',
      heading,
      body: bodyLines.join('\n'),
      bullets,
      callout: callouts.join('\n'),
    };
  });

  return {
    title: customTitle || undefined,
    subtitle: customSubject || undefined,
    blocks,
  };
}

export const PdfStudio: React.FC<PdfStudioProps> = ({
  user,
  appConfig,
  studioSettings,
  isProActive,
  onOpenPlans,
  onTrackExport,
  onShareWebsite,
  onNotify,
}) => {
  const [doc, setDoc] = useState<PdfDocumentData>(() => loadInitialPdfDoc(studioSettings));

  // Streamlined 3 tabs: 'topic' (1-Click Subject PDF), 'image' (Photo Scan), 'text' (Paste / Write)
  const [sourceTab, setSourceTab] = useState<'topic' | 'image' | 'text'>('topic');

  // 1-Click Subject & Topic PDF state
  const [selectedSubject, setSelectedSubject] = useState<PdfSubjectKey>('all');
  const [docStyle, setDocStyle] = useState<PdfDocStyle>('notes');
  const [classLevel, setClassLevel] = useState('');
  const [topicInput, setTopicInput] = useState('');
  const [generatingTopicPdf, setGeneratingTopicPdf] = useState(false);

  // Image Scan state
  const [scanContentMode, setScanContentMode] = useState<'auto' | 'mcq'>('auto');
  const [langHint, setLangHint] = useState<AiLanguageHint>('auto');
  const [insertMode, setInsertMode] = useState<'append' | 'replace'>('replace');
  const [scanImages, setScanImages] = useState<CompressedScanImage[]>([]);
  const [scanPrompt, setScanPrompt] = useState('');
  const [scanningImages, setScanningImages] = useState(false);
  const [scanProgressText, setScanProgressText] = useState('');

  // Write / Paste state
  const [textFormat, setTextFormat] = useState<'auto' | 'notes' | 'mcq'>('auto');
  const [rawPasteText, setRawPasteText] = useState('');
  const [formattingPasteWithAi, setFormattingPasteWithAi] = useState(false);

  // Compact UI collapse toggles (collapsed by default for clean fast workflow)
  const [leftCardTab, setLeftCardTab] = useState<'create' | 'design'>('create');
  const [showHeaderSettings, setShowHeaderSettings] = useState(false);
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});

  // Live A4 Page Preview & Direct Preview Editor
  const previewPanelRef = useRef<HTMLDivElement | null>(null);
  const [previewMode, setPreviewMode] = useState<'view' | 'edit'>('view');
  const [previewZoom, setPreviewZoom] = useState<'fit' | 100 | 150 | 200>('fit');
  const [editingPreviewTarget, setEditingPreviewTarget] = useState<'header' | string | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [proGateAction, setProGateAction] = useState<(() => void) | null>(null);
  const [pdfHistory, setPdfHistory] = useState<PdfHistoryItem[]>([]);
  const [showPdfHistory, setShowPdfHistory] = useState(false);
  const [downloadingHistoryId, setDownloadingHistoryId] = useState<string | null>(null);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);

  const usingProPdfTheme = useMemo(() => {
    if (doc.customBgImageUrl) return true;
    if (doc.themePresetId === 'custom-brand') return true;
    const preset = THEME_PRESETS.find((t) => t.id === doc.themePresetId);
    return preset?.tier === 'pro';
  }, [doc.customBgImageUrl, doc.themePresetId]);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const photoScanEnabled = appConfig.aiPhotoScanEnabled !== false;
  const aiPhotoProOnly = Boolean(appConfig.aiPhotoProOnly);
  const pdfStudioProOnly = Boolean(appConfig.pdfStudioProOnly);
  const freeDailyLimit = Math.max(1, Math.min(100, Number(appConfig.aiPhotoFreeDailyLimit) || 5));

  // Persist draft in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(PDF_DRAFT_STORAGE_KEY, JSON.stringify(doc));
    } catch {
      // Ignore storage quota errors
    }
  }, [doc]);

  useEffect(() => {
    let cancelled = false;
    loadStudioHistory('pdf').then((list) => {
      if (!cancelled) setPdfHistory(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const recordPdfHistorySnapshot = async (
    targetDoc: PdfDocumentData,
    sourceLabel: string
  ) => {
    if (!targetDoc.blocks || targetDoc.blocks.length === 0) return;
    const nowIso = new Date().toISOString();
    const item: PdfHistoryItem = {
      id: `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: targetDoc.docTitle.trim() || 'Untitled PDF Document',
      subtitle:
        targetDoc.subtitle.trim() ||
        targetDoc.instituteName.trim() ||
        targetDoc.batchOrClass.trim() ||
        'A4 PDF Document',
      blockCount: targetDoc.blocks.length,
      source: sourceLabel,
      fingerprint: buildPdfFingerprint(targetDoc),
      doc: targetDoc,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const updated = await saveStudioHistoryEntry('pdf', item);
    setPdfHistory(updated);
    if (updated[0]) setActiveHistoryId(updated[0].id);
  };

  const handleTotalPagesChange = useCallback((nextTotal: number) => {
    const safeTotal = Math.max(1, nextTotal);
    setTotalPages(safeTotal);
    setActivePageIndex((prev) => Math.min(prev, safeTotal - 1));
  }, []);

  const checkAiScanQuota = (): boolean => {
    if (!photoScanEnabled) {
      onNotify('info', 'Admin ne AI generator abhi temporarily band rakha hai.');
      return false;
    }
    if (aiPhotoProOnly && !isProActive) {
      onNotify('info', 'AI Generator feature Pro Plan par enabled hai.');
      onOpenPlans();
      return false;
    }
    if (!isProActive) {
      const usedToday = getUsedFreeAiScansToday(user?.uid);
      if (usedToday >= freeDailyLimit) {
        onNotify(
          'info',
          `Aaj ki free AI limit (${freeDailyLimit}/${freeDailyLimit}) poori ho gayi hai. Unlimited ke liye Pro Plan lein.`
        );
        onOpenPlans();
        return false;
      }
    }
    return true;
  };

  const applyIncomingBlocks = (
    newBlocks: PdfBlock[],
    meta?: {
      title?: string;
      subtitle?: string;
      batchOrClass?: string;
      clearSampleHeaderMeta?: boolean;
      sourceLabel?: string;
    }
  ) => {
    const isReplacing = insertMode === 'replace';
    const mergedBlocks = isReplacing ? newBlocks : [...doc.blocks, ...newBlocks];
    const nextDoc: PdfDocumentData = {
      ...doc,
      docTitle: isReplacing ? meta?.title ?? doc.docTitle : doc.docTitle,
      subtitle: isReplacing ? meta?.subtitle ?? '' : doc.subtitle,
      batchOrClass:
        meta?.batchOrClass !== undefined
          ? meta.batchOrClass
          : isReplacing && meta?.clearSampleHeaderMeta
          ? ''
          : doc.batchOrClass,
      timeLimit: isReplacing && meta?.clearSampleHeaderMeta ? '' : doc.timeLimit,
      maxMarks: isReplacing && meta?.clearSampleHeaderMeta ? '' : doc.maxMarks,
      blocks: mergedBlocks,
    };
    setDoc(nextDoc);
    if (insertMode === 'replace') {
      setActivePageIndex(0);
    }
    void recordPdfHistorySnapshot(nextDoc, meta?.sourceLabel || 'PDF Created');
  };

  // 1-Click Subject & Topic PDF Generator
  const handleGenerateTopicPdf = async (overrideTopic?: string) => {
    if (generatingTopicPdf) return;
    if (!checkAiScanQuota()) return;
    const finalTopic = (overrideTopic ?? topicInput).trim();
    if (finalTopic.length < 2) {
      onNotify('info', 'Kripya chapter ya topic likhein (ya niche diye sample par click karein).');
      return;
    }
    if (overrideTopic) setTopicInput(overrideTopic);

    setGeneratingTopicPdf(true);
    try {
      const baseTs = Date.now();
      const created = await createSubjectPdfBlocks({
        subject: selectedSubject,
        docStyle,
        classLevel: classLevel.trim(),
        topicPrompt: finalTopic,
        languageHint: langHint,
      });
      const blocks = mapExtractedPayloadToBlocks(created.blocks, baseTs);
      applyIncomingBlocks(blocks, {
        title: created.docTitle,
        subtitle: created.subtitle,
        batchOrClass: classLevel.trim() || undefined,
        clearSampleHeaderMeta: !classLevel.trim(),
        sourceLabel: '1-Click Topic',
      });
      if (!isProActive) incrementFreeAiScansToday(user?.uid);
      onNotify('success', `${blocks.length} blocks ke saath A4 PDF Preview taiyar hai!`);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Topic se PDF banane me problem aayi.');
    } finally {
      setGeneratingTopicPdf(false);
    }
  };

  const handleSelectImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []) as File[];
    e.target.value = '';
    if (fileList.length === 0) return;
    const remainingSlots = Math.max(0, 8 - scanImages.length);
    if (remainingSlots === 0) {
      onNotify('info', 'Ek baar me maximum 8 pages upload kar sakte hain.');
      return;
    }
    try {
      const compressed = await Promise.all(
        fileList.slice(0, remainingSlots).map((f) => compressImageForAi(f))
      );
      setScanImages((prev) => [...prev, ...compressed]);
    } catch {
      onNotify('error', 'Photo read karne me dikkat aayi. Clear JPG/PNG try karein.');
    }
  };

  const handleScanImagesToPdf = async () => {
    if (scanningImages) return;
    if (!checkAiScanQuota()) return;
    if (scanImages.length === 0 && scanPrompt.trim().length < 2) {
      onNotify('info', 'Kam se kam 1 photo upload/capture karein ya topic likhein.');
      return;
    }

    setScanningImages(true);
    setScanProgressText('');
    try {
      const baseTs = Date.now();
      const allBlocks: PdfBlock[] = [];
      let detectedTitle = '';
      let detectedSubtitle = '';
      const failedPages: number[] = [];

      if (scanImages.length <= 1) {
        setScanProgressText('Photo read ho raha hai...');
        const extracted = await extractExactPdfBlocksFromImages({
          images: scanImages,
          topicPrompt: scanPrompt.trim(),
          languageHint: langHint,
          pdfFocus: scanContentMode,
          subject: selectedSubject,
          pageNumber: scanImages.length === 1 ? 1 : 0,
          totalPages: scanImages.length,
        });
        detectedTitle = extracted.docTitle;
        detectedSubtitle = extracted.subtitle;
        allBlocks.push(...mapExtractedPayloadToBlocks(extracted.blocks, baseTs));
      } else {
        const total = scanImages.length;
        const pageResults: Array<{
          docTitle: string;
          subtitle: string;
          blocks: PdfBlock[];
        } | null> = new Array(total).fill(null);
        let nextIndex = 0;
        let completedCount = 0;
        const concurrency = Math.min(2, total);

        setScanProgressText(`${total} pages fast scan ho rahe hain...`);
        await Promise.all(
          Array.from({ length: concurrency }, async (_, workerIdx) => {
            if (workerIdx > 0) {
              await new Promise((r) => setTimeout(r, 220));
            }
            while (nextIndex < total) {
              const i = nextIndex;
              nextIndex += 1;
              let pageSuccess = false;
              for (let pageAttempt = 0; pageAttempt < 2 && !pageSuccess; pageAttempt++) {
                try {
                  if (pageAttempt > 0) {
                    await new Promise((r) => setTimeout(r, 500));
                  }
                  const extracted = await extractExactPdfBlocksFromImages({
                    images: [scanImages[i]],
                    topicPrompt: scanPrompt.trim(),
                    languageHint: langHint,
                    pdfFocus: scanContentMode,
                    subject: selectedSubject,
                    pageNumber: i + 1,
                    totalPages: total,
                  });
                  if (!extracted.filteredOut && extracted.blocks.length > 0) {
                    pageResults[i] = {
                      docTitle: extracted.docTitle,
                      subtitle: extracted.subtitle,
                      blocks: mapExtractedPayloadToBlocks(extracted.blocks, baseTs + i * 1000),
                    };
                  }
                  pageSuccess = true;
                } catch {
                  if (pageAttempt === 1) {
                    failedPages.push(i + 1);
                  }
                }
              }
              completedCount += 1;
              setScanProgressText(`${completedCount}/${total} pages read ho gaye...`);
            }
          })
        );

        for (const res of pageResults) {
          if (!res) continue;
          if (!detectedTitle && res.docTitle) detectedTitle = res.docTitle;
          if (!detectedSubtitle && res.subtitle) detectedSubtitle = res.subtitle;
          allBlocks.push(...res.blocks);
        }
        failedPages.sort((a, b) => a - b);
      }

      if (allBlocks.length === 0) {
        onNotify(
          'error',
          scanPrompt.trim()
            ? `Uploaded photos par "${scanPrompt.trim()}" se matching content nahi mila. Photo ya instruction check karein.`
            : 'Image se text ya maths read nahi ho paya. Clear photo try karein.'
        );
        return;
      }

      applyIncomingBlocks(allBlocks, {
        title: detectedTitle || 'Scanned Study Document',
        subtitle: detectedSubtitle,
        clearSampleHeaderMeta: true,
        sourceLabel: 'AI Photo Scan',
      });
      if (!isProActive) incrementFreeAiScansToday(user?.uid);
      if (failedPages.length > 0) {
        setScanImages((prev) => prev.filter((_, idx) => failedPages.includes(idx + 1)));
        onNotify(
          'info',
          `${allBlocks.length} blocks aa gaye, lekin Page ${failedPages.join(', ')} dobara scan karein.`
        );
      } else {
        setScanImages([]);
        setScanPrompt('');
        onNotify(
          'success',
          `Image se ${allBlocks.length} exact block(s) A4 PDF Preview me aa gaye!`
        );
      }
    } catch (err) {
      onNotify('error', (err as Error).message || 'Image scan karne me problem aayi.');
    } finally {
      setScanningImages(false);
      setScanProgressText('');
    }
  };

  const handleInsertRawPhotosToPdf = () => {
    if (scanImages.length === 0) {
      onNotify('info', 'Pehle Gallery ya Camera se photo select karein.');
      return;
    }
    const baseTs = Date.now();
    const blocks: PdfBlock[] = scanImages.map((img, idx) => ({
      id: `pdf-img-${baseTs}-${idx}`,
      type: 'image',
      imageUrl: img.rawPreviewUrl || img.previewUrl,
      caption: scanImages.length > 1 ? `Page ${idx + 1}` : '',
      pageBreakBefore: idx > 0,
    }));
    applyIncomingBlocks(blocks, {
      title: scanPrompt.trim() || 'Scanned Photo Document',
      subtitle: '',
      clearSampleHeaderMeta: true,
      sourceLabel: 'Photo PDF',
    });
    setScanImages([]);
    setScanPrompt('');
    onNotify('success', `${blocks.length} HD photo seedhe A4 PDF Preview me add ho gayi!`);
  };

  // Offline Instant Paste -> PDF (0.1s, works on ANY text & ANY subject)
  const handleConvertTextToBlocks = () => {
    const trimmed = rawPasteText.trim();
    if (!trimmed) {
      onNotify('info', 'Pehle box me text likhein ya paste karein.');
      return;
    }
    const converted = parseUniversalTextToPdfBlocks(
      trimmed,
      textFormat,
      doc.docTitle || 'Study Notes',
      doc.subtitle || 'Typed Document'
    );
    if (converted.blocks.length === 0) {
      onNotify('info', 'Kripya thoda aur content likhein.');
      return;
    }
    applyIncomingBlocks(converted.blocks, {
      title: converted.title,
      subtitle: converted.subtitle,
      sourceLabel: 'Write / Paste',
    });
    setRawPasteText('');
    onNotify('success', `${converted.blocks.length} block(s) turant PDF Preview me aa gaye!`);
  };

  // Optional AI Polish for messy rough pasted text of ANY subject
  const handleFormatPasteWithAi = async () => {
    if (formattingPasteWithAi) return;
    if (!checkAiScanQuota()) return;
    const trimmed = rawPasteText.trim();
    if (trimmed.length < 10) {
      onNotify('info', 'Clean format ke liye kam se kam 10 characters ka text paste karein.');
      return;
    }
    setFormattingPasteWithAi(true);
    try {
      const baseTs = Date.now();
      const formatted = await createSubjectPdfBlocks({
        subject: selectedSubject,
        docStyle: textFormat === 'mcq' ? 'mcq_test' : 'notes',
        rawSourceText: trimmed,
        languageHint: langHint,
      });
      const blocks = mapExtractedPayloadToBlocks(formatted.blocks, baseTs);
      applyIncomingBlocks(blocks, {
        title: formatted.docTitle,
        subtitle: formatted.subtitle,
        clearSampleHeaderMeta: true,
        sourceLabel: 'AI Format',
      });
      if (!isProActive) incrementFreeAiScansToday(user?.uid);
      setRawPasteText('');
      onNotify('success', `${blocks.length} smart formatted block(s) PDF Preview me taiyar!`);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Text format karne me problem aayi.');
    } finally {
      setFormattingPasteWithAi(false);
    }
  };

  const addManualBlock = (
    kind: 'heading' | 'text' | 'mcq',
    openInPreviewEdit = false
  ) => {
    const id = `pdf-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let block: PdfBlock;
    if (kind === 'heading') {
      block = {
        id,
        type: 'heading',
        text: 'New Section Heading',
        align: 'left',
      };
    } else if (kind === 'mcq') {
      block = {
        id,
        type: 'mcq',
        question: 'Naya MCQ Question yahan likhein...',
        optionA: 'Option A',
        optionB: 'Option B',
        optionC: 'Option C',
        optionD: 'Option D',
        correctOption: 'A',
        explanation: '',
        marks: '1 Mark',
      };
    } else {
      block = {
        id,
        type: 'text',
        heading: 'Naya Question / Topic Heading',
        body: 'Yahan apna answer, formula ya theory likhein...',
        bullets: [],
        callout: '',
        marks: '',
      };
    }
    setDoc((prev) => ({ ...prev, blocks: [...prev.blocks, block] }));
    if (openInPreviewEdit) {
      setPreviewMode('edit');
      setEditingPreviewTarget(id);
    } else {
      setExpandedBlockIds((prev) => ({ ...prev, [id]: true }));
    }
    onNotify('success', 'Naya block PDF me add ho gaya.');
  };

  const updateBlock = (id: string, patch: Partial<PdfBlock>) => {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as PdfBlock) : b)),
    }));
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    const nextIdx = index + dir;
    if (nextIdx < 0 || nextIdx >= doc.blocks.length) return;
    setDoc((prev) => {
      const next = [...prev.blocks];
      const [item] = next.splice(index, 1);
      next.splice(nextIdx, 0, item);
      return { ...prev, blocks: next };
    });
  };

  const duplicateBlock = (index: number) => {
    setDoc((prev) => {
      const target = prev.blocks[index];
      if (!target) return prev;
      const copy: PdfBlock = {
        ...target,
        id: `pdf-copy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      const next = [...prev.blocks];
      next.splice(index + 1, 0, copy);
      return { ...prev, blocks: next };
    });
  };

  const deleteBlock = (id: string) => {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== id),
    }));
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await compressImageDataUrl(file, 400, 120000);
      setDoc((prev) => ({ ...prev, logoUrl: url }));
      onNotify('success', 'Coaching logo PDF header me add ho gaya!');
    } catch {
      onNotify('error', 'Logo upload karne me problem aayi.');
    }
  };

  const executeDownloadPdf = async (forceFreeTheme = false) => {
    if (exportingPdf) return;
    if (doc.blocks.length === 0) {
      onNotify('info', 'PDF banane ke liye kam se kam 1 block add karein.');
      return;
    }
    const effectiveDoc: PdfDocumentData = forceFreeTheme
      ? {
          ...doc,
          themePresetId: 'clean-paper',
          colorTheme: 'indigo',
          customBgImageUrl: '',
        }
      : doc;

    setExportingPdf(true);
    try {
      const blob = await generatePdfStudioBlob({
        doc: effectiveDoc,
        appConfig,
        isProActive,
        userId: user?.uid,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug =
        (effectiveDoc.docTitle || 'study-pdf')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'study-pdf';
      a.download = `${slug}-hq.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      void recordPdfHistorySnapshot(effectiveDoc, 'PDF Export');
      if (!isProActive) {
        const pdfLimit = Math.max(1, Math.min(50, Math.round(Number(appConfig.freePdfDailyPageLimit) || 3)));
        const left = getRemainingFreePdfPagesToday(user?.uid, pdfLimit);
        onNotify(
          'success',
          `High-Quality Print-Ready A4 PDF download ho gayi! (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`
        );
      } else {
        onNotify('success', 'High-Quality Print-Ready A4 PDF download ho gayi!');
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        onNotify('info', err.message);
        onOpenPlans();
      } else {
        onNotify('error', (err as Error).message || 'PDF generate karne me problem aayi.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handleLoadHistoryItem = (id: string) => {
    const found = pdfHistory.find((h) => h.id === id);
    if (!found) return;
    setDoc(found.doc);
    setActivePageIndex(0);
    setLeftCardTab('create');
    setActiveHistoryId(found.id);
    setShowPdfHistory(false);
    onNotify('success', `"${found.title}" History se load ho gaya!`);
  };

  const handleDownloadHistoryPdf = async (id: string) => {
    if (downloadingHistoryId) return;
    const found = pdfHistory.find((h) => h.id === id);
    if (!found) return;
    if (pdfStudioProOnly && !isProActive) {
      onNotify(
        'info',
        'High-Quality Vector A4 PDF Download sirf Pro Plan users ke liye hai. Go Pro dabakar plan active karein.'
      );
      onOpenPlans();
      return;
    }
    const itemUsesProTheme = Boolean(
      found.doc.customBgImageUrl ||
        found.doc.themePresetId === 'custom-brand' ||
        THEME_PRESETS.find((t) => t.id === found.doc.themePresetId)?.tier === 'pro'
    );
    const effectiveDoc: PdfDocumentData =
      !isProActive && itemUsesProTheme
        ? {
            ...found.doc,
            themePresetId: 'clean-paper',
            colorTheme: 'indigo',
            customBgImageUrl: '',
          }
        : found.doc;

    setDownloadingHistoryId(id);
    try {
      const blob = await generatePdfStudioBlob({
        doc: effectiveDoc,
        appConfig,
        isProActive,
        userId: user?.uid,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug =
        (effectiveDoc.docTitle || 'study-pdf')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'study-pdf';
      a.download = `${slug}-hq.pdf`;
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
          `A4 PDF History se download ho gayi! (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`
        );
      } else {
        onNotify('success', 'A4 PDF History se download ho gayi!');
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        onNotify('info', err.message);
        onOpenPlans();
      } else {
        onNotify('error', (err as Error).message || 'PDF generate karne me problem aayi.');
      }
    } finally {
      setDownloadingHistoryId(null);
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    const updated = await removeStudioHistoryEntry('pdf', id);
    setPdfHistory(updated);
    if (activeHistoryId === id) setActiveHistoryId(null);
    onNotify('info', 'History entry delete ho gayi.');
  };

  const handleDownloadPdf = async () => {
    if (pdfStudioProOnly && !isProActive) {
      onNotify(
        'info',
        'High-Quality Vector A4 PDF Download sirf Pro Plan users ke liye hai. Go Pro dabakar plan active karein.'
      );
      onOpenPlans();
      return;
    }
    if (doc.blocks.length === 0) {
      onNotify('info', 'PDF banane ke liye kam se kam 1 block add karein.');
      return;
    }
    if (!isProActive && usingProPdfTheme) {
      setProGateAction(() => () => {
        void executeDownloadPdf(true);
      });
      return;
    }
    await executeDownloadPdf(false);
  };

  const usedScansToday = getUsedFreeAiScansToday(user?.uid);
  const remainingFreeScans = Math.max(0, freeDailyLimit - usedScansToday);
  const currentSubjectMeta =
    SUBJECT_OPTIONS.find((s) => s.key === selectedSubject) || SUBJECT_OPTIONS[0];

  const getBlockSummaryTitle = (block: PdfBlock): string => {
    if (block.type === 'heading') return block.text || 'Heading';
    if (block.type === 'image') return block.caption || 'Photo / Diagram';
    if (block.type === 'mcq') return block.question || 'MCQ Question';
    return block.heading || block.body || block.callout || 'Theory / Notes';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadLogo}
        className="hidden"
      />
      {/* Top Status & Quick Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100 text-sm">
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Easy All-Subject PDF Studio
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{doc.blocks.length} Blocks</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            {totalPages} A4 Page{totalPages > 1 ? 's' : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{isProActive ? 'Pro Active (Clean DTP PDF)' : 'Free Plan (With Watermark)'}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPdfHistory((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              showPdfHistory
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            History ({pdfHistory.length})
          </button>
          <button
            type="button"
            onClick={() => {
              previewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex lg:hidden items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Eye className="w-3.5 h-3.5" />
            Preview / Edit PDF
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
          {onShareWebsite && (
            <button
              type="button"
              onClick={onShareWebsite}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          )}
        </div>
      </div>

      {showPdfHistory && (
        <StudioHistoryPanel
          title="Saved PDF Studio History"
          subtitle="Website band hone ya naya PDF banane par bhi aapka purana document yahan surakshit rehta hai — kabhi bhi Dekhein / Load karein ya PDF download karein."
          items={pdfHistory.map((item) => ({
            id: item.id,
            title: item.title,
            metaLine: `${item.subtitle} · ${item.blockCount} Blocks`,
            source: item.source,
            updatedAt: item.updatedAt,
            isActive: activeHistoryId === item.id,
          }))}
          emptyText="Abhi tak PDF Studio me koi history save nahi hai. Naya PDF generate karein, scan karein, download karein ya 'Save Current' par click karein."
          canSaveCurrent={doc.blocks.length > 0}
          onSaveCurrent={() => {
            void recordPdfHistorySnapshot(doc, 'Manual Save').then(() => {
              onNotify('success', 'Current PDF Document History me save ho gaya!');
            });
          }}
          onClose={() => setShowPdfHistory(false)}
          onLoadItem={handleLoadHistoryItem}
          onDownloadItem={(id) => void handleDownloadHistoryPdf(id)}
          downloadLabel="Download PDF"
          downloadingId={downloadingHistoryId}
          onDeleteItem={(id) => void handleDeleteHistoryItem(id)}
        />
      )}

      {/* Main Two-Column PDF Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Streamlined Fast PDF Creator */}
        <div className="lg:col-span-6 space-y-4">
          {/* Card 1: 1-Step Fast All-Subject PDF Maker */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto no-scrollbar max-w-full">
                <button
                  type="button"
                  onClick={() => setLeftCardTab('create')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    leftCardTab === 'create'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  PDF Content ({doc.blocks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLeftCardTab('design')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    leftCardTab === 'design'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Palette className="w-3.5 h-3.5" />
                  Theme &amp; Logo
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {doc.blocks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDoc((prev) => ({ ...prev, blocks: [] }));
                      onNotify('info', 'Sabhi blocks clear ho gaye — ab naya content add karein.');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDoc(createDefaultPdfDocument(studioSettings));
                    setLeftCardTab('create');
                    onNotify('info', 'Sample PDF template load ho gaya.');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Sample Load
                </button>
              </div>
            </div>

            {leftCardTab === 'design' && (
              <div className="p-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Coaching / Teacher Name
                    </label>
                    <input
                      type="text"
                      value={doc.instituteName}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, instituteName: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      PDF Title
                    </label>
                    <input
                      type="text"
                      value={doc.docTitle}
                      onChange={(e) => setDoc((p) => ({ ...p, docTitle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Subject / Subtitle
                    </label>
                    <input
                      type="text"
                      value={doc.subtitle}
                      onChange={(e) => setDoc((p) => ({ ...p, subtitle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Class / Batch
                    </label>
                    <input
                      type="text"
                      value={doc.batchOrClass}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, batchOrClass: e.target.value }))
                      }
                      placeholder="e.g. Class 10 / SSC CGL"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-500 font-semibold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {doc.logoUrl ? 'Logo Change' : 'Upload Logo'}
                  </button>
                  {doc.logoUrl && (
                    <>
                      <img
                        src={doc.logoUrl}
                        alt="Coaching Logo"
                        className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => setDoc((p) => ({ ...p, logoUrl: '' }))}
                        className="px-2.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>

                <div className="pt-1 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Coaching Brand Theme (MCQ Style + Custom Color)
                  </label>
                  <BrandThemeSelector
                    selectedThemeId={doc.themePresetId || (doc.colorTheme === 'classic' ? 'classic-slate' : doc.colorTheme === 'emerald' ? 'notebook-ruled' : 'clean-paper')}
                    customBrandTheme={doc.customBrandTheme}
                    isProActive={isProActive}
                    onSelectPreset={(themeId) =>
                      setDoc((p) => ({
                        ...p,
                        themePresetId: themeId,
                        colorTheme:
                          themeId === 'classic-slate'
                            ? 'classic'
                            : themeId === 'notebook-ruled' || themeId === 'chalkboard-green'
                            ? 'emerald'
                            : 'indigo',
                      }))
                    }
                    onSelectCustomBrand={(nextBrand) =>
                      setDoc((p) => ({
                        ...p,
                        themePresetId: 'custom-brand',
                        customBrandTheme: nextBrand,
                      }))
                    }
                  />
                </div>
              </div>
            )}

            {leftCardTab === 'create' && (
            <div className="p-4 space-y-3.5">
            {/* 3 Clear Input Modes (Clean stacked rows on mobile, 3-column on desktop) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => setSourceTab('topic')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  sourceTab === 'topic'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                Topic se 1-Click
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('text')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  sourceTab === 'text'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <PenLine className="w-3.5 h-3.5" />
                Write Text / Paste
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('image')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  sourceTab === 'image'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                Image (Gallery / Camera)
              </button>
            </div>

            {/* Subject Pills + Insert Mode (Shared helper for Topic & AI Scan) */}
            {(sourceTab === 'topic' || sourceTab === 'image') && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Subject Chunein:
                  </span>
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setInsertMode('replace')}
                      className={`px-2 py-0.5 rounded-md ${
                        insertMode === 'replace'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Naya PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsertMode('append')}
                      className={`px-2 py-0.5 rounded-md ${
                        insertMode === 'append'
                          ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Niche Add
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUBJECT_OPTIONS.map((subj) => (
                    <button
                      key={subj.key}
                      type="button"
                      onClick={() => setSelectedSubject(subj.key)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
                        selectedSubject === subj.key
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                      }`}
                    >
                      {subj.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 1: 1-CLICK TOPIC / SUBJECT GENERATOR */}
            {sourceTab === 'topic' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      PDF Type
                    </label>
                    <select
                      value={docStyle}
                      onChange={(e) => setDocStyle(e.target.value as PdfDocStyle)}
                      className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      {DOC_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Class / Exam (Optional)
                    </label>
                    <input
                      type="text"
                      value={classLevel}
                      onChange={(e) => setClassLevel(e.target.value)}
                      placeholder="e.g. Class 10 / SSC"
                      className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Language
                    </label>
                    <select
                      value={langHint}
                      onChange={(e) => setLangHint(e.target.value as AiLanguageHint)}
                      className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="auto">Auto (Hindi / English)</option>
                      <option value="hindi">Hindi (Devanagari)</option>
                      <option value="english">English</option>
                    </select>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder={`Topic likhein... jaise: "${currentSubjectMeta.samples[0]}"`}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />

                {/* 1-Click Quick Examples */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Quick Try:
                  </span>
                  {currentSubjectMeta.samples.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      disabled={generatingTopicPdf}
                      onClick={() => handleGenerateTopicPdf(sample)}
                      className="px-2 py-1 text-[10px] font-medium rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-left"
                    >
                      {sample}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isProActive
                      ? 'Pro: Unlimited Fast PDF'
                      : `Free AI Left Today: ${remainingFreeScans}/${freeDailyLimit}`}
                  </span>
                  <button
                    type="button"
                    disabled={generatingTopicPdf}
                    onClick={() => handleGenerateTopicPdf()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl shadow-sm"
                  >
                    {generatingTopicPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        PDF Taiyar Ho Raha Hai...
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-3.5 h-3.5" />
                        1-Click PDF Banayein
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: PHOTO / BOOK SCAN */}
            {sourceTab === 'image' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={scanContentMode}
                    onChange={(e) => setScanContentMode(e.target.value as 'auto' | 'mcq')}
                    className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="auto">Auto (Maths / Notes / Q&amp;A / All)</option>
                    <option value="mcq">MCQ Question Paper (A/B/C/D)</option>
                  </select>
                  <select
                    value={langHint}
                    onChange={(e) => setLangHint(e.target.value as AiLanguageHint)}
                    className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="auto">Language: Auto (Same as Photo)</option>
                    <option value="hindi">Hindi (Devanagari)</option>
                    <option value="english">English</option>
                  </select>
                </div>

                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleSelectImages}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleSelectImages}
                  className="hidden"
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-xl border border-dashed border-indigo-400 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/40"
                  >
                    <ImageIcon className="w-4 h-4" />
                    Gallery ({scanImages.length}/8)
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-xl border border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/40"
                  >
                    <Camera className="w-4 h-4" />
                    Camera
                  </button>
                </div>

                {scanImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {scanImages.map((img) => (
                      <div
                        key={img.id}
                        className="relative w-14 h-18 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setScanImages((prev) => prev.filter((item) => item.id !== img.id))
                          }
                          className="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-slate-900/80 text-white"
                          aria-label="Remove image"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <input
                  type="text"
                  value={scanPrompt}
                  onChange={(e) => setScanPrompt(e.target.value)}
                  placeholder='Instruction (optional — jaise: "Prayog 5 se PDF banao", "Sirf Q1 to Q5")'
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isProActive
                      ? 'Pro: Unlimited'
                      : `Free AI Left: ${remainingFreeScans}/${freeDailyLimit}`}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {scanImages.length > 0 && (
                      <button
                        type="button"
                        disabled={scanningImages}
                        onClick={handleInsertRawPhotosToPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Photo Seedhe Dalein
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={scanningImages}
                      onClick={handleScanImagesToPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl"
                    >
                      {scanningImages ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {scanProgressText || 'Reading Image...'}
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          AI Scan &rarr; Typed PDF
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: PASTE / WRITE TEXT (WORKS FOR ANY SUBJECT IN 0.1s) */}
            {sourceTab === 'text' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { k: 'auto', label: 'Auto Detect' },
                      { k: 'notes', label: 'Notes / Essay / Q&A' },
                      { k: 'mcq', label: 'MCQs (A/B/C/D)' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.k}
                      type="button"
                      onClick={() => setTextFormat(item.k)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border ${
                        textFormat === item.k
                          ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={5}
                  value={rawPasteText}
                  onChange={(e) => setRawPasteText(e.target.value)}
                  placeholder={
                    'Kisi bhi subject ka text yahan paste karein (Notes, Essay, Letter, Chemistry equations, Maths steps, History points ya MCQs)...\n\nSeedhe "Instant PDF Banayein" dabayein!'
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-sans"
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={formattingPasteWithAi}
                    onClick={handleFormatPasteWithAi}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                  >
                    {formattingPasteWithAi ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Formatting...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        AI se Clean Format
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleConvertTextToBlocks}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Instant PDF Banayein (0.1s)
                  </button>
                </div>
              </div>
            )}

            {/* Quick 1-Tap Manual Add Strip */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                Quick Add:
              </span>
              <button
                type="button"
                onClick={() => addManualBlock('heading')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Heading className="w-3 h-3 text-indigo-600" />
                + Heading
              </button>
              <button
                type="button"
                onClick={() => addManualBlock('text')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FileText className="w-3 h-3 text-emerald-600" />
                + Theory / Q&amp;A
              </button>
              <button
                type="button"
                onClick={() => addManualBlock('mcq')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ListChecks className="w-3 h-3 text-amber-600" />
                + MCQ
              </button>
            </div>
            </div>
            )}
          </div>

          {/* Card 2: Collapsible Coaching Header, Layout & Print Style */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHeaderSettings((s) => !s)}
              className="w-full px-4 py-3 flex items-center justify-between text-left bg-slate-50/70 dark:bg-slate-800/40"
            >
              <div className="min-w-0">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <LayoutGrid className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  2. Coaching Header, Logo &amp; Page Style
                </span>
                {!showHeaderSettings && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {doc.instituteName || 'QuizPatra'} ·{' '}
                    {doc.layoutMode === '2col' ? '2-Column' : '1-Column'} · Theme:{' '}
                    {getPresetDisplayName(doc.themePresetId, doc.colorTheme)} · Size: {doc.fontSize}
                  </p>
                )}
              </div>
              {showHeaderSettings ? (
                <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
              )}
            </button>

            {showHeaderSettings && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Coaching / Teacher Name
                    </label>
                    <input
                      type="text"
                      value={doc.instituteName}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, instituteName: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      PDF Title
                    </label>
                    <input
                      type="text"
                      value={doc.docTitle}
                      onChange={(e) => setDoc((p) => ({ ...p, docTitle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Subject / Subtitle
                    </label>
                    <input
                      type="text"
                      value={doc.subtitle}
                      onChange={(e) => setDoc((p) => ({ ...p, subtitle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Class / Batch
                    </label>
                    <input
                      type="text"
                      value={doc.batchOrClass}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, batchOrClass: e.target.value }))
                      }
                      placeholder="e.g. Class 10 / SSC CGL"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Date
                    </label>
                    <input
                      type="text"
                      value={doc.dateText}
                      onChange={(e) => setDoc((p) => ({ ...p, dateText: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Time Limit
                    </label>
                    <input
                      type="text"
                      value={doc.timeLimit}
                      onChange={(e) => setDoc((p) => ({ ...p, timeLimit: e.target.value }))}
                      placeholder="45 Mins"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Max Marks
                    </label>
                    <input
                      type="text"
                      value={doc.maxMarks}
                      onChange={(e) => setDoc((p) => ({ ...p, maxMarks: e.target.value }))}
                      placeholder="50 Marks"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Footer Note / Contact
                    </label>
                    <input
                      type="text"
                      value={doc.footerText}
                      onChange={(e) => setDoc((p) => ({ ...p, footerText: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-500 font-semibold"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {doc.logoUrl ? 'Logo Change' : 'Upload Logo'}
                    </button>
                    {doc.logoUrl && (
                      <>
                        <img
                          src={doc.logoUrl}
                          alt="Coaching Logo"
                          className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => setDoc((p) => ({ ...p, logoUrl: '' }))}
                          className="px-2.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Page Layout
                    </label>
                    <select
                      value={doc.layoutMode}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, layoutMode: e.target.value as PdfLayoutMode }))
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="1col">1 Column (Notes)</option>
                      <option value="2col">2 Column (Paper)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Font Size
                    </label>
                    <select
                      value={doc.fontSize}
                      onChange={(e) =>
                        setDoc((p) => ({ ...p, fontSize: e.target.value as PdfFontSize }))
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="compact">Compact (Small)</option>
                      <option value="medium">Standard (Medium)</option>
                      <option value="large">Large (Bold)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      MCQ Answers
                    </label>
                    <select
                      value={doc.mcqMode}
                      onChange={(e) =>
                        setDoc((p) => ({
                          ...p,
                          mcqMode: e.target.value as 'practice' | 'solved',
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="practice">Answer Key End me</option>
                      <option value="solved">Solved (Tick + Note)</option>
                    </select>
                  </div>
                </div>

                {/* MCQ-Style Theme Presets + Custom Brand Theme */}
                <div className="pt-1 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Coaching Brand Theme (MCQ Style + Custom Color)
                  </label>
                  <BrandThemeSelector
                    selectedThemeId={doc.themePresetId || (doc.colorTheme === 'classic' ? 'classic-slate' : doc.colorTheme === 'emerald' ? 'notebook-ruled' : 'clean-paper')}
                    customBrandTheme={doc.customBrandTheme}
                    isProActive={isProActive}
                    onSelectPreset={(themeId) =>
                      setDoc((p) => ({
                        ...p,
                        themePresetId: themeId,
                        colorTheme:
                          themeId === 'classic-slate'
                            ? 'classic'
                            : themeId === 'notebook-ruled' || themeId === 'chalkboard-green'
                            ? 'emerald'
                            : 'indigo',
                      }))
                    }
                    onSelectCustomBrand={(nextBrand) =>
                      setDoc((p) => ({
                        ...p,
                        themePresetId: 'custom-brand',
                        customBrandTheme: nextBrand,
                      }))
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Compact Block List (Click to expand, or use Edit in Preview on the right) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                3. Content Blocks ({doc.blocks.length})
              </h2>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={doc.showQuestionNumbers}
                  onChange={(e) =>
                    setDoc((p) => ({ ...p, showQuestionNumbers: e.target.checked }))
                  }
                  className="accent-indigo-600"
                />
                Auto Q1, Q2
              </label>
            </div>

            {doc.blocks.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                Upar se Topic likhein, Photo scan karein ya Text paste karein — PDF turant ban jayegi.
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
                {doc.blocks.map((block, index) => {
                  const isExpanded = Boolean(expandedBlockIds[block.id]);
                  return (
                    <div
                      key={block.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBlockIds((prev) => ({
                              ...prev,
                              [block.id]: !prev[block.id],
                            }))
                          }
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                            #{index + 1}{' '}
                            {block.type === 'heading'
                              ? 'Head'
                              : block.type === 'mcq'
                              ? 'MCQ'
                              : block.type === 'image'
                              ? 'Photo'
                              : 'Note'}
                          </span>
                          <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                            {getBlockSummaryTitle(block)}
                          </span>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => moveBlock(index, -1)}
                            title="Move Up"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-700"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={index === doc.blocks.length - 1}
                            onClick={() => moveBlock(index, 1)}
                            title="Move Down"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 hover:bg-white dark:hover:bg-slate-700"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateBlock(index)}
                            title="Duplicate"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBlockIds((prev) => ({
                                ...prev,
                                [block.id]: !prev[block.id],
                              }))
                            }
                            title="Expand / Edit"
                            className="px-2 py-0.5 text-[10px] font-semibold rounded border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                          >
                            {isExpanded ? 'Close' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteBlock(block.id)}
                            title="Delete"
                            className="p-1 rounded border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(block.pageBreakBefore)}
                              onChange={(e) =>
                                updateBlock(block.id, { pageBreakBefore: e.target.checked })
                              }
                              className="accent-indigo-600"
                            />
                            New Page se Start
                          </label>

                          {block.type === 'heading' && (
                            <div className="flex flex-wrap gap-2 items-center">
                              <input
                                type="text"
                                value={block.text}
                                onChange={(e) =>
                                  updateBlock(block.id, { text: e.target.value })
                                }
                                placeholder="Section Heading"
                                className="flex-1 min-w-[180px] px-2.5 py-1.5 font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <select
                                value={block.align}
                                onChange={(e) =>
                                  updateBlock(block.id, {
                                    align: e.target.value as 'left' | 'center',
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              >
                                <option value="left">Left</option>
                                <option value="center">Center</option>
                              </select>
                            </div>
                          )}

                          {block.type === 'image' && (
                            <div className="space-y-2">
                              <img
                                src={block.imageUrl}
                                alt={block.caption || 'Diagram'}
                                className="max-h-40 mx-auto object-contain rounded border border-slate-200 dark:border-slate-700"
                              />
                              <input
                                type="text"
                                value={block.caption}
                                onChange={(e) =>
                                  updateBlock(block.id, { caption: e.target.value })
                                }
                                placeholder="Optional Caption"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                            </div>
                          )}

                          {block.type === 'text' && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <input
                                  type="text"
                                  value={block.heading}
                                  onChange={(e) =>
                                    updateBlock(block.id, { heading: e.target.value })
                                  }
                                  placeholder="Heading / Question"
                                  className="sm:col-span-3 px-2.5 py-1.5 font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={block.marks || ''}
                                  onChange={(e) =>
                                    updateBlock(block.id, { marks: e.target.value })
                                  }
                                  placeholder="Marks"
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                              </div>
                              <textarea
                                rows={3}
                                value={block.body}
                                onChange={(e) =>
                                  updateBlock(block.id, { body: e.target.value })
                                }
                                placeholder="Paragraph / Detailed Answer..."
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <textarea
                                rows={2}
                                value={(block.bullets || []).join('\n')}
                                onChange={(e) =>
                                  updateBlock(block.id, {
                                    bullets: e.target.value.split('\n'),
                                  })
                                }
                                placeholder="Bullet Points (har line ek bullet)"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <input
                                type="text"
                                value={block.callout}
                                onChange={(e) =>
                                  updateBlock(block.id, { callout: e.target.value })
                                }
                                placeholder="Formula / Answer Highlight Box"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                            </div>
                          )}

                          {block.type === 'mcq' && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <textarea
                                  rows={2}
                                  value={block.question}
                                  onChange={(e) =>
                                    updateBlock(block.id, { question: e.target.value })
                                  }
                                  placeholder="MCQ Question"
                                  className="sm:col-span-3 px-2.5 py-1.5 font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                />
                                <input
                                  type="text"
                                  value={block.marks || ''}
                                  onChange={(e) =>
                                    updateBlock(block.id, { marks: e.target.value })
                                  }
                                  placeholder="Marks"
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 h-fit"
                                />
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {(['A', 'B', 'C', 'D'] as const).map((k) => {
                                  const field = `option${k}` as
                                    | 'optionA'
                                    | 'optionB'
                                    | 'optionC'
                                    | 'optionD';
                                  return (
                                    <div key={k} className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateBlock(block.id, { correctOption: k })
                                        }
                                        className={`w-6 h-6 rounded text-[10px] font-bold shrink-0 border ${
                                          block.correctOption === k
                                            ? 'bg-emerald-600 border-emerald-600 text-white'
                                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                      >
                                        {k}
                                      </button>
                                      <input
                                        type="text"
                                        value={block[field]}
                                        onChange={(e) =>
                                          updateBlock(block.id, { [field]: e.target.value })
                                        }
                                        className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                              <input
                                type="text"
                                value={block.explanation}
                                onChange={(e) =>
                                  updateBlock(block.id, { explanation: e.target.value })
                                }
                                placeholder="Explanation (Solved Mode)"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Live High-Resolution A4 Page Preview, Direct In-Preview Editor & PDF Download */}
        <div ref={previewPanelRef} className="lg:col-span-6 lg:sticky lg:top-20 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {previewMode === 'view' ? 'Live A4 PDF Preview' : 'Interactive PDF Preview Editor'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {previewMode === 'view'
                    ? '100% Crisp Vector A4 Preview · Selectable Real Text PDF Download'
                    : 'Preview ke andar kisi bhi heading, question ya text par click karke seedhe edit karein'}
                </p>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewMode('view');
                    setEditingPreviewTarget(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                    previewMode === 'view'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  PDF Preview
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('edit')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                    previewMode === 'edit'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit in Preview
                </button>
              </div>
            </div>

            {previewMode === 'view' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activePageIndex === 0}
                      onClick={() => setActivePageIndex((p) => Math.max(0, p - 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2.5 py-1 text-xs font-mono-tabular font-semibold bg-slate-100 dark:bg-slate-800 rounded-lg">
                      Page {Math.min(activePageIndex + 1, totalPages)} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={activePageIndex >= totalPages - 1}
                      onClick={() => setActivePageIndex((p) => Math.min(totalPages - 1, p + 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                      aria-label="Next page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Safe Zoom Toolbar */}
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewZoom((z) =>
                          z === 200 ? 150 : z === 150 ? 100 : 'fit'
                        )
                      }
                      disabled={previewZoom === 'fit'}
                      className="p-1 rounded hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40"
                      aria-label="Zoom out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    {(['fit', 100, 150, 200] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setPreviewZoom(level)}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          previewZoom === level
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                        }`}
                      >
                        {level === 'fit' ? 'Fit' : `${level}%`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewZoom((z) =>
                          z === 'fit' ? 100 : z === 100 ? 150 : 200
                        )
                      }
                      disabled={previewZoom === 200}
                      className="p-1 rounded hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40"
                      aria-label="Zoom in"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewMode('edit')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/60"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Karein
                  </button>
                </div>

                {totalPages > 1 && totalPages <= 12 && (
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: totalPages }, (_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActivePageIndex(i)}
                        className={`px-2.5 py-1 text-[11px] font-mono-tabular font-semibold rounded-md border ${
                          activePageIndex === i
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        P{i + 1}
                      </button>
                    ))}
                  </div>
                )}

                <VectorA4Preview
                  doc={doc}
                  appConfig={appConfig}
                  isProActive={isProActive}
                  activePageIndex={activePageIndex}
                  previewZoom={previewZoom}
                  onTotalPagesChange={handleTotalPagesChange}
                />
              </>
            ) : (
              (() => {
                const freePdfCfg =
                  !isProActive && !usingProPdfTheme
                    ? resolveAdminFreePdfConfig(appConfig)
                    : null;
                const resolvedPdfPal = freePdfCfg
                  ? freePdfCfg.palette
                  : resolveA4Palette(doc.themePresetId, doc.customBrandTheme, doc.colorTheme);
                const previewBgImageUrl = freePdfCfg
                  ? freePdfCfg.customBgImageUrl
                  : doc.customBgImageUrl;
                const previewBgVeilPct = freePdfCfg
                  ? freePdfCfg.customBgOverlayOpacity
                  : Math.max(0, Math.min(90, Number(doc.customBgOverlayOpacity ?? 70)));
                const themeHex = resolvedPdfPal.accent;
                const themeSoftBg = resolvedPdfPal.accentSoft;

                let runningMcqNum = 0;
                const answerEntries: Array<{ num: number; ans: string }> = [];
                const metaList = [
                  doc.batchOrClass.trim() ? `Class: ${doc.batchOrClass.trim()}` : '',
                  doc.dateText.trim() ? `Date: ${doc.dateText.trim()}` : '',
                  doc.timeLimit.trim() ? `Time: ${doc.timeLimit.trim()}` : '',
                  doc.maxMarks.trim() ? `Marks: ${doc.maxMarks.trim()}` : '',
                ].filter(Boolean);

                return (
                  <div className="relative w-full max-w-[560px] mx-auto rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 shadow-lg bg-white text-slate-900">
                    {previewBgImageUrl && (
                      <>
                        <img
                          src={previewBgImageUrl}
                          alt=""
                          className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                        />
                        <div
                          className="pointer-events-none absolute inset-0 bg-white"
                          style={{ opacity: previewBgVeilPct / 100 }}
                        />
                      </>
                    )}
                    <div className="relative z-10 h-2 w-full" style={{ backgroundColor: themeHex }} />

                    <div className="relative z-10 p-4 sm:p-5 space-y-4 max-h-[760px] overflow-y-auto">
                      {/* Paper Header — Click to Edit directly inside Preview */}
                      <div
                        className="rounded-xl border transition-colors p-3"
                        style={{
                          borderColor: editingPreviewTarget === 'header' ? themeHex : '#E2E8F0',
                          backgroundColor:
                            editingPreviewTarget === 'header' ? '#F8FAFC' : '#FFFFFF',
                        }}
                      >
                        {editingPreviewTarget === 'header' ? (
                          <div className="space-y-2 text-xs">
                            <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                              <span className="font-bold text-slate-800">
                                Header &amp; Footer Edit Karein
                              </span>
                              <button
                                type="button"
                                onClick={() => setEditingPreviewTarget(null)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white font-semibold text-[11px]"
                              >
                                <Check className="w-3 h-3" />
                                Done
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={doc.instituteName}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, instituteName: e.target.value }))
                                }
                                placeholder="Coaching / Teacher Name"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                              <input
                                type="text"
                                value={doc.docTitle}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, docTitle: e.target.value }))
                                }
                                placeholder="Document Title"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
                              />
                              <input
                                type="text"
                                value={doc.subtitle}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, subtitle: e.target.value }))
                                }
                                placeholder="Subtitle / Subject"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                              <input
                                type="text"
                                value={doc.batchOrClass}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, batchOrClass: e.target.value }))
                                }
                                placeholder="Class / Batch"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={doc.dateText}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, dateText: e.target.value }))
                                }
                                placeholder="Date"
                                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                              <input
                                type="text"
                                value={doc.timeLimit}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, timeLimit: e.target.value }))
                                }
                                placeholder="Time"
                                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                              <input
                                type="text"
                                value={doc.maxMarks}
                                onChange={(e) =>
                                  setDoc((p) => ({ ...p, maxMarks: e.target.value }))
                                }
                                placeholder="Marks"
                                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                              />
                            </div>
                            <input
                              type="text"
                              value={doc.footerText}
                              onChange={(e) =>
                                setDoc((p) => ({ ...p, footerText: e.target.value }))
                              }
                              placeholder="Page Footer Note"
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                            />
                          </div>
                        ) : (
                          <div
                            onClick={() => setEditingPreviewTarget('header')}
                            className="cursor-pointer group space-y-2"
                            title="Header edit karne ke liye click karein"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                {doc.logoUrl && (
                                  <img
                                    src={doc.logoUrl}
                                    alt="Logo"
                                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div
                                    className="text-xs font-extrabold truncate"
                                    style={{ color: themeHex }}
                                  >
                                    {doc.instituteName || 'Coaching Name'}
                                  </div>
                                  <div className="text-sm font-extrabold text-slate-900 leading-snug">
                                    {doc.docTitle || 'PDF Document Title'}
                                  </div>
                                  {doc.subtitle && (
                                    <div className="text-[11px] text-slate-500">
                                      {doc.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 group-hover:bg-indigo-600 group-hover:text-white shrink-0">
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </span>
                            </div>

                            {metaList.length > 0 && (
                              <div
                                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[10px] font-semibold border border-slate-200"
                                style={{ backgroundColor: themeSoftBg }}
                              >
                                {metaList.map((m, i) => (
                                  <span key={i}>{m}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Paper Body Blocks */}
                      {doc.blocks.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
                          Abhi paper khali hai. Niche diye buttons se Heading, Theory/Maths ya MCQ add karein.
                        </div>
                      ) : (
                        <div
                          className={
                            doc.layoutMode === '2col'
                              ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 items-start'
                              : 'space-y-3'
                          }
                        >
                          {doc.blocks.map((block, index) => {
                            const isEditing = editingPreviewTarget === block.id;
                            let currentMcqNum = 0;
                            if (block.type === 'mcq') {
                              runningMcqNum += 1;
                              currentMcqNum = runningMcqNum;
                              answerEntries.push({
                                num: runningMcqNum,
                                ans: block.correctOption || 'A',
                              });
                            }

                            return (
                              <div
                                key={block.id}
                                className={`rounded-xl border transition-all ${
                                  isEditing
                                    ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-slate-50 p-3 col-span-full'
                                    : 'border-slate-200 hover:border-indigo-300 bg-white p-2.5'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1.5 mb-2 pb-1.5 border-b border-slate-100">
                                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
                                    <span>#{index + 1}</span>
                                    {block.pageBreakBefore && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                        New Page
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateBlock(block.id, {
                                          pageBreakBefore: !block.pageBreakBefore,
                                        })
                                      }
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                        block.pageBreakBefore
                                          ? 'bg-amber-100 border-amber-300 text-amber-800'
                                          : 'border-slate-200 text-slate-500 hover:bg-slate-100'
                                      }`}
                                    >
                                      Pg Break
                                    </button>
                                    <button
                                      type="button"
                                      disabled={index === 0}
                                      onClick={() => moveBlock(index, -1)}
                                      className="p-1 rounded border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100"
                                      title="Move Up"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={index === doc.blocks.length - 1}
                                      onClick={() => moveBlock(index, 1)}
                                      className="p-1 rounded border border-slate-200 text-slate-600 disabled:opacity-30 hover:bg-slate-100"
                                      title="Move Down"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingPreviewTarget(isEditing ? null : block.id)
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                        isEditing
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                                      }`}
                                    >
                                      {isEditing ? (
                                        <>
                                          <Check className="w-3 h-3" />
                                          Done
                                        </>
                                      ) : (
                                        <>
                                          <Edit3 className="w-3 h-3" />
                                          Edit
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteBlock(block.id)}
                                      className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"
                                      title="Delete"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>

                                {isEditing ? (
                                  <div className="space-y-2 text-xs">
                                    {block.type === 'heading' && (
                                      <div className="flex flex-wrap gap-2">
                                        <input
                                          type="text"
                                          value={block.text}
                                          onChange={(e) =>
                                            updateBlock(block.id, { text: e.target.value })
                                          }
                                          className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                                        />
                                        <select
                                          value={block.align}
                                          onChange={(e) =>
                                            updateBlock(block.id, {
                                              align: e.target.value as 'left' | 'center',
                                            })
                                          }
                                          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        >
                                          <option value="left">Left</option>
                                          <option value="center">Center</option>
                                        </select>
                                      </div>
                                    )}

                                    {block.type === 'image' && (
                                      <div className="space-y-2">
                                        <img
                                          src={block.imageUrl}
                                          alt={block.caption || 'Diagram'}
                                          className="max-h-40 mx-auto object-contain rounded border border-slate-200"
                                        />
                                        <input
                                          type="text"
                                          value={block.caption}
                                          onChange={(e) =>
                                            updateBlock(block.id, { caption: e.target.value })
                                          }
                                          placeholder="Image Caption"
                                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        />
                                      </div>
                                    )}

                                    {block.type === 'text' && (
                                      <div className="space-y-2">
                                        <div className="grid grid-cols-4 gap-2">
                                          <input
                                            type="text"
                                            value={block.heading}
                                            onChange={(e) =>
                                              updateBlock(block.id, { heading: e.target.value })
                                            }
                                            placeholder="Heading / Question"
                                            className="col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                                          />
                                          <input
                                            type="text"
                                            value={block.marks || ''}
                                            onChange={(e) =>
                                              updateBlock(block.id, { marks: e.target.value })
                                            }
                                            placeholder="Marks"
                                            className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                          />
                                        </div>
                                        <textarea
                                          rows={3}
                                          value={block.body}
                                          onChange={(e) =>
                                            updateBlock(block.id, { body: e.target.value })
                                          }
                                          placeholder="Paragraph / Solution..."
                                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        />
                                        <textarea
                                          rows={2}
                                          value={(block.bullets || []).join('\n')}
                                          onChange={(e) =>
                                            updateBlock(block.id, {
                                              bullets: e.target.value.split('\n'),
                                            })
                                          }
                                          placeholder="Bullet Points (ek line = ek point)"
                                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        />
                                        <input
                                          type="text"
                                          value={block.callout}
                                          onChange={(e) =>
                                            updateBlock(block.id, { callout: e.target.value })
                                          }
                                          placeholder="Formula / Answer Highlight Box"
                                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        />
                                      </div>
                                    )}

                                    {block.type === 'mcq' && (
                                      <div className="space-y-2">
                                        <div className="grid grid-cols-4 gap-2">
                                          <textarea
                                            rows={2}
                                            value={block.question}
                                            onChange={(e) =>
                                              updateBlock(block.id, { question: e.target.value })
                                            }
                                            placeholder="MCQ Question"
                                            className="col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                                          />
                                          <input
                                            type="text"
                                            value={block.marks || ''}
                                            onChange={(e) =>
                                              updateBlock(block.id, { marks: e.target.value })
                                            }
                                            placeholder="Marks"
                                            className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 h-fit"
                                          />
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                          {(['A', 'B', 'C', 'D'] as const).map((k) => {
                                            const field = `option${k}` as
                                              | 'optionA'
                                              | 'optionB'
                                              | 'optionC'
                                              | 'optionD';
                                            return (
                                              <div key={k} className="flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    updateBlock(block.id, { correctOption: k })
                                                  }
                                                  className={`w-6 h-6 rounded text-[10px] font-bold shrink-0 border ${
                                                    block.correctOption === k
                                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                                      : 'border-slate-300 text-slate-600'
                                                  }`}
                                                >
                                                  {k}
                                                </button>
                                                <input
                                                  type="text"
                                                  value={block[field]}
                                                  onChange={(e) =>
                                                    updateBlock(block.id, {
                                                      [field]: e.target.value,
                                                    })
                                                  }
                                                  className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-900"
                                                />
                                              </div>
                                            );
                                          })}
                                        </div>
                                        <input
                                          type="text"
                                          value={block.explanation}
                                          onChange={(e) =>
                                            updateBlock(block.id, { explanation: e.target.value })
                                          }
                                          placeholder="Explanation (optional)"
                                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                                        />
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div
                                    onClick={() => setEditingPreviewTarget(block.id)}
                                    className="cursor-pointer"
                                    title="Edit karne ke liye click karein"
                                  >
                                    {block.type === 'heading' && (
                                      <div
                                        className={`px-3 py-2 rounded-lg text-xs font-extrabold border-l-4 ${
                                          block.align === 'center' ? 'text-center' : 'text-left'
                                        }`}
                                        style={{
                                          backgroundColor: themeSoftBg,
                                          borderLeftColor: themeHex,
                                          color: themeHex,
                                        }}
                                      >
                                        {block.text || 'Heading'}
                                      </div>
                                    )}

                                    {block.type === 'image' && (
                                      <div className="space-y-1.5 text-center">
                                        {block.imageUrl && (
                                          <img
                                            src={block.imageUrl}
                                            alt={block.caption || 'Photo'}
                                            className="max-h-48 mx-auto object-contain rounded"
                                          />
                                        )}
                                        {block.caption && (
                                          <p className="text-[11px] font-semibold text-slate-500">
                                            {block.caption}
                                          </p>
                                        )}
                                      </div>
                                    )}

                                    {block.type === 'text' && (
                                      <div className="space-y-1.5 text-xs">
                                        {(block.heading || block.marks) && (
                                          <div className="flex items-start justify-between gap-2">
                                            <div
                                              className="font-bold leading-snug"
                                              style={{ color: themeHex }}
                                            >
                                              {block.heading}
                                            </div>
                                            {block.marks && (
                                              <span
                                                className="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0"
                                                style={{
                                                  backgroundColor: themeSoftBg,
                                                  color: themeHex,
                                                }}
                                              >
                                                {block.marks}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                        {block.body && (
                                          <p className="text-slate-800 whitespace-pre-line leading-relaxed">
                                            {block.body}
                                          </p>
                                        )}
                                        {Array.isArray(block.bullets) &&
                                          block.bullets.some((b) => b.trim()) && (
                                            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                                              {block.bullets
                                                .filter((b) => b.trim())
                                                .map((b, bi) => (
                                                  <li key={bi}>{b}</li>
                                                ))}
                                            </ul>
                                          )}
                                        {block.callout && (
                                          <div className="px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-400 text-emerald-900 font-semibold text-[11px] whitespace-pre-line">
                                            {block.callout}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {block.type === 'mcq' && (
                                      <div className="space-y-2 text-xs">
                                        <div className="flex items-start justify-between gap-2">
                                          <div className="font-bold text-slate-900 leading-snug">
                                            {doc.showQuestionNumbers ? `Q${currentMcqNum}. ` : ''}
                                            {block.question || 'Question'}
                                          </div>
                                          {block.marks && (
                                            <span
                                              className="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0"
                                              style={{
                                                backgroundColor: themeSoftBg,
                                                color: themeHex,
                                              }}
                                            >
                                              {block.marks}
                                            </span>
                                          )}
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                                          {(['A', 'B', 'C', 'D'] as const).map((k) => {
                                            const field = `option${k}` as
                                              | 'optionA'
                                              | 'optionB'
                                              | 'optionC'
                                              | 'optionD';
                                            const isCorr =
                                              doc.mcqMode === 'solved' && block.correctOption === k;
                                            return (
                                              <div
                                                key={k}
                                                className={`px-2 py-1 rounded border ${
                                                  isCorr
                                                    ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-bold'
                                                    : 'border-slate-200 text-slate-800'
                                                }`}
                                              >
                                                ({k}) {block[field]} {isCorr ? '✓' : ''}
                                              </div>
                                            );
                                          })}
                                        </div>
                                        {doc.mcqMode === 'solved' && block.explanation && (
                                          <div className="px-2 py-1 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px]">
                                            Ans ({block.correctOption}): {block.explanation}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-dashed border-slate-200">
                        <span className="text-[11px] font-semibold text-slate-500 mr-1">
                          Preview me Add:
                        </span>
                        <button
                          type="button"
                          onClick={() => addManualBlock('heading', true)}
                          className="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 hover:bg-slate-100 text-slate-700"
                        >
                          + Heading
                        </button>
                        <button
                          type="button"
                          onClick={() => addManualBlock('text', true)}
                          className="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 hover:bg-slate-100 text-slate-700"
                        >
                          + Theory / Maths
                        </button>
                        <button
                          type="button"
                          onClick={() => addManualBlock('mcq', true)}
                          className="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-300 hover:bg-slate-100 text-slate-700"
                        >
                          + MCQ
                        </button>
                      </div>

                      {doc.mcqMode === 'practice' && answerEntries.length > 0 && (
                        <div
                          className="rounded-lg border p-2.5 text-[11px]"
                          style={{ borderColor: themeHex, backgroundColor: '#F8FAFC' }}
                        >
                          <div className="font-extrabold mb-1" style={{ color: themeHex }}>
                            Answer Key (उत्तर कुंजी)
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular font-bold text-slate-800">
                            {answerEntries.map((item) => (
                              <span key={item.num}>
                                Q{item.num}: {item.ans}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div
                        onClick={() => setEditingPreviewTarget('header')}
                        className="pt-2 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500 cursor-pointer hover:text-indigo-600"
                      >
                        <span>{doc.footerText || 'Click to add footer note'}</span>
                        <span className="font-mono-tabular">{totalPages} A4 Page(s)</span>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}

            {/* Download Action */}
            <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={exportingPdf || doc.blocks.length === 0}
                onClick={handleDownloadPdf}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl shadow-sm transition-colors"
              >
                {exportingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating Vector A4 PDF...
                  </>
                ) : pdfStudioProOnly && !isProActive ? (
                  <>
                    <Download className="w-4 h-4" />
                    Pro Plan se Vector PDF Download Karein
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Download Vector A4 PDF ({totalPages} Page{totalPages > 1 ? 's' : ''})
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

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
                  Custom Brand Color aur Pro Themes ke saath PDF download karne ke liye Paid Plan
                  (sirf ₹{appConfig.plan1DayPrice} se shuru) zaroori hai. Ya aap Free theme par
                  download kar sakte hain.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const fn = proGateAction;
                  setDoc((p) => ({
                    ...p,
                    themePresetId: 'clean-paper',
                    colorTheme: 'indigo',
                    customBgImageUrl: '',
                  }));
                  setProGateAction(null);
                  setTimeout(() => fn(), 40);
                }}
                className="px-3 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg"
              >
                Free Theme me Download Karein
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
