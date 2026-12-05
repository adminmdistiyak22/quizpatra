import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Crop,
  Crown,
  Droplets,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Lock,
  Megaphone,
  Palette,
  Pencil,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_FREE_THEME_16X9,
  DEFAULT_FREE_THEME_9X16,
  DEFAULT_FREE_THEME_PDF,
  DEFAULT_SHARE_DESCRIPTION,
  DEFAULT_SHARE_TITLE,
  getPlanPrice,
  isVviPlanId,
  PLAN_META,
  THEME_PRESETS,
  VVI_PLAN_CREDITS,
} from '../constants/themes';
import {
  approvePaymentRequest,
  auth,
  deleteDynamicPage,
  deleteSupportTicket,
  fetchAllPagesOnce,
  fetchAllPaymentsOnce,
  fetchAllStatsOnce,
  fetchAllTicketsOnce,
  fetchAllUsersOnce,
  fetchAppConfigOnce,
  formatDateTime,
  getUserVviCredits,
  isAdminUser,
  isPlanActive,
  makeSafeId,
  rejectPaymentRequest,
  saveAppConfig,
  saveUpiConfig,
  subscribeAllPages,
  subscribeAllPayments,
  subscribeAllTickets,
  subscribeAllUsers,
  subscribeDailyStats,
  updateSupportTicket,
  updateUserPlanManual,
  updateUserVviCreditsManual,
  upsertDynamicPage,
} from '../firebase';
import { useExpiryClock } from '../hooks/useExpiryClock';
import {
  AdminFreeThemeConfig,
  AppConfig,
  DailyStats,
  DynamicPage,
  PaidPlanId,
  PaymentRequest,
  PlanId,
  SupportTicket,
  UserProfile,
} from '../types';
import { compressImageDataUrl } from '../utils/canvasRenderer';
import { resolveA4Palette, resolveSlideCustomTheme } from '../utils/themePalette';
import { AdminAnalyticsCharts } from './AdminAnalyticsCharts';
import { CropModalMode, ImageCropAdjustModal } from './ImageCropAdjustModal';

