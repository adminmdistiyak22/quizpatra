import { DEFAULT_SETTINGS, SAMPLE_QUESTIONS, SAMPLE_TOPIC_NOTE } from '../constants/themes';
import { QuizQuestion, StudioSettings, TopicNoteDocument } from '../types';

const LEGACY_DRAFT_KEY = 'quizpatra_draft_v1';
const QUESTIONS_KEY = 'quizpatra_questions_v2';
const SETTINGS_KEY = 'quizpatra_settings_v2';
const MEDIA_FALLBACK_KEY = 'quizpatra_media_v2';
const UI_STATE_KEY = 'quizpatra_ui_v2';
const BULK_STATE_KEY = 'quizpatra_bulk_v2';
const TOPIC_NOTE_KEY = 'quizpatra_topic_note_v1';
const NOTES_SETTINGS_KEY = 'quizpatra_notes_settings_v1';

const IDB_NAME = 'quizpatra_draft_db';
const IDB_STORE = 'kv';
const IDB_MEDIA_KEY = 'studio_media';

export interface BulkDraftState {
  bulkInput: string;
  bulkMode: 'append' | 'replace';
  tab: 'single' | 'bulk' | 'photo' | 'saved';
  quizInputMode?: 'manual' | 'text' | 'image';
}

export interface StudioMediaDraft {
  channelLogoUrl: string;
  customBgUrl: string;
}

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadInitialQuestions(): QuizQuestion[] {
  const v2 = readJson<QuizQuestion[]>(QUESTIONS_KEY);
  if (Array.isArray(v2)) return v2;

  const legacy = readJson<{ questions?: QuizQuestion[] }>(LEGACY_DRAFT_KEY);
  if (legacy && Array.isArray(legacy.questions)) return legacy.questions;

  return SAMPLE_QUESTIONS;
}

export function saveQuestionsDraft(questions: QuizQuestion[]): void {
  writeJson(QUESTIONS_KEY, questions);
}

export function loadInitialSettings(): StudioSettings {
  const v2 = readJson<Partial<StudioSettings>>(SETTINGS_KEY);
  const mediaFallback = readJson<Partial<StudioMediaDraft>>(MEDIA_FALLBACK_KEY);
  if (v2) {
    return {
      ...DEFAULT_SETTINGS,
      ...v2,
      channelLogoUrl: mediaFallback?.channelLogoUrl ?? v2.channelLogoUrl ?? '',
      customBgUrl: mediaFallback?.customBgUrl ?? v2.customBgUrl ?? '',
    };
  }

  const legacy = readJson<{ settings?: Partial<StudioSettings> }>(LEGACY_DRAFT_KEY);
  if (legacy?.settings) {
    return { ...DEFAULT_SETTINGS, ...legacy.settings };
  }

  return DEFAULT_SETTINGS;
}

export function saveSettingsDraft(settings: StudioSettings): void {
  const { channelLogoUrl, customBgUrl, ...lightSettings } = settings;
  // Always keep lightweight settings safe in localStorage so text/timers/themes never fail quota
  writeJson(SETTINGS_KEY, lightSettings);

  // Store media separately (IndexedDB + localStorage fallback)
  const media: StudioMediaDraft = {
    channelLogoUrl: channelLogoUrl || '',
    customBgUrl: customBgUrl || '',
  };
  writeJson(MEDIA_FALLBACK_KEY, media);
  saveMediaToIdb(media).catch(() => {});
}

export function loadInitialActiveIndex(questionCount: number): number {
  const ui = readJson<{ activeIndex?: number }>(UI_STATE_KEY);
  if (typeof ui?.activeIndex === 'number' && ui.activeIndex >= 0) {
    return questionCount === 0 ? 0 : Math.min(ui.activeIndex, questionCount - 1);
  }
  return 0;
}

export function saveActiveIndexDraft(activeIndex: number): void {
  writeJson(UI_STATE_KEY, { activeIndex });
}

export function loadBulkDraft(defaultSampleText: string): BulkDraftState {
  const stored = readJson<Partial<BulkDraftState>>(BULK_STATE_KEY);
  if (stored && typeof stored.bulkInput === 'string') {
    const resolvedMode: 'manual' | 'text' | 'image' =
      stored.quizInputMode === 'text' || stored.quizInputMode === 'image' || stored.quizInputMode === 'manual'
        ? stored.quizInputMode
        : stored.tab === 'bulk'
        ? 'text'
        : stored.tab === 'photo'
        ? 'image'
        : 'manual';
    return {
      bulkInput: stored.bulkInput,
      bulkMode: stored.bulkMode === 'append' ? 'append' : 'replace',
      tab: stored.tab === 'saved' ? 'saved' : 'single',
      quizInputMode: resolvedMode,
    };
  }
  return {
    bulkInput: defaultSampleText,
    bulkMode: 'replace',
    tab: 'single',
    quizInputMode: 'manual',
  };
}

export function saveBulkDraft(state: BulkDraftState): void {
  writeJson(BULK_STATE_KEY, state);
}

export function loadInitialTopicNote(): TopicNoteDocument {
  const stored = readJson<TopicNoteDocument>(TOPIC_NOTE_KEY);
  if (stored && typeof stored.title === 'string' && Array.isArray(stored.sections)) {
    return stored;
  }
  return SAMPLE_TOPIC_NOTE;
}

export function saveTopicNoteDraft(note: TopicNoteDocument): void {
  writeJson(TOPIC_NOTE_KEY, note);
}

export function loadInitialNotesSettings(fallback: StudioSettings): StudioSettings {
  const stored = readJson<Partial<StudioSettings>>(NOTES_SETTINGS_KEY);
  const mediaFallback = readJson<Partial<StudioMediaDraft>>(MEDIA_FALLBACK_KEY);
  if (stored) {
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      channelLogoUrl: mediaFallback?.channelLogoUrl ?? stored.channelLogoUrl ?? fallback.channelLogoUrl ?? '',
      customBgUrl: mediaFallback?.customBgUrl ?? stored.customBgUrl ?? fallback.customBgUrl ?? '',
    };
  }
  return {
    ...fallback,
    timerSeconds: 15,
  };
}

export function saveNotesSettingsDraft(settings: StudioSettings): void {
  const { channelLogoUrl: _cl, customBgUrl: _cb, ...lightSettings } = settings;
  writeJson(NOTES_SETTINGS_KEY, lightSettings);
}

function openMediaDb(): Promise<IDBDatabase> {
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

async function saveMediaToIdb(media: StudioMediaDraft): Promise<void> {
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(media, IDB_MEDIA_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadMediaFromIdb(): Promise<StudioMediaDraft | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<StudioMediaDraft | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_MEDIA_KEY);
      req.onsuccess = () => resolve((req.result as StudioMediaDraft) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
