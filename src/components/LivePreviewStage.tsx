import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Download,
  Eraser,
  ExternalLink,
  Eye,
  FileDown,
  Image as ImageIcon,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Video,
  X,
} from 'lucide-react';
import { THEME_PRESETS } from '../constants/themes';
import { AppConfig, QuizQuestion, StudioSettings } from '../types';
import {
  drawQuizSlideSync,
  drawTransitionFrameSync,
  exportCoverThumbnailPng,
  exportQuizVideoBlob,
  generateQuizPdfBlob,
  loadImageSafe,
  renderQuizSlideToCanvas,
  resolveVisualTheme,
} from '../utils/canvasRenderer';
import { QuizAudioEngine } from '../utils/soundEffects';
import { getRemainingFreePdfPagesToday } from '../utils/photoScanClient';
import { FreePdfLimitError } from '../utils/vectorPdfClient';

interface LivePreviewStageProps {
  questions: QuizQuestion[];
  activeIndex: number;
  setActiveIndex: (idx: number) => void;
  settings: StudioSettings;
  setSettings: React.Dispatch<React.SetStateAction<StudioSettings>>;
  appConfig: AppConfig;
  isProActive: boolean;
  userId?: string | null;
  onOpenPlans: () => void;
  onTrackExport: () => void;
  onRecordHistory?: (sourceLabel: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const LivePreviewStage: React.FC<LivePreviewStageProps> = ({
  questions,
  activeIndex,
  setActiveIndex,
  settings,
  setSettings,
  appConfig,
  isProActive,
  userId,
  onOpenPlans,
  onTrackExport,
  onRecordHistory,
  onNotify,
}) => {
  const activeQ = questions[activeIndex] || questions[0];
  const activeSlideTimer = Math.max(
    1,
    Math.min(300, activeQ?.customTimerSeconds || settings.timerSeconds || 10)
  );
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [remainingSec, setRemainingSec] = useState(activeSlideTimer);
  const [revealAnswer, setRevealAnswer] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isAutoPlayingAll, setIsAutoPlayingAll] = useState(false);
  const isAutoPlayingAllRef = useRef(false);
  isAutoPlayingAllRef.current = isAutoPlayingAll;
  const previewAudioRef = useRef<QuizAudioEngine | null>(null);
  const lastRenderedSlideRef = useRef<{
    index: number;
    question: QuizQuestion;
    remainingSec: number;
    revealAnswer: boolean;
    totalQuestions: number;
    totalSeconds: number;
    customTransition?: string;
    globalTransition?: string;
  } | null>(null);
  const transitionRafRef = useRef<number | null>(null);
  const transitionTokenRef = useRef(0);
  const isTransitioningRef = useRef(false);
  const [animTrigger, setAnimTrigger] = useState(0);

  const cancelTransition = () => {
    transitionTokenRef.current += 1;
    isTransitioningRef.current = false;
    if (transitionRafRef.current !== null) {
      cancelAnimationFrame(transitionRafRef.current);
      transitionRafRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (transitionRafRef.current !== null) {
        cancelAnimationFrame(transitionRafRef.current);
      }
    };
  }, []);

  // Video export modal state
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
  const [exportingPdf, setExportingPdf] = useState(false);

  // Pro gate prompt when free user uses pro background/theme
  const [proGateAction, setProGateAction] = useState<(() => void) | null>(null);

  // Live Teaching Board State
  const [liveBoardOpen, setLiveBoardOpen] = useState(false);
  const liveSlideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [penColor, setPenColor] = useState('#EF4444');
  const [penSize, setPenSize] = useState(5);
  const [eraserSize, setEraserSize] = useState(28);
  const [penMode, setPenMode] = useState<'pen' | 'eraser'>('pen');
  const [isDrawing, setIsDrawing] = useState(false);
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
  const [micEnabled, setMicEnabled] = useState(false);
  const [micChecking, setMicChecking] = useState(false);
  const [micNotice, setMicNotice] = useState<{
    message: string;
    isIframeBlocked: boolean;
  } | null>(null);
  const [liveRecording, setLiveRecording] = useState(false);
  const liveRecorderRef = useRef<MediaRecorder | null>(null);
  const liveAnimRef = useRef<number | null>(null);

  const isPortrait = settings.aspectRatio === '9:16';

