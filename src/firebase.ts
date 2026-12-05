import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  ADMIN_EMAIL,
  DEFAULT_APP_CONFIG,
  DEFAULT_FREE_THEME_16X9,
  DEFAULT_FREE_THEME_9X16,
  DEFAULT_FREE_THEME_PDF,
  isVviPlanId,
  normalizeSharePreviewFields,
  PLAN_DURATION_DAYS,
  VVI_PLAN_CREDITS,
} from './constants/themes';
import {
  AdminFreeThemeConfig,
  AppConfig,
  BoardVviPaper,
  DailyStats,
  DynamicPage,
  PaidPlanId,
  PaymentRequest,
  PlanId,
  QuizQuestion,
  SavedQuiz,
  SavedVviHistory,
  StudioSettings,
  SupportTicket,
  UserProfile,
} from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export function isAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
}

export function isPlanActive(profile: UserProfile | null, nowMs: number = Date.now()): boolean {
  if (!profile) return false;
  if (!profile.planId || profile.planId === 'free' || isVviPlanId(profile.planId)) return false;
  const expiryMs = Number(profile.planExpiryMs);
  if (!Number.isFinite(expiryMs) || expiryMs <= 0) return false;
  return expiryMs > nowMs;
}

export function getUserVviCredits(profile: UserProfile | null): number {
  if (!profile) return 0;
  const raw = Number(profile.vviCredits);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

export function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getTodayDateKey(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export async function signInWithGoogle(): Promise<User> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth);
}

