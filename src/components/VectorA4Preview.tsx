import React, { useEffect, useMemo, useRef, useState } from 'react';
import { THEME_PRESETS } from '../constants/themes';
import { AppConfig } from '../types';
import {
  PdfBlock,
  PdfDocumentData,
  PdfFontSize,
} from '../utils/pdfStudioRenderer';
import { resolveA4Palette, resolveAdminFreePdfConfig } from '../utils/themePalette';

interface VectorA4PreviewProps {
  doc: PdfDocumentData;
  appConfig: AppConfig;
  isProActive: boolean;
  activePageIndex: number;
  previewZoom: 'fit' | 100 | 150 | 200;
  onTotalPagesChange: (total: number) => void;
}

interface IndexedBlock {
  block: PdfBlock;
  questionNumber: number | null;
}

interface PreviewPageSlice {
  items: IndexedBlock[];
  includeAnswerKey: boolean;
}



function getTypographyPx(size: PdfFontSize, isTwoCol: boolean) {
  const base = size === 'compact' ? 12.5 : size === 'large' ? 15.5 : 13.8;
  const adj = isTwoCol ? -0.8 : 0;
  return {
    sectionTitle: base + 3 + adj,
    heading: base + 1.4 + adj,
    body: base + adj,
    option: Math.max(11, base - 0.6 + adj),
    small: Math.max(10, base - 1.5 + adj),
  };
}

function estimateBlockHeightPx(
  block: PdfBlock,
  isTwoCol: boolean,
  fontSize: PdfFontSize,
  mcqMode: 'practice' | 'solved'
): number {
  const scaleFactor = fontSize === 'compact' ? 0.88 : fontSize === 'large' ? 1.14 : 1;
  const charsPerLine = isTwoCol ? 44 : 88;
  const lineH = 20 * scaleFactor;

  if (block.type === 'heading') {
    const lines = Math.max(1, Math.ceil((block.text || '').length / 64));
    return lines * (22 * scaleFactor) + 22;
  }
  if (block.type === 'image') {
    return (isTwoCol ? 270 : 370) + (block.caption ? 26 : 0);
  }
  if (block.type === 'text') {
    let h = 28;
    if (block.heading) {
      h += Math.max(1, Math.ceil(block.heading.length / charsPerLine)) * (21 * scaleFactor) + 8;
    }
    if (block.body) {
      const explicitLines = block.body.split('\n');
      let wrapped = 0;
      explicitLines.forEach((ln) => {
        wrapped += Math.max(1, Math.ceil(ln.length / charsPerLine));
      });
      h += wrapped * lineH + 8;
    }
    if (Array.isArray(block.bullets) && block.bullets.length > 0) {
      block.bullets.forEach((b) => {
        h += Math.max(1, Math.ceil(String(b || '').length / (charsPerLine - 4))) * lineH + 3;
      });
      h += 6;
    }
    if (block.callout) {
      h += Math.max(1, Math.ceil(block.callout.length / charsPerLine)) * lineH + 18;
    }
    return h + 14;
  }

  // MCQ
  const qLines = Math.max(1, Math.ceil((block.question || '').length / charsPerLine));
  const optsMax = Math.max(
    (block.optionA || '').length,
    (block.optionB || '').length,
    (block.optionC || '').length,
    (block.optionD || '').length
  );
  const stackOpts = optsMax > (isTwoCol ? 16 : 26);
  const optRows = stackOpts ? 4 : 2;
  let h = 28 + qLines * (21 * scaleFactor) + 8 + optRows * (22 * scaleFactor) + 12;
  if (mcqMode === 'solved' && block.explanation) {
    h += Math.max(1, Math.ceil(block.explanation.length / charsPerLine)) * (18 * scaleFactor) + 18;
  }
  return h + 12;
}

