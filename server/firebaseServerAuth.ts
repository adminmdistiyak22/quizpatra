import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ADMIN_EMAIL = 'adminmdistiyak22@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletJson {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

export interface ServerAppConfig {
  shareTitle: string;
  shareDescription: string;
  watermarkText: string;
  watermarkLogoUrl: string;
  aiPhotoScanEnabled: boolean;
  aiPhotoProOnly: boolean;
  aiPhotoFreeDailyLimit: number;
  freePdfDailyPageLimit: number;
  vviStudioEnabled: boolean;
  vviProRequired: boolean;
}

export interface UserEntitlement {
  exists: boolean;
  planId: string;
  planExpiryMs: number;
  isProActive: boolean;
  vviCredits: number;
  updateTime?: string;
}

const DEFAULT_SHARE_TITLE = 'QuizPatra - Free Mock Test | SSC, Railway & All Exams';
const DEFAULT_SHARE_DESCRIPTION =
  'SSC, Railway aur sabhi exams ke liye FREE mock test do. Latest pattern, instant result aur free me practice. Abhi test do!';
const LEGACY_SHARE_TITLES = new Set([
  'QuizPatra - Free MCQ Quiz Video & PDF Studio',
  'QuizPatra - Free MCQ Quiz, Notes & PDF Studio',
]);
const LEGACY_SHARE_DESCRIPTIONS = new Set([
  'Teachers & Creators ke liye free MCQ Quiz Video (YouTube + Shorts) aur Hindi PDF Studio! Bihar Board & CBSE ke liye VVI Questions, Notes & PDF - Bilkul Free.',
  'Bihar Board & CBSE ke liye Free VVI Questions, MCQ Quiz Video aur Hindi PDF Studio. Bilkul Free.',
]);

function loadFirebaseWebConfig(): FirebaseAppletJson {
  try {
    const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletJson;
    }
  } catch {
    // Ignore read errors
  }
  return {};
}

export const FIREBASE_WEB_CFG = loadFirebaseWebConfig();

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;
let cachedAppConfig: { data: ServerAppConfig; fetchedAtMs: number } | null = null;

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const resp = await fetch(GOOGLE_CERTS_URL, { signal: controller.signal });
      if (!resp.ok) {
        throw new Error(`Cert fetch failed: ${resp.status}`);
      }
      const cacheControl = resp.headers.get('cache-control') || '';
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
      const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
      const certs = (await resp.json()) as Record<string, string>;
      cachedCerts = {
        certs,
        expiresAtMs: Date.now() + maxAgeSec * 1000,
      };
      return certs;
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (cachedCerts?.certs) {
    return cachedCerts.certs;
  }
  throw lastError;
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const m = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/i);
  return m ? m[1] : null;
}

