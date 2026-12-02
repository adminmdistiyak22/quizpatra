import {
  AdminFreeThemeConfig,
  AppConfig,
  PaidPlanId,
  QuizQuestion,
  RegularPaidPlanId,
  StudioSettings,
  ThemePreset,
  TopicNoteDocument,
  VviPlanId,
} from '../types';

export const ADMIN_EMAIL = 'adminmdistiyak22@gmail.com';

export const DEFAULT_FREE_THEME_16X9: AdminFreeThemeConfig = {
  mode: 'preset',
  presetId: 'classic-slate',
  customBrandTheme: {
    accentColor: '#4F46E5',
    bgColor: '#0F172A',
    isDarkSurface: true,
  },
  bgImageUrl: '',
  bgOverlayOpacity: 50,
  isDarkSurface: true,
};

export const DEFAULT_FREE_THEME_9X16: AdminFreeThemeConfig = {
  mode: 'preset',
  presetId: 'classic-slate',
  customBrandTheme: {
    accentColor: '#4F46E5',
    bgColor: '#0F172A',
    isDarkSurface: true,
  },
  bgImageUrl: '',
  bgOverlayOpacity: 50,
  isDarkSurface: true,
};

export const DEFAULT_FREE_THEME_PDF: AdminFreeThemeConfig = {
  mode: 'preset',
  presetId: 'clean-paper',
  customBrandTheme: {
    accentColor: '#3730A3',
    bgColor: '#EEF2FF',
    isDarkSurface: false,
  },
  bgImageUrl: '',
  bgOverlayOpacity: 70,
  isDarkSurface: false,
};

export const DEFAULT_SHARE_TITLE = 'QuizPatra - Free Mock Test | SSC, Railway & All Exams';
export const DEFAULT_SHARE_DESCRIPTION =
  'SSC, Railway aur sabhi exams ke liye FREE mock test do. Latest pattern, instant result aur free me practice. Abhi test do!';
export const FIXED_OG_IMAGE_URL = 'https://quizpatra.onrender.com/og-image.jpg';

const LEGACY_SHARE_TITLES = new Set([
  'QuizPatra - Free MCQ Quiz Video & PDF Studio',
  'QuizPatra - Free MCQ Quiz, Notes & PDF Studio',
]);

const LEGACY_SHARE_DESCRIPTIONS = new Set([
  'Teachers & Creators ke liye free MCQ Quiz Video (YouTube + Shorts) aur Hindi PDF Studio! Bihar Board & CBSE ke liye VVI Questions, Notes & PDF - Bilkul Free.',
  'Bihar Board & CBSE ke liye Free VVI Questions, MCQ Quiz Video aur Hindi PDF Studio. Bilkul Free.',
]);

