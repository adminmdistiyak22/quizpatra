import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  Check,
  Cloud,
  Crown,
  FolderOpen,
  History,
  LogIn,
  LogOut,
  Moon,
  Settings,
  Share2,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { AccountProfileModal } from './components/AccountProfileModal';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AdminDashboard } from './components/AdminDashboard';
import { BoardVviStudio } from './components/BoardVviStudio';
import { DesignControlsPanel } from './components/DesignControlsPanel';
import { DynamicPageView } from './components/DynamicPageView';
import { HelpSupportView } from './components/HelpSupportView';
import { LivePreviewStage } from './components/LivePreviewStage';
import { NotesTopicStudio } from './components/NotesTopicStudio';
import { PdfStudio } from './components/PdfStudio';
import { PlansView } from './components/PlansView';
import { QuestionSolverStudio } from './components/QuestionSolverStudio';
import { QuizEditorPanel } from './components/QuizEditorPanel';
import { StudioHistoryPanel } from './components/StudioHistoryPanel';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_SHARE_DESCRIPTION,
  DEFAULT_SHARE_TITLE,
  FIXED_OG_IMAGE_URL,
  THEME_PRESETS,
} from './constants/themes';
import {
  auth,
  deleteQuizFromCloud,
  ensureInitialAppConfig,
  formatDateTime,
  getTodayDateKey,
  isAdminUser,
  isPlanActive,
  saveQuizToCloud,
  saveUserBasicDetails,
  signInWithGoogle,
  signOut,
  subscribeAppConfig,
  subscribeUserPayments,
  subscribeUserProfile,
  subscribeUserQuizzes,
  subscribeUserTickets,
  subscribeUserVviHistory,
  subscribeVisiblePages,
  syncUserProfileOnLogin,
  trackDailyMetric,
} from './firebase';
import { useExpiryClock } from './hooks/useExpiryClock';
import {
  AppConfig,
  DynamicPage,
  PaidPlanId,
  PaymentRequest,
  QuizQuestion,
  SavedQuiz,
  SavedVviHistory,
  StudioSettings,
  SupportTicket,
  ToastMessage,
  UserProfile,
} from './types';
import {
  loadInitialActiveIndex,
  loadInitialQuestions,
  loadInitialSettings,
  loadMediaFromIdb,
  saveActiveIndexDraft,
  saveQuestionsDraft,
  saveSettingsDraft,
} from './utils/draftStorage';
import { generateQuizPdfBlob } from './utils/canvasRenderer';
import { getRemainingFreePdfPagesToday } from './utils/photoScanClient';
import {
  McqHistoryItem,
  buildMcqFingerprint,
  loadStudioHistory,
  removeStudioHistoryEntry,
  saveStudioHistoryEntry,
} from './utils/studioHistoryStorage';
import { FreePdfLimitError } from './utils/vectorPdfClient';

type ActiveRoute =
  | { type: 'studio' }
  | { type: 'notes' }
  | { type: 'pdf' }
  | { type: 'vvi' }
  | { type: 'solver' }
  | { type: 'plans' }
  | { type: 'help' }
  | { type: 'admin' }
  | { type: 'page'; slug: string };

const THEME_STORAGE_KEY = 'quizpatra_theme_mode';

function parseRouteFromLocation(): ActiveRoute {
  if (typeof window === 'undefined') return { type: 'studio' };
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const target = hash || path;
  if (target === 'admin') return { type: 'admin' };
  if (target === 'notes') return { type: 'notes' };
  if (target === 'pdf') return { type: 'pdf' };
  if (target === 'vvi') return { type: 'vvi' };
  if (target === 'solver' || target === 'qa') return { type: 'solver' };
  if (target === 'plans') return { type: 'plans' };
  if (target === 'help') return { type: 'help' };
  if (target.startsWith('page/')) {
    const slug = target.slice(5);
    if (slug) return { type: 'page', slug };
  }
  return { type: 'studio' };
}