export async function syncUserProfileOnLogin(
  user: User
): Promise<{ needsOnboarding: boolean }> {
  if (!user.emailVerified) return { needsOnboarding: false };
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    const googleName = (user.displayName || user.email?.split('@')[0] || 'Educator').slice(0, 120);
    const photoURL = (user.photoURL || '').slice(0, 500);
    const email = (user.email || '').slice(0, 180);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email,
        displayName: googleName,
        photoURL,
        profileCompleted: false,
        planId: 'free',
        planExpiryMs: 0,
        vviCredits: 0,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
      return { needsOnboarding: true };
    } else {
      const existing = snap.data() as Partial<UserProfile>;
      await updateDoc(userRef, {
        displayName: (existing.displayName || googleName).slice(0, 120),
        photoURL,
        lastLoginAt: serverTimestamp(),
      });
      return { needsOnboarding: !existing.profileCompleted };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveUserBasicDetails(
  userId: string,
  details: {
    displayName: string;
    phone: string;
    channelName: string;
    role: string;
  }
): Promise<void> {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      displayName: (details.displayName || 'Educator').trim().slice(0, 120) || 'Educator',
      phone: details.phone.trim().slice(0, 25),
      channelName: details.channelName.trim().slice(0, 100),
      role: details.role.trim().slice(0, 40),
      profileCompleted: true,
      lastLoginAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserPhone(userId: string, phone: string): Promise<void> {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      phone: phone.trim().slice(0, 25),
      lastLoginAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureInitialAppConfig(user: User | null): Promise<void> {
  if (!isAdminUser(user)) return;
  const path = 'appConfig/public';
  try {
    const ref = doc(db, 'appConfig', 'public');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...DEFAULT_APP_CONFIG,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAppConfig(
  onData: (config: AppConfig) => void,
  onErr?: (err: unknown) => void
): () => void {
  const path = 'appConfig/public';
  return onSnapshot(
    doc(db, 'appConfig', 'public'),
    (snap) => {
      if (snap.exists()) {
        onData({
          ...DEFAULT_APP_CONFIG,
          ...normalizeSharePreviewFields(snap.data() as Partial<AppConfig>),
        });
      } else {
        onData(DEFAULT_APP_CONFIG);
      }
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

function sanitizeFreeThemeConfig(
  input: AdminFreeThemeConfig | undefined,
  fallback: AdminFreeThemeConfig
): Record<string, unknown> {
  const src = input || fallback;
  const mode =
    src.mode === 'custom-brand' || src.mode === 'image' || src.mode === 'preset'
      ? src.mode
      : fallback.mode;
  const presetId = (src.presetId || fallback.presetId || 'classic-slate').trim().slice(0, 40);
  const bgImageUrl = (src.bgImageUrl || '').trim().slice(0, 140000);
  const bgOverlayOpacity = Math.max(
    0,
    Math.min(90, Math.round(Number(src.bgOverlayOpacity ?? fallback.bgOverlayOpacity ?? 50)))
  );
  const isDarkSurface =
    typeof src.isDarkSurface === 'boolean' ? src.isDarkSurface : Boolean(fallback.isDarkSurface);
  const customBrandTheme = {
    accentColor: (src.customBrandTheme?.accentColor || fallback.customBrandTheme?.accentColor || '#4F46E5')
      .trim()
      .slice(0, 20),
    bgColor: (src.customBrandTheme?.bgColor || fallback.customBrandTheme?.bgColor || '#0F172A')
      .trim()
      .slice(0, 20),
    isDarkSurface:
      typeof src.customBrandTheme?.isDarkSurface === 'boolean'
        ? src.customBrandTheme.isDarkSurface
        : isDarkSurface,
  };
  return {
    mode,
    presetId,
    customBrandTheme,
    bgImageUrl,
    bgOverlayOpacity,
    isDarkSurface,
  };
}

export async function saveAppConfig(config: AppConfig): Promise<void> {
  const path = 'appConfig/public';
  try {
    const cleanSiteLogo = (config.siteLogoUrl || '').trim();
    const cleanUpiQr = (config.upiQrUrl || '').trim();
    const cleanWatermarkLogo = (config.watermarkLogoUrl || '').trim();

    if (cleanUpiQr.length > 350000) {
      throw new Error('QR_IMAGE_TOO_LARGE');
    }
    if (cleanSiteLogo.length > 200000) {
      throw new Error('SITE_LOGO_TOO_LARGE');
    }
    if (cleanWatermarkLogo.length > 200000) {
      throw new Error('WATERMARK_LOGO_TOO_LARGE');
    }

    const sanitized: Record<string, unknown> = {
      siteName: (config.siteName || '').trim().slice(0, 60) || 'QuizPatra',
      siteLogoUrl: cleanSiteLogo,
      shareImageUrl: '',
      shareTitle: (config.shareTitle || '').trim().slice(0, 140) || DEFAULT_APP_CONFIG.shareTitle,
      shareDescription:
        (config.shareDescription || '').trim().slice(0, 320) || DEFAULT_APP_CONFIG.shareDescription,
      plan1DayPrice: Math.max(1, Math.min(100000, Math.round(Number(config.plan1DayPrice) || 15))),
      plan7DaysPrice: Math.max(1, Math.min(100000, Math.round(Number(config.plan7DaysPrice) || 79))),
      plan1MonthPrice: Math.max(1, Math.min(100000, Math.round(Number(config.plan1MonthPrice) || 199))),
      plan6MonthsPrice: Math.max(1, Math.min(100000, Math.round(Number(config.plan6MonthsPrice) || 999))),
      plan1YearPrice: Math.max(1, Math.min(500000, Math.round(Number(config.plan1YearPrice) || 1799))),
      planVvi1Price: Math.max(1, Math.min(100000, Math.round(Number(config.planVvi1Price) || 29))),
      planVvi6Price: Math.max(1, Math.min(100000, Math.round(Number(config.planVvi6Price) || 99))),
      upiId: (config.upiId || '').trim().slice(0, 120) || 'quizpatra@upi',
      upiMerchantName: (config.upiMerchantName || '').trim().slice(0, 100) || 'QuizPatra Studio',
      upiQrUrl: cleanUpiQr,
      watermarkText: (config.watermarkText || '').trim().slice(0, 60) || 'QuizPatra.in',
      watermarkLogoUrl: cleanWatermarkLogo,
      watermarkOpacity: Math.max(2, Math.min(35, Number(config.watermarkOpacity) || 8)),
      watermarkEnabled: Boolean(config.watermarkEnabled),
      youtubeUrl: (config.youtubeUrl || '').trim().slice(0, 300),
      facebookUrl: (config.facebookUrl || '').trim().slice(0, 300),
      telegramUrl: (config.telegramUrl || '').trim().slice(0, 300),
      instagramUrl: (config.instagramUrl || '').trim().slice(0, 300),
      tutorialVideoUrl: (config.tutorialVideoUrl || '').trim().slice(0, 300),
      supportEmail: (config.supportEmail || '').trim().slice(0, 150),
      announcementText: (config.announcementText || '').trim().slice(0, 240),
      aiPhotoScanEnabled: config.aiPhotoScanEnabled !== false,
      mcqStudioEnabled: config.mcqStudioEnabled !== false,
      notesStudioEnabled: config.notesStudioEnabled !== false,
      pdfStudioEnabled: config.pdfStudioEnabled !== false,
      vviStudioEnabled: config.vviStudioEnabled !== false,
      aiPhotoProOnly: Boolean(config.aiPhotoProOnly),
      aiPhotoFreeDailyLimit: Math.max(1, Math.min(100, Math.round(Number(config.aiPhotoFreeDailyLimit) || 5))),
      freePdfDailyPageLimit: Math.max(1, Math.min(50, Math.round(Number(config.freePdfDailyPageLimit) || 3))),
      notesPdfProOnly: Boolean(config.notesPdfProOnly),
      pdfStudioProOnly: Boolean(config.pdfStudioProOnly),
      vviProRequired: config.vviProRequired !== false,
      freeTheme16x9: sanitizeFreeThemeConfig(config.freeTheme16x9, DEFAULT_FREE_THEME_16X9),
      freeTheme9x16: sanitizeFreeThemeConfig(config.freeTheme9x16, DEFAULT_FREE_THEME_9X16),
      freeThemePdf: sanitizeFreeThemeConfig(config.freeThemePdf, DEFAULT_FREE_THEME_PDF),
      footerTagline: (config.footerTagline || '').trim().slice(0, 180) || DEFAULT_APP_CONFIG.footerTagline,
      maintenanceMode: Boolean(config.maintenanceMode),
      maintenanceMessage: (config.maintenanceMessage || '').trim().slice(0, 320),
      updatedAt: serverTimestamp(),
    };
    const approxBytes = JSON.stringify({ ...sanitized, updatedAt: '' }).length;
    if (approxBytes > 940000) {
      throw new Error('CONFIG_DOC_TOO_LARGE');
    }
    try {
      await setDoc(doc(db, 'appConfig', 'public'), sanitized);
    } catch (firstErr) {
      const errCode = (firstErr as { code?: string } | null)?.code || '';
      const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if ((errCode === 'permission-denied' || /permission/i.test(errMsg)) && auth.currentUser) {
        await auth.currentUser.getIdToken(true);
        await setDoc(doc(db, 'appConfig', 'public'), sanitized);
      } else {
        throw firstErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUpiConfig(params: {
  upiId: string;
  upiMerchantName: string;
  upiQrUrl?: string;
}): Promise<void> {
  const path = 'appConfig/public';
  try {
    const cleanUpiQr = (params.upiQrUrl || '').trim();
    if (cleanUpiQr.length > 350000) {
      throw new Error('QR_IMAGE_TOO_LARGE');
    }
    const cleanUpiId = (params.upiId || '').trim().slice(0, 120) || 'quizpatra@upi';
    const cleanMerchantName =
      (params.upiMerchantName || '').trim().slice(0, 100) || 'QuizPatra Studio';

    const payload = {
      upiId: cleanUpiId,
      upiMerchantName: cleanMerchantName,
      upiQrUrl: cleanUpiQr,
      updatedAt: serverTimestamp(),
    };

    const ref = doc(db, 'appConfig', 'public');
    try {
      await updateDoc(ref, payload);
    } catch (firstErr) {
      const errCode = (firstErr as { code?: string } | null)?.code || '';
      const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (errCode === 'not-found' || /no document to update/i.test(errMsg)) {
        await saveAppConfig({
          ...DEFAULT_APP_CONFIG,
          ...payload,
          updatedAt: undefined,
        } as AppConfig);
      } else if ((errCode === 'permission-denied' || /permission/i.test(errMsg)) && auth.currentUser) {
        await auth.currentUser.getIdToken(true);
        await updateDoc(ref, payload);
      } else {
        throw firstErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeVisiblePages(onData: (pages: DynamicPage[]) => void): () => void {
  const path = 'pages';
  const q = query(collection(db, 'pages'), where('visible', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as DynamicPage)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAllPages(onData: (pages: DynamicPage[]) => void): () => void {
  const path = 'pages';
  return onSnapshot(
    collection(db, 'pages'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as DynamicPage)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertDynamicPage(
  page: Omit<DynamicPage, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const safeId = page.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || makeSafeId('page');
  const safeSlug =
    page.slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'custom-page';
  const path = `pages/${safeId}`;
  try {
    const ref = doc(db, 'pages', safeId);
    if (isNew) {
      await setDoc(ref, {
        id: safeId,
        title: page.title.trim().slice(0, 80),
        slug: safeSlug,
        summary: (page.summary || '').trim().slice(0, 240),
        content: page.content.trim().slice(0, 25000),
        externalUrl: (page.externalUrl || '').trim().slice(0, 400),
        visible: Boolean(page.visible),
        order: Math.max(0, Math.min(1000, Number(page.order) || 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingSnap = await getDoc(ref);
      const createdAtVal = existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp();
      await setDoc(ref, {
        id: safeId,
        title: page.title.trim().slice(0, 80),
        slug: safeSlug,
        summary: (page.summary || '').trim().slice(0, 240),
        content: page.content.trim().slice(0, 25000),
        externalUrl: (page.externalUrl || '').trim().slice(0, 400),
        visible: Boolean(page.visible),
        order: Math.max(0, Math.min(1000, Number(page.order) || 0)),
        createdAt: createdAtVal,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDynamicPage(pageId: string): Promise<void> {
  const path = `pages/${pageId}`;
  try {
    await deleteDoc(doc(db, 'pages', pageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): () => void {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeUserQuizzes(
  uid: string,
  onData: (quizzes: SavedQuiz[]) => void
): () => void {
  const path = `users/${uid}/quizzes`;
  const q = query(collection(db, 'users', uid, 'quizzes'), orderBy('updatedAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SavedQuiz));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveQuizToCloud(
  uid: string,
  quizId: string | null,
  title: string,
  questions: QuizQuestion[],
  settings: StudioSettings
): Promise<string> {
  const safeId = quizId ? quizId.replace(/[^a-zA-Z0-9_-]/g, '') : makeSafeId('quiz');
  const path = `users/${uid}/quizzes/${safeId}`;
  try {
    const cleanQuestions = questions.slice(0, 100).map((q, idx) => ({
      id: (q.id || `q_${idx + 1}`).slice(0, 64),
      question: q.question.slice(0, 800),
      options: {
        A: q.options.A.slice(0, 300),
        B: q.options.B.slice(0, 300),
        C: q.options.C.slice(0, 300),
        D: q.options.D.slice(0, 300),
      },
      correctOption: q.correctOption,
      explanation: (q.explanation || '').slice(0, 800),
      ...(typeof q.customTimerSeconds === 'number' && q.customTimerSeconds >= 1
        ? { customTimerSeconds: Math.min(300, Math.round(q.customTimerSeconds)) }
        : {}),
      ...(q.customTransition ? { customTransition: q.customTransition } : {}),
    }));

    const cleanSettings = {
      ...settings,
      quizTitle: settings.quizTitle.slice(0, 140),
      subjectTag: settings.subjectTag.slice(0, 80),
      channelName: settings.channelName.slice(0, 80),
      channelFooter: settings.channelFooter.slice(0, 120),
      channelLogoUrl: settings.channelLogoUrl.slice(0, 150000),
      customBgUrl: settings.customBgUrl.slice(0, 250000),
    };

    const ref = doc(db, 'users', uid, 'quizzes', safeId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: (title || 'Untitled Quiz').trim().slice(0, 140),
        questions: cleanQuestions,
        settings: cleanSettings,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        title: (title || 'Untitled Quiz').trim().slice(0, 140),
        questions: cleanQuestions,
        settings: cleanSettings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteQuizFromCloud(uid: string, quizId: string): Promise<void> {
  const path = `users/${uid}/quizzes/${quizId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'quizzes', quizId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserVviHistory(
  uid: string,
  onData: (items: SavedVviHistory[]) => void
): () => void {
  const path = `users/${uid}/vviHistory`;
  const q = query(collection(db, 'users', uid, 'vviHistory'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as SavedVviHistory));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveVviHistoryAndConsumeCredit(
  uid: string,
  paper: BoardVviPaper
): Promise<SavedVviHistory> {
  const userRef = doc(db, 'users', uid);
  const historyId = makeSafeId('vvi');
  const historyRef = doc(db, 'users', uid, 'vviHistory', historyId);
  const path = `users/${uid}/vviHistory/${historyId}`;

  try {
    const userSnap = await getDoc(userRef);
    const existingCredits =
      userSnap.exists() && typeof userSnap.data().vviCredits === 'number'
        ? Math.max(0, Math.floor(userSnap.data().vviCredits))
        : 0;

    if (existingCredits < 1) {
      throw new Error(
        'Aapke account me VVI Subject Credit nahi bacha hai. Kripya ₹29 (1 Subject) ya ₹99 (5+1 Free) Pro Plan lein.'
      );
    }

    const cleanQuestions = (paper.questions || []).slice(0, 50).map((q, idx) => ({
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
      ...(q.answer && typeof q.answer === 'object'
        ? {
            answer: {
              kyaHai: String(q.answer.kyaHai || '').slice(0, 550),
              kaiseHotaHai: Array.isArray(q.answer.kaiseHotaHai)
                ? q.answer.kaiseHotaHai
                    .slice(0, 6)
                    .map((p) => String(p || '').slice(0, 320))
                    .filter(Boolean)
                : [],
              exampleOrFormula: String(q.answer.exampleOrFormula || '').slice(0, 320),
              ...(q.answer.mainKeyword
                ? { mainKeyword: String(q.answer.mainKeyword).slice(0, 120) }
                : {}),
              ...(q.answer.formulaText
                ? { formulaText: String(q.answer.formulaText).slice(0, 280) }
                : {}),
              ...(q.answer.exampleText
                ? { exampleText: String(q.answer.exampleText).slice(0, 280) }
                : {}),
              ...(q.answer.samjhoText
                ? { samjhoText: String(q.answer.samjhoText).slice(0, 320) }
                : {}),
              ...(q.answer.needsDiagram && q.answer.diagramSvg
                ? {
                    needsDiagram: true,
                    diagramSvg: String(q.answer.diagramSvg).slice(0, 16000),
                    ...(q.answer.diagramTitle
                      ? { diagramTitle: String(q.answer.diagramTitle).slice(0, 140) }
                      : {}),
                    ...(q.answer.diagramHighlightPart
                      ? { diagramHighlightPart: String(q.answer.diagramHighlightPart).slice(0, 140) }
                      : {}),
                  }
                : {}),
            },
          }
        : {}),
      marks: String(q.marks || '2 Marks').slice(0, 40),
      chancePercent: Math.max(85, Math.min(99, Math.round(Number(q.chancePercent) || 90))),
      chanceLabel: String(q.chanceLabel || '2027 me Aane ka Chance: 90%').slice(0, 120),
      reason2027: String(q.reason2027 || '').slice(0, 600),
      ...(q.topicTag ? { topicTag: String(q.topicTag).slice(0, 100) } : {}),
    }));

    if (cleanQuestions.length === 0) {
      throw new Error('Generated VVI paper khali hai, isliye credit nahi kata gaya.');
    }

    const board = String(paper.board || 'Bihar Board').slice(0, 40) as BoardVviPaper['board'];
    const classLevel = String(paper.classLevel || '10').slice(0, 10) as BoardVviPaper['classLevel'];
    const subject = String(paper.subject || 'Physics').slice(0, 40) as BoardVviPaper['subject'];
    const chapterLabel = String(paper.chapterLabel || 'All Chapters').slice(0, 200);
    const totalMarks = String(paper.totalMarks || `${cleanQuestions.length} Marks`).slice(0, 40);

    const cleanPaper: BoardVviPaper = {
      id: String(paper.id || historyId).slice(0, 128),
      board,
      classLevel,
      subject,
      chapterLabel,
      isAllChapters: Boolean(paper.isAllChapters),
      totalMarks,
      medium: paper.medium || 'auto',
      outputMode: paper.outputMode === 'question_answer' ? 'question_answer' : 'only_question',
      questions: cleanQuestions,
      generatedAtIso: String(paper.generatedAtIso || new Date().toISOString()).slice(0, 64),
    };

    const batch = writeBatch(db);
    batch.update(userRef, {
      vviCredits: existingCredits - 1,
      lastLoginAt: serverTimestamp(),
    });
    batch.set(historyRef, {
      id: historyId,
      ownerId: uid,
      board,
      classLevel,
      subject,
      chapterLabel,
      totalMarks,
      questionCount: cleanQuestions.length,
      paper: cleanPaper,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: historyId,
      ownerId: uid,
      board,
      classLevel,
      subject,
      chapterLabel,
      totalMarks,
      questionCount: cleanQuestions.length,
      paper: cleanPaper,
      createdAt: Date.now(),
    };
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserPayments(
  uid: string,
  onData: (payments: PaymentRequest[]) => void
): () => void {
  const path = 'paymentRequests';
  const q = query(collection(db, 'paymentRequests'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PaymentRequest)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function submitPaymentRequest(params: {
  user: User;
  phone: string;
  planId: PaidPlanId;
  planLabel: string;
  amount: number;
  utrNumber: string;
}): Promise<void> {
  const requestId = makeSafeId('pay');
  const path = `paymentRequests/${requestId}`;
  const cleanUtr = params.utrNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  try {
    await setDoc(doc(db, 'paymentRequests', requestId), {
      id: requestId,
      userId: params.user.uid,
      userEmail: (params.user.email || '').slice(0, 180),
      userName: (params.user.displayName || 'Educator').slice(0, 120),
      phone: params.phone.trim().slice(0, 25),
      planId: params.planId,
      planLabel: params.planLabel.slice(0, 60),
      amount: Number(params.amount),
      utrNumber: cleanUtr,
      status: 'pending',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAllPayments(onData: (payments: PaymentRequest[]) => void): () => void {
  const path = 'paymentRequests';
  return onSnapshot(
    collection(db, 'paymentRequests'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PaymentRequest)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function approvePaymentRequest(
  req: PaymentRequest,
  adminNote = 'Verified & Activated'
): Promise<number> {
  const path = `paymentRequests/${req.id}`;
  try {
    const userRef = doc(db, 'users', req.userId);
    const userSnap = await getDoc(userRef);
    const batch = writeBatch(db);

    batch.update(doc(db, 'paymentRequests', req.id), {
      status: 'approved',
      adminNote: adminNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });

    if (isVviPlanId(req.planId)) {
      const creditsToAdd = VVI_PLAN_CREDITS[req.planId];
      const existingCredits =
        userSnap.exists() && typeof userSnap.data().vviCredits === 'number'
          ? Math.max(0, Math.floor(userSnap.data().vviCredits))
          : 0;
      const newCredits = Math.min(10000, existingCredits + creditsToAdd);
      if (userSnap.exists()) {
        batch.update(userRef, {
          vviCredits: newCredits,
          lastLoginAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return newCredits;
    }

    const durationDays = PLAN_DURATION_DAYS[req.planId] || 1;
    const durationMs = durationDays * 24 * 60 * 60 * 1000;
    const rawExpiry =
      userSnap.exists() && typeof userSnap.data().planExpiryMs === 'number'
        ? userSnap.data().planExpiryMs
        : 0;
    const currentExpiry = Number.isFinite(rawExpiry) ? rawExpiry : 0;
    const baseTime = Math.max(Date.now(), currentExpiry);
    const newExpiryMs = baseTime + durationMs;

    if (userSnap.exists()) {
      batch.update(userRef, {
        planId: req.planId,
        planExpiryMs: newExpiryMs,
        lastLoginAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return newExpiryMs;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectPaymentRequest(
  req: PaymentRequest,
  adminNote = 'UTR not matched in UPI statement'
): Promise<void> {
  const path = `paymentRequests/${req.id}`;
  try {
    await updateDoc(doc(db, 'paymentRequests', req.id), {
      status: 'rejected',
      adminNote: adminNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAllUsers(onData: (users: UserProfile[]) => void): () => void {
  const path = 'users';
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UserProfile)
        .sort((a, b) => getTimeMs(b.lastLoginAt) - getTimeMs(a.lastLoginAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateUserPlanManual(
  userId: string,
  planId: PlanId,
  customDays?: number
): Promise<number> {
  const path = `users/${userId}`;
  try {
    if (isVviPlanId(planId)) {
      return await updateUserVviCreditsManual(userId, {
        mode: 'add',
        value: VVI_PLAN_CREDITS[planId],
      });
    }
    let planExpiryMs = 0;
    if (planId !== 'free') {
      const days = customDays ?? PLAN_DURATION_DAYS[planId];
      planExpiryMs = Date.now() + days * 24 * 60 * 60 * 1000;
    }
    await updateDoc(doc(db, 'users', userId), {
      planId,
      planExpiryMs,
      lastLoginAt: serverTimestamp(),
    });
    return planExpiryMs;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserVviCreditsManual(
  userId: string,
  action: { mode: 'add' | 'set'; value: number }
): Promise<number> {
  const path = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    const snap = await getDoc(userRef);
    const current =
      snap.exists() && typeof snap.data().vviCredits === 'number'
        ? Math.max(0, Math.floor(snap.data().vviCredits))
        : 0;
    const nextCredits =
      action.mode === 'add'
        ? Math.max(0, Math.min(10000, current + Math.round(action.value)))
        : Math.max(0, Math.min(10000, Math.round(action.value)));
    await updateDoc(userRef, {
      vviCredits: nextCredits,
      lastLoginAt: serverTimestamp(),
    });
    return nextCredits;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserTickets(
  uid: string,
  onData: (tickets: SupportTicket[]) => void
): () => void {
  const path = 'supportTickets';
  const q = query(collection(db, 'supportTickets'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SupportTicket)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createSupportTicket(params: {
  user: User;
  subject: string;
  message: string;
}): Promise<void> {
  const ticketId = makeSafeId('tkt');
  const path = `supportTickets/${ticketId}`;
  try {
    await setDoc(doc(db, 'supportTickets', ticketId), {
      id: ticketId,
      userId: params.user.uid,
      userEmail: (params.user.email || '').slice(0, 180),
      userName: (params.user.displayName || 'Educator').slice(0, 120),
      subject: params.subject.trim().slice(0, 140),
      message: params.message.trim().slice(0, 2000),
      status: 'open',
      adminReply: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAllTickets(onData: (tickets: SupportTicket[]) => void): () => void {
  const path = 'supportTickets';
  return onSnapshot(
    collection(db, 'supportTickets'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SupportTicket)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateSupportTicket(
  ticketId: string,
  status: 'open' | 'resolved',
  adminReply: string
): Promise<void> {
  const path = `supportTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      status,
      adminReply: adminReply.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSupportTicket(ticketId: string): Promise<void> {
  const path = `supportTickets/${ticketId}`;
  try {
    await deleteDoc(doc(db, 'supportTickets', ticketId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeDailyStats(onData: (stats: DailyStats[]) => void): () => void {
  const path = 'dailyStats';
  return onSnapshot(
    collection(db, 'dailyStats'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as DailyStats)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function trackDailyMetric(field: 'visits' | 'exports' | 'shares'): Promise<void> {
  const current = auth.currentUser;
  if (!current || !current.emailVerified) return;
  const dateKey = getTodayDateKey();
  const ref = doc(db, 'dailyStats', dateKey);
  try {
    await updateDoc(ref, {
      [field]: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: string }).code) : '';
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          dateKey,
          visits: field === 'visits' ? 1 : 0,
          exports: field === 'exports' ? 1 : 0,
          shares: field === 'shares' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
      } catch (createErr) {
        console.warn('Metric create skipped:', createErr);
      }
    }
  }
}

export async function fetchAllStatsOnce(): Promise<DailyStats[]> {
  const path = 'dailyStats';
  try {
    const snap = await getDocs(collection(db, 'dailyStats'));
    return snap.docs
      .map((d) => d.data() as DailyStats)
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllUsersOnce(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(collection(db, 'users'));
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => getTimeMs(b.lastLoginAt) - getTimeMs(a.lastLoginAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllPaymentsOnce(): Promise<PaymentRequest[]> {
  const path = 'paymentRequests';
  try {
    const snap = await getDocs(collection(db, 'paymentRequests'));
    return snap.docs
      .map((d) => d.data() as PaymentRequest)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAppConfigOnce(): Promise<AppConfig> {
  const path = 'appConfig/public';
  try {
    const snap = await getDocFromServer(doc(db, 'appConfig', 'public'));
    if (snap.exists()) {
      return {
        ...DEFAULT_APP_CONFIG,
        ...normalizeSharePreviewFields(snap.data() as Partial<AppConfig>),
      };
    }
    return DEFAULT_APP_CONFIG;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchAllPagesOnce(): Promise<DynamicPage[]> {
  const path = 'pages';
  try {
    const snap = await getDocs(collection(db, 'pages'));
    return snap.docs
      .map((d) => d.data() as DynamicPage)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllTicketsOnce(): Promise<SupportTicket[]> {
  const path = 'supportTickets';
  try {
    const snap = await getDocs(collection(db, 'supportTickets'));
    return snap.docs
      .map((d) => d.data() as SupportTicket)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Admin Secondary Password Lock (PBKDF2-SHA256 in private /adminSecrets/credentials) ---

const ADMIN_SECRET_ITERATIONS = 120000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  password: string,
  saltHex: string,
  iterations: number
): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

export async function hasAdminPasswordConfigured(): Promise<boolean> {
  if (!isAdminUser(auth.currentUser)) return false;
  const path = 'adminSecrets/credentials';
  try {
    const snap = await getDocFromServer(doc(db, 'adminSecrets', 'credentials'));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdminPassword(password: string): Promise<void> {
  if (!isAdminUser(auth.currentUser)) {
    throw new Error('Verified Admin Google account required.');
  }
  if (password.length < 6 || password.length > 128) {
    throw new Error('Password 6 se 128 characters ke beech hona chahiye.');
  }
  const path = 'adminSecrets/credentials';
  try {
    const saltBytes = new Uint8Array(16);
    window.crypto.getRandomValues(saltBytes);
    const saltHex = bytesToHex(saltBytes);
    const hashHex = await derivePbkdf2Hex(password, saltHex, ADMIN_SECRET_ITERATIONS);

    const ref = doc(db, 'adminSecrets', 'credentials');
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        saltHex,
        hashHex,
        iterations: ADMIN_SECRET_ITERATIONS,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        adminEmail: ADMIN_EMAIL,
        saltHex,
        hashHex,
        iterations: ADMIN_SECRET_ITERATIONS,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function verifyAdminCredentials(
  emailInput: string,
  passwordInput: string
): Promise<{ ok: boolean; reason?: string }> {
  if (!isAdminUser(auth.currentUser)) {
    return { ok: false, reason: 'Pehle Admin Gmail se Google Sign In verify karein.' };
  }
  if (emailInput.trim().toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    return { ok: false, reason: 'Admin Gmail ID galat hai.' };
  }
  if (!passwordInput) {
    return { ok: false, reason: 'Kripya apna Admin Password darj karein.' };
  }

  const path = 'adminSecrets/credentials';
  try {
    const snap = await getDocFromServer(doc(db, 'adminSecrets', 'credentials'));
    if (!snap.exists()) {
      return { ok: false, reason: 'Admin password abhi set nahi hai.' };
    }
    const data = snap.data() as {
      adminEmail: string;
      saltHex: string;
      hashHex: string;
      iterations: number;
    };
    const candidateHex = await derivePbkdf2Hex(
      passwordInput,
      data.saltHex,
      data.iterations || ADMIN_SECRET_ITERATIONS
    );
    if (!constantTimeEqualHex(candidateHex, data.hashHex)) {
      return { ok: false, reason: 'Admin Gmail ID ya Password galat hai.' };
    }
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function getTimeMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function formatDateTime(ts: unknown): string {
  const ms = getTimeMs(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
