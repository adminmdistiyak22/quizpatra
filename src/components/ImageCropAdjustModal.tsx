import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type CropModalMode = 'logo' | 'share';

interface ImageCropAdjustModalProps {
  isOpen: boolean;
  mode: CropModalMode;
  imageSrc: string;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}

type LogoShapePreset = 'square' | 'wide';

export const ImageCropAdjustModal: React.FC<ImageCropAdjustModalProps> = ({
  isOpen,
  mode,
  imageSrc,
  onCancel,
  onApply,
}) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [logoShape, setLogoShape] = useState<LogoShapePreset>('square');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({ w: 320, h: 180 });
  const [zoom, setZoom] = useState<number>(1);
  const [dxFrac, setDxFrac] = useState<number>(0);
  const [dyFrac, setDyFrac] = useState<number>(0);
  const [applying, setApplying] = useState(false);

  // Interaction refs for smooth 1-finger pan, 2-finger pinch zoom, and mouse drag
  const mouseDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const touchGestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    lastX: number;
    lastY: number;
    lastDist: number;
    lastMidX: number;
    lastMidY: number;
  }>({
    mode: 'none',
    lastX: 0,
    lastY: 0,
    lastDist: 0,
    lastMidX: 0,
    lastMidY: 0,
  });

  const outWidth = mode === 'share' ? 1200 : logoShape === 'wide' ? 360 : 256;
  const outHeight = mode === 'share' ? 630 : logoShape === 'wide' ? 180 : 256;
  const aspectRatio = outWidth / outHeight;

  const containScale =
    naturalSize.w > 0 && naturalSize.h > 0
      ? Math.min(frameSize.w / naturalSize.w, frameSize.h / naturalSize.h)
      : 1;
  const coverScale =
    naturalSize.w > 0 && naturalSize.h > 0
      ? Math.max(frameSize.w / naturalSize.w, frameSize.h / naturalSize.h)
      : 1;
  const coverZoom = containScale > 0 ? coverScale / containScale : 1;
  const minZoom = 0.55;
  const maxZoom = Math.max(4, Number((coverZoom * 3.5).toFixed(2)));

  const clampZoom = useCallback(
    (next: number) => Math.max(minZoom, Math.min(maxZoom, next)),
    [maxZoom]
  );

  const clampPan = useCallback((nextDx: number, nextDy: number) => {
    return {
      dx: Math.max(-1.2, Math.min(1.2, nextDx)),
      dy: Math.max(-1.2, Math.min(1.2, nextDy)),
    };
  }, []);

  // Observe crop frame DOM dimensions
  useEffect(() => {
    if (!isOpen) return;
    const el = frameRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setFrameSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, mode, logoShape]);

  // Load source image & set optimal default zoom/shape
  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    let cancelled = false;
    const img = new Image();
    if (!imageSrc.startsWith('data:') && !imageSrc.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      const w = img.naturalWidth || img.width || 100;
      const h = img.naturalHeight || img.height || 100;
      setNaturalSize({ w, h });
      if (mode === 'logo') {
        setLogoShape(w / h > 1.45 ? 'wide' : 'square');
      }
      setDxFrac(0);
      setDyFrac(0);
      // Start slightly inside/fit for logo so nothing is cut; cover-fill for share photo
      if (mode === 'logo') {
        setZoom(1);
      } else {
        const frameW = frameRef.current?.getBoundingClientRect().width || 560;
        const frameH = frameW / (1200 / 630);
        const cContain = Math.min(frameW / w, frameH / h);
        const cCover = Math.max(frameW / w, frameH / h);
        setZoom(Math.min(3, Math.max(1, cCover / (cContain || 1))));
      }
    };
    img.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [isOpen, imageSrc, mode]);

  // Mouse drag handlers
  useEffect(() => {
    if (!isOpen) return;
    const onMove = (e: MouseEvent) => {
      if (!mouseDragRef.current.active) return;
      const dxPx = e.clientX - mouseDragRef.current.lastX;
      const dyPx = e.clientY - mouseDragRef.current.lastY;
      mouseDragRef.current.lastX = e.clientX;
      mouseDragRef.current.lastY = e.clientY;
      const fw = frameSize.w || 320;
      const fh = frameSize.h || 180;
      setDxFrac((prev) => clampPan(prev + dxPx / fw, 0).dx);
      setDyFrac((prev) => clampPan(0, prev + dyPx / fh).dy);
    };
    const onUp = () => {
      mouseDragRef.current.active = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isOpen, frameSize.w, frameSize.h, clampPan]);

  if (!isOpen) return null;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      touchGestureRef.current = {
        mode: 'pan',
        lastX: t.clientX,
        lastY: t.clientY,
        lastDist: 0,
        lastMidX: t.clientX,
        lastMidY: t.clientY,
      };
    } else if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
      touchGestureRef.current = {
        mode: 'pinch',
        lastX: 0,
        lastY: 0,
        lastDist: dist,
        lastMidX: (t1.clientX + t2.clientX) / 2,
        lastMidY: (t1.clientY + t2.clientY) / 2,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const fw = frameSize.w || 320;
    const fh = frameSize.h || 180;
    if (e.touches.length === 1 && touchGestureRef.current.mode === 'pan') {
      const t = e.touches[0];
      const dxPx = t.clientX - touchGestureRef.current.lastX;
      const dyPx = t.clientY - touchGestureRef.current.lastY;
      touchGestureRef.current.lastX = t.clientX;
      touchGestureRef.current.lastY = t.clientY;
      setDxFrac((prev) => clampPan(prev + dxPx / fw, 0).dx);
      setDyFrac((prev) => clampPan(0, prev + dyPx / fh).dy);
    } else if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;

      if (touchGestureRef.current.mode !== 'pinch') {
        touchGestureRef.current = {
          mode: 'pinch',
          lastX: 0,
          lastY: 0,
          lastDist: dist,
          lastMidX: midX,
          lastMidY: midY,
        };
        return;
      }

      const scaleFactor = dist / (touchGestureRef.current.lastDist || dist);
      const dxPx = midX - touchGestureRef.current.lastMidX;
      const dyPx = midY - touchGestureRef.current.lastMidY;

      touchGestureRef.current.lastDist = dist;
      touchGestureRef.current.lastMidX = midX;
      touchGestureRef.current.lastMidY = midY;

      setZoom((prev) => clampZoom(prev * scaleFactor));
      setDxFrac((prev) => clampPan(prev + dxPx / fw, 0).dx);
      setDyFrac((prev) => clampPan(0, prev + dyPx / fh).dy);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1) {
      const t = e.touches[0];
      touchGestureRef.current = {
        mode: 'pan',
        lastX: t.clientX,
        lastY: t.clientY,
        lastDist: 0,
        lastMidX: t.clientX,
        lastMidY: t.clientY,
      };
    } else {
      touchGestureRef.current.mode = 'none';
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setZoom((prev) => clampZoom(prev * factor));
  };

  const handleNudge = (dirX: number, dirY: number) => {
    const step = 0.04;
    setDxFrac((prev) => clampPan(prev + dirX * step, 0).dx);
    setDyFrac((prev) => clampPan(0, prev + dirY * step).dy);
  };

  const handleFitFull = () => {
    setZoom(1);
    setDxFrac(0);
    setDyFrac(0);
  };

  const handleFillFrame = () => {
    setZoom(clampZoom(coverZoom));
    setDxFrac(0);
    setDyFrac(0);
  };

  const handleConfirmApply = async () => {
    const img = imgRef.current;
    if (!img || naturalSize.w <= 0 || naturalSize.h <= 0) return;
    setApplying(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outWidth;
      canvas.height = outHeight;
      const ctx = canvas.getContext('2d')!;

      if (mode === 'share') {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, outWidth, outHeight);
      } else {
        ctx.clearRect(0, 0, outWidth, outHeight);
      }

      const outContainScale = Math.min(outWidth / naturalSize.w, outHeight / naturalSize.h);
      const drawScale = outContainScale * zoom;
      const drawW = naturalSize.w * drawScale;
      const drawH = naturalSize.h * drawScale;
      const drawX = outWidth / 2 + dxFrac * outWidth - drawW / 2;
      const drawY = outHeight / 2 + dyFrac * outHeight - drawH / 2;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      if (mode === 'logo') {
        const maxBytesTarget = 120000;
        const pngOut = canvas.toDataURL('image/png');
        if (pngOut.length <= maxBytesTarget) {
          onApply(pngOut);
          return;
        }
        let webpQ = 0.9;
        let webpOut = canvas.toDataURL('image/webp', webpQ);
        if (webpOut.startsWith('data:image/webp')) {
          while (webpOut.length > maxBytesTarget && webpQ > 0.35) {
            webpQ -= 0.08;
            webpOut = canvas.toDataURL('image/webp', webpQ);
          }
          if (webpOut.length <= maxBytesTarget) {
            onApply(webpOut);
            return;
          }
        }
        // Fallback JPEG on dark slate/white if image is very large photo
        let jpgQ = 0.86;
        let jpgOut = canvas.toDataURL('image/jpeg', jpgQ);
        while (jpgOut.length > maxBytesTarget && jpgQ > 0.4) {
          jpgQ -= 0.08;
          jpgOut = canvas.toDataURL('image/jpeg', jpgQ);
        }
        onApply(jpgOut);
        return;
      }

      // Share Preview Photo: crisp 1200x630 JPEG under 280KB
      const maxShareBytes = 280000;
      let q = 0.86;
      let out = canvas.toDataURL('image/jpeg', q);
      while (out.length > maxShareBytes && q > 0.4) {
        q -= 0.08;
        out = canvas.toDataURL('image/jpeg', q);
      }
      onApply(out);
    } finally {
      setApplying(false);
    }
  };

  const displayW = naturalSize.w * containScale * zoom;
  const displayH = naturalSize.h * containScale * zoom;
  const offsetX = dxFrac * frameSize.w;
  const offsetY = dyFrac * frameSize.h;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'share' ? 'Adjust Share Photo' : 'Adjust Website Logo'}
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div className="w-full max-w-2xl bg-[#11192B] border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              {mode === 'share'
                ? 'Share Photo (16:9 · 1200×630) Adjust Karein'
                : 'Website Logo Zoom & Position Adjust Karein'}
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-400">
              1 finger se Left/Right/Upar/Niche drag karein, 2 finger se pinch zoom karein taaki main hissa na kate.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {mode === 'logo' && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-medium text-slate-300">Logo Frame Shape:</span>
              <div className="inline-flex items-center gap-1 p-1 bg-[#0B1220] border border-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLogoShape('square');
                    setZoom(1);
                    setDxFrac(0);
                    setDyFrac(0);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    logoShape === 'square'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Square (1:1)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLogoShape('wide');
                    setZoom(1);
                    setDxFrac(0);
                    setDyFrac(0);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    logoShape === 'wide'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Wide Banner (2:1)
                </button>
              </div>
            </div>
          )}

          {/* Interactive Touch/Drag Crop Frame */}
          <div className="flex justify-center">
            <div
              ref={frameRef}
              onMouseDown={(e) => {
                e.preventDefault();
                mouseDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
              }}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onWheel={handleWheel}
              style={{
                aspectRatio: `${aspectRatio}`,
                maxWidth: mode === 'logo' && logoShape === 'square' ? '300px' : '100%',
                backgroundImage:
                  mode === 'logo'
                    ? 'linear-gradient(45deg, #1E293B 25%, transparent 25%), linear-gradient(-45deg, #1E293B 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1E293B 75%), linear-gradient(-45deg, transparent 75%, #1E293B 75%)'
                    : undefined,
                backgroundSize: mode === 'logo' ? '20px 20px' : undefined,
                backgroundPosition:
                  mode === 'logo' ? '0 0, 0 10px, 10px -10px, -10px 0px' : undefined,
              }}
              className={`relative w-full overflow-hidden rounded-xl border-2 border-emerald-400/80 shadow-inner touch-none select-none cursor-grab active:cursor-grabbing ${
                mode === 'share' ? 'bg-[#0F172A]' : 'bg-[#0F172A]'
              }`}
            >
              {naturalSize.w > 0 && (
                <img
                  src={imageSrc}
                  alt="Crop preview"
                  draggable={false}
                  referrerPolicy="no-referrer"
                  style={{
                    width: `${displayW}px`,
                    height: `${displayH}px`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    left: '50%',
                    top: '50%',
                    transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
                  }}
                  className="absolute pointer-events-none select-none"
                />
              )}

              {/* Subtle rule-of-thirds crop guide overlay */}
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute inset-x-0 top-1/3 border-t border-white/15" />
                <div className="absolute inset-x-0 top-2/3 border-t border-white/15" />
                <div className="absolute inset-y-0 left-1/3 border-l border-white/15" />
                <div className="absolute inset-y-0 left-2/3 border-l border-white/15" />
              </div>

              <div className="absolute bottom-2 left-2 pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/75 text-[11px] font-medium text-slate-200">
                <Move className="w-3 h-3 text-emerald-400" />
                Drag / Pinch to Adjust
              </div>
              <div className="absolute bottom-2 right-2 pointer-events-none px-2 py-1 rounded-lg bg-slate-950/75 text-[11px] font-mono tabular-nums text-emerald-300">
                {Math.round(zoom * 100)}%
              </div>
            </div>
          </div>

          {/* Controls: Zoom Slider + Fit/Fill + Nudge Arrows */}
          <div className="space-y-3 bg-[#0B1220] border border-slate-800 rounded-xl p-3.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z - 0.15))}
                aria-label="Zoom out"
                className="p-2 rounded-lg bg-[#131C2E] border border-slate-700 text-slate-200 hover:border-emerald-500 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={minZoom}
                max={maxZoom}
                step={0.02}
                value={zoom}
                onChange={(e) => setZoom(clampZoom(Number(e.target.value)))}
                className="flex-1 accent-emerald-500 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z + 0.15))}
                aria-label="Zoom in"
                className="p-2 rounded-lg bg-[#131C2E] border border-slate-700 text-slate-200 hover:border-emerald-500 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Quick Fit / Fill / Reset */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleFitFull}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-lg cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
                  Fit Full (No Cut)
                </button>
                <button
                  type="button"
                  onClick={handleFillFrame}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-lg cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
                  Fill Box
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDxFrac(0);
                    setDyFrac(0);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-300 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Center
                </button>
              </div>

              {/* Left / Right / Up / Down Micro-Nudge Buttons */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleNudge(-1, 0)}
                  title="Move Left"
                  aria-label="Move Left"
                  className="p-2 rounded-lg bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(0, -1)}
                  title="Move Up"
                  aria-label="Move Up"
                  className="p-2 rounded-lg bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(0, 1)}
                  title="Move Down"
                  aria-label="Move Down"
                  className="p-2 rounded-lg bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(1, 0)}
                  title="Move Right"
                  aria-label="Move Right"
                  className="p-2 rounded-lg bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-800 flex items-center justify-end gap-2.5 bg-[#0E1525]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#131C2E] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-xl cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={applying || naturalSize.w === 0}
            onClick={handleConfirmApply}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {applying ? 'Applying...' : 'Apply & Use Photo'}
          </button>
        </div>
      </div>
    </div>
  );
};
