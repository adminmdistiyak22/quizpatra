import React, { useMemo } from 'react';

interface SafeDiagramViewerProps {
  svg: string;
  title?: string;
  highlightPart?: string;
}

const ALLOWED_TAGS = new Set([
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

const ATTR_TO_REACT_PROP: Record<string, string> = {
  viewbox: 'viewBox',
  x: 'x',
  y: 'y',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  rx: 'rx',
  ry: 'ry',
  width: 'width',
  height: 'height',
  d: 'd',
  points: 'points',
  fill: 'fill',
  stroke: 'stroke',
  'stroke-width': 'strokeWidth',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  opacity: 'opacity',
  'fill-opacity': 'fillOpacity',
  'stroke-opacity': 'strokeOpacity',
  'text-anchor': 'textAnchor',
  'dominant-baseline': 'dominantBaseline',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'font-family': 'fontFamily',
  transform: 'transform',
  id: 'id',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  refx: 'refX',
  refy: 'refY',
  orient: 'orient',
  'marker-end': 'markerEnd',
  'marker-start': 'markerStart',
  dx: 'dx',
  dy: 'dy',
};

function isSafeSvgValue(attrLower: string, val: string): boolean {
  const lower = val.trim().toLowerCase();
  if (!lower) return false;
  if (
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('data:') ||
    lower.includes('expression(')
  ) {
    return false;
  }
  if (attrLower === 'marker-end' || attrLower === 'marker-start') {
    return /^url\(\s*#[A-Za-z0-9_-]{1,40}\s*\)$/i.test(val.trim());
  }
  if (lower.includes('url(')) return false;
  return true;
}

function buildSafeReactSvgNode(
  el: Element,
  keyPath: string,
  isRoot = false
): React.ReactNode {
  const tag = el.tagName.toLowerCase();
  if (!ALLOWED_TAGS.has(tag)) return null;

  const props: Record<string, unknown> = { key: keyPath };
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const attrLower = attr.name.toLowerCase();
    if (attrLower.startsWith('on') || attrLower === 'xmlns') continue;
    const reactKey = ATTR_TO_REACT_PROP[attrLower];
    if (!reactKey) continue;
    if (isRoot && (attrLower === 'width' || attrLower === 'height')) continue;
    if (!isSafeSvgValue(attrLower, attr.value)) continue;
    props[reactKey] = attr.value;
  }

  if (isRoot) {
    if (!props.viewBox) props.viewBox = '0 0 360 200';
    props.className = 'w-full max-w-[380px] h-auto mx-auto block select-none';
    props.role = 'img';
  }

  const children: React.ReactNode[] = [];
  el.childNodes.forEach((child, idx) => {
    if (child.nodeType === 3) {
      const txt = child.textContent || '';
      if (txt) children.push(txt);
    } else if (child.nodeType === 1) {
      const rendered = buildSafeReactSvgNode(child as Element, `${keyPath}-${idx}`, false);
      if (rendered !== null) children.push(rendered);
    }
  });

  return React.createElement(tag, props, ...children);
}

export const SafeDiagramViewer: React.FC<SafeDiagramViewerProps> = ({
  svg,
  title,
  highlightPart,
}) => {
  const parsedNode = useMemo(() => {
    if (!svg || typeof window === 'undefined' || typeof DOMParser === 'undefined') {
      return null;
    }
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svg, 'image/svg+xml');
      const parserErr = doc.querySelector('parsererror');
      const root = doc.documentElement;
      if (parserErr || !root || root.tagName.toLowerCase() !== 'svg') {
        return null;
      }
      return buildSafeReactSvgNode(root, 'diag-root', true);
    } catch {
      return null;
    }
  }, [svg]);

  if (!parsedNode) return null;

  return (
    <div className="mt-2 rounded-xl border border-slate-200 bg-white p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">
          Figure / Diagram{title ? `: ${title}` : ''}
        </span>
        {highlightPart && (
          <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-semibold">
            Highlighted: {highlightPart}
          </span>
        )}
      </div>
      <div className="w-full overflow-x-auto bg-white rounded-lg p-1">{parsedNode}</div>
    </div>
  );
};