function routeToHash(r: ActiveRoute): string {
  if (r.type === 'admin') return '#admin';
  if (r.type === 'notes') return '#notes';
  if (r.type === 'pdf') return '#pdf';
  if (r.type === 'vvi') return '#vvi';
  if (r.type === 'solver') return '#solver';
  if (r.type === 'plans') return '#plans';
  if (r.type === 'help') return '#help';
  if (r.type === 'page') return `#page/${r.slug}`;
  return '#studio';
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  });

  const [route, setRouteState] = useState<ActiveRoute>(() => parseRouteFromLocation());
  const [routeHistory, setRouteHistory] = useState<ActiveRoute[]>([]);

  const setRoute = (next: ActiveRoute) => {
    const nextHash = routeToHash(next);
    if (routeToHash(route) !== nextHash) {
      setRouteHistory((prev) => [...prev.slice(-19), route]);
    }
    setRouteState(next);
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  const goBack = () => {
    const prevRoute =
      routeHistory.length > 0 ? routeHistory[routeHistory.length - 1] : { type: 'studio' as const };
    if (routeHistory.length > 0) {
      setRouteHistory((prev) => prev.slice(0, -1));
    }
    setRouteState(prevRoute);
    if (typeof window !== 'undefined') {
      const prevHash = routeToHash(prevRoute);
      if (window.location.hash !== prevHash) {
        window.location.hash = prevHash;
      }
    }
  };

  // Auth & User Data
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cloudQuizzes, setCloudQuizzes] = useState<SavedQuiz[]>([]);
  const [activeCloudQuizId, setActiveCloudQuizId] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);
  const [userPayments, setUserPayments] = useState<PaymentRequest[]>([]);
  const [userTickets, setUserTickets] = useState<SupportTicket[]>([]);
  const [vviHistory, setVviHistory] = useState<SavedVviHistory[]>([]);
  const [mcqHistory, setMcqHistory] = useState<McqHistoryItem[]>([]);
  const [showMcqHistory, setShowMcqHistory] = useState(false);
  const [downloadingMcqHistoryId, setDownloadingMcqHistoryId] = useState<string | null>(null);
  const [activeMcqHistoryId, setActiveMcqHistoryId] = useState<string | null>(null);
  const [selectedPlanHint, setSelectedPlanHint] = useState<PaidPlanId | undefined>(undefined);

  // Real-time Public AppConfig & Dynamic Pages
  const [appConfig, setAppConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [visiblePages, setVisiblePages] = useState<DynamicPage[]>([]);
  const [pagesLoaded, setPagesLoaded] = useState(false);

  // Account onboarding modal & header account menu
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [onboardingFirstSetup, setOnboardingFirstSetup] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  // Studio Workspace State (Quota-proof split localStorage + IndexedDB auto-save)
  const [questions, setQuestions] = useState<QuizQuestion[]>(() => loadInitialQuestions());
  const [settings, setSettings] = useState<StudioSettings>(() => loadInitialSettings());
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    loadInitialActiveIndex(loadInitialQuestions().length)
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = (type: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  // Close account dropdown on outside click
  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [accountMenuOpen]);

  useEffect(() => {
    let cancelled = false;
    loadStudioHistory('mcq').then((list) => {
      if (!cancelled) setMcqHistory(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate large uploaded images from IndexedDB if not already loaded from fallback
  useEffect(() => {
    let cancelled = false;
    loadMediaFromIdb().then((media) => {
      if (cancelled || !media) return;
      setSettings((prev) => ({
        ...prev,
        channelLogoUrl: prev.channelLogoUrl || media.channelLogoUrl || '',
        customBgUrl: prev.customBgUrl || media.customBgUrl || '',
      }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync browser back/forward or direct hash edits
  useEffect(() => {
    const onHashChange = () => setRouteState(parseRouteFromLocation());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Apply .dark class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
    }
  }, [darkMode]);

  // Auto-save studio drafts safely across refreshes/updates
  useEffect(() => {
    saveQuestionsDraft(questions);
  }, [questions]);

  useEffect(() => {
    saveSettingsDraft(settings);
  }, [settings]);

  useEffect(() => {
    saveActiveIndexDraft(activeIndex);
  }, [activeIndex]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u && u.emailVerified) {
        try {
          await syncUserProfileOnLogin(u);
          await ensureInitialAppConfig(u);
          const visitKey = `qp_visit_${getTodayDateKey()}_${u.uid}`;
          if (!sessionStorage.getItem(visitKey)) {
            sessionStorage.setItem(visitKey, '1');
            await trackDailyMetric('visits');
          }
        } catch (err) {
          console.warn('Login sync notice:', err);
        }
      }
    });
    return () => unsub();
  }, []);

  // Public real-time config & dynamic pages
  useEffect(() => {
    const unsubConfig = subscribeAppConfig(setAppConfig, () => {});
    const unsubPages = subscribeVisiblePages((list) => {
      setVisiblePages(list);
      setPagesLoaded(true);
    });
    return () => {
      unsubConfig();
      unsubPages();
    };
  }, []);

  // User-specific Firestore listeners (only when auth ready and signed in)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setProfile(null);
      setCloudQuizzes([]);
      setUserPayments([]);
      setUserTickets([]);
      setVviHistory([]);
      return;
    }

    const unsubs = [
      subscribeUserProfile(user.uid, setProfile),
      subscribeUserQuizzes(user.uid, setCloudQuizzes),
      subscribeUserPayments(user.uid, setUserPayments),
      subscribeUserTickets(user.uid, setUserTickets),
      subscribeUserVviHistory(user.uid, setVviHistory),
    ];
    return () => unsubs.forEach((u) => u());
  }, [authReady, user]);

  const adminStatus = isAdminUser(user);
  const planExpiryList = useMemo(() => [profile?.planExpiryMs], [profile?.planExpiryMs]);
  const nowMs = useExpiryClock(planExpiryList);
  const proActive = isPlanActive(profile, nowMs);
  const siteName = (appConfig.siteName || '').trim() || 'QuizPatra';
  const siteLogoUrl = (appConfig.siteLogoUrl || '').trim();
  const mcqEnabled = appConfig.mcqStudioEnabled !== false;
  const notesEnabled = appConfig.notesStudioEnabled !== false;
  const pdfEnabled = appConfig.pdfStudioEnabled !== false;
  const vviEnabled = appConfig.vviStudioEnabled !== false;
  const maintenanceActive = Boolean(appConfig.maintenanceMode);
  const maintenanceText =
    (appConfig.maintenanceMessage || '').trim() ||
    DEFAULT_APP_CONFIG.maintenanceMessage ||
    'Website maintenance par hai. Kripya kuch samay baad dobara visit karein.';
  const footerTagline =
    (appConfig.footerTagline || '').trim() ||
    DEFAULT_APP_CONFIG.footerTagline ||
    'Free MCQ Video, Shorts & Hindi PDF Studio for Educators';
  const firstEnabledStudioRoute: ActiveRoute = mcqEnabled
    ? { type: 'studio' }
    : notesEnabled
    ? { type: 'notes' }
    : pdfEnabled
    ? { type: 'pdf' }
    : vviEnabled
    ? { type: 'vvi' }
    : { type: 'plans' };

  // Notify live if user's active Pro plan reaches its exact expiry timestamp during an open session
  const prevProStateRef = useRef<{ uid: string | null; active: boolean }>({
    uid: null,
    active: false,
  });
  useEffect(() => {
    const currentUid = user?.uid || null;
    const prev = prevProStateRef.current;
    if (
      prev.uid === currentUid &&
      currentUid !== null &&
      prev.active &&
      !proActive &&
      profile &&
      profile.planId !== 'free' &&
      profile.planExpiryMs > 0 &&
      profile.planExpiryMs <= nowMs
    ) {
      notify('info', 'Aapka Pro Plan ka samay poora ho gaya hai — ab aap Free Plan par hain.');
    }
    prevProStateRef.current = { uid: currentUid, active: proActive };
  }, [user?.uid, proActive, profile, nowMs]);

  // Sync live Share Preview meta tags and separate browser tab favicon
  const shareTitle = (appConfig.shareTitle || '').trim() || DEFAULT_SHARE_TITLE;
  const shareDescription =
    (appConfig.shareDescription || '').trim() || DEFAULT_SHARE_DESCRIPTION;

  useEffect(() => {
    const setMeta = (attr: 'name' | 'property', key: string, value: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    document.title = shareTitle;
    const resolvedShareImg = FIXED_OG_IMAGE_URL;

    setMeta('name', 'description', shareDescription);
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:url', 'https://quizpatra.onrender.com/');
    setMeta('property', 'og:title', shareTitle);
    setMeta('property', 'og:description', shareDescription);
    setMeta('property', 'og:image', resolvedShareImg);
    setMeta('property', 'og:image:width', '1200');
    setMeta('property', 'og:image:height', '630');
    setMeta('property', 'og:image:type', 'image/jpeg');
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', shareTitle);
    setMeta('name', 'twitter:description', shareDescription);
    setMeta('name', 'twitter:image', resolvedShareImg);

    // Favicon remains strictly separate from Share Preview image
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (siteLogoUrl) {
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = siteLogoUrl;
    } else if (link) {
      link.remove();
    }
  }, [siteLogoUrl, shareTitle, shareDescription]);

  const activeDynamicPage = useMemo(() => {
    if (route.type !== 'page') return null;
    return visiblePages.find((p) => p.slug === route.slug) || null;
  }, [route, visiblePages]);

  const handleSignIn = async () => {
    try {
      const signedUser = await signInWithGoogle();
      const { needsOnboarding } = await syncUserProfileOnLogin(signedUser);
      if (needsOnboarding && route.type !== 'admin') {
        setOnboardingFirstSetup(true);
        setAccountModalOpen(true);
      } else {
        notify('success', 'Google account se login ho gaya!');
      }
    } catch {
      notify('error', 'Login cancel ya fail ho gaya.');
    }
  };

  const handleSaveAccountDetails = async (details: {
    displayName: string;
    phone: string;
    channelName: string;
    role: string;
  }) => {
    if (!user) return;
    await saveUserBasicDetails(user.uid, details);
    if (details.channelName && settings.channelName === DEFAULT_SETTINGS.channelName) {
      setSettings((s) => ({ ...s, channelName: details.channelName }));
    }
    const wasFirst = onboardingFirstSetup;
    setAccountModalOpen(false);
    setOnboardingFirstSetup(false);
    notify(
      'success',
      wasFirst ? `Account ban gaya! Welcome to ${siteName}.` : 'Account details update ho gayi!'
    );
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    setAccountModalOpen(false);
    setAdminUnlocked(false);
    await signOut();
    if (route.type === 'admin') setRoute({ type: 'studio' });
    notify('info', 'Account sign out ho gaya.');
  };

  const handleSaveToCloud = async () => {
    if (!user) {
      await handleSignIn();
      return;
    }
    if (questions.length === 0) {
      notify('info', 'Cloud par save karne se pehle kam se kam 1 question add karein.');
      return;
    }
    setSavingCloud(true);
    try {
      const savedId = await saveQuizToCloud(
        user.uid,
        activeCloudQuizId,
        settings.quizTitle || 'Untitled Quiz',
        questions,
        settings
      );
      setActiveCloudQuizId(savedId);
      notify('success', 'Quiz cloud par save ho gaya — ab kisi bhi mobile me load kar sakte hain!');
    } catch {
      notify('error', 'Cloud save karne me problem aayi.');
    } finally {
      setSavingCloud(false);
    }
  };

  const handleLoadFromCloud = (quiz: SavedQuiz) => {
    setQuestions(quiz.questions);
    setSettings({ ...DEFAULT_SETTINGS, ...quiz.settings });
    setActiveCloudQuizId(quiz.id);
    setActiveIndex(0);
    setRoute({ type: 'studio' });
    notify('success', `"${quiz.title}" cloud se load ho gaya!`);
  };

  const handleDeleteFromCloud = async (quizId: string) => {
    if (!user) return;
    try {
      await deleteQuizFromCloud(user.uid, quizId);
      if (activeCloudQuizId === quizId) setActiveCloudQuizId(null);
      notify('info', 'Saved quiz delete ho gaya.');
    } catch {
      notify('error', 'Delete karne me dikkat aayi.');
    }
  };

  const recordMcqHistorySnapshot = async (
    targetQuestions: QuizQuestion[],
    targetSettings: StudioSettings,
    sourceLabel: string
  ) => {
    if (!targetQuestions || targetQuestions.length === 0) return;
    const nowIso = new Date().toISOString();
    const item: McqHistoryItem = {
      id: `mcq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title:
        targetSettings.quizTitle.trim() ||
        targetQuestions[0]?.question.slice(0, 60) ||
        'Untitled MCQ Quiz',
      subjectTag: targetSettings.subjectTag.trim() || 'MCQ / Quiz',
      questionCount: targetQuestions.length,
      source: sourceLabel,
      fingerprint: buildMcqFingerprint(targetQuestions, targetSettings),
      questions: targetQuestions,
      settings: targetSettings,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const updated = await saveStudioHistoryEntry('mcq', item);
    setMcqHistory(updated);
    if (updated[0]) setActiveMcqHistoryId(updated[0].id);
  };

  const handleLoadMcqHistoryItem = (id: string) => {
    const found = mcqHistory.find((h) => h.id === id);
    if (!found) return;
    setQuestions(found.questions);
    setSettings({ ...DEFAULT_SETTINGS, ...found.settings });
    setActiveIndex(0);
    setActiveMcqHistoryId(found.id);
    setShowMcqHistory(false);
    notify('success', `"${found.title}" History se load ho gaya!`);
  };

  const handleDownloadMcqHistoryPdf = async (id: string) => {
    if (downloadingMcqHistoryId) return;
    const found = mcqHistory.find((h) => h.id === id);
    if (!found || found.questions.length === 0) return;
    const itemUsesProTheme = Boolean(
      found.settings.customBgUrl ||
        found.settings.themeId === 'custom-brand' ||
        THEME_PRESETS.find((t) => t.id === found.settings.themeId)?.tier === 'pro'
    );
    const effectiveSettings =
      !proActive && itemUsesProTheme
        ? { ...found.settings, themeId: 'classic-slate', customBgUrl: '' }
        : found.settings;

    setDownloadingMcqHistoryId(id);
    try {
      const blob = await generateQuizPdfBlob({
        mode: 'practice',
        questions: found.questions,
        settings: effectiveSettings,
        appConfig,
        isProActive: proActive,
        userId: user?.uid,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (found.settings.quizTitle || 'quizpatra').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}-practice.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      void trackDailyMetric('exports');
      if (!proActive) {
        const pdfLimit = Math.max(1, Math.min(50, Math.round(Number(appConfig.freePdfDailyPageLimit) || 3)));
        const left = getRemainingFreePdfPagesToday(user?.uid, pdfLimit);
        notify('success', `Quiz PDF History se download ho gayi! (Aaj ${left}/${pdfLimit} Free PDF page bache hain)`);
      } else {
        notify('success', 'Quiz PDF History se download ho gayi!');
      }
    } catch (err) {
      if (err instanceof FreePdfLimitError) {
        notify('info', err.message);
        setRoute({ type: 'plans' });
      } else {
        notify('error', (err as Error).message || 'PDF banane me problem aayi.');
      }
    } finally {
      setDownloadingMcqHistoryId(null);
    }
  };

  const handleDeleteMcqHistoryItem = async (id: string) => {
    const updated = await removeStudioHistoryEntry('mcq', id);
    setMcqHistory(updated);
    if (activeMcqHistoryId === id) setActiveMcqHistoryId(null);
    notify('info', 'History entry delete ho gayi.');
  };

  const handleShareWebsite = async () => {
    const shareUrl = window.location.origin;
    const shareText = `${siteName}: Teachers & Creators ke liye free MCQ Quiz Video (YouTube + Shorts) aur Hindi PDF Studio!`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${siteName} Studio`, text: shareText, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        notify('success', 'Website link copy ho gaya — ab doston aur teachers ke saath share karein!');
      }
      await trackDailyMetric('shares');
    } catch {
      // User cancelled native share
    }
  };

  const isAdminRoute = route.type === 'admin';

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        isAdminRoute
          ? 'bg-[#0B1120] text-slate-100'
          : 'bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100'
      }`}
    >
      {/* Top Bar Contract: Single Row, 3 Zones (hidden in dedicated Admin Console) */}
      {!isAdminRoute && (
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Logo & Wordmark */}
          <button
            type="button"
            onClick={() => setRoute({ type: 'studio' })}
            className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {siteLogoUrl && (
              <img
                src={siteLogoUrl}
                alt={siteName}
                referrerPolicy="no-referrer"
                className="h-8 w-auto max-w-[140px] object-contain rounded-md shrink-0"
              />
            )}
            <span>{siteName}</span>
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          {!maintenanceActive && (
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {mcqEnabled && (
              <button
                type="button"
                onClick={() => setRoute({ type: 'studio' })}
                className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  route.type === 'studio'
                    ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                    : ''
                }`}
              >
                MCQ / Quiz
              </button>
            )}
            {notesEnabled && (
              <button
                type="button"
                onClick={() => setRoute({ type: 'notes' })}
                className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  route.type === 'notes'
                    ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                    : ''
                }`}
              >
                Theory &amp; Notes
              </button>
            )}
            {pdfEnabled && (
              <button
                type="button"
                onClick={() => setRoute({ type: 'pdf' })}
                className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  route.type === 'pdf'
                    ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                    : ''
                }`}
              >
                PDF Studio
              </button>
            )}
            {vviEnabled && (
              <button
                type="button"
                onClick={() => setRoute({ type: 'vvi' })}
                className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  route.type === 'vvi'
                    ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                    : ''
                }`}
              >
                Board VVI / PYQ
              </button>
            )}
            <button
              type="button"
              onClick={() => setRoute({ type: 'solver' })}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                route.type === 'solver'
                  ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                  : ''
              }`}
            >
              Question Answer
            </button>
            <button
              type="button"
              onClick={() => setRoute({ type: 'plans' })}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                route.type === 'plans'
                  ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                  : ''
              }`}
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => setRoute({ type: 'help' })}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                route.type === 'help'
                  ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                  : ''
              }`}
            >
              Help
            </button>

            {visiblePages.slice(0, 2).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setRoute({ type: 'page', slug: p.slug })}
                className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 pb-0.5 ${
                  route.type === 'page' && route.slug === p.slug
                    ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                    : ''
                }`}
              >
                {p.title}
              </button>
            ))}
          </nav>
          )}

          {/* Zone 3: Primary Action + Day/Night */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleShareWebsite}
              title={`Share ${siteName}`}
              aria-label="Share website"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? 'Switch to Day Mode' : 'Switch to Night Mode'}
              aria-label="Toggle Day or Night theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  title={`${profile?.displayName || user.displayName || user.email} — Account Menu`}
                  aria-label="Open Account Menu"
                  className="relative w-9 h-9 rounded-full border-2 border-indigo-500/70 dark:border-indigo-400/70 bg-indigo-600 text-white flex items-center justify-center overflow-hidden hover:ring-2 hover:ring-indigo-500/30 transition-all shrink-0"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={profile?.displayName || user.displayName || 'Account'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold uppercase">
                      {(profile?.displayName || user.displayName || user.email || 'U').charAt(0)}
                    </span>
                  )}
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                      proActive ? 'bg-amber-400' : 'bg-emerald-500'
                    }`}
                  />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-3 space-y-2.5 z-50">
                    <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-200 dark:border-slate-700">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt="Account"
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                          <UserIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {profile?.displayName || user.displayName || 'Educator'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {user.email}
                        </p>
                        {profile?.channelName && (
                          <p className="text-[11px] text-indigo-600 dark:text-indigo-400 truncate">
                            {profile.channelName}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-1 space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">Plan:</span>
                        <span
                          className={`font-semibold ${
                            proActive
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {proActive ? `Pro Active (${profile?.planId || 'Pro'})` : 'Free Plan'}
                        </span>
                      </div>
                      {proActive && profile?.planExpiryMs ? (
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 text-right font-mono-tabular">
                          Valid till {formatDateTime(profile.planExpiryMs)}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setOnboardingFirstSetup(false);
                          setAccountModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-left"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        Account Details / Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setRoute({ type: 'plans' });
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg text-left"
                      >
                        <Crown className="w-3.5 h-3.5 text-amber-500" />
                        Plans &amp; Pro Pass
                      </button>

                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg text-left"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Google Sign In
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Live Admin Announcement Strip (if set by Admin) */}
      {!isAdminRoute && !maintenanceActive && appConfig.announcementText && (
        <div className="bg-indigo-600 text-white text-xs font-medium text-center px-4 py-1.5">
          {appConfig.announcementText}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {!isAdminRoute && maintenanceActive ? (
          <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
            {siteLogoUrl && (
              <img
                src={siteLogoUrl}
                alt={siteName}
                referrerPolicy="no-referrer"
                className="h-14 w-auto mx-auto object-contain rounded-xl"
              />
            )}
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {siteName} — Maintenance Mode
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {maintenanceText}
            </p>
          </div>
        ) : (
        <>
        {(route.type === 'studio' || route.type === 'notes' || route.type === 'pdf' || route.type === 'vvi' || route.type === 'solver') && (() => {
          const studioNavItems = [
            mcqEnabled ? { type: 'studio' as const, label: 'MCQ / Quiz' } : null,
            notesEnabled ? { type: 'notes' as const, label: 'Theory & Notes' } : null,
            pdfEnabled ? { type: 'pdf' as const, label: 'PDF Studio' } : null,
            vviEnabled ? { type: 'vvi' as const, label: 'Board VVI / PYQ' } : null,
            { type: 'solver' as const, label: 'Question Answer' },
          ].filter(Boolean) as { type: 'studio' | 'notes' | 'pdf' | 'vvi' | 'solver'; label: string }[];
          const mobileGridClass =
            studioNavItems.length === 3
              ? 'grid grid-cols-3'
              : studioNavItems.length === 1
              ? 'grid grid-cols-1'
              : 'grid grid-cols-2';
          return (
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
              <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:overflow-x-auto no-scrollbar">
                <div
                  className={`${mobileGridClass} sm:inline-flex sm:flex-nowrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full sm:w-auto sm:min-w-max`}
                >
                  {studioNavItems.map((item, idx) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => setRoute({ type: item.type })}
                      className={`${
                        studioNavItems.length === 5 && idx === 4 ? 'col-span-2 sm:col-span-1 ' : ''
                      }px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap truncate text-center ${
                        route.type === item.type
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {idx + 1}. {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

        {route.type === 'studio' && (
          mcqEnabled ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
            {/* Workspace Status & Quick Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  MCQ / Quiz Video &amp; PDF Studio
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{questions.length} Questions</span>
                <span aria-hidden="true">·</span>
                <span>{proActive ? 'Pro Active (No Watermark)' : 'Free Plan (With Watermark)'}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMcqHistory((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    showMcqHistory
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-indigo-500'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  History ({mcqHistory.length})
                </button>
                {!proActive && (
                  <button
                    type="button"
                    onClick={() => setRoute({ type: 'plans' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/25 whitespace-nowrap shrink-0"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    Go Pro (₹{appConfig.plan1DayPrice})
                  </button>
                )}
              </div>
            </div>

            {showMcqHistory && (
              <StudioHistoryPanel
                title="Saved MCQ / Quiz History"
                subtitle="Website band hone ya naya quiz banane par bhi aapka purana kaam yahan surakshit rehta hai — kabhi bhi Dekhein / Load karein ya PDF download karein."
                items={mcqHistory.map((item) => ({
                  id: item.id,
                  title: item.title,
                  metaLine: `${item.subjectTag} · ${item.questionCount} Questions`,
                  source: item.source,
                  updatedAt: item.updatedAt,
                  isActive: activeMcqHistoryId === item.id,
                }))}
                emptyText="Abhi tak MCQ / Quiz me koi history save nahi hai. Photo scan karein, Bulk Paste convert karein, PDF/Video export karein ya 'Save Current' par click karein."
                canSaveCurrent={questions.length > 0}
                onSaveCurrent={() => {
                  void recordMcqHistorySnapshot(questions, settings, 'Manual Save').then(() => {
                    notify('success', 'Current MCQ Quiz History me save ho gaya!');
                  });
                }}
                onClose={() => setShowMcqHistory(false)}
                onLoadItem={handleLoadMcqHistoryItem}
                onDownloadItem={(id) => void handleDownloadMcqHistoryPdf(id)}
                downloadLabel="Practice PDF"
                downloadingId={downloadingMcqHistoryId}
                onDeleteItem={(id) => void handleDeleteMcqHistoryItem(id)}
                extraContent={
                  user && cloudQuizzes.length > 0 ? (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Cloud className="w-3.5 h-3.5 text-indigo-500" />
                        Cloud Saved Quizzes ({cloudQuizzes.length})
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                        {cloudQuizzes.map((cq) => (
                          <div
                            key={cq.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {cq.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {cq.questions.length} Questions
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                handleLoadFromCloud(cq);
                                setShowMcqHistory(false);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
                            >
                              <FolderOpen className="w-3 h-3" />
                              Load
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null
                }
              />
            )}

            {/* Two-Zone Studio Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-5">
                <QuizEditorPanel
                  questions={questions}
                  activeIndex={activeIndex}
                  setActiveIndex={setActiveIndex}
                  setQuestions={setQuestions}
                  settings={settings}
                  setSettings={setSettings}
                  user={user}
                  appConfig={appConfig}
                  isProActive={proActive}
                  onOpenPlans={() => setRoute({ type: 'plans' })}
                  cloudQuizzes={cloudQuizzes}
                  activeCloudQuizId={activeCloudQuizId}
                  onSaveToCloud={handleSaveToCloud}
                  onLoadFromCloud={handleLoadFromCloud}
                  onDeleteFromCloud={handleDeleteFromCloud}
                  savingCloud={savingCloud}
                  onRecordHistory={(nextQ, nextS, src) => {
                    void recordMcqHistorySnapshot(nextQ, nextS, src);
                  }}
                  onNotify={notify}
                />
                <DesignControlsPanel
                  settings={settings}
                  setSettings={setSettings}
                  isProActive={proActive}
                  onApplyTimerToAll={(sec) => {
                    setQuestions((prev) => prev.map((q) => ({ ...q, customTimerSeconds: undefined })));
                    notify('success', `${sec}s timer sabhi ${questions.length} pages par apply ho gaya!`);
                  }}
                  onOpenPlans={() => setRoute({ type: 'plans' })}
                  onNotify={notify}
                />
              </div>

              <div className="lg:col-span-7 lg:sticky lg:top-20">
                <LivePreviewStage
                  questions={questions}
                  activeIndex={activeIndex}
                  setActiveIndex={setActiveIndex}
                  settings={settings}
                  setSettings={setSettings}
                  appConfig={appConfig}
                  isProActive={proActive}
                  userId={user?.uid}
                  onOpenPlans={() => setRoute({ type: 'plans' })}
                  onTrackExport={() => trackDailyMetric('exports')}
                  onRecordHistory={(src) => {
                    void recordMcqHistorySnapshot(questions, settings, src);
                  }}
                  onNotify={notify}
                />
              </div>
            </div>
          </div>
          ) : (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
              <h2 className="text-lg font-bold">MCQ / Quiz Section Abhi Band Hai</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Admin dwara is feature ko temporarily disable kiya gaya hai.
              </p>
              <button
                type="button"
                onClick={() => setRoute(firstEnabledStudioRoute)}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Available Studio par Jayein
              </button>
            </div>
          )
        )}

        {route.type === 'notes' && (
          notesEnabled ? (
            <NotesTopicStudio
              user={user}
              appConfig={appConfig}
              studioSettings={settings}
              isProActive={proActive}
              onOpenPlans={() => setRoute({ type: 'plans' })}
              onTrackExport={() => trackDailyMetric('exports')}
              onShareWebsite={handleShareWebsite}
              onNotify={notify}
            />
          ) : (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
              <h2 className="text-lg font-bold">Theory &amp; Notes Section Abhi Band Hai</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Admin dwara is feature ko temporarily disable kiya gaya hai.
              </p>
              <button
                type="button"
                onClick={() => setRoute(firstEnabledStudioRoute)}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Available Studio par Jayein
              </button>
            </div>
          )
        )}

        {route.type === 'pdf' && (
          pdfEnabled ? (
            <PdfStudio
              user={user}
              appConfig={appConfig}
              studioSettings={settings}
              isProActive={proActive}
              onOpenPlans={() => setRoute({ type: 'plans' })}
              onTrackExport={() => trackDailyMetric('exports')}
              onShareWebsite={handleShareWebsite}
              onNotify={notify}
            />
          ) : (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
              <h2 className="text-lg font-bold">PDF Studio Section Abhi Band Hai</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Admin dwara is feature ko temporarily disable kiya gaya hai.
              </p>
              <button
                type="button"
                onClick={() => setRoute(firstEnabledStudioRoute)}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Available Studio par Jayein
              </button>
            </div>
          )
        )}

        {route.type === 'vvi' && (
          vviEnabled ? (
            <BoardVviStudio
              user={user}
              profile={profile}
              vviHistory={vviHistory}
              appConfig={appConfig}
              studioSettings={settings}
              isProActive={proActive}
              onSignIn={handleSignIn}
              onOpenPlans={(planId) => {
                setSelectedPlanHint(planId);
                setRoute({ type: 'plans' });
              }}
              onTrackExport={() => trackDailyMetric('exports')}
              onNotify={notify}
            />
          ) : (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
              <h2 className="text-lg font-bold">Board VVI / PYQ Section Abhi Band Hai</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Admin dwara is feature ko temporarily disable kiya gaya hai.
              </p>
              <button
                type="button"
                onClick={() => setRoute(firstEnabledStudioRoute)}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Available Studio par Jayein
              </button>
            </div>
          )
        )}

        {route.type === 'solver' && (
          <QuestionSolverStudio
            appConfig={appConfig}
            studioSettings={settings}
            isProActive={proActive}
            onTrackExport={() => trackDailyMetric('exports')}
            onNotify={notify}
          />
        )}

        {route.type === 'plans' && (
          <PlansView
            appConfig={appConfig}
            user={user}
            profile={profile}
            userPayments={userPayments}
            initialPlanId={selectedPlanHint}
            onSignIn={handleSignIn}
            onBack={goBack}
            onNotify={notify}
          />
        )}

        {route.type === 'help' && (
          <HelpSupportView
            appConfig={appConfig}
            user={user}
            userTickets={userTickets}
            onSignIn={handleSignIn}
            onBack={goBack}
            onNotify={notify}
          />
        )}

        {route.type === 'page' && (
          activeDynamicPage ? (
            <DynamicPageView
              page={activeDynamicPage}
              onBack={goBack}
            />
          ) : !pagesLoaded ? (
            <div className="max-w-xl mx-auto px-4 py-16 text-center text-xs text-slate-500">
              Page load ho raha hai...
            </div>
          ) : (
            <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
              <h2 className="text-lg font-bold">Page not found</h2>
              <button
                type="button"
                onClick={goBack}
                className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg"
              >
                Back
              </button>
            </div>
          )
        )}

        {route.type === 'admin' && (
          adminStatus && adminUnlocked ? (
            <AdminDashboard
              appConfig={appConfig}
              onBack={goBack}
              onLockAdmin={() => {
                setAdminUnlocked(false);
                notify('info', 'Admin Section lock ho gaya.');
              }}
              onNotify={notify}
            />
          ) : (
            <AdminAuthGate
              onUnlock={() => setAdminUnlocked(true)}
              onBack={goBack}
              onNotify={notify}
            />
          )
        )}
        </>
        )}
      </main>

      {/* Quiet Footer */}
      {!isAdminRoute && !maintenanceActive && (
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>{siteName} · {footerTagline}</span>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setRoute({ type: 'plans' })}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Plans &amp; Pricing
            </button>
            <button
              type="button"
              onClick={() => setRoute({ type: 'help' })}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Help &amp; Support
            </button>
            {visiblePages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setRoute({ type: 'page', slug: p.slug })}
                className="hover:text-slate-900 dark:hover:text-slate-200"
              >
                {p.title}
              </button>
            ))}
            <button
              type="button"
              onClick={handleShareWebsite}
              className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share {siteName}
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* Account Onboarding / Edit Basic Details Modal */}
      {user && (
        <AccountProfileModal
          open={accountModalOpen}
          user={user}
          profile={profile}
          isFirstSetup={onboardingFirstSetup}
          onSave={handleSaveAccountDetails}
          onClose={() => {
            setAccountModalOpen(false);
            setOnboardingFirstSetup(false);
          }}
        />
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-2.5 rounded-xl border shadow-lg text-xs font-medium flex items-center gap-2 ${
                t.type === 'success'
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : t.type === 'error'
                  ? 'bg-rose-600 border-rose-500 text-white'
                  : 'bg-slate-900 dark:bg-slate-100 border-slate-700 dark:border-slate-300 text-white dark:text-slate-900'
              }`}
            >
              {t.type === 'success' && <Check className="w-4 h-4 shrink-0" />}
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