  const usingProThemeOrCustomBg = (() => {
    if (settings.customBgUrl || settings.themeId === 'custom-brand') return true;
    const preset = THEME_PRESETS.find((t) => t.id === settings.themeId);
    return preset?.tier === 'pro';
  })();

  // Sync timer when question or timer setting changes
  useEffect(() => {
    if (!isAutoPlayingAllRef.current) {
      setIsPlayingPreview(false);
    }
    setRevealAnswer(false);
    setRemainingSec(activeSlideTimer);
  }, [activeIndex, activeQ?.id, activeSlideTimer]);

  // Render preview canvas (with smooth slide transition when activeIndex changes)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const w = isPortrait ? 720 : 1280;
    const h = isPortrait ? 1280 : 720;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!activeQ) {
      cancelTransition();
      lastRenderedSlideRef.current = null;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText('Abhi koi question nahi hai', w / 2, h / 2 - 14);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('Bulk Paste ya Add Q se naya question add karein', w / 2, h / 2 + 26);
      return;
    }

    const prevSnap = lastRenderedSlideRef.current;
    const activeAnimType =
      activeQ.customTransition || settings.slideTransition || 'slide';
    const slideChanged = Boolean(prevSnap) && prevSnap!.index !== activeIndex;
    const animChanged =
      Boolean(prevSnap) &&
      prevSnap!.index === activeIndex &&
      (prevSnap!.customTransition !== activeQ.customTransition ||
        prevSnap!.globalTransition !== settings.slideTransition);
    const isInitialRender = !prevSnap;
    const shouldAnimate =
      activeAnimType !== 'none' &&
      !revealAnswer &&
      (slideChanged || animChanged || isInitialRender);

    if (shouldAnimate) {
      cancelTransition();
      const token = transitionTokenRef.current;
      isTransitioningRef.current = true;
      lastRenderedSlideRef.current = {
        index: activeIndex,
        question: activeQ,
        remainingSec: activeSlideTimer,
        revealAnswer: false,
        totalQuestions: questions.length,
        totalSeconds: activeSlideTimer,
        customTransition: activeQ.customTransition,
        globalTransition: settings.slideTransition,
      };

      const theme = resolveVisualTheme(settings, isProActive, true, appConfig);
      Promise.all([
        loadImageSafe(theme.bgImageUrl),
        loadImageSafe(settings.channelLogoUrl),
        !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
      ]).then(([bgImg, chLogoImg, wmLogoImg]) => {
        if (transitionTokenRef.current !== token) return;

        let fromBuf: HTMLCanvasElement | null = null;
        let toBuf: HTMLCanvasElement | null = null;

        if (slideChanged && prevSnap) {
          fromBuf = document.createElement('canvas');
          fromBuf.width = w;
          fromBuf.height = h;
          const fCtx = fromBuf.getContext('2d');

          toBuf = document.createElement('canvas');
          toBuf.width = w;
          toBuf.height = h;
          const tCtx = toBuf.getContext('2d');

          if (fCtx && tCtx) {
            drawQuizSlideSync(
              fCtx,
              {
                width: w,
                height: h,
                question: prevSnap.question,
                questionIndex: prevSnap.index,
                totalQuestions: prevSnap.totalQuestions,
                remainingSeconds: prevSnap.remainingSec,
                totalSeconds: prevSnap.totalSeconds,
                revealAnswer: prevSnap.revealAnswer,
                entranceProgress: 1,
                settings,
                appConfig,
                isProActive,
                forExport: false,
              },
              theme,
              bgImg,
              chLogoImg,
              wmLogoImg
            );
            drawQuizSlideSync(
              tCtx,
              {
                width: w,
                height: h,
                question: activeQ,
                questionIndex: activeIndex,
                totalQuestions: questions.length,
                remainingSeconds: activeSlideTimer,
                totalSeconds: activeSlideTimer,
                revealAnswer: false,
                entranceProgress: 0,
                settings,
                appConfig,
                isProActive,
                forExport: false,
              },
              theme,
              bgImg,
              chLogoImg,
              wmLogoImg
            );
          } else {
            fromBuf = null;
            toBuf = null;
          }
        }

        const slideMs = fromBuf && toBuf ? 400 : 0;
        const entranceMs = 560;
        const totalAnimMs = slideMs + entranceMs;
        const start = performance.now();

        const paintFrame = (targetCtx: CanvasRenderingContext2D, elapsed: number) => {
          if (fromBuf && toBuf && elapsed < slideMs) {
            drawTransitionFrameSync(
              targetCtx,
              w,
              h,
              fromBuf,
              toBuf,
              activeAnimType,
              elapsed / slideMs,
              theme.accentColor
            );
          } else {
            const eProg = Math.min(1, Math.max(0, (elapsed - slideMs) / entranceMs));
            drawQuizSlideSync(
              targetCtx,
              {
                width: w,
                height: h,
                question: activeQ,
                questionIndex: activeIndex,
                totalQuestions: questions.length,
                remainingSeconds: activeSlideTimer,
                totalSeconds: activeSlideTimer,
                revealAnswer: false,
                entranceProgress: eProg,
                settings,
                appConfig,
                isProActive,
                forExport: false,
              },
              theme,
              bgImg,
              chLogoImg,
              wmLogoImg
            );
          }
        };

        const step = (now: number) => {
          if (transitionTokenRef.current !== token) return;
          const elapsed = now - start;

          const pCanvas = previewCanvasRef.current;
          const pCtx = pCanvas?.getContext('2d');
          if (pCanvas && pCtx) {
            paintFrame(pCtx, elapsed);
          }

          if (liveBoardOpen && liveSlideCanvasRef.current) {
            const lCanvas = liveSlideCanvasRef.current;
            if (lCanvas.width !== w || lCanvas.height !== h) {
              lCanvas.width = w;
              lCanvas.height = h;
            }
            const lCtx = lCanvas.getContext('2d');
            if (lCtx) {
              paintFrame(lCtx, elapsed);
            }
          }

          if (elapsed < totalAnimMs) {
            transitionRafRef.current = requestAnimationFrame(step);
          } else {
            transitionRafRef.current = null;
            isTransitioningRef.current = false;
          }
        };

        transitionRafRef.current = requestAnimationFrame(step);
      });
      return;
    }

    if (isTransitioningRef.current && prevSnap && prevSnap.index === activeIndex) {
      return;
    }

    if (isPlayingPreview && !revealAnswer) {
      return;
    }

    lastRenderedSlideRef.current = {
      index: activeIndex,
      question: activeQ,
      remainingSec,
      revealAnswer,
      totalQuestions: questions.length,
      totalSeconds: activeSlideTimer,
      customTransition: activeQ.customTransition,
      globalTransition: settings.slideTransition,
    };

    renderQuizSlideToCanvas(ctx, {
      width: w,
      height: h,
      question: activeQ,
      questionIndex: activeIndex,
      totalQuestions: questions.length,
      remainingSeconds: remainingSec,
      totalSeconds: activeSlideTimer,
      revealAnswer,
      entranceProgress: 1,
      settings,
      appConfig,
      isProActive,
      forExport: false,
    });
  }, [
    activeQ,
    activeIndex,
    questions.length,
    remainingSec,
    revealAnswer,
    settings,
    appConfig,
    isProActive,
    isPortrait,
    activeSlideTimer,
    liveBoardOpen,
    animTrigger,
  ]);

  // 60fps Live preview timer loop with animated countdown (9, 8, 7, ..., 1)
  useEffect(() => {
    if (!isPlayingPreview || revealAnswer || !activeQ) return;
    if (!previewAudioRef.current) {
      previewAudioRef.current = new QuizAudioEngine(false);
    }
    previewAudioRef.current.resume();

    let cancelled = false;
    let rafId: number | null = null;
    const startSeconds = remainingSec > 0 ? remainingSec : activeSlideTimer;
    let timerStartedAt: number | null = null;
    let lastBeepSec = Math.ceil(startSeconds) + 1;

    const w = isPortrait ? 720 : 1280;
    const h = isPortrait ? 1280 : 720;
    const theme = resolveVisualTheme(settings, isProActive, true, appConfig);

    Promise.all([
      loadImageSafe(theme.bgImageUrl),
      loadImageSafe(settings.channelLogoUrl),
      !isProActive ? loadImageSafe(appConfig.watermarkLogoUrl) : Promise.resolve(null),
    ]).then(([bgImg, chLogoImg, wmLogoImg]) => {
      if (cancelled) return;

      const tickFrame = (now: number) => {
        if (cancelled) return;
        if (isTransitioningRef.current) {
          timerStartedAt = null;
          rafId = requestAnimationFrame(tickFrame);
          return;
        }
        if (timerStartedAt === null) {
          timerStartedAt = now;
        }

        const elapsedSec = (now - timerStartedAt) / 1000;
        const exactRemaining = Math.max(0, startSeconds - elapsedSec);
        const displaySec = Math.ceil(exactRemaining);
        const tickProg =
          exactRemaining <= 0 ? 1 : Math.max(0, Math.min(1, displaySec - exactRemaining));

        if (displaySec < lastBeepSec && displaySec > 0) {
          lastBeepSec = displaySec;
          setRemainingSec(displaySec);
          if (settings.soundEnabled) {
            previewAudioRef.current?.playTick(displaySec <= 3);
          }
        }

        const drawArgs = {
          width: w,
          height: h,
          question: activeQ,
          questionIndex: activeIndex,
          totalQuestions: questions.length,
          remainingSeconds: exactRemaining,
          totalSeconds: activeSlideTimer,
          revealAnswer: false,
          entranceProgress: 1,
          timerTickProgress: tickProg,
          isTimerActive: true,
          settings,
          appConfig,
          isProActive,
          forExport: false,
        };

        const pCanvas = previewCanvasRef.current;
        const pCtx = pCanvas?.getContext('2d');
        if (pCanvas && pCtx) {
          if (pCanvas.width !== w || pCanvas.height !== h) {
            pCanvas.width = w;
            pCanvas.height = h;
          }
          drawQuizSlideSync(pCtx, drawArgs, theme, bgImg, chLogoImg, wmLogoImg);
        }

        if (liveBoardOpen && liveSlideCanvasRef.current) {
          const lCanvas = liveSlideCanvasRef.current;
          const lCtx = lCanvas.getContext('2d');
          if (lCtx) {
            if (lCanvas.width !== w || lCanvas.height !== h) {
              lCanvas.width = w;
              lCanvas.height = h;
            }
            drawQuizSlideSync(lCtx, drawArgs, theme, bgImg, chLogoImg, wmLogoImg);
          }
        }

        if (exactRemaining <= 0) {
          setRemainingSec(0);
          if (!isAutoPlayingAllRef.current) {
            setIsPlayingPreview(false);
          }
          setRevealAnswer(true);
          if (settings.soundEnabled) {
            previewAudioRef.current?.playRevealChime();
          }
          return;
        }

        rafId = requestAnimationFrame(tickFrame);
      };

      rafId = requestAnimationFrame(tickFrame);
    });

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [
    isPlayingPreview,
    revealAnswer,
    activeQ,
    activeIndex,
    questions.length,
    activeSlideTimer,
    settings,
    appConfig,
    isProActive,
    isPortrait,
    liveBoardOpen,
  ]);

  // Auto-advance to next slide when Play All is active and answer has been revealed
  useEffect(() => {
    if (!isAutoPlayingAll || !revealAnswer || questions.length === 0) return;
    const revealMs = Math.max(1, Math.min(60, settings.revealSeconds || 3)) * 1000;
    const timeout = window.setTimeout(() => {
      if (activeIndex < questions.length - 1) {
        if (liveBoardOpen && inkCanvasRef.current) {
          inkCanvasRef.current
            .getContext('2d')
            ?.clearRect(0, 0, inkCanvasRef.current.width, inkCanvasRef.current.height);
        }
        setActiveIndex(activeIndex + 1);
      } else {
        setIsAutoPlayingAll(false);
        setIsPlayingPreview(false);
        onNotify('info', 'Sabhi slides ka lagatar preview complete ho gaya.');
      }
    }, revealMs);

    return () => window.clearTimeout(timeout);
  }, [
    isAutoPlayingAll,
    revealAnswer,
    activeIndex,
    questions.length,
    settings.revealSeconds,
    liveBoardOpen,
    setActiveIndex,
    onNotify,
  ]);

  const toggleAutoPlayAll = () => {
    if (questions.length === 0) return;
    if (isAutoPlayingAll) {
      isAutoPlayingAllRef.current = false;
      setIsAutoPlayingAll(false);
      setIsPlayingPreview(false);
      return;
    }
    if (activeIndex >= questions.length - 1 && revealAnswer) {
      if (liveBoardOpen) clearInk();
      isAutoPlayingAllRef.current = true;
      setIsAutoPlayingAll(true);
      setIsPlayingPreview(true);
      setActiveIndex(0);
      return;
    }
    if (revealAnswer) {
      setRevealAnswer(false);
      setRemainingSec(activeSlideTimer);
    }
    if (remainingSec === activeSlideTimer || revealAnswer) {
      lastRenderedSlideRef.current = null;
      setAnimTrigger((c) => c + 1);
    }
    isAutoPlayingAllRef.current = true;
    setIsAutoPlayingAll(true);
    setIsPlayingPreview(true);
  };

  // Render Live Board Canvas when open
  useEffect(() => {
    if (!liveBoardOpen) return;
    const canvas = liveSlideCanvasRef.current;
    if (!canvas) return;
    const w = isPortrait ? 720 : 1280;
    const h = isPortrait ? 1280 : 720;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (inkCanvasRef.current && (inkCanvasRef.current.width !== w || inkCanvasRef.current.height !== h)) {
      inkCanvasRef.current.width = w;
      inkCanvasRef.current.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!activeQ) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText('Abhi koi question nahi hai', w / 2, h / 2 - 14);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('Bulk Paste ya Add Q se naya question add karein', w / 2, h / 2 + 26);
      return;
    }
    if (isTransitioningRef.current || (isPlayingPreview && !revealAnswer)) return;
    renderQuizSlideToCanvas(ctx, {
      width: w,
      height: h,
      question: activeQ,
      questionIndex: activeIndex,
      totalQuestions: questions.length,
      remainingSeconds: remainingSec,
      totalSeconds: activeSlideTimer,
      revealAnswer,
      settings,
      appConfig,
      isProActive,
      forExport: false,
    });
  }, [
    liveBoardOpen,
    activeQ,
    activeIndex,
    questions.length,
    remainingSec,
    revealAnswer,
    settings,
    appConfig,
    isProActive,
    isPortrait,
    activeSlideTimer,
  ]);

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

  const onInkUp = () => {
    setIsDrawing(false);
  };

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
      a.download = `${(settings.quizTitle || 'live-class').replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      onRecordHistory?.('Live Class');
      onNotify('success', 'Live Teaching Class video download ho gaya!');
    };

    liveRecorderRef.current = rec;
    rec.start(300);
    setLiveRecording(true);
    onNotify('info', 'Live Class Recording shuru ho gayi hai!');
  };

  const guardProExport = (runExport: () => void) => {
    if (!isProActive && usingProThemeOrCustomBg) {
      setProGateAction(() => runExport);
      return;
    }
    runExport();
  };

  const triggerAutoVideoExport = async () => {
    if (exportingVideo) return;
    if (questions.length === 0) {
      onNotify('info', 'Pehle kam se kam 1 question add karein.');
      return;
    }
    if (exportedVideoUrl) {
      URL.revokeObjectURL(exportedVideoUrl);
      setExportedVideoUrl(null);
    }
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExportingVideo(true);
    setVideoProgress({
      currentSlide: 1,
      totalSlides: questions.length,
      elapsedSec: 0,
      percent: 0,
    });

    try {
      const { blob, extension } = await exportQuizVideoBlob({
        questions,
        settings,
        appConfig,
        isProActive,
        onProgress: setVideoProgress,
        signal: controller.signal,
      });
      const url = URL.createObjectURL(blob);
      setExportedVideoUrl(url);
      setExportedVideoExt(extension);
      onTrackExport();
      onRecordHistory?.('Video Export');
      onNotify('success', 'Quiz Video taiyar hai! Download par click karein.');
    } catch (err) {
      if ((err as Error).message !== 'Video export cancelled') {
        onNotify('error', (err as Error).message || 'Video export karne me problem aayi.');
      }
    } finally {
      setExportingVideo(false);
    }
  };

  const handleDownloadPdf = async (mode: 'practice' | 'solved') => {
    if (exportingPdf) return;
    if (questions.length === 0) {
      onNotify('info', 'Pehle kam se kam 1 question add karein.');
      return;
    }
    setExportingPdf(true);
    try {
      const blob = await generateQuizPdfBlob({
        mode,
        questions,
        settings,
        appConfig,
        isProActive,
        userId,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (settings.quizTitle || 'quizpatra').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}-${mode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      onRecordHistory?.('PDF Export');
      const baseSuccess =
        mode === 'practice'
          ? 'Practice Sheet PDF (with Answer Key) download ho gayi!'
          : 'Solved Notes PDF download ho gayi!';
      if (!isProActive) {
        const pdfLimit = Math.max(1, Math.min(50, Math.round(Number(appConfig.freePdfDailyPageLimit) || 3)));
        const left = getRemainingFreePdfPagesToday(userId, pdfLimit);
        onNotify('success', `${baseSuccess} (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`);
      } else {
        onNotify('success', baseSuccess);
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        onNotify('info', err.message);
        onOpenPlans();
      } else {
        onNotify('error', (err as Error).message || 'PDF banane me problem aayi.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadCover = async () => {
    try {
      const blob = await exportCoverThumbnailPng({
        questionCount: questions.length,
        settings,
        appConfig,
        isProActive,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quizpatra-cover-${settings.aspectRatio === '9:16' ? 'shorts' : 'youtube'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onTrackExport();
      onNotify('success', 'Cover Thumbnail PNG download ho gaya!');
    } catch {
      onNotify('error', 'Cover image export failed.');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 space-y-4">
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Live Slide Preview
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            {isPortrait ? '720×1280 Shorts' : '1280×720 YouTube'}
          </span>
          {!isProActive && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                Watermark Active
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isPortrait && (
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, showSafeZone: !s.showSafeZone }))}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                settings.showSafeZone
                  ? 'bg-amber-500 border-amber-500 text-white'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Safe Zone
            </button>
          )}
          <button
            type="button"
            onClick={() => setLiveBoardOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 hover:border-indigo-500 whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Live Teaching Board
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div className="bg-slate-100 dark:bg-slate-950 rounded-xl p-3 sm:p-4 flex items-center justify-center border border-slate-200 dark:border-slate-800">
        <div
          className={`relative overflow-hidden rounded-lg shadow-sm border border-black/10 ${
            isPortrait ? 'w-full max-w-[300px] aspect-[9/16]' : 'w-full aspect-video'
          }`}
        >
          <canvas ref={previewCanvasRef} className="w-full h-full block" />
          {isPortrait && settings.showSafeZone && (
            <div className="absolute inset-0 pointer-events-none flex flex-col justify-between">
              <div className="h-[10%] bg-rose-500/20 border-b border-dashed border-rose-400 flex items-center justify-center">
                <span className="text-[10px] font-semibold text-white bg-black/60 px-1.5 py-0.5 rounded">
                  Top UI Safe Margin
                </span>
              </div>
              <div className="h-[22%] bg-rose-500/20 border-t border-dashed border-rose-400 flex items-center justify-center">
                <span className="text-[10px] font-semibold text-white bg-black/60 px-1.5 py-0.5 rounded">
                  Reels / Shorts Buttons Zone
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Playback & Slide Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={questions.length === 0 || activeIndex === 0}
            onClick={() => {
              isAutoPlayingAllRef.current = false;
              setIsAutoPlayingAll(false);
              setActiveIndex(Math.max(0, activeIndex - 1));
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 text-xs font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
            Slide {questions.length === 0 ? 0 : activeIndex + 1} / {questions.length}
          </span>
          <button
            type="button"
            disabled={questions.length === 0 || activeIndex >= questions.length - 1}
            onClick={() => {
              isAutoPlayingAllRef.current = false;
              setIsAutoPlayingAll(false);
              setActiveIndex(Math.min(questions.length - 1, activeIndex + 1));
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeQ}
            onClick={toggleAutoPlayAll}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap disabled:opacity-40 transition-colors ${
              isAutoPlayingAll
                ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
                : 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            {isAutoPlayingAll ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isAutoPlayingAll ? 'Stop Play All' : 'Play All'}
          </button>

          <button
            type="button"
            disabled={!activeQ}
            onClick={() => {
              isAutoPlayingAllRef.current = false;
              setIsAutoPlayingAll(false);
              const startingFresh = revealAnswer || (!isPlayingPreview && remainingSec === activeSlideTimer);
              if (revealAnswer) {
                setRevealAnswer(false);
                setRemainingSec(activeSlideTimer);
              }
              if (startingFresh) {
                lastRenderedSlideRef.current = null;
                setAnimTrigger((c) => c + 1);
              }
              setIsPlayingPreview((p) => !p);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg whitespace-nowrap disabled:opacity-40"
          >
            {isPlayingPreview && !isAutoPlayingAll ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {isPlayingPreview && !isAutoPlayingAll ? 'Pause' : 'Test Timer'}
          </button>

          <button
            type="button"
            disabled={!activeQ}
            onClick={() => {
              cancelTransition();
              isAutoPlayingAllRef.current = false;
              setIsAutoPlayingAll(false);
              setIsPlayingPreview(false);
              setRevealAnswer((r) => !r);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg whitespace-nowrap disabled:opacity-40"
          >
            <Eye className="w-3.5 h-3.5" />
            {revealAnswer ? 'Hide Ans' : 'Reveal Ans'}
          </button>

          <button
            type="button"
            disabled={!activeQ}
            onClick={() => {
              cancelTransition();
              isAutoPlayingAllRef.current = false;
              setIsAutoPlayingAll(false);
              setIsPlayingPreview(false);
              setRevealAnswer(false);
              setRemainingSec(activeSlideTimer);
              lastRenderedSlideRef.current = null;
              setAnimTrigger((c) => c + 1);
            }}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
            title="Reset Timer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <hr className="border-slate-200 dark:border-slate-700/80" />

      {/* Export Actions Grid */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Export Video, PDF &amp; Cover
          </h4>
          {!isProActive && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              <Crown className="w-3.5 h-3.5" />
              Remove Watermark (₹{appConfig.plan1DayPrice})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => guardProExport(triggerAutoVideoExport)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            Export Auto-Timer Video
          </button>

          <button
            type="button"
            onClick={() => guardProExport(handleDownloadCover)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4" />
            Download Cover PNG
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => guardProExport(() => handleDownloadPdf('practice'))}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-white dark:bg-slate-900 hover:border-indigo-500 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <FileDown className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            {exportingPdf ? 'Generating PDF...' : 'Practice Sheet PDF'}
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => guardProExport(() => handleDownloadPdf('solved'))}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-white dark:bg-slate-900 hover:border-emerald-500 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            {exportingPdf ? 'Generating PDF...' : 'Solved Notes PDF'}
          </button>
        </div>
      </div>

      {/* Video Export Progress & Ready Modal */}
      {(exportingVideo || exportedVideoUrl) && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {exportingVideo ? 'Rendering Quiz Video...' : 'Quiz Video Ready'}
              </h3>
              {!exportingVideo && (
                <button
                  type="button"
                  onClick={() => {
                    if (exportedVideoUrl) URL.revokeObjectURL(exportedVideoUrl);
                    setExportedVideoUrl(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {exportingVideo ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
                  Slide {videoProgress.currentSlide} / {videoProgress.totalSlides} · Elapsed{' '}
                  {videoProgress.elapsedSec}s · {videoProgress.percent}%
                </p>
                <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all"
                    style={{ width: `${videoProgress.percent}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Is tab ko band na karein jab tak video record ho raha hai.
                </p>
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700"
                >
                  Cancel Export
                </button>
              </div>
            ) : (
              exportedVideoUrl && (
                <div className="space-y-3">
                  <video
                    src={exportedVideoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-72 rounded-lg bg-black border border-slate-200 dark:border-slate-700"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <a
                      href={exportedVideoUrl}
                      download={`${(settings.quizTitle || 'quizpatra-video')
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')}.${exportedVideoExt}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
                    >
                      <Download className="w-4 h-4" />
                      Download Video (.{exportedVideoExt})
                    </a>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Pro Theme/Custom Background Gate Modal */}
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
                  setSettings((s) => ({ ...s, themeId: 'classic-slate', customBgUrl: '' }));
                  setProGateAction(null);
                  setTimeout(() => fn(), 80);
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

      {/* Fullscreen Live Teaching Board */}
      {liveBoardOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
          <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">Live Teaching Board</span>
              <span className="text-xs text-slate-400 font-mono-tabular">
                Q{questions.length === 0 ? 0 : activeIndex + 1}/{questions.length}
              </span>
            </div>

            {/* Pen Tools */}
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

            {/* Recording & Slide Controls */}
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
                    const testStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    testStream.getTracks().forEach((t) => t.stop());
                    setMicEnabled(true);
                    setMicNotice(null);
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
                    const featureBlocked = (() => {
                      const docWithPolicy = document as Document & {
                        featurePolicy?: { allowsFeature?: (name: string) => boolean };
                        permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
                      };
                      const policy = docWithPolicy.permissionsPolicy || docWithPolicy.featurePolicy;
                      return policy?.allowsFeature ? !policy.allowsFeature('microphone') : false;
                    })();
                    const isIframeBlocked =
                      inIframe &&
                      (featureBlocked ||
                        errorName === 'NotAllowedError' ||
                        errorMsg.includes('policy') ||
                        errorMsg.includes('denied'));

                    if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
                      const msg = 'Koi microphone connected nahi mila. Device mic check karein.';
                      setMicNotice({ message: msg, isIframeBlocked: false });
                      onNotify('error', msg);
                    } else if (isIframeBlocked) {
                      const msg =
                        'Preview frame ne security ke liye Mic block kiya hai (taaki site kholte hi Allow/Disallow popup na aaye). Aawaz ke saath record karne ke liye Direct Tab me kholein, ya bina mic ke Record Class chalayein.';
                      setMicNotice({ message: msg, isIframeBlocked: true });
                      onNotify('info', 'Preview frame me Mic blocked hai — Direct Tab me kholne par Mic ON ho jayega.');
                    } else {
                      const msg =
                        'Browser me Microphone permission denied hai. Address bar ke lock icon se Mic Allow karein aur dobara click karein.';
                      setMicNotice({ message: msg, isIframeBlocked: false });
                      onNotify('error', msg);
                    }
                  } finally {
                    setMicChecking(false);
                  }
                }}
                disabled={liveRecording || micChecking}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                  micEnabled
                    ? 'bg-emerald-950/60 border-emerald-600 text-emerald-300'
                    : micNotice
                    ? 'bg-amber-950/50 border-amber-500/70 text-amber-200 hover:bg-amber-950/80'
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Direct Tab me Mic Chalu Karein
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setMicNotice(null)}
                  className="p-1 rounded text-amber-300 hover:text-white hover:bg-amber-900/60"
                  aria-label="Close mic notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Drawing Board Stage */}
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

          {/* Bottom Controls */}
          <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={questions.length === 0 || activeIndex === 0}
              onClick={() => {
                isAutoPlayingAllRef.current = false;
                setIsAutoPlayingAll(false);
                clearInk();
                setActiveIndex(Math.max(0, activeIndex - 1));
              }}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg disabled:opacity-40"
            >
              Prev Slide
            </button>
            <button
              type="button"
              disabled={!activeQ}
              onClick={toggleAutoPlayAll}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg disabled:opacity-40 ${
                isAutoPlayingAll ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'
              }`}
            >
              {isAutoPlayingAll ? 'Stop Play All' : 'Play All Slides'}
            </button>
            <button
              type="button"
              disabled={!activeQ}
              onClick={() => {
                isAutoPlayingAllRef.current = false;
                setIsAutoPlayingAll(false);
                const startingFresh = revealAnswer || (!isPlayingPreview && remainingSec === activeSlideTimer);
                if (revealAnswer) {
                  setRevealAnswer(false);
                  setRemainingSec(activeSlideTimer);
                }
                if (startingFresh) {
                  lastRenderedSlideRef.current = null;
                  setAnimTrigger((c) => c + 1);
                }
                setIsPlayingPreview((p) => !p);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-slate-800 border border-slate-700 text-white rounded-lg disabled:opacity-40"
            >
              {isPlayingPreview && !isAutoPlayingAll ? 'Pause Timer' : 'Start Timer'}
            </button>
            <button
              type="button"
              disabled={!activeQ}
              onClick={() => {
                cancelTransition();
                isAutoPlayingAllRef.current = false;
                setIsAutoPlayingAll(false);
                setIsPlayingPreview(false);
                setRevealAnswer((r) => !r);
              }}
              className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg disabled:opacity-40"
            >
              {revealAnswer ? 'Hide Answer' : 'Reveal Answer'}
            </button>
            <button
              type="button"
              disabled={questions.length === 0 || activeIndex >= questions.length - 1}
              onClick={() => {
                isAutoPlayingAllRef.current = false;
                setIsAutoPlayingAll(false);
                clearInk();
                setActiveIndex(Math.min(questions.length - 1, activeIndex + 1));
              }}
              className="px-3.5 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg disabled:opacity-40"
            >
              Next Slide
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