function paginateBlocks(doc: PdfDocumentData): {
  pages: PreviewPageSlice[];
  answerEntries: Array<{ num: number; ans: string }>;
} {
  const safeBlocks = Array.isArray(doc.blocks) ? doc.blocks : [];
  const isTwoCol = doc.layoutMode === '2col';
  const hasMeta = Boolean(
    doc.batchOrClass.trim() || doc.dateText.trim() || doc.timeLimit.trim() || doc.maxMarks.trim()
  );

  // 794x1123 A4 base dimensions
  const firstPageAvail = hasMeta ? 875 : 915;
  const nextPageAvail = 985;
  const colCapacity = (avail: number) => (isTwoCol ? avail * 1.85 : avail);

  const pages: PreviewPageSlice[] = [{ items: [], includeAnswerKey: false }];
  let currentUsed = 0;
  let currentCap = colCapacity(firstPageAvail);
  let qNum = 0;
  const answerEntries: Array<{ num: number; ans: string }> = [];

  for (const blk of safeBlocks) {
    if (!blk) continue;
    let assignedQ: number | null = null;
    if (blk.type === 'mcq') {
      qNum += 1;
      assignedQ = qNum;
      answerEntries.push({ num: qNum, ans: blk.correctOption || 'A' });
    }

    const estH = estimateBlockHeightPx(blk, isTwoCol, doc.fontSize, doc.mcqMode);
    const currentPage = pages[pages.length - 1];
    const wantsBreak = Boolean(blk.pageBreakBefore) && currentPage.items.length > 0;

    if (wantsBreak || (currentPage.items.length > 0 && currentUsed + estH > currentCap)) {
      pages.push({ items: [{ block: blk, questionNumber: assignedQ }], includeAnswerKey: false });
      currentUsed = estH;
      currentCap = colCapacity(nextPageAvail);
    } else {
      currentPage.items.push({ block: blk, questionNumber: assignedQ });
      currentUsed += estH;
    }
  }

  if (doc.mcqMode === 'practice' && answerEntries.length > 0) {
    const keyRows = Math.ceil(answerEntries.length / 5);
    const keyH = 48 + keyRows * 26;
    const lastPage = pages[pages.length - 1];
    if (lastPage.items.length > 0 && currentUsed + keyH > currentCap) {
      pages.push({ items: [], includeAnswerKey: true });
    } else {
      lastPage.includeAnswerKey = true;
    }
  }

  return { pages, answerEntries };
}