export async function verifyFirebaseIdToken(
  authHeader?: string
): Promise<VerifiedFirebaseUser | null> {
  const idToken = extractBearerToken(authHeader);
  const projectId = FIREBASE_WEB_CFG.projectId;
  if (!idToken || !projectId) return null;

  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;

    const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    let certs = await getGoogleSecureTokenCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      // Key may have rotated while cachedCerts was still warm
      certs = await getGoogleSecureTokenCerts(true);
      certPem = certs[header.kid];
      if (!certPem) return null;
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigValid = verifier.verify(certPem, decodeBase64Url(sigB64));
    if (!sigValid) return null;

    const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
      aud?: unknown;
      iss?: unknown;
      sub?: unknown;
      exp?: unknown;
      iat?: unknown;
      auth_time?: unknown;
      email?: unknown;
      email_verified?: unknown;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${projectId}`;
    if (payload.aud !== projectId || payload.iss !== expectedIss) return null;
    if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;
    if (payload.email_verified !== true || typeof payload.email !== 'string') return null;

    return {
      uid: payload.sub,
      email: payload.email,
      emailVerified: true,
      idToken,
    };
  } catch {
    return null;
  }
}

export function isAdminVerifiedUser(user: VerifiedFirebaseUser | null): boolean {
  return Boolean(user && user.emailVerified && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function parseFsString(field: FirestoreValue | undefined, fallback = ''): string {
  return field && 'stringValue' in field && typeof field.stringValue === 'string'
    ? field.stringValue
    : fallback;
}

function parseFsBool(field: FirestoreValue | undefined, fallback: boolean): boolean {
  return field && 'booleanValue' in field && typeof field.booleanValue === 'boolean'
    ? field.booleanValue
    : fallback;
}

function parseFsNumber(field: FirestoreValue | undefined, fallback = 0): number {
  if (!field) return fallback;
  if ('integerValue' in field) {
    const n = Number(field.integerValue);
    return Number.isFinite(n) ? n : fallback;
  }
  if ('doubleValue' in field) {
    const n = Number(field.doubleValue);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export async function fetchServerAppConfig(forceRefresh = false): Promise<ServerAppConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedAppConfig && now - cachedAppConfig.fetchedAtMs < 5000) {
    return cachedAppConfig.data;
  }

  const fallback: ServerAppConfig = cachedAppConfig?.data || {
    shareTitle: DEFAULT_SHARE_TITLE,
    shareDescription: DEFAULT_SHARE_DESCRIPTION,
    watermarkText: 'QuizPatra.in',
    watermarkLogoUrl: '',
    aiPhotoScanEnabled: true,
    aiPhotoProOnly: false,
    aiPhotoFreeDailyLimit: 5,
    freePdfDailyPageLimit: 3,
    vviStudioEnabled: true,
    vviProRequired: true,
  };

  const { projectId, firestoreDatabaseId, apiKey } = FIREBASE_WEB_CFG;
  if (!projectId || !firestoreDatabaseId || !apiKey) {
    return fallback;
  }

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/appConfig/public?key=${encodeURIComponent(
      apiKey
    )}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));

    if (!resp.ok) {
      return fallback;
    }
    const json = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
    const fields = json.fields || {};

    const rawTitle = parseFsString(fields.shareTitle).trim().slice(0, 140);
    const rawDesc = parseFsString(fields.shareDescription).trim().slice(0, 320);
    const data: ServerAppConfig = {
      shareTitle: !rawTitle || LEGACY_SHARE_TITLES.has(rawTitle) ? DEFAULT_SHARE_TITLE : rawTitle,
      shareDescription:
        !rawDesc || LEGACY_SHARE_DESCRIPTIONS.has(rawDesc) ? DEFAULT_SHARE_DESCRIPTION : rawDesc,
      watermarkText: parseFsString(fields.watermarkText, 'QuizPatra.in').trim().slice(0, 60) || 'QuizPatra.in',
      watermarkLogoUrl: parseFsString(fields.watermarkLogoUrl).trim().slice(0, 200000),
      aiPhotoScanEnabled: parseFsBool(fields.aiPhotoScanEnabled, true),
      aiPhotoProOnly: parseFsBool(fields.aiPhotoProOnly, false),
      aiPhotoFreeDailyLimit: Math.max(
        1,
        Math.min(100, Math.round(parseFsNumber(fields.aiPhotoFreeDailyLimit, 5)))
      ),
      freePdfDailyPageLimit: Math.max(
        1,
        Math.min(50, Math.round(parseFsNumber(fields.freePdfDailyPageLimit, 3)))
      ),
      vviStudioEnabled: parseFsBool(fields.vviStudioEnabled, true),
      vviProRequired: parseFsBool(fields.vviProRequired, true),
    };
    cachedAppConfig = { data, fetchedAtMs: now };
    return data;
  } catch {
    return fallback;
  }
}

export async function fetchUserEntitlementServer(
  uid: string,
  idToken: string
): Promise<UserEntitlement> {
  const { projectId, firestoreDatabaseId } = FIREBASE_WEB_CFG;
  if (!projectId || !firestoreDatabaseId) {
    return {
      exists: false,
      planId: 'free',
      planExpiryMs: 0,
      isProActive: false,
      vviCredits: 0,
    };
  }

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: controller.signal,
      });
      if (resp.status === 404) {
        return {
          exists: false,
          planId: 'free',
          planExpiryMs: 0,
          isProActive: false,
          vviCredits: 0,
        };
      }
      if (!resp.ok) {
        const err = new Error(`Firestore user lookup failed (${resp.status})`);
        if (resp.status >= 500 && attempt === 0) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw err;
      }
      const json = (await resp.json()) as {
        fields?: Record<string, FirestoreValue>;
        updateTime?: string;
      };
      const fields = json.fields || {};
      const planId = parseFsString(fields.planId, 'free');
      const planExpiryMs = parseFsNumber(fields.planExpiryMs, 0);
      const vviCredits = Math.max(0, Math.floor(parseFsNumber(fields.vviCredits, 0)));
      const isProActive = Boolean(
        planId &&
          planId !== 'free' &&
          planId !== 'vvi1' &&
          planId !== 'vvi6' &&
          Number.isFinite(planExpiryMs) &&
          planExpiryMs > Date.now()
      );
      return {
        exists: true,
        planId,
        planExpiryMs,
        isProActive,
        vviCredits,
        updateTime: json.updateTime,
      };
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export async function hasUserVviHistoryServer(uid: string, idToken: string): Promise<boolean> {
  const { projectId, firestoreDatabaseId } = FIREBASE_WEB_CFG;
  if (!projectId || !firestoreDatabaseId) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(
    uid
  )}/vviHistory?pageSize=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const json = (await resp.json()) as { documents?: unknown[] };
    return Array.isArray(json.documents) && json.documents.length > 0;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function toFsValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFsValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export interface VviPaperPayloadForCommit {
  id: string;
  board: string;
  classLevel: string;
  subject: string;
  chapterLabel: string;
  isAllChapters: boolean;
  totalMarks: string;
  medium: string;
  questions: Array<{
    id: string;
    questionNumber: number;
    questionType: string;
    questionText: string;
    options?: { A: string; B: string; C: string; D: string };
    marks: string;
    chancePercent: number;
    chanceLabel: string;
    reason2027: string;
    topicTag?: string;
  }>;
  generatedAtIso: string;
}

export async function commitVviHistoryAndConsumeCreditServer(params: {
  uid: string;
  idToken: string;
  currentCredits: number;
  userUpdateTime?: string;
  paper: VviPaperPayloadForCommit;
}): Promise<{
  id: string;
  ownerId: string;
  board: string;
  classLevel: string;
  subject: string;
  chapterLabel: string;
  totalMarks: string;
  questionCount: number;
  paper: VviPaperPayloadForCommit;
  createdAt: number;
}> {
  const { projectId, firestoreDatabaseId } = FIREBASE_WEB_CFG;
  if (!projectId || !firestoreDatabaseId) {
    throw new Error('Firebase project configuration missing');
  }
  if (params.currentCredits < 1) {
    throw new Error('Insufficient VVI credits');
  }

  const rand = crypto.randomBytes(4).toString('hex');
  const historyId = `vvi_${Date.now()}_${rand}`;
  const docBase = `projects/${projectId}/databases/${firestoreDatabaseId}/documents`;
  const userDocName = `${docBase}/users/${params.uid}`;
  const historyDocName = `${docBase}/users/${params.uid}/vviHistory/${historyId}`;

  const cleanQuestions = params.paper.questions.slice(0, 50).map((q, idx) => ({
    id: String(q.id || `vvi_${idx + 1}`).slice(0, 64),
    questionNumber: idx + 1,
    questionType: String(q.questionType || 'Short').slice(0, 60),
    questionText: String(q.questionText || '').slice(0, 2000),
    ...(q.options
      ? {
          options: {
            A: String(q.options.A || '').slice(0, 400),
            B: String(q.options.B || '').slice(0, 400),
            C: String(q.options.C || '').slice(0, 400),
            D: String(q.options.D || '').slice(0, 400),
          },
        }
      : {}),
    marks: String(q.marks || '2 Marks').slice(0, 40),
    chancePercent: Math.max(85, Math.min(99, Math.round(Number(q.chancePercent) || 90))),
    chanceLabel: String(q.chanceLabel || '2027 me Aane ka Chance: 90%').slice(0, 120),
    reason2027: String(q.reason2027 || '').slice(0, 600),
    ...(q.topicTag ? { topicTag: String(q.topicTag).slice(0, 100) } : {}),
  }));

  const cleanPaper: VviPaperPayloadForCommit = {
    id: String(params.paper.id || historyId).slice(0, 128),
    board: String(params.paper.board || 'Bihar Board').slice(0, 40),
    classLevel: String(params.paper.classLevel || '10').slice(0, 10),
    subject: String(params.paper.subject || 'Physics').slice(0, 40),
    chapterLabel: String(params.paper.chapterLabel || 'All Chapters').slice(0, 200),
    isAllChapters: Boolean(params.paper.isAllChapters),
    totalMarks: String(params.paper.totalMarks || `${cleanQuestions.length} Marks`).slice(0, 40),
    medium: String(params.paper.medium || 'auto').slice(0, 20),
    questions: cleanQuestions,
    generatedAtIso: String(params.paper.generatedAtIso || new Date().toISOString()).slice(0, 64),
  };

  const commitUrl = `https://firestore.googleapis.com/v1/${docBase}:commit`;
  const buildCommitBody = (credits: number, updateTime?: string) => ({
    writes: [
      {
        currentDocument: updateTime ? { updateTime } : { exists: true },
        update: {
          name: userDocName,
          fields: {
            vviCredits: { integerValue: String(credits - 1) },
          },
        },
        updateMask: {
          fieldPaths: ['vviCredits'],
        },
        updateTransforms: [
          {
            fieldPath: 'lastLoginAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
      {
        currentDocument: { exists: false },
        update: {
          name: historyDocName,
          fields: {
            id: { stringValue: historyId },
            ownerId: { stringValue: params.uid },
            board: { stringValue: cleanPaper.board },
            classLevel: { stringValue: cleanPaper.classLevel },
            subject: { stringValue: cleanPaper.subject },
            chapterLabel: { stringValue: cleanPaper.chapterLabel },
            totalMarks: { stringValue: cleanPaper.totalMarks },
            questionCount: { integerValue: String(cleanQuestions.length) },
            paper: toFsValue(cleanPaper),
          },
        },
        updateTransforms: [
          {
            fieldPath: 'createdAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ],
  });

  let activeCredits = params.currentCredits;
  let activeUpdateTime = params.userUpdateTime;

  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.idToken}`,
        },
        body: JSON.stringify(buildCommitBody(activeCredits, activeUpdateTime)),
        signal: controller.signal,
      });
      if (resp.ok) {
        break;
      }
      const errText = await resp.text().catch(() => '');
      // Retry once with fresh user entitlement on optimistic-lock conflict (409/412)
      if ((resp.status === 409 || resp.status === 412) && attempt === 0) {
        const fresh = await fetchUserEntitlementServer(params.uid, params.idToken);
        if (!fresh.exists || fresh.vviCredits < 1) {
          throw new Error('Insufficient VVI credits');
        }
        activeCredits = fresh.vviCredits;
        activeUpdateTime = fresh.updateTime;
        continue;
      }
      if (resp.status >= 500 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      throw new Error(`Firestore credit commit failed (${resp.status}): ${errText.slice(0, 180)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    id: historyId,
    ownerId: params.uid,
    board: cleanPaper.board,
    classLevel: cleanPaper.classLevel,
    subject: cleanPaper.subject,
    chapterLabel: cleanPaper.chapterLabel,
    totalMarks: cleanPaper.totalMarks,
    questionCount: cleanQuestions.length,
    paper: cleanPaper,
    createdAt: Date.now(),
  };
}
