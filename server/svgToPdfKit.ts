import type PDFKit from 'pdfkit';
import { sanitizeSvgDiagram } from './svgDiagramHelper.ts';

export type PdfSvgLabelDrawer = (
  text: string,
  x: number,
  y: number,
  fontSize: number,
  bold: boolean,
  color: string,
  align: 'left' | 'center' | 'right'
) => void;

function parseAttrs(attrBlob: string): Record<string, string> {
  const out: Record<string, string> = {};
  const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrBlob)) !== null) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? '';
  }
  return out;
}

function parseNum(val: string | undefined, fallback = 0): number {
  if (!val) return fallback;
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeColor(val: string | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'transparent') {
    return null;
  }
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) {
    if (trimmed.length === 4) {
      return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
    }
    return trimmed.slice(0, 7);
  }
  const named: Record<string, string> = {
    black: '#0F172A',
    white: '#FFFFFF',
    red: '#DC2626',
    blue: '#2563EB',
    green: '#16A34A',
    yellow: '#EAB308',
    orange: '#EA580C',
    amber: '#D97706',
    purple: '#7C3AED',
    violet: '#7C3AED',
    indigo: '#4F46E5',
    gray: '#64748B',
    grey: '#64748B',
    slate: '#334155',
    pink: '#DB2777',
    cyan: '#0891B2',
    teal: '#0D9488',
    brown: '#92400E',
  };
  return named[trimmed.toLowerCase()] || '#1E293B';
}

function parseTranslate(transformStr: string | undefined): { tx: number; ty: number } {
  if (!transformStr) return { tx: 0, ty: 0 };
  const m = transformStr.match(/translate\(\s*([+-]?[0-9.]+)(?:[\s,]+([+-]?[0-9.]+))?\s*\)/i);
  if (!m) return { tx: 0, ty: 0 };
  return {
    tx: parseNum(m[1], 0),
    ty: parseNum(m[2], 0),
  };
}

function parsePointsList(pointsStr: string | undefined): Array<[number, number]> {
  if (!pointsStr) return [];
  const nums = pointsStr
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i], nums[i + 1]]);
  }
  return pts;
}

function drawArrowHead(
  doc: PDFKit.PDFDocument,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  size = 5.2
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const tipX = x2;
  const tipY = y2;
  const leftX = x2 - ux * size + px * (size * 0.45);
  const leftY = y2 - uy * size + py * (size * 0.45);
  const rightX = x2 - ux * size - px * (size * 0.45);
  const rightY = y2 - uy * size - py * (size * 0.45);

  doc.save();
  doc.moveTo(tipX, tipY).lineTo(leftX, leftY).lineTo(rightX, rightY).closePath().fill(color);
  doc.restore();
}