export function normalizeSharePreviewFields(raw: Partial<AppConfig>): Partial<AppConfig> {
  const rawTitle = (raw.shareTitle || '').trim();
  const rawDesc = (raw.shareDescription || '').trim();
  return {
    ...raw,
    shareImageUrl: '',
    shareTitle: !rawTitle || LEGACY_SHARE_TITLES.has(rawTitle) ? DEFAULT_SHARE_TITLE : rawTitle,
    shareDescription:
      !rawDesc || LEGACY_SHARE_DESCRIPTIONS.has(rawDesc) ? DEFAULT_SHARE_DESCRIPTION : rawDesc,
  };
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  siteName: 'QuizPatra',
  siteLogoUrl: '',
  shareImageUrl: '',
  shareTitle: DEFAULT_SHARE_TITLE,
  shareDescription: DEFAULT_SHARE_DESCRIPTION,
  plan1DayPrice: 15,
  plan7DaysPrice: 79,
  plan1MonthPrice: 199,
  plan6MonthsPrice: 999,
  plan1YearPrice: 1799,
  planVvi1Price: 29,
  planVvi6Price: 99,
  upiId: 'quizpatra@upi',
  upiMerchantName: 'QuizPatra Studio',
  upiQrUrl: '',
  watermarkText: 'QuizPatra.in',
  watermarkLogoUrl: '',
  watermarkOpacity: 8,
  watermarkEnabled: true,
  youtubeUrl: 'https://youtube.com',
  facebookUrl: 'https://facebook.com',
  telegramUrl: 'https://t.me',
  instagramUrl: 'https://instagram.com',
  tutorialVideoUrl: '',
  supportEmail: 'adminmdistiyak22@gmail.com',
  announcementText: '',
  aiPhotoScanEnabled: true,
  mcqStudioEnabled: true,
  notesStudioEnabled: true,
  pdfStudioEnabled: true,
  vviStudioEnabled: true,
  aiPhotoProOnly: false,
  aiPhotoFreeDailyLimit: 5,
  freePdfDailyPageLimit: 3,
  notesPdfProOnly: false,
  pdfStudioProOnly: false,
  vviProRequired: true,
  freeTheme16x9: DEFAULT_FREE_THEME_16X9,
  freeTheme9x16: DEFAULT_FREE_THEME_9X16,
  freeThemePdf: DEFAULT_FREE_THEME_PDF,
  footerTagline: 'Free MCQ Video, Shorts & Hindi PDF Studio for Educators',
  maintenanceMode: false,
  maintenanceMessage: 'Website maintenance par hai. Kripya kuch samay baad dobara visit karein.',
};

export const REGULAR_PLAN_IDS: RegularPaidPlanId[] = [
  '1day',
  '7days',
  '1month',
  '6months',
  '1year',
];

export const VVI_PLAN_IDS: VviPlanId[] = ['vvi1', 'vvi6'];

export const VVI_PLAN_CREDITS: Record<VviPlanId, number> = {
  vvi1: 1,
  vvi6: 6, // 5 Subjects + 1 Subject Free
};

export function isVviPlanId(planId: string): planId is VviPlanId {
  return planId === 'vvi1' || planId === 'vvi6';
}

export function getPlanPrice(appConfig: AppConfig, planId: PaidPlanId): number {
  switch (planId) {
    case '1day':
      return appConfig.plan1DayPrice;
    case '7days':
      return appConfig.plan7DaysPrice;
    case '1month':
      return appConfig.plan1MonthPrice;
    case '6months':
      return appConfig.plan6MonthsPrice;
    case '1year':
      return appConfig.plan1YearPrice;
    case 'vvi1':
      return Math.max(1, Number(appConfig.planVvi1Price ?? 29));
    case 'vvi6':
      return Math.max(1, Number(appConfig.planVvi6Price ?? 99));
  }
}

export const PLAN_DURATION_DAYS: Record<RegularPaidPlanId, number> = {
  '1day': 1,
  '7days': 7,
  '1month': 30,
  '6months': 180,
  '1year': 365,
};

export const PLAN_META: Record<
  PaidPlanId,
  { label: string; durationText: string; audience: string; tag?: string }