export const VectorA4Preview: React.FC<VectorA4PreviewProps> = ({
  doc,
  appConfig,
  isProActive,
  activePageIndex,
  previewZoom,
  onTotalPagesChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(520);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { pages, answerEntries } = useMemo(() => paginateBlocks(doc), [doc]);

  useEffect(() => {
    onTotalPagesChange(Math.max(1, pages.length));
  }, [pages.length, onTotalPagesChange]);

  const safeIdx = Math.min(activePageIndex, Math.max(0, pages.length - 1));
  const activeSlice = pages[safeIdx] || { items: [], includeAnswerKey: false };
  const totalPages = Math.max(1, pages.length);

  const activePreset = THEME_PRESETS.find((t) => t.id === doc.themePresetId);
  const usingProOverride =
    Boolean(doc.customBgImageUrl) ||
    doc.themePresetId === 'custom-brand' ||
    activePreset?.tier === 'pro';

  const freePdfConfig = !isProActive && !usingProOverride ? resolveAdminFreePdfConfig(appConfig) : null;
  const palette = freePdfConfig
    ? freePdfConfig.palette
    : resolveA4Palette(doc.themePresetId, doc.customBrandTheme, doc.colorTheme);
  const previewBgImageUrl = freePdfConfig
    ? freePdfConfig.customBgImageUrl
    : doc.customBgImageUrl;
  const previewBgVeilPct = freePdfConfig
    ? freePdfConfig.customBgOverlayOpacity
    : Math.max(15, Math.min(90, Number(doc.customBgOverlayOpacity ?? 70)));
  const isTwoCol = doc.layoutMode === '2col';
  const typo = getTypographyPx(doc.fontSize, isTwoCol);

  const metaItems = [
    doc.batchOrClass.trim() ? `Class / Batch: ${doc.batchOrClass.trim()}` : '',
    doc.dateText.trim() ? `Date: ${doc.dateText.trim()}` : '',
    doc.timeLimit.trim() ? `Time: ${doc.timeLimit.trim()}` : '',
    doc.maxMarks.trim() ? `Max Marks: ${doc.maxMarks.trim()}` : '',
  ].filter(Boolean);

  const wmText = (appConfig.watermarkText || '').trim() || 'QuizPatra';

  // Exact A4 proportions (794 x 1123 px) scaled via native CSS zoom so browser vector fonts re-rasterize razor sharp at every zoom
  const fitScale = Math.min(0.74, Math.max(0.32, (containerWidth - 8) / 794));
  const zoomScale =
    previewZoom === 'fit'
      ? fitScale
      : previewZoom === 100
      ? 0.92
      : previewZoom === 150
      ? 1.32
      : 1.72;
  const isZoomed = previewZoom !== 'fit';

  return (
    <div
      ref={containerRef}
      className={
        isZoomed
          ? 'w-full max-h-[75vh] overflow-auto rounded-xl border border-slate-300 dark:border-slate-700 shadow-lg bg-slate-100 dark:bg-slate-800 p-3'
          : 'w-full flex justify-center rounded-xl border border-slate-300 dark:border-slate-700 shadow-lg bg-slate-100 dark:bg-slate-800 p-1.5 overflow-hidden'
      }
    >
      <div
        className="relative bg-white text-slate-900 shadow-md mx-auto flex flex-col justify-between select-text overflow-hidden"
        style={{
          width: '794px',
          minHeight: '1123px',
          zoom: zoomScale,
          fontFamily: '"DM Sans", "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif',
        }}
      >
        {/* Optional Custom Background Page Image + Readability Veil */}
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

        {/* Subtle Vector Watermark for Free users */}
        {!isProActive && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center overflow-hidden opacity-[0.07]">
            <span
              className="font-extrabold tracking-widest -rotate-30 select-none text-[58px]"
              style={{ color: palette.accent }}
            >
              {wmText}
            </span>
          </div>
        )}

        <div className="relative z-10">
          {/* Top Accent Bar */}
          <div className="w-full h-[7px]" style={{ backgroundColor: palette.accent }} />

          {/* Header */}
          <div className="px-[44px] pt-[20px]">
            {safeIdx === 0 ? (
              <div className="pb-[12px] border-b" style={{ borderColor: palette.border }}>
                <div className="flex items-center gap-3.5">
                  {doc.logoUrl && (
                    <img
                      src={doc.logoUrl}
                      alt="Logo"
                      className="w-[52px] h-[52px] object-contain rounded shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className="font-extrabold leading-tight"
                      style={{ color: palette.accent, fontSize: '18px' }}
                    >
                      {doc.instituteName.trim() || 'QuizPatra'}
                    </div>
                    {doc.docTitle.trim() && (
                      <div
                        className="font-bold leading-snug mt-0.5"
                        style={{ color: palette.text, fontSize: '15px' }}
                      >
                        {doc.docTitle.trim()}
                      </div>
                    )}
                    {doc.subtitle.trim() && (
                      <div
                        className="font-medium mt-0.5"
                        style={{ color: palette.muted, fontSize: '12px' }}
                      >
                        {doc.subtitle.trim()}
                      </div>
                    )}
                  </div>
                </div>

                {metaItems.length > 0 && (
                  <div
                    className="mt-2.5 px-3 py-1.5 rounded-md font-semibold flex flex-wrap gap-x-4 gap-y-1"
                    style={{
                      backgroundColor: palette.accentSoft,
                      color: palette.text,
                      fontSize: '11.5px',
                    }}
                  >
                    {metaItems.map((m, idx) => (
                      <span key={idx}>{m}</span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div
                className="pb-2 border-b flex items-center justify-between text-[12px] font-semibold"
                style={{ borderColor: palette.border, color: palette.muted }}
              >
                <span className="truncate">
                  {[doc.instituteName.trim(), doc.docTitle.trim()].filter(Boolean).join(' — ')}
                </span>
                <span>Page {safeIdx + 1}</span>
              </div>
            )}
          </div>

          {/* Page Content Area */}
          <div className="px-[44px] pt-[14px] pb-[20px]">
            {activeSlice.items.length === 0 && !activeSlice.includeAnswerKey ? (
              <div className="py-20 text-center text-sm text-slate-400">
                Upar se Topic likhein, Photo scan karein ya Text paste karein — crisp A4 preview yahan dikhega.
              </div>
            ) : (
              <div
                className={
                  isTwoCol
                    ? 'grid grid-cols-2 gap-3.5 items-start'
                    : 'flex flex-col gap-3'
                }
              >
                {activeSlice.items.map(({ block, questionNumber }) => {
                  if (block.type === 'heading') {
                    return (
                      <div
                        key={block.id}
                        className={`${isTwoCol ? 'col-span-2' : ''} rounded-md px-3.5 py-2 font-extrabold`}
                        style={{
                          backgroundColor: palette.accentSoft,
                          borderLeft: `4px solid ${palette.accent}`,
                          color: palette.accent,
                          fontSize: `${typo.sectionTitle}px`,
                          textAlign: block.align === 'center' ? 'center' : 'left',
                        }}
                      >
                        {block.text || 'Section'}
                      </div>
                    );
                  }

                  if (block.type === 'image') {
                    return (
                      <div
                        key={block.id}
                        className="rounded-lg border p-2.5 bg-white text-center"
                        style={{ borderColor: palette.border }}
                      >
                        {block.imageUrl && (
                          <img
                            src={block.imageUrl}
                            alt={block.caption || 'Diagram'}
                            className="max-h-[340px] max-w-full mx-auto object-contain"
                          />
                        )}
                        {block.caption && (
                          <p
                            className="mt-1.5 font-medium"
                            style={{ color: palette.muted, fontSize: `${typo.small}px` }}
                          >
                            {block.caption}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (block.type === 'text') {
                    return (
                      <div
                        key={block.id}
                        className="rounded-lg border px-3.5 py-2.5 bg-white space-y-1.5"
                        style={{ borderColor: palette.border }}
                      >
                        {(block.heading || block.marks) && (
                          <div className="flex items-start justify-between gap-2">
                            {block.heading ? (
                              <h4
                                className="font-bold leading-snug"
                                style={{ color: palette.text, fontSize: `${typo.heading}px` }}
                              >
                                {block.heading}
                              </h4>
                            ) : (
                              <span />
                            )}
                            {block.marks && (
                              <span
                                className="px-2 py-0.5 rounded font-bold shrink-0"
                                style={{
                                  backgroundColor: palette.accentSoft,
                                  color: palette.accent,
                                  fontSize: `${typo.small}px`,
                                }}
                              >
                                {block.marks}
                              </span>
                            )}
                          </div>
                        )}

                        {block.body && (
                          <p
                            className="whitespace-pre-line leading-relaxed"
                            style={{ color: palette.text, fontSize: `${typo.body}px` }}
                          >
                            {block.body}
                          </p>
                        )}

                        {Array.isArray(block.bullets) &&
                          block.bullets.filter((b) => String(b || '').trim()).length > 0 && (
                            <ul className="space-y-1 pl-1">
                              {block.bullets
                                .filter((b) => String(b || '').trim())
                                .map((b, i) => (
                                  <li
                                    key={i}
                                    className="flex items-start gap-2 leading-snug"
                                    style={{ color: palette.text, fontSize: `${typo.body}px` }}
                                  >
                                    <span
                                      className="mt-[0.48em] w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: palette.accent }}
                                    />
                                    <span className="whitespace-pre-line">{b}</span>
                                  </li>
                                ))}
                            </ul>
                          )}

                        {block.callout && (
                          <div
                            className="rounded-md px-3 py-1.5 font-bold whitespace-pre-line"
                            style={{
                              backgroundColor: palette.calloutBg,
                              borderLeft: `3px solid ${palette.accent}`,
                              color: palette.calloutText,
                              fontSize: `${typo.body}px`,
                            }}
                          >
                            {block.callout}
                          </div>
                        )}
                      </div>
                    );
                  }

                  // MCQ Block
                  const opts: Array<{ k: 'A' | 'B' | 'C' | 'D'; val: string }> = [
                    { k: 'A', val: block.optionA },
                    { k: 'B', val: block.optionB },
                    { k: 'C', val: block.optionC },
                    { k: 'D', val: block.optionD },
                  ];
                  const maxOptLen = Math.max(...opts.map((o) => (o.val || '').length));
                  const twoColOpts = maxOptLen <= (isTwoCol ? 16 : 28);

                  return (
                    <div
                      key={block.id}
                      className="rounded-lg border px-3.5 py-2.5 bg-white space-y-2"
                      style={{ borderColor: palette.border }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className="font-bold leading-snug"
                          style={{ color: palette.text, fontSize: `${typo.heading}px` }}
                        >
                          {doc.showQuestionNumbers && questionNumber ? `Q${questionNumber}. ` : ''}
                          {block.question}
                        </p>
                        {block.marks && (
                          <span
                            className="px-2 py-0.5 rounded font-bold shrink-0"
                            style={{
                              backgroundColor: palette.accentSoft,
                              color: palette.accent,
                              fontSize: `${typo.small}px`,
                            }}
                          >
                            {block.marks}
                          </span>
                        )}
                      </div>

                      <div
                        className={
                          twoColOpts ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1 gap-1'
                        }
                      >
                        {opts.map((o) => {
                          const isCorr =
                            doc.mcqMode === 'solved' && block.correctOption === o.k;
                          return (
                            <div
                              key={o.k}
                              className="px-2 py-1 rounded leading-snug"
                              style={{
                                fontSize: `${typo.option}px`,
                                backgroundColor: isCorr ? '#DCFCE7' : 'transparent',
                                border: isCorr ? '1px solid #16A34A' : '1px solid transparent',
                                color: isCorr ? '#14532D' : palette.text,
                                fontWeight: isCorr ? 700 : 500,
                              }}
                            >
                              ({o.k}) {o.val}
                            </div>
                          );
                        })}
                      </div>

                      {doc.mcqMode === 'solved' && block.explanation && (
                        <div
                          className="rounded px-2.5 py-1.5 font-semibold"
                          style={{
                            backgroundColor: '#DCFCE7',
                            color: '#14532D',
                            fontSize: `${typo.small}px`,
                          }}
                        >
                          Ans ({block.correctOption}): {block.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}

                {activeSlice.includeAnswerKey && answerEntries.length > 0 && (
                  <div
                    className={`${isTwoCol ? 'col-span-2' : ''} rounded-lg border p-3.5 bg-white space-y-2`}
                    style={{ borderColor: palette.accent }}
                  >
                    <div
                      className="font-extrabold"
                      style={{ color: palette.accent, fontSize: `${typo.heading}px` }}
                    >
                      Answer Key (उत्तर कुंजी)
                    </div>
                    <div className="grid grid-cols-5 gap-2 font-mono-tabular font-bold text-[12px]">
                      {answerEntries.map((e) => (
                        <div key={e.num}>
                          Q{e.num}: {e.ans}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="relative z-10 mx-[44px] py-[12px] border-t flex items-center justify-between text-[11px]"
          style={{ borderColor: palette.border, color: palette.muted }}
        >
          <span className="truncate">{doc.footerText || ''}</span>
          <span className="font-mono-tabular font-semibold shrink-0">
            Page {safeIdx + 1} / {totalPages}
          </span>
        </div>
      </div>
    </div>
  );
};