export function drawSanitizedSvgInPdf(
  doc: PDFKit.PDFDocument,
  rawSvg: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  drawLabel: PdfSvgLabelDrawer
): void {
  const cleanSvg = sanitizeSvgDiagram(rawSvg);
  if (!cleanSvg) return;

  const svgOpenMatch = cleanSvg.match(/<svg\b([^>]*)>/i);
  const rootAttrs = svgOpenMatch ? parseAttrs(svgOpenMatch[1]) : {};
  const vbParts = (rootAttrs.viewbox || '0 0 360 200')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const minX = Number.isFinite(vbParts[0]) ? vbParts[0] : 0;
  const minY = Number.isFinite(vbParts[1]) ? vbParts[1] : 0;
  const vbW = Number.isFinite(vbParts[2]) && vbParts[2] > 10 ? vbParts[2] : 360;
  const vbH = Number.isFinite(vbParts[3]) && vbParts[3] > 10 ? vbParts[3] : 200;

  const pad = 4;
  const scale = Math.min((boxW - pad * 2) / vbW, (boxH - pad * 2) / vbH);
  const drawW = vbW * scale;
  const drawH = vbH * scale;
  const ox = boxX + (boxW - drawW) / 2 - minX * scale;
  const oy = boxY + (boxH - drawH) / 2 - minY * scale;

  const tokenRe = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)([^>]*)>|([^<]+)/g;
  const translateStack: Array<{ tx: number; ty: number }> = [{ tx: 0, ty: 0 }];
  let inDefsDepth = 0;
  let activeText: {
    x: number;
    y: number;
    fontSize: number;
    bold: boolean;
    color: string;
    align: 'left' | 'center' | 'right';
    content: string;
  } | null = null;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(cleanSvg)) !== null) {
    if (m[4] !== undefined) {
      if (activeText && inDefsDepth === 0) {
        activeText.content += m[4];
      }
      continue;
    }

    const isClose = m[1] === '/';
    const tag = (m[2] || '').toLowerCase();
    const attrBlob = m[3] || '';
    const selfClosing = /\/\s*$/.test(attrBlob);

    if (tag === 'defs' || tag === 'marker') {
      if (!isClose && !selfClosing) inDefsDepth += 1;
      else if (isClose && inDefsDepth > 0) inDefsDepth -= 1;
      continue;
    }
    if (inDefsDepth > 0) continue;

    if (tag === 'g') {
      if (isClose) {
        if (translateStack.length > 1) translateStack.pop();
      } else if (!selfClosing) {
        const attrs = parseAttrs(attrBlob);
        const delta = parseTranslate(attrs.transform);
        const top = translateStack[translateStack.length - 1];
        translateStack.push({ tx: top.tx + delta.tx, ty: top.ty + delta.ty });
      }
      continue;
    }

    if (tag === 'text') {
      if (isClose) {
        if (activeText) {
          const txt = activeText.content.replace(/\s+/g, ' ').trim();
          if (txt) {
            const pdfFontSize = Math.max(6.2, Math.min(13, activeText.fontSize * scale));
            const labelW = 140;
            const drawX =
              activeText.align === 'center'
                ? activeText.x - labelW / 2
                : activeText.align === 'right'
                ? activeText.x - labelW
                : activeText.x;
            drawLabel(
              txt,
              drawX,
              activeText.y - pdfFontSize * 0.85,
              pdfFontSize,
              activeText.bold,
              activeText.color,
              activeText.align
            );
          }
          activeText = null;
        }
      } else if (!selfClosing) {
        const attrs = parseAttrs(attrBlob);
        const top = translateStack[translateStack.length - 1];
        const delta = parseTranslate(attrs.transform);
        const rawX = parseNum(attrs.x, 0) + top.tx + delta.tx;
        const rawY = parseNum(attrs.y, 0) + top.ty + delta.ty;
        const anchor = (attrs['text-anchor'] || 'start').toLowerCase();
        const align: 'left' | 'center' | 'right' =
          anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
        const weight = (attrs['font-weight'] || '').toLowerCase();
        const bold = weight === 'bold' || weight === '700' || weight === '600';
        const fillCol = normalizeColor(attrs.fill) || '#0F172A';
        activeText = {
          x: ox + rawX * scale,
          y: oy + rawY * scale,
          fontSize: parseNum(attrs['font-size'], 11),
          bold,
          color: fillCol,
          align,
          content: '',
        };
      }
      continue;
    }

    if (tag === 'tspan' || tag === 'svg' || isClose) continue;

    const attrs = parseAttrs(attrBlob);
    const top = translateStack[translateStack.length - 1];
    const delta = parseTranslate(attrs.transform);
    const offX = top.tx + delta.tx;
    const offY = top.ty + delta.ty;
    const mapX = (vx: number) => ox + (vx + offX) * scale;
    const mapY = (vy: number) => oy + (vy + offY) * scale;

    const fill = normalizeColor(attrs.fill);
    const explicitFillNone = (attrs.fill || '').trim().toLowerCase() === 'none';
    const stroke = normalizeColor(attrs.stroke);
    const strokeW = Math.max(0.5, parseNum(attrs['stroke-width'], 1.5) * scale);
    const opacity = Math.max(0.08, Math.min(1, parseNum(attrs.opacity, 1)));
    const dashNums = (attrs['stroke-dasharray'] || '')
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    const hasEndArrow = Boolean(attrs['marker-end']);
    const hasStartArrow = Boolean(attrs['marker-start']);

    try {
      doc.save();
      if (opacity < 1) doc.opacity(opacity);
      if (stroke) doc.lineWidth(strokeW);
      if (dashNums.length > 0 && stroke) {
        doc.dash(Math.max(1, dashNums[0] * scale), {
          space: Math.max(1, (dashNums[1] ?? dashNums[0]) * scale),
        });
      }

      if (tag === 'line') {
        const x1 = mapX(parseNum(attrs.x1, 0));
        const y1 = mapY(parseNum(attrs.y1, 0));
        const x2 = mapX(parseNum(attrs.x2, 0));
        const y2 = mapY(parseNum(attrs.y2, 0));
        const lineStroke = stroke || '#1E293B';
        doc.moveTo(x1, y1).lineTo(x2, y2).stroke(lineStroke);
        if (dashNums.length > 0) doc.undash();
        if (hasEndArrow) drawArrowHead(doc, x1, y1, x2, y2, lineStroke);
        if (hasStartArrow) drawArrowHead(doc, x2, y2, x1, y1, lineStroke);
      } else if (tag === 'rect') {
        const rx = mapX(parseNum(attrs.x, 0));
        const ry = mapY(parseNum(attrs.y, 0));
        const rw = Math.max(0.5, parseNum(attrs.width, 0) * scale);
        const rh = Math.max(0.5, parseNum(attrs.height, 0) * scale);
        const corner = Math.max(0, parseNum(attrs.rx, parseNum(attrs.ry, 0)) * scale);
        if (corner > 0) {
          doc.roundedRect(rx, ry, rw, rh, corner);
        } else {
          doc.rect(rx, ry, rw, rh);
        }
        if (fill && stroke) doc.fillAndStroke(fill, stroke);
        else if (fill) doc.fill(fill);
        else if (stroke) doc.stroke(stroke);
      } else if (tag === 'circle') {
        const cx = mapX(parseNum(attrs.cx, 0));
        const cy = mapY(parseNum(attrs.cy, 0));
        const r = Math.max(0.5, parseNum(attrs.r, 4) * scale);
        doc.circle(cx, cy, r);
        if (fill && stroke) doc.fillAndStroke(fill, stroke);
        else if (fill) doc.fill(fill);
        else if (stroke) doc.stroke(stroke);
        else if (!explicitFillNone) doc.fill('#1E293B');
      } else if (tag === 'ellipse') {
        const cx = mapX(parseNum(attrs.cx, 0));
        const cy = mapY(parseNum(attrs.cy, 0));
        const rx = Math.max(0.5, parseNum(attrs.rx, 8) * scale);
        const ry = Math.max(0.5, parseNum(attrs.ry, 5) * scale);
        doc.ellipse(cx, cy, rx, ry);
        if (fill && stroke) doc.fillAndStroke(fill, stroke);
        else if (fill) doc.fill(fill);
        else if (stroke) doc.stroke(stroke);
      } else if (tag === 'polyline' || tag === 'polygon') {
        const pts = parsePointsList(attrs.points);
        if (pts.length >= 2) {
          doc.moveTo(mapX(pts[0][0]), mapY(pts[0][1]));
          for (let i = 1; i < pts.length; i++) {
            doc.lineTo(mapX(pts[i][0]), mapY(pts[i][1]));
          }
          if (tag === 'polygon') doc.closePath();
          if (fill && stroke) doc.fillAndStroke(fill, stroke);
          else if (fill && tag === 'polygon') doc.fill(fill);
          else doc.stroke(stroke || '#1E293B');
          if (tag === 'polyline' && hasEndArrow && pts.length >= 2) {
            const p1 = pts[pts.length - 2];
            const p2 = pts[pts.length - 1];
            drawArrowHead(doc, mapX(p1[0]), mapY(p1[1]), mapX(p2[0]), mapY(p2[1]), stroke || '#1E293B');
          }
        }
      } else if (tag === 'path' && attrs.d) {
        doc.save();
        doc.translate(ox + offX * scale, oy + offY * scale);
        doc.scale(scale);
        doc.lineWidth(Math.max(0.6, parseNum(attrs['stroke-width'], 1.5)));
        doc.path(attrs.d);
        if (fill && stroke) doc.fillAndStroke(fill, stroke);
        else if (fill && !explicitFillNone) doc.fill(fill);
        else doc.stroke(stroke || '#1E293B');
        doc.restore();
      }
    } catch {
      // Skip malformed individual SVG primitive safely
    } finally {
      doc.restore();
    }
  }
}