> = {
  '1day': {
    label: '1 Day Pass',
    durationText: '24 Hours Access',
    audience: 'For single marathon class or trial',
  },
  '7days': {
    label: '7 Days Pass',
    durationText: '1 Week Full Access',
    audience: 'For weekly crash course batches',
  },
  '1month': {
    label: '1 Month Pro',
    durationText: '30 Days Full Access',
    audience: 'For daily YouTube & Shorts educators',
    tag: 'Most Popular',
  },
  '6months': {
    label: '6 Months Pro',
    durationText: '180 Days Full Access',
    audience: 'For board exam semester batches',
  },
  '1year': {
    label: '1 Year Studio',
    durationText: '365 Days Full Access',
    audience: 'For full-time coaching academies',
    tag: 'Best Value',
  },
  vvi1: {
    label: '1 Subject VVI Pack',
    durationText: '1 Subject · 1 Time Use',
    audience: 'Koi bhi 1 subject ka Board VVI/PYQ paper (History me save)',
  },
  vvi6: {
    label: '5 + 1 Free VVI Pack',
    durationText: '6 Subjects Total · 1 Time Each',
    audience: '5 subject ke price me 1 subject FREE (History me save)',
    tag: '5+1 Free Offer',
  },
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'clean-paper',
    name: 'Clean Exam White',
    tier: 'free',
    bgColor: '#F8FAFC',
    bgGradientEnd: '#EEF2FF',
    cardBg: '#FFFFFF',
    cardBorder: '#CBD5E1',
    textColor: '#0F172A',
    mutedColor: '#475569',
    accentColor: '#4F46E5',
    optionBg: '#F1F5F9',
    optionBorder: '#CBD5E1',
    correctBg: '#DCFCE7',
    correctBorder: '#16A34A',
    correctText: '#14532D',
    isDarkSurface: false,
  },
  {
    id: 'classic-slate',
    name: 'Classic Dark Board',
    tier: 'free',
    bgColor: '#0F172A',
    bgGradientEnd: '#1E293B',
    cardBg: '#1E293B',
    cardBorder: '#334155',
    textColor: '#F8FAFC',
    mutedColor: '#94A3B8',
    accentColor: '#F59E0B',
    optionBg: '#0F172A',
    optionBorder: '#334155',
    correctBg: '#064E3B',
    correctBorder: '#10B981',
    correctText: '#ECFDF5',
    isDarkSurface: true,
  },
  {
    id: 'chalkboard-green',
    name: 'Classroom Chalkboard',
    tier: 'pro',
    bgColor: '#173A2B',
    bgImageUrl: '/src/assets/images/bg_chalkboard_green_1795700081958.jpg',
    cardBg: 'rgba(13, 39, 28, 0.82)',
    cardBorder: 'rgba(255, 255, 255, 0.22)',
    textColor: '#F8FAFC',
    mutedColor: '#CBD5E1',
    accentColor: '#FBBF24',
    optionBg: 'rgba(255, 255, 255, 0.08)',
    optionBorder: 'rgba(255, 255, 255, 0.2)',
    correctBg: 'rgba(16, 185, 129, 0.28)',
    correctBorder: '#34D399',
    correctText: '#ECFDF5',
    isDarkSurface: true,
  },
  {
    id: 'parchment-exam',
    name: 'Academic Exam Sheet',
    tier: 'pro',
    bgColor: '#F5F0E6',
    bgImageUrl: '/src/assets/images/bg_parchment_exam_1795700083744.jpg',
    cardBg: 'rgba(255, 253, 248, 0.9)',
    cardBorder: '#D6CFC2',
    textColor: '#1C1917',
    mutedColor: '#57534E',
    accentColor: '#B45309',
    optionBg: 'rgba(245, 240, 230, 0.92)',
    optionBorder: '#D6CFC2',
    correctBg: '#DCFCE7',
    correctBorder: '#15803D',
    correctText: '#14532D',
    isDarkSurface: false,
  },
  {
    id: 'royal-studio',
    name: 'Royal Studio Grid',
    tier: 'pro',
    bgColor: '#11163A',
    bgImageUrl: '/src/assets/images/bg_royal_studio_1795700084057.jpg',
    cardBg: 'rgba(17, 24, 62, 0.84)',
    cardBorder: 'rgba(129, 140, 248, 0.35)',
    textColor: '#F8FAFC',
    mutedColor: '#C7D2FE',
    accentColor: '#F59E0B',
    optionBg: 'rgba(30, 41, 95, 0.72)',
    optionBorder: 'rgba(129, 140, 248, 0.28)',
    correctBg: 'rgba(16, 185, 129, 0.26)',
    correctBorder: '#34D399',
    correctText: '#ECFDF5',
    isDarkSurface: true,
  },
  {
    id: 'saffron-gk',
    name: 'Saffron GK Gold',
    tier: 'pro',
    bgColor: '#291509',
    bgGradientEnd: '#451A03',
    cardBg: '#3B1907',
    cardBorder: '#92400E',
    textColor: '#FFFBEB',
    mutedColor: '#FDE68A',
    accentColor: '#FBBF24',
    optionBg: '#271104',
    optionBorder: '#78350F',
    correctBg: '#064E3B',
    correctBorder: '#34D399',
    correctText: '#ECFDF5',
    isDarkSurface: true,
  },
  {
    id: 'navy-ssc',
    name: 'SSC Navy Crisp',
    tier: 'pro',
    bgColor: '#0C2340',
    bgGradientEnd: '#1E3A8A',
    cardBg: '#112D52',
    cardBorder: '#2563EB',
    textColor: '#F8FAFC',
    mutedColor: '#BFDBFE',
    accentColor: '#38BDF8',
    optionBg: '#0A1E38',
    optionBorder: '#1D4ED8',
    correctBg: '#065F46',
    correctBorder: '#34D399',
    correctText: '#ECFDF5',
    isDarkSurface: true,
  },
  {
    id: 'notebook-ruled',
    name: 'Soft Mint Revision',
    tier: 'pro',
    bgColor: '#ECFDF5',
    bgGradientEnd: '#D1FAE5',
    cardBg: '#FFFFFF',
    cardBorder: '#A7F3D0',
    textColor: '#064E3B',
    mutedColor: '#047857',
    accentColor: '#059669',
    optionBg: '#F0FDF4',
    optionBorder: '#A7F3D0',
    correctBg: '#059669',
    correctBorder: '#047857',
    correctText: '#FFFFFF',
    isDarkSurface: false,
  },
];

