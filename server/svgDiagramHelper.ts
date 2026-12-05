const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'marker',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'xmlns',
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'text-anchor',
  'dominant-baseline',
  'font-size',
  'font-weight',
  'font-family',
  'transform',
  'id',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'marker-end',
  'marker-start',
  'dx',
  'dy',
]);

const DANGEROUS_TAG_RE =
  /<\s*(script|foreignobject|iframe|object|embed|style|link|meta|image|use|animate|set)\b[\s\S]*?(?:<\s*\/\s*\1\s*>|\/?>)/gi;

function decodeSafeAttr(val: string): string {
  return val
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeXmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeAttributeValue(name: string, rawVal: string): string | null {
  const val = decodeSafeAttr(rawVal).trim();
  if (!val) return null;
  const lower = val.toLowerCase();

  if (
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('data:') ||
    lower.includes('expression(')
  ) {
    return null;
  }

  if (name === 'marker-end' || name === 'marker-start') {
    const m = val.match(/^url\(\s*#([A-Za-z0-9_-]{1,40})\s*\)$/i);
    return m ? `url(#${m[1]})` : null;
  }

  if (name === 'd') {
    if (!/^[0-9eE.,+\-\sMmLlHhVvCcSsQqTtAaZz]+$/.test(val)) return null;
    return val.slice(0, 2500);
  }

  if (name === 'points') {
    if (!/^[0-9eE.,+\-\s]+$/.test(val)) return null;
    return val.slice(0, 1200);
  }

  if (name === 'transform') {
    if (!/^[A-Za-z0-9.,+\-\s()]+$/.test(val)) return null;
    if (lower.includes('url(')) return null;
    return val.slice(0, 200);
  }

  if (lower.includes('url(')) return null;
  return val.slice(0, 240);
}

export function sanitizeSvgDiagram(rawInput: unknown): string {
  if (typeof rawInput !== 'string') return '';
  let raw = rawInput.trim();
  if (!raw || raw.length > 16000) return '';

  // Strip markdown fences if any
  raw = raw
    .replace(/^```(?:svg|xml|html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = raw.search(/<svg\b/i);
  const endIdx = raw.toLowerCase().lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return '';

  let svgSlice = raw.slice(startIdx, endIdx + 6);
  svgSlice = svgSlice.replace(/<!--[\s\S]*?-->/g, '');
  svgSlice = svgSlice.replace(DANGEROUS_TAG_RE, '');

  const tokenRe = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)([^>]*)>|([^<]+)/g;
  const outParts: string[] = [];
  let hasDrawableShape = false;
  let drawableShapeCount = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(svgSlice)) !== null) {
    if (match[4] !== undefined) {
      const txt = match[4].replace(/[<>]/g, '');
      outParts.push(txt);
      continue;
    }

    const isClose = match[1] === '/';
    const tagRaw = match[2] || '';
    const tag = tagRaw.toLowerCase();
    const attrBlob = match[3] || '';

    if (!ALLOWED_SVG_TAGS.has(tag)) {
      continue;
    }

    if (isClose) {
      outParts.push(`</${tag}>`);
      continue;
    }

    const selfClosing = /\/\s*$/.test(attrBlob);
    const cleanAttrBlob = attrBlob.replace(/\/\s*$/, '');
    const attrParts: string[] = [];
    let hasViewBox = false;

    const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(cleanAttrBlob)) !== null) {
      const attrName = attrMatch[1].toLowerCase();
      if (attrName.startsWith('on') || !ALLOWED_SVG_ATTRS.has(attrName)) {
        continue;
      }
      if (tag === 'svg' && (attrName === 'width' || attrName === 'height')) {
        // Normalize width/height cleanly via viewBox + responsive sizing
        continue;
      }
      const rawVal = attrMatch[2] ?? attrMatch[3] ?? '';
      const safeVal = sanitizeAttributeValue(attrName, rawVal);
      if (!safeVal) continue;
      const outName = attrName === 'viewbox' ? 'viewBox' : attrName === 'markerwidth' ? 'markerWidth' : attrName === 'markerheight' ? 'markerHeight' : attrName === 'refx' ? 'refX' : attrName === 'refy' ? 'refY' : attrName;
      if (outName === 'viewBox') hasViewBox = true;
      attrParts.push(`${outName}="${escapeXmlAttr(safeVal)}"`);
    }

    if (tag === 'svg') {
      if (!attrParts.some((a) => a.startsWith('xmlns='))) {
        attrParts.unshift('xmlns="http://www.w3.org/2000/svg"');
      }
      if (!hasViewBox) {
        attrParts.push('viewBox="0 0 360 200"');
      }
    }

    if (
      tag === 'line' ||
      tag === 'rect' ||
      tag === 'circle' ||
      tag === 'ellipse' ||
      tag === 'path' ||
      tag === 'polygon' ||
      tag === 'polyline'
    ) {
      hasDrawableShape = true;
      drawableShapeCount += 1;
    }

    const attrStr = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';
    outParts.push(`<${tag}${attrStr}${selfClosing ? ' /' : ''}>`);
  }

  if (!hasDrawableShape || drawableShapeCount < 2 || drawableShapeCount > 45) return '';
  const sanitized = outParts.join('').trim();
  if (!sanitized.toLowerCase().startsWith('<svg') || !sanitized.toLowerCase().endsWith('</svg>')) {
    return '';
  }
  return sanitized;
}
