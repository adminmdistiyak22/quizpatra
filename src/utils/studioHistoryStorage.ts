import { QuizQuestion, StudioSettings, TopicNoteDocument } from '../types';
import type { PdfDocumentData } from './pdfStudioRenderer';

export type StudioHistoryCategory = 'mcq' | 'notes' | 'pdf';

export interface McqHistoryItem {
  id: string;
  title: string;
  subjectTag: string;
  questionCount: number;
  source: string;
  fingerprint: string;
  questions: QuizQuestion[];
  settings: StudioSettings;
  createdAt: string;
  updatedAt: string;
}

export interface NotesHistoryItem {
  id: string;
  title: string;
  subject: string;
  sectionCount: number;
  source: string;
  fingerprint: string;
  note: TopicNoteDocument;
  notesSettings: StudioSettings;
  createdAt: string;
  updatedAt: string;
}

export interface PdfHistoryItem {
  id: string;
  title: string;
  subtitle: string;
  blockCount: number;
  source: string;
  fingerprint: string;
  doc: PdfDocumentData;
  createdAt: string;
  updatedAt: string;
}

export type StudioHistoryMap = {
  mcq: McqHistoryItem[];
  notes: NotesHistoryItem[];
  pdf: PdfHistoryItem[];
};

const IDB_NAME = 'quizpatra_history_db';
const IDB_STORE = 'category_history';
const MAX_ITEMS_PER_CATEGORY = 30;
const FALLBACK_STORAGE_PREFIX = 'quizpatra_history_fallback_v1_';

function makeFingerprint(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${(hash >>> 0).toString(36)}-${input.length}`;
}

export function buildMcqFingerprint(questions: QuizQuestion[], settings: StudioSettings): string {
  const core = questions.map((q) => ({
    q: q.question.trim(),
    o: q.options,
    c: q.correctOption,
    e: (q.explanation || '').trim(),
  }));
  return makeFingerprint(
    JSON.stringify({
      t: (settings.quizTitle || '').trim(),
      s: (settings.subjectTag || '').trim(),
      core,
    })
  );
}

export function buildNotesFingerprint(note: TopicNoteDocument): string {
  return makeFingerprint(
    JSON.stringify({
      t: note.title.trim(),
      s: note.subject.trim(),
      o: note.overview.trim(),
      tip: (note.examTip || '').trim(),
      secs: note.sections.map((sec) => ({
        h: sec.heading.trim(),
        sum: sec.summary.trim(),
        b: sec.bulletPoints,
        k: (sec.keyFormulaOrFact || '').trim(),
        ex: (sec.example || '').trim(),
      })),
    })
  );
}

export function buildPdfFingerprint(doc: PdfDocumentData): string {
  return makeFingerprint(
    JSON.stringify({
      inst: doc.instituteName.trim(),
      t: doc.docTitle.trim(),
      sub: doc.subtitle.trim(),
      batch: doc.batchOrClass.trim(),
      blocks: doc.blocks.map((b) =>
        b.type === 'image'
          ? { type: 'image', c: b.caption, len: b.imageUrl.length, head: b.imageUrl.slice(0, 64) }
          : b
      ),
    })
  );
}

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readFallbackList<K extends StudioHistoryCategory>(category: K): StudioHistoryMap[K] {
  if (typeof window === 'undefined') return [] as StudioHistoryMap[K];
  try {
    const raw = localStorage.getItem(`${FALLBACK_STORAGE_PREFIX}${category}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as StudioHistoryMap[K]) : ([] as StudioHistoryMap[K]);
  } catch {
    return [] as StudioHistoryMap[K];
  }
}

function writeFallbackList<K extends StudioHistoryCategory>(
  category: K,
  items: StudioHistoryMap[K]
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${FALLBACK_STORAGE_PREFIX}${category}`, JSON.stringify(items.slice(0, 12)));
  } catch {
    // Ignore localStorage quota fallback errors
  }
}

export async function loadStudioHistory<K extends StudioHistoryCategory>(
  category: K
): Promise<StudioHistoryMap[K]> {
  try {
    const db = await openHistoryDb();
    const list = await new Promise<StudioHistoryMap[K] | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(category);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) ? (val as StudioHistoryMap[K]) : null);
      };
      req.onerror = () => reject(req.error);
    });
    if (list && list.length > 0) {
      return list;
    }
    return readFallbackList(category);
  } catch {
    return readFallbackList(category);
  }
}

async function persistStudioHistory<K extends StudioHistoryCategory>(
  category: K,
  items: StudioHistoryMap[K]
): Promise<StudioHistoryMap[K]> {
  const trimmed = items.slice(0, MAX_ITEMS_PER_CATEGORY) as StudioHistoryMap[K];
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(trimmed, category);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    writeFallbackList(category, trimmed);
  }
  return trimmed;
}

export async function saveStudioHistoryEntry<K extends StudioHistoryCategory>(
  category: K,
  entry: StudioHistoryMap[K][number]
): Promise<StudioHistoryMap[K]> {
  const current = await loadStudioHistory(category);
  const existingIdx = current.findIndex((item) => item.fingerprint === entry.fingerprint);
  let nextList: StudioHistoryMap[K][number][];
  if (existingIdx >= 0) {
    const existing = current[existingIdx];
    const merged = {
      ...entry,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    nextList = [merged, ...current.filter((_, idx) => idx !== existingIdx)];
  } else {
    nextList = [entry, ...current];
  }
  return persistStudioHistory(category, nextList as StudioHistoryMap[K]);
}

export async function removeStudioHistoryEntry<K extends StudioHistoryCategory>(
  category: K,
  id: string
): Promise<StudioHistoryMap[K]> {
  const current = await loadStudioHistory(category);
  const nextList = current.filter((item) => item.id !== id) as StudioHistoryMap[K];
  return persistStudioHistory(category, nextList);
}