interface AdminDashboardProps {
  appConfig: AppConfig;
  onBack: () => void;
  onLockAdmin: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

type AdminTab =
  | 'overview'
  | 'users'
  | 'payments'
  | 'branding'
  | 'announcement'
  | 'share'
  | 'studios'
  | 'aiLimits'
  | 'freeThemes'
  | 'pricing'
  | 'upi'
  | 'watermark'
  | 'pages'
  | 'social'
  | 'support'
  | 'maintenance';

const SECTION_ORDER: AdminTab[] = [
  'overview',
  'users',
  'payments',
  'branding',
  'announcement',
  'share',
  'studios',
  'aiLimits',
  'freeThemes',
  'pricing',
  'upi',
  'watermark',
  'pages',
  'social',
  'support',
  'maintenance',
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  appConfig,
  onBack,
  onLockAdmin,
  onNotify,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<PaymentRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [pages, setPages] = useState<DynamicPage[]>([]);
  const [stats, setStats] = useState<DailyStats[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [quickProEmail, setQuickProEmail] = useState('');
  const [quickProPlan, setQuickProPlan] = useState<PlanId>('1month');
  const [applyingQuickPro, setApplyingQuickPro] = useState(false);

  // Horizontal scroll refs
  const sectionsTrackRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<AdminTab, HTMLElement | null>>({
    overview: null,
    users: null,
    payments: null,
    branding: null,
    announcement: null,
    share: null,
    studios: null,
    aiLimits: null,
    freeThemes: null,
    pricing: null,
    upi: null,
    watermark: null,
    pages: null,
    social: null,
    support: null,
    maintenance: null,
  });

  // Refresh state per section (includes minimum visual spin so user sees clear spin feedback)
  const [refreshingSection, setRefreshingSection] = useState<AdminTab | null>(null);
  const [refreshedAtMap, setRefreshedAtMap] = useState<Partial<Record<AdminTab, string>>>({});

  // Editable config form
  const [draftConfig, setDraftConfigState] = useState<AppConfig>(appConfig);
  const [dirtyConfig, setDirtyConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const siteLogoInputRef = useRef<HTMLInputElement | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const wmLogoInputRef = useRef<HTMLInputElement | null>(null);
  const freeTheme16x9Ref = useRef<HTMLInputElement | null>(null);
  const freeTheme9x16Ref = useRef<HTMLInputElement | null>(null);
  const freeThemePdfRef = useRef<HTMLInputElement | null>(null);
  const rawUploadsRef = useRef<{ logo?: string }>({});
  const [cropModal, setCropModal] = useState<{
    mode: CropModalMode;
    imageSrc: string;
  } | null>(null);

  const setDraftConfig: React.Dispatch<React.SetStateAction<AppConfig>> = (updater) => {
    setDirtyConfig(true);
    setDraftConfigState(updater);
  };

  // Page form
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageTitle, setPageTitle] = useState('');
  const [pageSlug, setPageSlug] = useState('');
  const [pageSummary, setPageSummary] = useState('');
  const [pageContent, setPageContent] = useState('');
  const [pageExternalUrl, setPageExternalUrl] = useState('');
  const [pageVisible, setPageVisible] = useState(true);
  const [pageOrder, setPageOrder] = useState(1);
  const [savingPage, setSavingPage] = useState(false);

  // Support ticket reply map
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!dirtyConfig) {
      setDraftConfigState(appConfig);
    }
  }, [appConfig, dirtyConfig]);

  useEffect(() => {
    const unsubs = [
      subscribeAllUsers(setUsers),
      subscribeAllPayments(setPayments),
      subscribeAllTickets(setTickets),
      subscribeAllPages(setPages),
      subscribeDailyStats(setStats),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const scrollToSection = (target: AdminTab) => {
    setTab(target);
    const track = sectionsTrackRef.current;
    const el = sectionRefs.current[target];
    if (track && el) {
      track.scrollTo({ left: el.offsetLeft, behavior: 'smooth' });
    }
  };

  const handleTrackScroll = () => {
    const track = sectionsTrackRef.current;
    if (!track) return;
    const scrollLeft = track.scrollLeft;
    let closest: AdminTab = SECTION_ORDER[0];
    let minDiff = Infinity;
    for (const key of SECTION_ORDER) {
      const el = sectionRefs.current[key];
      if (!el) continue;
      const diff = Math.abs(el.offsetLeft - scrollLeft);
      if (diff < minDiff) {
        minDiff = diff;
        closest = key;
      }
    }
    if (closest !== tab) {
      setTab(closest);
    }
  };

  const handleRefreshSection = async (sectionId: AdminTab) => {
    if (refreshingSection) return;
    setRefreshingSection(sectionId);
    const minSpinDelay = new Promise((resolve) => window.setTimeout(resolve, 750));
    try {
      const fetchWork = async () => {
        if (sectionId === 'overview') {
          const [freshStats, freshUsers, freshPayments, freshTickets] = await Promise.all([
            fetchAllStatsOnce(),
            fetchAllUsersOnce(),
            fetchAllPaymentsOnce(),
            fetchAllTicketsOnce(),
          ]);
          setStats(freshStats);
          setUsers(freshUsers);
          setPayments(freshPayments);
          setTickets(freshTickets);
        } else if (sectionId === 'users') {
          const freshUsers = await fetchAllUsersOnce();
          setUsers(freshUsers);
        } else if (sectionId === 'payments') {
          const freshPayments = await fetchAllPaymentsOnce();
          setPayments(freshPayments);
        } else if (sectionId === 'pages') {
          const freshPages = await fetchAllPagesOnce();
          setPages(freshPages);
        } else if (sectionId === 'support') {
          const [freshTickets, freshConfig] = await Promise.all([
            fetchAllTicketsOnce(),
            fetchAppConfigOnce(),
          ]);
          setTickets(freshTickets);
          if (!dirtyConfig) {
            setDraftConfigState(freshConfig);
          }
        } else {
          const freshConfig = await fetchAppConfigOnce();
          setDirtyConfig(false);
          setDraftConfigState(freshConfig);
        }
      };

      await Promise.all([fetchWork(), minSpinDelay]);
      const timeLabel = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setRefreshedAtMap((prev) => ({ ...prev, [sectionId]: timeLabel }));
      onNotify('success', 'Data refresh ho gaya!');
    } catch {
      await minSpinDelay;
      onNotify('error', 'Refresh karne me problem aayi.');
    } finally {
      setRefreshingSection(null);
    }
  };

  const activeSectionBusy = refreshingSection === tab;
  const activeSectionRefreshedAt = refreshedAtMap[tab];

  const userExpiries = useMemo(() => users.map((u) => u.planExpiryMs), [users]);
  const nowMs = useExpiryClock(userExpiries);

  const pendingPayments = useMemo(
    () => payments.filter((p) => p.status === 'pending'),
    [payments]
  );

  const openTickets = useMemo(
    () => tickets.filter((t) => t.status === 'open'),
    [tickets]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        (u.phone || '').includes(q)
    );
  }, [users, userSearch]);

  const handleApprove = async (req: PaymentRequest) => {
    try {
      const result = await approvePaymentRequest(req);
      if (isVviPlanId(req.planId)) {
        onNotify(
          'success',
          `${req.userEmail} ka ${req.planLabel} approve ho gaya! (+${VVI_PLAN_CREDITS[req.planId]} VVI Credits · Total: ${result})`
        );
      } else {
        onNotify(
          'success',
          `${req.userEmail} ka ${req.planLabel} approve & active ho gaya! (Expires: ${formatDateTime(result)})`
        );
      }
    } catch {
      onNotify('error', 'Approve karne me error aaya.');
    }
  };

  const handleReject = async (req: PaymentRequest) => {
    try {
      await rejectPaymentRequest(req);
      onNotify('info', `${req.userEmail} ki payment request reject kar di gayi.`);
    } catch {
      onNotify('error', 'Reject karne me error aaya.');
    }
  };

  const handleManualPlanChange = async (userId: string, planId: PlanId) => {
    try {
      const result = await updateUserPlanManual(userId, planId);
      if (isVviPlanId(planId)) {
        onNotify(
          'success',
          `+${VVI_PLAN_CREDITS[planId]} VVI Subject Credit add ho gaya! (Total Credits: ${result})`
        );
      } else {
        onNotify(
          'success',
          planId === 'free'
            ? 'User plan Free par set ho gaya.'
            : `User plan update ho gaya (${planId}) · Expires: ${formatDateTime(result)}`
        );
      }
    } catch {
      onNotify('error', 'Plan update failed.');
    }
  };

  const handleManualVviCreditAction = async (
    userId: string,
    email: string,
    action: { mode: 'add' | 'set'; value: number }
  ) => {
    try {
      const total = await updateUserVviCreditsManual(userId, action);
      onNotify(
        'success',
        action.mode === 'set'
          ? `${email} ke VVI credits ${total} par set ho gaye.`
          : `${email} ko +${action.value} VVI Credit mil gaya! (Total: ${total})`
      );
    } catch {
      onNotify('error', 'VVI credit update failed.');
    }
  };

  const handleQuickAssignProPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = quickProEmail.trim().toLowerCase();
    if (!targetEmail) {
      onNotify('error', 'Kripya user ka Gmail ID darj karein ya select karein.');
      return;
    }
    const matched = users.find((u) => u.email.toLowerCase() === targetEmail);
    if (!matched) {
      onNotify(
        'error',
        'Is Gmail se koi registered user nahi mila. Pehle user ko Google Sign In karne bolein.'
      );
      return;
    }
    setApplyingQuickPro(true);
    try {
      const result = await updateUserPlanManual(matched.uid, quickProPlan);
      onNotify(
        'success',
        quickProPlan === 'free'
          ? `${matched.email} ka Pro plan revoke kar diya gaya.`
          : isVviPlanId(quickProPlan)
          ? `${matched.email} ko +${VVI_PLAN_CREDITS[quickProPlan]} VVI Credits mil gaye! (Total: ${result})`
          : `${matched.email} par ${quickProPlan.toUpperCase()} plan activate ho gaya! (Expires: ${formatDateTime(result)})`
      );
      setQuickProEmail('');
    } catch {
      onNotify('error', 'Plan assign karne me problem aayi.');
    } finally {
      setApplyingQuickPro(false);
    }
  };

  const formatSaveErrorToast = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('QR_IMAGE_TOO_LARGE')) {
      return 'UPI QR scanner image bahut badi hai. Chhoti QR photo upload karein.';
    }
    if (raw.includes('SITE_LOGO_TOO_LARGE')) {
      return 'Website logo bahut bada hai. Chhoti logo image upload karein.';
    }
    if (raw.includes('WATERMARK_LOGO_TOO_LARGE')) {
      return 'Watermark logo bahut bada hai. Chhoti logo image upload karein.';
    }
    if (raw.includes('CONFIG_DOC_TOO_LARGE') || raw.includes('exceeds the maximum')) {
      return 'Uploaded images ka total size zyada ho gaya hai. Ek image chhoti karein.';
    }
    if (raw.includes('permission') || raw.includes('PERMISSION_DENIED')) {
      let detailEmail = auth.currentUser?.email || '';
      let detailErr = '';
      try {
        const parsed = JSON.parse(raw) as { error?: string; authInfo?: { email?: string } };
        detailEmail = parsed.authInfo?.email || detailEmail;
        detailErr = parsed.error || '';
      } catch {
        detailErr = raw;
      }
      if (!isAdminUser(auth.currentUser)) {
        return `Admin permission error: Abhi (${detailEmail || 'signed-out'}) login hai — Admin Gmail se login karein.`;
      }
      return `Admin permission error (${detailEmail || 'unknown'}): ${detailErr || 'Admin Gmail se dobara login karke try karein.'}`;
    }
    return 'Settings save karne me problem aayi.';
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await saveAppConfig(draftConfig);
      const idToken = await auth.currentUser?.getIdToken().catch(() => '');
      fetch('/api/share-preview-refresh', {
        method: 'POST',
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      }).catch(() => {});
      setDirtyConfig(false);
      onNotify('success', 'Settings, Branding, Share Preview & Links live update ho gaye!');
    } catch (err) {
      onNotify('error', formatSaveErrorToast(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveUpiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await saveUpiConfig({
        upiId: draftConfig.upiId,
        upiMerchantName: draftConfig.upiMerchantName,
        upiQrUrl: draftConfig.upiQrUrl,
      });
      setDirtyConfig(false);
      onNotify('success', 'UPI ID, Merchant Name & QR Scanner live update ho gaye!');
    } catch (err) {
      onNotify('error', formatSaveErrorToast(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 640, 220000);
      setDraftConfig((c) => ({ ...c, upiQrUrl: dataUrl }));
      onNotify('info', 'UPI QR image ready — save dabakar live karein.');
    } catch {
      onNotify('error', 'QR upload failed.');
    }
    e.target.value = '';
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file);
    });

  const handleSiteLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      rawUploadsRef.current.logo = rawDataUrl;
      setCropModal({ mode: 'logo', imageSrc: rawDataUrl });
    } catch {
      onNotify('error', 'Website logo upload failed.');
    }
    e.target.value = '';
  };

  const openAdjustModal = (mode: CropModalMode) => {
    if (mode !== 'logo') return;
    const src = rawUploadsRef.current.logo || draftConfig.siteLogoUrl || '';
    if (!src) return;
    setCropModal({ mode: 'logo', imageSrc: src });
  };

  const handleWmLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 320, 140000);
      setDraftConfig((c) => ({ ...c, watermarkLogoUrl: dataUrl }));
      onNotify('info', 'Watermark logo ready — save dabakar live karein.');
    } catch {
      onNotify('error', 'Logo upload failed.');
    }
    e.target.value = '';
  };

  type FreeThemeSlotKey = 'freeTheme16x9' | 'freeTheme9x16' | 'freeThemePdf';

  const getFreeThemeSlot = (slotKey: FreeThemeSlotKey): AdminFreeThemeConfig => {
    const fallback =
      slotKey === 'freeTheme16x9'
        ? DEFAULT_FREE_THEME_16X9
        : slotKey === 'freeTheme9x16'
        ? DEFAULT_FREE_THEME_9X16
        : DEFAULT_FREE_THEME_PDF;
    return draftConfig[slotKey] || fallback;
  };

  const updateFreeThemeSlot = (
    slotKey: FreeThemeSlotKey,
    updater: (prev: AdminFreeThemeConfig) => AdminFreeThemeConfig
  ) => {
    setDraftConfig((c) => {
      const fallback =
        slotKey === 'freeTheme16x9'
          ? DEFAULT_FREE_THEME_16X9
          : slotKey === 'freeTheme9x16'
          ? DEFAULT_FREE_THEME_9X16
          : DEFAULT_FREE_THEME_PDF;
      const prev = c[slotKey] || fallback;
      return {
        ...c,
        [slotKey]: updater(prev),
      };
    });
  };

  const handleFreeThemeImageUpload = async (
    slotKey: FreeThemeSlotKey,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageDataUrl(file, 960, 90000);
      updateFreeThemeSlot(slotKey, (prev) => ({
        ...prev,
        mode: 'image',
        bgImageUrl: dataUrl,
      }));
      onNotify('info', 'Free Theme background image ready — Save dabakar live karein.');
    } catch {
      onNotify('error', 'Theme background image upload failed.');
    }
  };

  const resetPageForm = () => {
    setEditingPageId(null);
    setPageTitle('');
    setPageSlug('');
    setPageSummary('');
    setPageContent('');
    setPageExternalUrl('');
    setPageVisible(true);
    setPageOrder(pages.length + 1);
  };

  const startEditPage = (p: DynamicPage) => {
    setEditingPageId(p.id);
    setPageTitle(p.title);
    setPageSlug(p.slug);
    setPageSummary(p.summary || '');
    setPageContent(p.content);
    setPageExternalUrl(p.externalUrl || '');
    setPageVisible(p.visible);
    setPageOrder(p.order);
  };

  const handleSavePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageTitle.trim() || !pageContent.trim()) {
      onNotify('error', 'Page title aur content dono bharna zaroori hai.');
      return;
    }
    setSavingPage(true);
    try {
      const id = editingPageId || makeSafeId('page');
      const autoSlug =
        (pageSlug || pageTitle)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'page';
      await upsertDynamicPage(
        {
          id,
          title: pageTitle,
          slug: autoSlug,
          summary: pageSummary,
          content: pageContent,
          externalUrl: pageExternalUrl,
          visible: pageVisible,
          order: pageOrder,
        },
        !editingPageId
      );
      resetPageForm();
      onNotify('success', 'Page live publish ho gaya!');
    } catch {
      onNotify('error', 'Page save karne me error aaya.');
    } finally {
      setSavingPage(false);
    }
  };

  const handleTogglePageVisibility = async (p: DynamicPage) => {
    try {
      await upsertDynamicPage({ ...p, visible: !p.visible }, false);
      onNotify('info', `Page "${p.title}" ab ${!p.visible ? 'Visible' : 'Hidden'} hai.`);
    } catch {
      onNotify('error', 'Visibility update failed.');
    }
  };

  const handleDeletePage = async (id: string) => {
    try {
      await deleteDynamicPage(id);
      if (editingPageId === id) resetPageForm();
      onNotify('info', 'Page delete ho gaya.');
    } catch {
      onNotify('error', 'Page delete failed.');
    }
  };

  const siteName = (appConfig.siteName || '').trim() || 'QuizPatra';
  const siteLogoUrl = (appConfig.siteLogoUrl || '').trim();

  const navTabs: {
    id: AdminTab;
    label: string;
    heading: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: 'overview',
      label: 'Dashboard',
      heading: 'Dashboard & Analytics',
      icon: <LayoutGrid className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'users',
      label: 'Accounts',
      heading: 'Accounts & Pro/VVI Access',
      icon: <Crown className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'payments',
      label: 'Payments',
      heading: 'UPI Payment Requests',
      icon: <CreditCard className="w-4 h-4 shrink-0" />,
      badge: pendingPayments.length,
    },
    {
      id: 'branding',
      label: 'Site Branding',
      heading: 'Website Name, Logo & Footer Tagline',
      icon: <Sparkles className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'announcement',
      label: 'Notice Banner',
      heading: 'Top Website Announcement Notice',
      icon: <Megaphone className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'share',
      label: 'Share Preview',
      heading: 'WhatsApp & Social Link Share Card',
      icon: <Share2 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'studios',
      label: 'Studios Control',
      heading: '4 Website Categories (On/Off & Pro Locks)',
      icon: <Layers className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'aiLimits',
      label: 'AI & Free Limits',
      heading: 'AI Photo Scan & Daily Free Limits',
      icon: <SlidersHorizontal className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'freeThemes',
      label: 'Free Themes',
      heading: 'Free Plan Themes (16:9, 9:16 & PDF)',
      icon: <Palette className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'pricing',
      label: 'Plan Pricing',
      heading: 'Pro & VVI Plan Prices (INR)',
      icon: <Wallet className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'upi',
      label: 'UPI & QR Scanner',
      heading: 'UPI ID, Merchant Name & Payment QR',
      icon: <QrCode className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'watermark',
      label: 'Watermark',
      heading: 'Free Plan Watermark Customizer',
      icon: <Droplets className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'pages',
      label: 'Custom Pages',
      heading: 'Live Website Custom Pages',
      icon: <FileText className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'social',
      label: 'Social & Tutorial',
      heading: 'Social Channels, Tutorial Video & Contact Email',
      icon: <Globe className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'support',
      label: 'Support Tickets',
      heading: 'Creator Support Inbox',
      icon: <LifeBuoy className="w-4 h-4 shrink-0" />,
      badge: openTickets.length,
    },
    {
      id: 'maintenance',
      label: 'Maintenance',
      heading: 'Website Maintenance Mode Control',
      icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
    },
  ];

  const activeTabMeta = navTabs.find((t) => t.id === tab) || navTabs[0];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Top Dark Header + Horizontal Tab Strip */}
      <div className="bg-[#090E1A] border-b border-slate-800/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-4 space-y-5">
          {/* Brand Logo + Title + Compact Controls */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              {siteLogoUrl ? (
                <div className="w-10 h-10 rounded-lg bg-[#0F172A] border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={siteLogoUrl}
                    alt={siteName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-lg bg-[#064E4B] border border-teal-500/30 flex flex-col items-center justify-center shrink-0 shadow-inner">
                  <svg
                    viewBox="0 0 36 36"
                    className="w-7 h-7"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      d="M7 9.5C7 8.4 7.9 7.5 9 7.5H16.5V23.5H9C7.9 23.5 7 22.6 7 21.5V9.5Z"
                      stroke="#5EEAD4"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <path d="M10.5 12H14M10.5 15.5H14M10.5 19H13.5" stroke="#5EEAD4" strokeWidth="1.8" strokeLinecap="round" />
                    <path
                      d="M21 12.2C21 10.3 22.6 9 24.6 9C26.7 9 28 10.3 28 12.1C28 13.7 26.9 14.5 25.6 15.3C24.7 15.8 24.4 16.3 24.4 17.5V18"
                      stroke="#F97316"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                    />
                    <circle cx="24.4" cy="21.5" r="1.4" fill="#F97316" />
                  </svg>
                </div>
              )}

              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight truncate">
                {siteName} Admin
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBack}
                title="Back to Website"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#131C2E] hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white rounded-xl transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Site</span>
              </button>
              <button
                type="button"
                onClick={onLockAdmin}
                title="Lock Admin"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#131C2E] hover:bg-slate-800 border border-slate-800 text-amber-300 hover:text-amber-200 rounded-xl transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            </div>
          </div>

          {/* Horizontal Scrollable Single-Line Nav Tabs */}
          <nav
            aria-label="Admin sections"
            className="flex items-center gap-3 overflow-x-auto pb-1 no-scrollbar"
          >
            {navTabs.map((t) => {
              const isActive = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => scrollToSection(t.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#E11D48] text-white shadow-sm'
                      : 'text-slate-200 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <span className={isActive ? 'text-white' : 'text-slate-400'}>{t.icon}</span>
                  <span>{t.label}</span>
                  {typeof t.badge === 'number' && t.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full leading-none ${
                        isActive ? 'bg-white/20 text-white' : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Active Section Heading + Spinning Refresh Button */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="text-2xl font-extrabold text-white tracking-tight">
              {activeTabMeta.heading}
            </h2>
            {activeSectionRefreshedAt && (
              <span className="hidden sm:inline text-[11px] text-slate-400 font-mono-tabular">
                Updated {activeSectionRefreshedAt}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={activeSectionBusy}
            onClick={() => handleRefreshSection(tab)}
            title={
              activeSectionRefreshedAt
                ? `Last refreshed: ${activeSectionRefreshedAt}`
                : 'Refresh data'
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#0F172A] hover:bg-[#162036] border border-slate-700/80 hover:border-slate-500 text-slate-100 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-75"
          >
            <RefreshCw
              className={`w-4 h-4 transition-transform ${
                activeSectionBusy ? 'animate-spin text-rose-400' : 'text-slate-200'
              }`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {/* ALL SECTIONS IN ONE SINGLE HORIZONTAL LEFT-TO-RIGHT SCROLLABLE TRACK */}
        <div
          ref={sectionsTrackRef}
          onScroll={handleTrackScroll}
          className="flex flex-row flex-nowrap overflow-x-auto snap-x snap-mandatory gap-6 pb-4 scroll-smooth items-start"
        >
          {/* SECTION 1: DASHBOARD (ANALYTICS OVERVIEW & GRAPHS) */}
          <section
            ref={(el) => {
              sectionRefs.current.overview = el;
            }}
            className="w-full shrink-0 snap-start space-y-5"
          >
            <AdminAnalyticsCharts
              stats={stats}
              payments={payments}
              users={users}
              tickets={tickets}
              nowMs={nowMs}
            />
          </section>

          {/* SECTION 2: ACCOUNT (USERS & PLANS DIRECTORY) */}
          <section
            ref={(el) => {
              sectionRefs.current.users = el;
            }}
            className="w-full shrink-0 snap-start space-y-5"
          >
            <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white">
                    Registered Accounts ({users.length})
                  </h3>
                  <p className="text-xs text-slate-400">
                    Users sign in via Google Sign-In (passwords remain encrypted by Firebase Auth).
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search Gmail, name, phone..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              {/* Quick Add / Activate Pro Plan Bar */}
              <form
                onSubmit={handleQuickAssignProPlan}
                className="px-5 py-3.5 bg-[#0B1220] border-b border-slate-800/90 flex flex-wrap items-end gap-3"
              >
                <div className="flex-1 min-w-[210px]">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Add / Activate Pro Plan (Registered Gmail)
                  </label>
                  <input
                    type="email"
                    list="registered-gmails-list"
                    value={quickProEmail}
                    onChange={(e) => setQuickProEmail(e.target.value)}
                    placeholder="teacher@gmail.com type ya select karein..."
                    className="w-full px-3 py-2 text-xs bg-[#131C2E] border border-slate-700 focus:border-rose-500 outline-none rounded-xl text-white placeholder:text-slate-500"
                  />
                  <datalist id="registered-gmails-list">
                    {users.map((u) => (
                      <option key={u.uid} value={u.email}>
                        {u.displayName}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div className="w-full sm:w-48">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Select Pro Plan
                  </label>
                  <select
                    value={quickProPlan}
                    onChange={(e) => setQuickProPlan(e.target.value as PlanId)}
                    className="w-full px-3 py-2 text-xs bg-[#131C2E] border border-slate-700 rounded-xl text-white"
                  >
                    {(Object.keys(PLAN_META) as PaidPlanId[]).map((pid) => (
                      <option key={pid} value={pid}>
                        {PLAN_META[pid].label} (₹{getPlanPrice(appConfig, pid)})
                      </option>
                    ))}
                    <option value="free">Free (Revoke Pro)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={applyingQuickPro}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors whitespace-nowrap"
                >
                  <Crown className="w-3.5 h-3.5" />
                  {applyingQuickPro ? 'Applying...' : 'Activate Plan'}
                </button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B1220] text-slate-200 border-b border-slate-800/90">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Gmail ID &amp; Name</th>
                      <th className="py-3 px-4 font-semibold">Joined</th>
                      <th className="py-3 px-4 font-semibold">Last Login</th>
                      <th className="py-3 px-4 font-semibold">Active Plan &amp; Expiry</th>
                      <th className="py-3 px-4 font-semibold text-right">Grant / Change Plan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredUsers.map((u) => {
                      const active = isPlanActive(u, nowMs);
                      const hasExpiredPaidPlan = !active && u.planId !== 'free' && u.planExpiryMs > 0;
                      return (
                        <tr key={u.uid} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-white">{u.email}</div>
                            <div className="text-[11px] text-slate-400">
                              {u.displayName} {u.phone ? `· ${u.phone}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-400 font-mono-tabular">
                            {formatDateTime(u.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-slate-400 font-mono-tabular">
                            {formatDateTime(u.lastLoginAt)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`font-semibold ${
                                active ? 'text-emerald-400' : 'text-slate-400'
                              }`}
                            >
                              {active ? `${u.planId.toUpperCase()} (Active)` : 'FREE'}
                            </span>
                            {active ? (
                              <div className="text-[11px] text-slate-400 font-mono-tabular">
                                Expires: {formatDateTime(u.planExpiryMs)}
                              </div>
                            ) : hasExpiredPaidPlan ? (
                              <div className="text-[11px] text-amber-400/80 font-mono-tabular">
                                Expired ({u.planId.toUpperCase()}): {formatDateTime(u.planExpiryMs)}
                              </div>
                            ) : null}
                            <div className="text-[11px] font-mono-tabular mt-0.5 text-indigo-300">
                              VVI Credits: {getUserVviCredits(u)}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right space-y-1.5">
                            <select
                              value={active ? u.planId : 'free'}
                              onChange={(e) => handleManualPlanChange(u.uid, e.target.value as PlanId)}
                              className="px-2.5 py-1.5 text-xs bg-[#0B1220] border border-slate-700 rounded-lg text-white"
                            >
                              <option value="free">Free (Revoke Pro)</option>
                              {(Object.keys(PLAN_META) as PaidPlanId[]).map((pid) => (
                                <option key={pid} value={pid}>
                                  Grant {PLAN_META[pid].label}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleManualVviCreditAction(u.uid, u.email, { mode: 'add', value: 1 })
                                }
                                className="px-2 py-1 text-[10px] font-semibold bg-indigo-600/25 hover:bg-indigo-600/45 border border-indigo-500/40 text-indigo-200 rounded"
                              >
                                +1 VVI
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleManualVviCreditAction(u.uid, u.email, { mode: 'add', value: 6 })
                                }
                                className="px-2 py-1 text-[10px] font-semibold bg-emerald-600/25 hover:bg-emerald-600/45 border border-emerald-500/40 text-emerald-200 rounded"
                              >
                                +6 VVI
                              </button>
                              {getUserVviCredits(u) > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleManualVviCreditAction(u.uid, u.email, { mode: 'set', value: 0 })
                                  }
                                  className="px-2 py-1 text-[10px] font-semibold bg-rose-600/20 hover:bg-rose-600/40 border border-rose-500/40 text-rose-200 rounded"
                                >
                                  0
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* SECTION 3: PAYMENT (PAYMENT APPROVALS) */}
          <section
            ref={(el) => {
              sectionRefs.current.payments = el;
            }}
            className="w-full shrink-0 snap-start space-y-5"
          >
            <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800/90 flex items-center justify-between">
                <h3 className="text-base font-bold text-white">
                  UPI Payment Requests ({payments.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0B1220] text-slate-200 border-b border-slate-800/90">
                    <tr>
                      <th className="py-3 px-4 font-semibold">User Gmail</th>
                      <th className="py-3 px-4 font-semibold">Plan</th>
                      <th className="py-3 px-4 font-semibold text-right">Amount</th>
                      <th className="py-3 px-4 font-semibold">UTR / Ref ID</th>
                      <th className="py-3 px-4 font-semibold">Submitted</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-sm text-slate-400">
                          Abhi koi UPI payment request nahi aayi hai.
                        </td>
                      </tr>
                    ) : (
                      payments.map((req) => (
                        <tr key={req.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-white">{req.userEmail}</div>
                            <div className="text-[11px] text-slate-400">
                              {req.userName} {req.phone ? `· ${req.phone}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-200">{req.planLabel}</td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-white">
                            ₹{req.amount}
                          </td>
                          <td className="py-3 px-4 font-mono text-rose-300">{req.utrNumber}</td>
                          <td className="py-3 px-4 text-slate-400 font-mono-tabular">
                            {formatDateTime(req.createdAt)}
                          </td>
                          <td className="py-3 px-4 font-semibold">
                            <span
                              className={
                                req.status === 'approved'
                                  ? 'text-emerald-400'
                                  : req.status === 'rejected'
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }
                            >
                              {req.status.toUpperCase()}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {req.status === 'pending' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleApprove(req)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReject(req)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* SECTION 4: SITE BRANDING (NAME, LOGO & FOOTER TAGLINE) */}
          <section
            ref={(el) => {
              sectionRefs.current.branding = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form onSubmit={handleSaveConfig} className="space-y-6">
              <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Website Name, Header Logo &amp; Footer Tagline
                    </h3>
                    <p className="text-xs text-slate-400">
                      Header me dikhne wala website naam, logo aur neeche footer tagline yahan se badlein.
                    </p>
                  </div>

                  {/* Live Header Preview */}
                  <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0B1220] border border-slate-800">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Preview:
                    </span>
                    {draftConfig.siteLogoUrl && (
                      <img
                        src={draftConfig.siteLogoUrl}
                        alt={draftConfig.siteName || 'Website Logo'}
                        referrerPolicy="no-referrer"
                        className="h-7 w-auto max-w-[100px] object-contain rounded"
                      />
                    )}
                    <span className="text-sm font-extrabold tracking-tight text-white">
                      {(draftConfig.siteName || '').trim() || 'QuizPatra'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Website Name
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={draftConfig.siteName ?? ''}
                      onChange={(e) => setDraftConfig((c) => ({ ...c, siteName: e.target.value }))}
                      placeholder="e.g. QuizPatra"
                      className="w-full px-3.5 py-2.5 text-sm font-semibold bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Footer Tagline (Website Footer text)
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={draftConfig.footerTagline ?? ''}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, footerTagline: e.target.value }))
                      }
                      placeholder="Free MCQ Video, Shorts & Hindi PDF Studio for Educators"
                      className="w-full px-3.5 py-2.5 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Website Logo (Upload PNG/JPG ya URL dalein)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => siteLogoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1220] border border-slate-700 rounded-xl text-slate-200 hover:border-rose-500"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {draftConfig.siteLogoUrl ? 'Change Website Logo' : 'Upload Website Logo'}
                      </button>
                      {draftConfig.siteLogoUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => openAdjustModal('logo')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0B1220] border border-emerald-600/60 text-emerald-300 hover:border-emerald-400 rounded-xl cursor-pointer"
                          >
                            <Crop className="w-3.5 h-3.5" />
                            Zoom / Move
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              rawUploadsRef.current.logo = undefined;
                              setDraftConfig((c) => ({ ...c, siteLogoUrl: '' }));
                            }}
                            className="px-2.5 py-2 text-xs font-medium text-rose-400 hover:underline cursor-pointer"
                          >
                            Remove Logo
                          </button>
                        </>
                      )}
                      <input
                        ref={siteLogoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleSiteLogoUpload}
                        className="hidden"
                      />
                    </div>
                    <input
                      type="text"
                      value={
                        draftConfig.siteLogoUrl?.startsWith('data:')
                          ? ''
                          : draftConfig.siteLogoUrl || ''
                      }
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, siteLogoUrl: e.target.value }))
                      }
                      placeholder={
                        draftConfig.siteLogoUrl?.startsWith('data:')
                          ? 'Uploaded logo ready (ya naya HTTPS URL paste karein)'
                          : 'Optional Logo URL (https://...)'
                      }
                      className="w-full px-3.5 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>
                </div>

                <div className="pt-3 flex justify-end border-t border-slate-800">
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    {savingConfig ? 'Saving...' : 'Save Site Branding'}
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* SECTION 5: TOP ANNOUNCEMENT NOTICE BAR */}
          <section
            ref={(el) => {
              sectionRefs.current.announcement = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-amber-400" />
                  Top Announcement Notice Banner
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Website header ke bilkul neeche dikhne wali live offer ya important notice patti yahan se chalayein ya hatayein.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-300">
                  Notice Text (Khali chhodne par banner band rahega)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={240}
                    value={draftConfig.announcementText || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, announcementText: e.target.value }))
                    }
                    placeholder="e.g. Board VVI 2027 Pro Offer: ₹29 me 1 Subject!"
                    className="flex-1 min-w-[220px] px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                  />
                  {draftConfig.announcementText && (
                    <button
                      type="button"
                      onClick={() => setDraftConfig((c) => ({ ...c, announcementText: '' }))}
                      className="px-3 py-2.5 text-xs font-semibold bg-[#0B1220] border border-slate-700 hover:border-rose-500 text-rose-400 rounded-xl"
                    >
                      Clear Notice
                    </button>
                  )}
                </div>

                {/* Live Notice Strip Preview */}
                <div className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                    Live Banner Preview:
                  </span>
                  {(draftConfig.announcementText || '').trim() ? (
                    <div className="bg-indigo-600 text-white text-xs font-medium text-center px-4 py-2 rounded-lg">
                      {draftConfig.announcementText}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic">
                      Notice khali hai — abhi website par koi announcement strip nahi dikhegi.
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Notice Banner'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 6: WHATSAPP & SOCIAL SHARE PREVIEW */}
          <section
            ref={(el) => {
              sectionRefs.current.share = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-emerald-400" />
                    WhatsApp &amp; Social Share Preview
                  </h3>
                  <p className="text-xs text-slate-400">
                    WhatsApp aur social media par link share karne par fixed <span className="font-mono text-emerald-300">og-image.jpg</span> (1200×630) aur neeche diya gaya Title / Description dikhega.
                  </p>
                </div>
                <span className="text-[11px] font-mono-tabular px-2.5 py-1 rounded-lg bg-[#0B1220] border border-slate-800 text-slate-300">
                  16:9 · 1200×630 px
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-7 space-y-2.5">
                  <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                    WhatsApp Share Card Preview (public/og-image.jpg)
                  </span>

                  <div className="rounded-2xl overflow-hidden border border-slate-700/80 bg-[#0B1220] shadow-lg">
                    <div className="relative w-full aspect-[1200/630] bg-slate-950 flex items-center justify-center overflow-hidden">
                      <img
                        src="/og-image.jpg"
                        alt="QuizPatra 1200x630 Share Preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-3.5 bg-[#111B2E] border-t border-slate-800 space-y-1">
                      <p className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold">
                        quizpatra.onrender.com
                      </p>
                      <p className="text-sm font-bold text-white line-clamp-1">
                        {(draftConfig.shareTitle ?? DEFAULT_SHARE_TITLE).trim() || DEFAULT_SHARE_TITLE}
                      </p>
                      <p className="text-xs text-slate-300 line-clamp-2">
                        {(draftConfig.shareDescription ?? DEFAULT_SHARE_DESCRIPTION).trim() ||
                          DEFAULT_SHARE_DESCRIPTION}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                      1. Share Title
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={draftConfig.shareTitle ?? DEFAULT_SHARE_TITLE}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, shareTitle: e.target.value }))
                      }
                      placeholder={DEFAULT_SHARE_TITLE}
                      className="w-full px-3.5 py-2.5 text-sm font-semibold bg-[#0B1220] border border-slate-800 focus:border-emerald-500 outline-none rounded-xl text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                      2. Share Description
                    </label>
                    <textarea
                      rows={4}
                      maxLength={320}
                      value={draftConfig.shareDescription ?? DEFAULT_SHARE_DESCRIPTION}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, shareDescription: e.target.value }))
                      }
                      placeholder={DEFAULT_SHARE_DESCRIPTION}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-800 focus:border-emerald-500 outline-none rounded-xl text-white resize-none"
                    />
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Share image hamesha static <span className="font-mono text-slate-300">og-image.jpg</span> file se aati hai taaki WhatsApp crawler use bina rukawat ke dikha sake.
                  </p>
                </div>
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Share Preview'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 7: STUDIOS ON/OFF & PRO FEATURE LOCKS */}
          <section
            ref={(el) => {
              sectionRefs.current.studios = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form onSubmit={handleSaveConfig} className="space-y-5">
              {/* 4 Separate Studio Control Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. MCQ / Quiz Studio */}
                <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">1. MCQ / Quiz Studio</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        draftConfig.mcqStudioEnabled !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {draftConfig.mcqStudioEnabled !== false ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer text-xs">
                    <div>
                      <div className="font-semibold text-white">MCQ / Quiz Section Chalu Rakhein</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Website menu aur tab bar me MCQ Video &amp; PDF Studio dikhayein.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draftConfig.mcqStudioEnabled !== false}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, mcqStudioEnabled: e.target.checked }))
                      }
                      className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                    />
                  </label>
                </div>

                {/* 2. Theory & Notes Studio */}
                <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">2. Theory &amp; Notes Studio</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        draftConfig.notesStudioEnabled !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {draftConfig.notesStudioEnabled !== false ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">Theory &amp; Notes Section Chalu</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Long-answer notes aur topic slides studio ko website par dikhayein.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftConfig.notesStudioEnabled !== false}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, notesStudioEnabled: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">Notes PDF Download: Pro Only</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          ON karne par Theory &amp; Notes PDF download sirf Pro Plan users ke liye khulega.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(draftConfig.notesPdfProOnly)}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, notesPdfProOnly: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* 3. PDF Studio */}
                <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">3. Easy All-Subject PDF Studio</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        draftConfig.pdfStudioEnabled !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {draftConfig.pdfStudioEnabled !== false ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">PDF Studio Section Chalu</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          A4 DTP Question Paper &amp; Study Material PDF Studio ko website par dikhayein.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftConfig.pdfStudioEnabled !== false}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, pdfStudioEnabled: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">PDF Studio Download: Pro Only</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          ON karne par Vector A4 PDF download sirf Pro Plan users kar payenge.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(draftConfig.pdfStudioProOnly)}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, pdfStudioProOnly: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* 4. Board VVI / PYQ */}
                <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">4. Board VVI / PYQ Studio</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        draftConfig.vviStudioEnabled !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {draftConfig.vviStudioEnabled !== false ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">Board VVI / PYQ Section Chalu</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Bihar Board &amp; CBSE 85%+ VVI Question Bank section ko website par dikhayein.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftConfig.vviStudioEnabled !== false}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, vviStudioEnabled: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                    <label className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="font-semibold text-white">Board VVI: Pro Plan / Credit Lock</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          ON rehne par sirf ₹29 / ₹99 VVI Credit wale users hi VVI generate kar payenge.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftConfig.vviProRequired !== false}
                        onChange={(e) =>
                          setDraftConfig((c) => ({ ...c, vviProRequired: e.target.checked }))
                        }
                        className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl px-5 py-3.5 flex justify-end">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Studio Controls'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 8: AI PHOTO SCAN & DAILY FREE LIMITS */}
          <section
            ref={(el) => {
              sectionRefs.current.aiLimits = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
                  AI Photo Scan &amp; Free Plan Daily Limits
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Copy/book photo scan AI aur Free users ki daily AI Scan + Free Daily PDF Pages limit yahan se set karein.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <label className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="font-semibold text-white">Photo Scan AI (Copy/Book)</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Photo upload / AI scan feature sabhi studios me chalu ya band karein.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftConfig.aiPhotoScanEnabled !== false}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, aiPhotoScanEnabled: e.target.checked }))
                    }
                    className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                  />
                </label>

                <label className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="font-semibold text-white">Photo Scan: Pro Plan Only</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      ON karne par Photo Scan sirf Pro Plan users use kar payenge.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(draftConfig.aiPhotoProOnly)}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, aiPhotoProOnly: e.target.checked }))
                    }
                    className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                  />
                </label>

                <div className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-2">
                  <label className="block font-semibold text-white">
                    Free Daily AI / Photo Scan Limit
                  </label>
                  <p className="text-[11px] text-slate-400">
                    Free users ek din me kitni baar photo/AI scan kar sakte hain (Pro = Unlimited).
                  </p>
                  <div className="flex items-center gap-2.5 pt-1">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={Number(draftConfig.aiPhotoFreeDailyLimit || 5)}
                      onChange={(e) =>
                        setDraftConfig((c) => ({
                          ...c,
                          aiPhotoFreeDailyLimit: Math.max(
                            1,
                            Math.min(100, Number(e.target.value) || 5)
                          ),
                        }))
                      }
                      className="w-24 px-3 py-2 text-sm font-mono-tabular bg-[#131C2E] border border-slate-700 rounded-xl text-white"
                    />
                    <span className="text-xs text-slate-300">scans / day</span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-2">
                  <label className="block font-semibold text-white">
                    Free Daily PDF Pages Limit (MCQ, Notes &amp; PDF Studio)
                  </label>
                  <p className="text-[11px] text-slate-400">
                    Free Plan me daily kitne PDF pages download free rahenge (Default: 3 pages/day).
                  </p>
                  <div className="flex items-center gap-2.5 pt-1">
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={Number(draftConfig.freePdfDailyPageLimit ?? 3)}
                      onChange={(e) =>
                        setDraftConfig((c) => ({
                          ...c,
                          freePdfDailyPageLimit: Math.max(
                            1,
                            Math.min(50, Number(e.target.value) || 3)
                          ),
                        }))
                      }
                      className="w-24 px-3 py-2 text-sm font-mono-tabular bg-[#131C2E] border border-slate-700 rounded-xl text-white"
                    />
                    <span className="text-xs text-slate-300">pages / day (Pro = Unlimited)</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save AI & Daily Limits'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 6: FREE PLAN THEMES (16:9 VIDEO, 9:16 VIDEO, PDF) */}
          <section
            ref={(el) => {
              sectionRefs.current.freeThemes = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Palette className="w-4 h-4 text-rose-400" />
                  Free Plan Themes Control (3 Options: 16:9 Video, 9:16 Video &amp; PDF)
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Yahan jo theme, custom color ya image aap set karenge, Free Plan users ka Video aur PDF usi par banega.
                  PDF wala theme MCQ / Quiz PDF, Theory &amp; Notes PDF aur PDF Studio teeno par apply hoga.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {(
                  [
                    {
                      slotKey: 'freeTheme16x9' as FreeThemeSlotKey,
                      title: '1. 16:9 Video Theme (YouTube)',
                      desc: 'MCQ / Quiz aur Theory & Notes ke 16:9 Free videos me chalega.',
                      isPdf: false,
                      aspectBadge: '16:9 Landscape',
                      inputRef: freeTheme16x9Ref,
                    },
                    {
                      slotKey: 'freeTheme9x16' as FreeThemeSlotKey,
                      title: '2. 9:16 Video Theme (Shorts / Reels)',
                      desc: 'MCQ / Quiz aur Theory & Notes ke 9:16 Free Shorts/Reels me chalega.',
                      isPdf: false,
                      aspectBadge: '9:16 Vertical',
                      inputRef: freeTheme9x16Ref,
                    },
                    {
                      slotKey: 'freeThemePdf' as FreeThemeSlotKey,
                      title: '3. PDF Theme (MCQ, Notes & PDF Studio)',
                      desc: 'PDF Studio, MCQ / Quiz PDF aur Theory & Notes PDF teeno par chalega.',
                      isPdf: true,
                      aspectBadge: 'A4 Vector PDF',
                      inputRef: freeThemePdfRef,
                    },
                  ] as const
                ).map((item) => {
                  const slot = getFreeThemeSlot(item.slotKey);
                  const mode = slot.mode || 'preset';
                  const selectedPreset =
                    THEME_PRESETS.find((t) => t.id === slot.presetId) || THEME_PRESETS[0];
                  const customBrand = slot.customBrandTheme || {
                    accentColor: '#7C3AED',
                    bgColor: item.isPdf ? '#F5F3FF' : '#0F172A',
                    isDarkSurface: !item.isPdf,
                  };
                  const overlayOpacity = Math.max(
                    0,
                    Math.min(90, Number(slot.bgOverlayOpacity ?? (item.isPdf ? 70 : 52)))
                  );

                  // Mini Live Preview Styling
                  const slidePreview = resolveSlideCustomTheme(customBrand);
                  const pdfPalette = resolveA4Palette(
                    mode === 'custom-brand' ? 'custom-brand' : selectedPreset.id,
                    customBrand
                  );

                  const previewBgStyle: React.CSSProperties = item.isPdf
                    ? {
                        backgroundColor: '#FFFFFF',
                        color: '#0F172A',
                      }
                    : mode === 'custom-brand'
                    ? {
                        background: `linear-gradient(135deg, ${slidePreview.bgColor}, ${slidePreview.bgGradientEnd})`,
                        color: slidePreview.textColor,
                      }
                    : mode === 'image'
                    ? {
                        backgroundColor: slot.isDarkSurface !== false ? '#0F172A' : '#F8FAFC',
                        color: slot.isDarkSurface !== false ? '#F8FAFC' : '#0F172A',
                      }
                    : {
                        background: `linear-gradient(135deg, ${selectedPreset.bgColor}, ${selectedPreset.bgGradientEnd})`,
                        color: selectedPreset.textColor,
                      };

                  const previewAccent = item.isPdf
                    ? pdfPalette.accent
                    : mode === 'custom-brand'
                    ? slidePreview.accentColor
                    : selectedPreset.accentColor;

                  return (
                    <div
                      key={item.slotKey}
                      className="rounded-2xl bg-[#0B1220] border border-slate-800 p-4 flex flex-col justify-between gap-3.5"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-bold text-white">{item.title}</h4>
                            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                              {item.desc}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
                            {item.aspectBadge}
                          </span>
                        </div>

                        {/* Live Compact Preview */}
                        <div className="rounded-xl border border-slate-700/80 bg-[#070B14] p-2.5 flex items-center justify-center">
                          <div
                            className={`relative rounded-lg overflow-hidden shadow-md border border-white/10 flex flex-col justify-between p-2.5 ${
                              item.slotKey === 'freeTheme16x9'
                                ? 'w-full aspect-video max-h-[128px]'
                                : item.slotKey === 'freeTheme9x16'
                                ? 'w-[86px] aspect-[9/16]'
                                : 'w-[106px] aspect-[210/297]'
                            }`}
                            style={previewBgStyle}
                          >
                            {mode === 'image' && slot.bgImageUrl && (
                              <>
                                <img
                                  src={slot.bgImageUrl}
                                  alt=""
                                  className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                                />
                                <div
                                  className="pointer-events-none absolute inset-0"
                                  style={{
                                    backgroundColor: item.isPdf
                                      ? '#FFFFFF'
                                      : slot.isDarkSurface !== false
                                      ? '#000000'
                                      : '#FFFFFF',
                                    opacity: overlayOpacity / 100,
                                  }}
                                />
                              </>
                            )}
                            <div className="relative z-10 flex items-center justify-between gap-1">
                              <span
                                className="px-1.5 py-0.5 rounded text-[8px] font-bold text-white truncate"
                                style={{ backgroundColor: previewAccent }}
                              >
                                {item.isPdf ? 'FREE PDF' : 'FREE'}
                              </span>
                              <span
                                className="h-1.5 w-8 rounded-full opacity-70"
                                style={{ backgroundColor: previewAccent }}
                              />
                            </div>
                            <div className="relative z-10 space-y-1 my-auto">
                              <div className="text-[9px] font-bold leading-tight truncate">
                                Sample Question / Notes
                              </div>
                              <div
                                className="h-2 w-full rounded opacity-25"
                                style={{ backgroundColor: previewAccent }}
                              />
                              <div
                                className="h-2 w-3/4 rounded opacity-20"
                                style={{ backgroundColor: previewAccent }}
                              />
                            </div>
                            <div className="relative z-10 text-[8px] opacity-70 truncate">
                              {mode === 'preset'
                                ? selectedPreset.name
                                : mode === 'custom-brand'
                                ? 'Custom Color'
                                : slot.bgImageUrl
                                ? 'Custom Image'
                                : 'No Image'}
                            </div>
                          </div>
                        </div>

                        {/* 3 Mode Selector */}
                        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#131C2E] border border-slate-800 text-[11px] font-semibold">
                          {(
                            [
                              { id: 'preset', label: 'Preset' },
                              { id: 'custom-brand', label: 'Custom Color' },
                              { id: 'image', label: 'Image' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                updateFreeThemeSlot(item.slotKey, (prev) => ({
                                  ...prev,
                                  mode: m.id,
                                }))
                              }
                              className={`py-1.5 rounded-lg transition-colors ${
                                mode === m.id
                                  ? 'bg-[#E11D48] text-white shadow-sm'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {/* Mode Controls */}
                        {mode === 'preset' && (
                          <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                            {THEME_PRESETS.map((preset) => {
                              const active = slot.presetId === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() =>
                                    updateFreeThemeSlot(item.slotKey, (prev) => ({
                                      ...prev,
                                      mode: 'preset',
                                      presetId: preset.id,
                                    }))
                                  }
                                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-[11px] transition-colors ${
                                    active
                                      ? 'border-rose-500 bg-rose-500/15 text-white font-semibold'
                                      : 'border-slate-800 bg-[#131C2E] text-slate-300 hover:border-slate-600'
                                  }`}
                                >
                                  <span
                                    className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                                    style={{
                                      background: `linear-gradient(135deg, ${preset.bgColor}, ${preset.accentColor})`,
                                    }}
                                  />
                                  <span className="truncate">{preset.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {mode === 'custom-brand' && (
                          <div className="space-y-3 p-3 rounded-xl bg-[#131C2E] border border-slate-800 text-xs">
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[11px] text-slate-300 mb-1">
                                  Accent Color
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="color"
                                    value={customBrand.accentColor}
                                    onChange={(e) =>
                                      updateFreeThemeSlot(item.slotKey, (prev) => ({
                                        ...prev,
                                        mode: 'custom-brand',
                                        customBrandTheme: {
                                          ...(prev.customBrandTheme || customBrand),
                                          accentColor: e.target.value.toUpperCase(),
                                        },
                                      }))
                                    }
                                    className="w-8 h-8 rounded cursor-pointer bg-transparent border-0"
                                  />
                                  <span className="font-mono text-[11px] text-slate-300">
                                    {customBrand.accentColor}
                                  </span>
                                </div>
                              </div>

                              <div>
                                <label className="block text-[11px] text-slate-300 mb-1">
                                  {item.isPdf ? 'Tint / Soft Color' : 'Background Color'}
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="color"
                                    value={customBrand.bgColor}
                                    onChange={(e) =>
                                      updateFreeThemeSlot(item.slotKey, (prev) => ({
                                        ...prev,
                                        mode: 'custom-brand',
                                        customBrandTheme: {
                                          ...(prev.customBrandTheme || customBrand),
                                          bgColor: e.target.value.toUpperCase(),
                                        },
                                      }))
                                    }
                                    className="w-8 h-8 rounded cursor-pointer bg-transparent border-0"
                                  />
                                  <span className="font-mono text-[11px] text-slate-300">
                                    {customBrand.bgColor}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {!item.isPdf && (
                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                                <span className="text-[11px] text-slate-300">Slide Text Style:</span>
                                <div className="flex gap-1.5">
                                  {[
                                    { label: 'Dark BG', isDark: true, bg: '#0F172A' },
                                    { label: 'Light BG', isDark: false, bg: '#F8FAFC' },
                                  ].map((surf) => (
                                    <button
                                      key={surf.label}
                                      type="button"
                                      onClick={() =>
                                        updateFreeThemeSlot(item.slotKey, (prev) => ({
                                          ...prev,
                                          mode: 'custom-brand',
                                          customBrandTheme: {
                                            ...(prev.customBrandTheme || customBrand),
                                            isDarkSurface: surf.isDark,
                                            bgColor: surf.bg,
                                          },
                                        }))
                                      }
                                      className={`px-2.5 py-1 rounded-md text-[10px] font-semibold border ${
                                        Boolean(customBrand.isDarkSurface) === surf.isDark
                                          ? 'bg-indigo-600 border-indigo-500 text-white'
                                          : 'border-slate-700 text-slate-300'
                                      }`}
                                    >
                                      {surf.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {mode === 'image' && (
                          <div className="space-y-3 p-3 rounded-xl bg-[#131C2E] border border-slate-800 text-xs">
                            <input
                              ref={item.inputRef}
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleFreeThemeImageUpload(item.slotKey, e)}
                              className="hidden"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => item.inputRef.current?.click()}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1220] border border-slate-700 hover:border-rose-500 rounded-lg text-slate-200"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                {slot.bgImageUrl ? 'Change Image' : 'Upload Image'}
                              </button>
                              {slot.bgImageUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateFreeThemeSlot(item.slotKey, (prev) => ({
                                      ...prev,
                                      bgImageUrl: '',
                                    }))
                                  }
                                  className="text-[11px] text-rose-400 hover:underline"
                                >
                                  Remove Image
                                </button>
                              )}
                            </div>

                            <div>
                              <label className="block text-[11px] text-slate-300 mb-1">
                                {item.isPdf
                                  ? `White Readability Veil: ${overlayOpacity}%`
                                  : `Overlay Opacity: ${overlayOpacity}%`}
                              </label>
                              <input
                                type="range"
                                min={0}
                                max={90}
                                value={overlayOpacity}
                                onChange={(e) =>
                                  updateFreeThemeSlot(item.slotKey, (prev) => ({
                                    ...prev,
                                    mode: 'image',
                                    bgOverlayOpacity: Number(e.target.value),
                                  }))
                                }
                                className="w-full accent-rose-600"
                              />
                            </div>

                            {!item.isPdf && (
                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                                <span className="text-[11px] text-slate-300">Text &amp; Card Mode:</span>
                                <div className="flex gap-1.5">
                                  {[
                                    { label: 'Dark Overlay', isDark: true },
                                    { label: 'Light Overlay', isDark: false },
                                  ].map((surf) => (
                                    <button
                                      key={surf.label}
                                      type="button"
                                      onClick={() =>
                                        updateFreeThemeSlot(item.slotKey, (prev) => ({
                                          ...prev,
                                          mode: 'image',
                                          isDarkSurface: surf.isDark,
                                        }))
                                      }
                                      className={`px-2.5 py-1 rounded-md text-[10px] font-semibold border ${
                                        (slot.isDarkSurface !== false) === surf.isDark
                                          ? 'bg-indigo-600 border-indigo-500 text-white'
                                          : 'border-slate-700 text-slate-300'
                                      }`}
                                    >
                                      {surf.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            <p className="text-[10px] text-slate-400">
                              {item.isPdf
                                ? 'Accent Color Preset ke according rahega aur image par clean white readability veil lagega.'
                                : 'Image automatic compress hokar sabhi Free users ke Video preview/export par apply hogi.'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Free Plan Themes'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 10: PRO & VVI PLAN PRICING (INR) */}
          <section
            ref={(el) => {
              sectionRefs.current.pricing = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-400" />
                  Paid Plan Prices (INR)
                </h3>
                <p className="text-xs text-slate-400">
                  Sabhi Studio Pro Plans aur Board VVI / PYQ Subject Packs ka daam (₹) yahan se set karein.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {[
                  { key: 'plan1DayPrice', label: '1 Day Pro (₹)', fallback: 15 },
                  { key: 'plan7DaysPrice', label: '7 Days Pro (₹)', fallback: 79 },
                  { key: 'plan1MonthPrice', label: '1 Month Pro (₹)', fallback: 199 },
                  { key: 'plan6MonthsPrice', label: '6 Months Pro (₹)', fallback: 999 },
                  { key: 'plan1YearPrice', label: '1 Year Pro (₹)', fallback: 1799 },
                  { key: 'planVvi1Price', label: 'Board VVI 1 Subject (₹)', fallback: 29 },
                  { key: 'planVvi6Price', label: 'Board VVI 5+1 Free (₹)', fallback: 99 },
                ].map((item) => (
                  <div key={item.key}>
                    <label className="block text-xs text-slate-300 mb-1">{item.label}</label>
                    <input
                      type="number"
                      min={1}
                      value={Number(draftConfig[item.key as keyof AppConfig] ?? item.fallback)}
                      onChange={(e) =>
                        setDraftConfig((c) => ({ ...c, [item.key]: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                    />
                  </div>
                ))}
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Plan Prices'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 11: UPI ID & QR SCANNER */}
          <section
            ref={(el) => {
              sectionRefs.current.upi = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveUpiConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-emerald-400" />
                  UPI ID, Merchant Name &amp; Payment QR Scanner
                </h3>
                <p className="text-xs text-slate-400">
                  Plans &amp; Pricing page par users ko dikhne wala UPI ID, Payee Name aur QR Code yahan se update karein.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">UPI ID</label>
                  <input
                    type="text"
                    value={draftConfig.upiId}
                    onChange={(e) => setDraftConfig((c) => ({ ...c, upiId: e.target.value }))}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Payee / Merchant Name
                  </label>
                  <input
                    type="text"
                    value={draftConfig.upiMerchantName}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, upiMerchantName: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-[#0B1220] border border-slate-800">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => qrInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#131C2E] border border-slate-700 rounded-xl text-slate-200 hover:border-rose-500"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {draftConfig.upiQrUrl ? 'Change UPI QR Image' : 'Upload UPI QR Scanner'}
                  </button>
                  {draftConfig.upiQrUrl && (
                    <button
                      type="button"
                      onClick={() => setDraftConfig((c) => ({ ...c, upiQrUrl: '' }))}
                      className="text-xs text-rose-400 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleQrUpload}
                    className="hidden"
                  />
                </div>
                {draftConfig.upiQrUrl ? (
                  <img
                    src={draftConfig.upiQrUrl}
                    alt="Admin UPI QR"
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-xl border border-slate-700 object-contain bg-white p-1"
                  />
                ) : (
                  <span className="text-xs text-slate-500">Koi QR Image upload nahi hai</span>
                )}
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save UPI & QR Settings'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 7: WATERMARK CUSTOMIZER */}
          <section
            ref={(el) => {
              sectionRefs.current.watermark = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white">
                    Live Watermark Customizer (Free Plan Videos &amp; PDFs)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Free Plan ke exports par dikhne wala diagonal watermark text, opacity aur logo yahan se badlein.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0B1220] border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftConfig.watermarkEnabled}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, watermarkEnabled: e.target.checked }))
                    }
                    className="accent-rose-600"
                  />
                  Watermark Active
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Watermark Text (Appears on Free Videos &amp; PDFs)
                  </label>
                  <input
                    type="text"
                    value={draftConfig.watermarkText}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, watermarkText: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Diagonal Watermark Opacity: {draftConfig.watermarkOpacity}%
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={25}
                    value={draftConfig.watermarkOpacity}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, watermarkOpacity: Number(e.target.value) }))
                    }
                    className="w-full accent-rose-600 mt-2"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => wmLogoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0B1220] border border-slate-700 rounded-xl text-slate-200 hover:border-rose-500"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {draftConfig.watermarkLogoUrl
                      ? 'Change Watermark Logo'
                      : 'Upload Watermark Logo'}
                  </button>
                  {draftConfig.watermarkLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setDraftConfig((c) => ({ ...c, watermarkLogoUrl: '' }))}
                      className="text-xs text-rose-400 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                  <input
                    ref={wmLogoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleWmLogoUpload}
                    className="hidden"
                  />
                </div>
                {draftConfig.watermarkLogoUrl && (
                  <img
                    src={draftConfig.watermarkLogoUrl}
                    alt="Watermark logo"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg border border-slate-700 object-cover"
                  />
                )}
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving Live...' : 'Save Watermark Settings'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 8: CUSTOM PAGES */}
          <section
            ref={(el) => {
              sectionRefs.current.pages = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleSavePage}
                className="lg:col-span-5 bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <FilePlus2 className="w-4 h-4 text-rose-400" />
                    {editingPageId ? 'Edit Custom Page' : 'Add New Live Page'}
                  </h3>
                  {editingPageId && (
                    <button
                      type="button"
                      onClick={resetPageForm}
                      className="text-xs text-slate-400 hover:text-white hover:underline"
                    >
                      + New Page
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Menu Title *</label>
                    <input
                      type="text"
                      required
                      value={pageTitle}
                      onChange={(e) => setPageTitle(e.target.value)}
                      placeholder="e.g. Free Notes"
                      className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">URL Slug</label>
                    <input
                      type="text"
                      value={pageSlug}
                      onChange={(e) => setPageSlug(e.target.value)}
                      placeholder="free-notes"
                      className="w-full px-3 py-2 text-xs font-mono bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Short Summary</label>
                  <input
                    type="text"
                    value={pageSummary}
                    onChange={(e) => setPageSummary(e.target.value)}
                    placeholder="Brief subtitle for visitors"
                    className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Page Content *</label>
                  <textarea
                    rows={5}
                    required
                    value={pageContent}
                    onChange={(e) => setPageContent(e.target.value)}
                    placeholder="Write full page content here (Hindi or English)..."
                    className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Optional Link URL</label>
                    <input
                      type="url"
                      value={pageExternalUrl}
                      onChange={(e) => setPageExternalUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2 text-xs bg-[#0B1220] border border-slate-800 focus:border-rose-500 outline-none rounded-xl text-white"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pageVisible}
                        onChange={(e) => setPageVisible(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Visible in Nav
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={pageOrder}
                      onChange={(e) => setPageOrder(Number(e.target.value))}
                      className="w-16 px-2 py-1.5 text-xs font-mono-tabular bg-[#0B1220] border border-slate-800 rounded-lg text-white"
                      title="Display order"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPage}
                  className="w-full py-2.5 text-xs font-semibold bg-[#E11D48] hover:bg-[#BE123C] text-white rounded-xl transition-colors"
                >
                  {savingPage
                    ? 'Publishing...'
                    : editingPageId
                    ? 'Update Page Live'
                    : 'Publish New Page Live'}
                </button>
              </form>

              <div className="lg:col-span-7 bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
                <h3 className="text-base font-bold text-white">
                  Live Website Pages ({pages.length})
                </h3>
                {pages.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Abhi koi custom page nahi hai. Left form se naya page add karein — wo turant
                    top navigation aur footer me dikhne lagega.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {pages.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#0B1220] border border-slate-800 rounded-xl text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {p.title}{' '}
                            <span className="font-mono text-slate-400">/{p.slug}</span>
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {p.visible ? 'Visible in menu' : 'Hidden'} · Order #{p.order}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleTogglePageVisibility(p)}
                            className="p-1.5 rounded-lg border border-slate-800 text-slate-300 hover:border-rose-500"
                            title={p.visible ? 'Hide page' : 'Show page'}
                          >
                            {p.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditPage(p)}
                            className="p-1.5 rounded-lg border border-slate-800 text-slate-300 hover:border-rose-500"
                            title="Edit page"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePage(p.id)}
                            className="p-1.5 rounded-lg border border-slate-800 text-rose-400 hover:bg-rose-950/40"
                            title="Delete page"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SECTION 14: SOCIAL CHANNELS, TUTORIAL VIDEO & SUPPORT EMAIL */}
          <section
            ref={(el) => {
              sectionRefs.current.social = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  Social Channels, Tutorial Video &amp; Support Email
                </h3>
                <p className="text-xs text-slate-400">
                  Help page par dikhne wale YouTube, Facebook, Telegram, Instagram links, Support Email aur Video Tutorial yahan se update karein.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-slate-300 mb-1">YouTube Channel URL</label>
                  <input
                    type="url"
                    value={draftConfig.youtubeUrl || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, youtubeUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Facebook Page URL</label>
                  <input
                    type="url"
                    value={draftConfig.facebookUrl || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, facebookUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Telegram Channel URL</label>
                  <input
                    type="url"
                    value={draftConfig.telegramUrl || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, telegramUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Instagram URL</label>
                  <input
                    type="url"
                    value={draftConfig.instagramUrl || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, instagramUrl: e.target.value }))
                    }
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Support Contact Email</label>
                  <input
                    type="email"
                    value={draftConfig.supportEmail || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, supportEmail: e.target.value }))
                    }
                    placeholder="support@example.com"
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">
                    &quot;How to Use&quot; YouTube Tutorial URL
                  </label>
                  <input
                    type="url"
                    value={draftConfig.tutorialVideoUrl || ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, tutorialVideoUrl: e.target.value }))
                    }
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full px-3 py-2 bg-[#0B1220] border border-slate-800 rounded-xl text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-2 border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-[#E11D48] hover:bg-[#BE123C] text-white rounded-xl transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingConfig ? 'Saving...' : 'Save Social & Tutorial Links'}
                </button>
              </div>
            </form>
          </section>

          {/* SECTION 15: CREATOR SUPPORT INBOX */}
          <section
            ref={(el) => {
              sectionRefs.current.support = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <div className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <LifeBuoy className="w-4 h-4 text-amber-400" />
                Creator Support Tickets ({tickets.length})
              </h3>
              {tickets.length === 0 ? (
                <p className="text-xs text-slate-400">Koi support ticket abhi nahi aaya hai.</p>
              ) : (
                <div className="space-y-3">
                  {tickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-white">{t.subject}</span>
                          <span className="mx-1.5 text-slate-500">·</span>
                          <span className="text-slate-300">{t.userEmail}</span>
                        </div>
                        <span
                          className={`font-semibold ${
                            t.status === 'resolved' ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {t.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-slate-300">{t.message}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={replyMap[t.id] ?? t.adminReply ?? ''}
                          onChange={(e) =>
                            setReplyMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          placeholder="Reply likhein..."
                          className="flex-1 min-w-[200px] px-3 py-1.5 bg-[#131C2E] border border-slate-700 rounded-lg text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await updateSupportTicket(
                              t.id,
                              'resolved',
                              replyMap[t.id] ?? t.adminReply ?? 'Resolved by Admin'
                            );
                            onNotify('success', 'Ticket reply save & resolved!');
                          }}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold"
                        >
                          Reply &amp; Resolve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteSupportTicket(t.id);
                            onNotify('info', 'Ticket deleted.');
                          }}
                          className="p-1.5 text-rose-400 hover:bg-rose-950/40 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* SECTION 16: WEBSITE MAINTENANCE MODE */}
          <section
            ref={(el) => {
              sectionRefs.current.maintenance = el;
            }}
            className="w-full shrink-0 snap-start space-y-6"
          >
            <form
              onSubmit={handleSaveConfig}
              className="bg-[#131C2E] border border-slate-800/90 rounded-2xl p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    Website Maintenance Mode
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Public website ko temporarily band karein ya maintenance notice dikhayein (#admin hamesha khula rahega).
                  </p>
                </div>
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                    draftConfig.maintenanceMode
                      ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                      : 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                  }`}
                >
                  {draftConfig.maintenanceMode ? 'MAINTENANCE ON' : 'SITE LIVE'}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-4">
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-bold text-white">
                      Public Website Maintenance Mode Chalu Karein
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      ON karne par visitors ko sirf maintenance message screen dikhegi.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(draftConfig.maintenanceMode)}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, maintenanceMode: e.target.checked }))
                    }
                    className="mt-1 accent-rose-600 w-4 h-4 shrink-0"
                  />
                </label>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Maintenance Notice Message
                  </label>
                  <textarea
                    rows={3}
                    maxLength={320}
                    value={draftConfig.maintenanceMessage ?? ''}
                    onChange={(e) =>
                      setDraftConfig((c) => ({ ...c, maintenanceMessage: e.target.value }))
                    }
                    placeholder="Website maintenance par hai. Kripya kuch samay baad dobara visit karein."
                    className="w-full px-3.5 py-2.5 text-xs bg-[#131C2E] border border-slate-700 focus:border-rose-500 outline-none rounded-xl text-white resize-none"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white rounded-xl transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingConfig ? 'Saving...' : 'Save Maintenance Settings'}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <ImageCropAdjustModal
        isOpen={Boolean(cropModal)}
        mode="logo"
        imageSrc={cropModal?.imageSrc || ''}
        onCancel={() => setCropModal(null)}
        onApply={(croppedDataUrl) => {
          if (!cropModal) return;
          setDraftConfig((c) => ({ ...c, siteLogoUrl: croppedDataUrl }));
          onNotify('info', 'Website Logo set ho gaya — Save Changes dabakar live karein.');
          setCropModal(null);
        }}
      />
    </div>
  );
};