export const DEFAULT_SETTINGS: StudioSettings = {
  quizTitle: 'Bihar Board & SSC VVI GK Quiz',
  subjectTag: 'General Knowledge · Set 01',
  aspectRatio: '16:9',
  themeId: 'classic-slate',
  timerSeconds: 10,
  revealSeconds: 3,
  slideTransition: 'slide',
  soundEnabled: true,
  showSafeZone: false,
  channelName: 'Apna Coaching Channel',
  channelFooter: 'Like · Share · Subscribe for Daily Classes',
  channelLogoUrl: '',
  customBgUrl: '',
  customBgOverlayOpacity: 45,
  customTextMode: 'light',
};

export const SAMPLE_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q-1',
    question: 'बिहार का शोक (Sorrow of Bihar) किस नदी को कहा जाता है?',
    options: {
      A: 'गंगा नदी',
      B: 'कोसी नदी',
      C: 'सोन नदी',
      D: 'गंडक नदी',
    },
    correctOption: 'B',
    explanation: 'कोसी नदी अपने मार्ग परिवर्तन और बाढ़ के कारण बिहार का शोक कहलाती है।',
  },
  {
    id: 'q-2',
    question: 'प्रकाश का वेग (Speed of Light) निर्वात में कितना होता है?',
    options: {
      A: '3 × 10⁸ m/s',
      B: '3 × 10⁶ m/s',
      C: '1.5 × 10⁸ m/s',
      D: '3 × 10⁵ m/s',
    },
    correctOption: 'A',
    explanation: 'निर्वात (Vacuum) में प्रकाश की चाल लगभग 3 × 10⁸ मीटर प्रति सेकंड होती है।',
  },
  {
    id: 'q-3',
    question: 'भारत का संविधान कब लागू हुआ था?',
    options: {
      A: '15 अगस्त 1947',
      B: '26 नवंबर 1949',
      C: '26 जनवरी 1950',
      D: '2 अक्टूबर 1950',
    },
    correctOption: 'C',
    explanation: '26 जनवरी 1950 को भारतीय संविधान पूर्ण रूप से लागू हुआ और भारत गणतंत्र बना।',
  },
  {
    id: 'q-4',
    question: 'विटामिन C की कमी से कौन-सा रोग होता है?',
    options: {
      A: 'रतौंधी',
      B: 'बेरी-बेरी',
      C: 'रिकेट्स',
      D: 'स्कर्वी (Scurvy)',
    },
    correctOption: 'D',
    explanation: 'विटामिन C (एस्कॉर्बिक एसिड) की कमी से मसूड़ों से खून आना यानी स्कर्वी रोग होता है।',
  },
];

