import { BoardVviPaper, SolvedQuestionResult } from '../types';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const QUESTION_TYPE_SLUG_MAP: Record<string, string> = {
  mcq: 'mcq',
  'short question': 'short',
  short: 'short',
  'long question': 'long',
  long: 'long',
  'numerical / problem': 'numerical',
  numerical: 'numerical',
  essay: 'essay',
  letter: 'letter',
  application: 'application',
  nibandh: 'nibandh',
  patra: 'patra',
  kahani: 'kahani',
  'mazmoon (essay)': 'mazmoon',
  mazmoon: 'mazmoon',
  'khat (letter)': 'khat',
  khat: 'khat',
  'tarjuma (translation)': 'tarjuma',
  tarjuma: 'tarjuma',
  'map work': 'map-work',
  anuvad: 'anuvad',
};

const CANONICAL_TYPE_ORDER = ['mcq', 'short', 'long', 'numerical'];

export function slugifyFilenamePart(raw: string, fallback = 'item'): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/[&/\\_+]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

export function formatClassOrdinalSlug(classLevel?: string): string {
  const digits = (classLevel || '').replace(/[^0-9]/g, '');
  if (!digits) return '12th';
  const num = Number(digits);
  if (num === 1) return '1st';
  if (num === 2) return '2nd';
  if (num === 3) return '3rd';
  return `${digits}th`;
}

/**
 * Formats local date-time cleanly with hyphens (no spaces or colons) so
 * consecutive downloads never collide or trigger browser "Download file again?" prompts.
 * Example: 02Dec-5pm-43m-17s
 */
export function formatPdfDateTimeSlug(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = MONTHS_SHORT[date.getMonth()] || 'Jan';
  const rawHour = date.getHours();
  const ampm = rawHour >= 12 ? 'pm' : 'am';
  const hour12 = rawHour % 12 === 0 ? 12 : rawHour % 12;
  const mins = String(date.getMinutes()).padStart(2, '0');
  const secs = String(date.getSeconds()).padStart(2, '0');
  return `${day}${month}-${hour12}${ampm}-${mins}m-${secs}s`;
}

function mapQuestionTypeToSlug(rawType: string): string {
  const normalized = (rawType || '').trim().toLowerCase();
  if (QUESTION_TYPE_SLUG_MAP[normalized]) {
    return QUESTION_TYPE_SLUG_MAP[normalized];
  }
  if (normalized.includes('mcq')) return 'mcq';
  if (normalized.includes('short')) return 'short';
  if (normalized.includes('long')) return 'long';
  return slugifyFilenamePart(
    normalized.replace(/\bquestions?\b/gi, '').replace(/\([^)]*\)/g, ''),
    'question'
  );
}

export function formatVviQuestionTypesSlug(
  paper: BoardVviPaper,
  fallbackSelectedTypes?: string[]
): string {
  const rawTypes = (paper.questions || []).map((q) => q.questionType).filter(Boolean);
  const sourceTypes =
    rawTypes.length > 0
      ? rawTypes
      : Array.isArray(fallbackSelectedTypes) && fallbackSelectedTypes.length > 0
      ? fallbackSelectedTypes
      : ['vvi'];

  const uniqueSlugs: string[] = [];
  for (const t of sourceTypes) {
    const slug = mapQuestionTypeToSlug(t);
    if (slug && !uniqueSlugs.includes(slug)) {
      uniqueSlugs.push(slug);
    }
  }

  if (uniqueSlugs.length === 0) return 'vvi';

  uniqueSlugs.sort((a, b) => {
    const ia = CANONICAL_TYPE_ORDER.indexOf(a);
    const ib = CANONICAL_TYPE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return 0;
  });

  return uniqueSlugs.join('-');
}

export function buildBoardVviPdfFileName(
  paper: BoardVviPaper,
  options?: { selectedTypes?: string[]; now?: Date }
): string {
  const classSlug = formatClassOrdinalSlug(paper.classLevel);
  const subjectSlug = slugifyFilenamePart(paper.subject, 'subject');
  const countNum = Array.isArray(paper.questions) ? paper.questions.length : 0;
  const countSlug = countNum > 0 ? String(countNum) : '0';
  const typesSlug = formatVviQuestionTypesSlug(paper, options?.selectedTypes);
  const hasAnswers =
    paper.outputMode === 'question_answer' ||
    (paper.questions || []).some((q) => Boolean(q.answer));
  const modeSlug = hasAnswers ? 'question-answer' : 'only-question';
  const dateTimeSlug = formatPdfDateTimeSlug(options?.now);

  return `${classSlug}-${subjectSlug}-${countSlug}-${typesSlug}-${modeSlug}-${dateTimeSlug}.pdf`;
}

export function buildMeraQuestionPdfFileName(
  item: SolvedQuestionResult,
  options?: { subjectHint?: string; now?: Date }
): string {
  const solvedItems = Array.isArray(item.items) && item.items.length > 0 ? item.items : null;
  const totalCount = solvedItems ? solvedItems.length : 1;
  const combinedSummary = solvedItems
    ? solvedItems.map((q) => q.questionSummary || '').join(' ')
    : item.questionSummary || '';
  const classMatch = combinedSummary.match(/\bclass\s*(9|10|11|12)\b|\b(9|10|11|12)\s*th\b/i);
  const detectedClass = classMatch ? classMatch[1] || classMatch[2] : '12';
  const classSlug = formatClassOrdinalSlug(detectedClass);

  const rawSubject =
    (options?.subjectHint && options.subjectHint !== 'Auto Detect' ? options.subjectHint : '') ||
    (item.detectedSubject || '').trim() ||
    'general';
  const primarySubject = rawSubject.split(/[(\/|]/)[0].trim();
  const subjectSlug = slugifyFilenamePart(primarySubject, 'general');
  const dateTimeSlug = formatPdfDateTimeSlug(options?.now);

  return `${classSlug}-${subjectSlug}-${totalCount}-question-answer-${dateTimeSlug}.pdf`;
}