export const SAMPLE_TOPIC_NOTE: TopicNoteDocument = {
  id: 'topic-light-sample',
  title: 'What is Light? (प्रकाश क्या है?)',
  subject: 'Physics · Optics Chapter 01',
  overview:
    'प्रकाश (Light) ऊर्जा का वह रूप है जिसकी सहायता से हम अपने चारों ओर की वस्तुओं को देख पाते हैं। यह विद्युत-चुंबकीय तरंग (Electromagnetic Wave) के रूप में सीधी रेखा में गमन करता है।',
  sections: [
    {
      id: 'sec-1',
      heading: '1. प्रकाश के मुख्य गुण (Properties of Light)',
      summary: 'प्रकाश बिना किसी माध्यम (निर्वात) के भी चल सकता है और पारदर्शी माध्यमों से गुजर सकता है।',
      bulletPoints: [
        'प्रकाश हमेशा सीधी रेखा (Rectilinear Propagation) में चलता है।',
        'यह एक अनुप्रस्थ (Transverse) विद्युत-चुंबकीय तरंग है।',
        'प्रकाश की दोहरी प्रकृति होती है — तरंग (Wave) तथा कण (Photon)।',
      ],
      keyFormulaOrFact: 'निर्वात में प्रकाश की चाल: c = 3 × 10⁸ m/s (लगभग 3 लाख km/s)',
      example: 'सूर्य से पृथ्वी तक प्रकाश को आने में लगभग 8 मिनट 16 सेकंड लगते हैं।',
    },
    {
      id: 'sec-2',
      heading: '2. प्रकाश का परावर्तन (Reflection of Light)',
      summary:
        'जब प्रकाश की किरण किसी चमकदार या पॉलिश की हुई सतह (जैसे समतल दर्पण) से टकराकर वापस उसी माध्यम में लौट आती है, तो इसे प्रकाश का परावर्तन कहते हैं।',
      bulletPoints: [
        'पहला नियम: आपतन कोण (∠i) और परावर्तन कोण (∠r) हमेशा बराबर होते हैं (∠i = ∠r)।',
        'दूसरा नियम: आपतित किरण, परावर्तित किरण और अभिलंब तीनों एक ही तल में होते हैं।',
      ],
      keyFormulaOrFact: 'परावर्तन का नियम: ∠i = ∠r',
      example: 'चेहरे को आईने (Mirror) में देखना और दिन में चंद्रमा का चमकना परावर्तन के उदाहरण हैं।',
    },
    {
      id: 'sec-3',
      heading: '3. प्रकाश का अपवर्तन (Refraction of Light)',
      summary:
        'जब प्रकाश की किरण एक पारदर्शी माध्यम (जैसे हवा) से दूसरे पारदर्शी माध्यम (जैसे पानी या कांच) में प्रवेश करती है, तो वह अपने मार्ग से मुड़ जाती है।',
      bulletPoints: [
        'विरल माध्यम से सघन माध्यम में जाने पर किरण अभिलंब की ओर झुकती है।',
        'सघन माध्यम से विरल माध्यम में जाने पर किरण अभिलंब से दूर हटती है।',
      ],
      keyFormulaOrFact: 'स्नेल का नियम (Snell’s Law): n = sin(i) / sin(r)',
      example: 'पानी से भरे गिलास में डूबी पेंसिल का मुड़ा हुआ दिखना और तारों का टिमटिमाना।',
    },
  ],
  examTip:
    'Board Exam Tip: परावर्तन और अपवर्तन का किरण आरेख (Ray Diagram) पेंसिल से साफ बनाएं और मात्रक (Units) ज़रूर लिखें।',
};

