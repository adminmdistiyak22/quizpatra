export type OptionKey = 'A' | 'B' | 'C' | 'D';

export interface QuizQuestion {
  id: string;
  question: string;
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctOption: OptionKey;
  explanation?: string;
  customTimerSeconds?: number;
  customTransition?: SlideTransitionType;
}

export type AspectRatioMode = '16:9' | '9:16';

export type SlideTransitionType = 'slide' | 'fade' | 'zoom' | 'wipe' | 'none';

export type RegularPaidPlanId = '1day' | '7days' | '1month' | '6months' | '1year';

export type VviPlanId = 'vvi1' | 'vvi6';

export type PaidPlanId = RegularPaidPlanId | VviPlanId;

export type PlanId = 'free' | PaidPlanId;

export interface CustomBrandTheme {
  accentColor: string;
  bgColor: string;
  isDarkSurface: boolean;
}

export interface AdminFreeThemeConfig {
  mode: 'preset' | 'custom-brand' | 'image';
  presetId: string;
  customBrandTheme?: CustomBrandTheme;
  bgImageUrl?: string;
  bgOverlayOpacity?: number;
  isDarkSurface?: boolean;
}

export interface StudioSettings {
  quizTitle: string;
  subjectTag: string;
  aspectRatio: AspectRatioMode;
  themeId: string;
  timerSeconds: number;
  revealSeconds: number;
  slideTransition?: SlideTransitionType;
  soundEnabled: boolean;
  showSafeZone: boolean;
  channelName: string;
  channelFooter: string;
  channelLogoUrl: string;
  customBgUrl: string;
  customBgOverlayOpacity: number; // 0 to 80
  customTextMode: 'light' | 'dark';
  customBrandTheme?: CustomBrandTheme;
}

export interface ThemePreset {
  id: string;
  name: string;
  tier: 'free' | 'pro';
  bgColor: string;
  bgGradientEnd?: string;
  bgImageUrl?: string;
  cardBg: string;
  cardBorder: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
  optionBg: string;
  optionBorder: string;
  correctBg: string;
  correctBorder: string;
  correctText: string;
  isDarkSurface: boolean;
}

export interface AppConfig {
  siteName?: string;
  siteLogoUrl?: string;
  shareImageUrl?: string;
  shareTitle?: string;
  shareDescription?: string;
  plan1DayPrice: number;
  plan7DaysPrice: number;
  plan1MonthPrice: number;
  plan6MonthsPrice: number;
  plan1YearPrice: number;
  planVvi1Price?: number;
  planVvi6Price?: number;
  upiId: string;
  upiMerchantName: string;
  upiQrUrl?: string;
  watermarkText: string;
  watermarkLogoUrl?: string;
  watermarkOpacity: number;
  watermarkEnabled: boolean;
  youtubeUrl?: string;
  facebookUrl?: string;
  telegramUrl?: string;
  instagramUrl?: string;
  tutorialVideoUrl?: string;
  supportEmail?: string;
  announcementText?: string;
  aiPhotoScanEnabled?: boolean;
  mcqStudioEnabled?: boolean;
  notesStudioEnabled?: boolean;
  pdfStudioEnabled?: boolean;
  vviStudioEnabled?: boolean;
  aiPhotoProOnly?: boolean;
  aiPhotoFreeDailyLimit?: number;
  freePdfDailyPageLimit?: number;
  notesPdfProOnly?: boolean;
  pdfStudioProOnly?: boolean;
  vviProRequired?: boolean;
  freeTheme16x9?: AdminFreeThemeConfig;
  freeTheme9x16?: AdminFreeThemeConfig;
  freeThemePdf?: AdminFreeThemeConfig;
  footerTagline?: string;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  updatedAt?: unknown;
}

export interface DynamicPage {
  id: string;
  title: string;
  slug: string;
  summary?: string;
  content: string;
  externalUrl?: string;
  visible: boolean;
  order: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  channelName?: string;
  role?: string;
  profileCompleted?: boolean;
  planId: PlanId;
  planExpiryMs: number;
  vviCredits?: number;
  createdAt?: unknown;
  lastLoginAt?: unknown;
}

export interface SavedQuiz {
  id: string;
  ownerId: string;
  title: string;
  questions: QuizQuestion[];
  settings: StudioSettings;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  phone?: string;
  planId: PaidPlanId;
  planLabel: string;
  amount: number;
  utrNumber: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  adminReply?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyStats {
  dateKey: string;
  visits: number;
  exports: number;
  shares: number;
  updatedAt?: unknown;
}

export interface TopicNoteSection {
  id: string;
  heading: string;
  summary: string;
  bulletPoints: string[];
  keyFormulaOrFact?: string;
  example?: string;
}

export interface TopicNoteDocument {
  id: string;
  title: string;
  subject: string;
  overview: string;
  sections: TopicNoteSection[];
  examTip?: string;
}

export interface TopicSlide {
  id: string;
  slideType: 'intro' | 'section' | 'takeaway';
  slideTitle: string;
  badgeLabel: string;
  bodyParagraph: string;
  bullets: string[];
  calloutLabel?: string;
  calloutText?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export type BoardName = 'Bihar Board' | 'CBSE';
export type BoardClassLevel = '9' | '10' | '11' | '12';
export type BoardSubject =
  | 'Physics'
  | 'Chemistry'
  | 'Maths'
  | 'Biology'
  | 'English'
  | 'Hindi'
  | 'Urdu'
  | 'SST'
  | 'Sanskrit';

export type BoardLanguageMedium = 'auto' | 'english' | 'hindi' | 'bilingual';

export type BoardVviOutputMode = 'only_question' | 'question_answer';

export interface BoardVviAnswer {
  kyaHai: string;
  kaiseHotaHai: string[];
  exampleOrFormula: string;
  mainKeyword?: string;
  formulaText?: string;
  exampleText?: string;
  samjhoText?: string;
  needsDiagram?: boolean;
  diagramTitle?: string;
  diagramSvg?: string;
  diagramHighlightPart?: string;
}

export interface SolvedQuestionItem {
  id: string;
  questionNumber: number;
  detectedSubject: string;
  questionSummary: string;
  answer: BoardVviAnswer;
}

export interface SolvedQuestionResult {
  id: string;
  detectedSubject: string;
  questionSummary: string;
  answer: BoardVviAnswer;
  items?: SolvedQuestionItem[];
  createdAtIso: string;
}

export interface BoardVviQuestion {
  id: string;
  questionNumber: number;
  questionType: string;
  questionText: string;
  options?: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  answer?: BoardVviAnswer;
  marks: string;
  chancePercent: number;
  chanceLabel: string;
  reason2027: string;
  topicTag?: string;
}

export interface BoardVviPaper {
  id: string;
  board: BoardName;
  classLevel: BoardClassLevel;
  subject: BoardSubject;
  chapterLabel: string;
  isAllChapters: boolean;
  totalMarks: string;
  medium: BoardLanguageMedium;
  outputMode?: BoardVviOutputMode;
  questions: BoardVviQuestion[];
  generatedAtIso: string;
}

export interface SavedVviHistory {
  id: string;
  ownerId: string;
  board: BoardName;
  classLevel: BoardClassLevel;
  subject: BoardSubject;
  chapterLabel: string;
  totalMarks: string;
  questionCount: number;
  paper: BoardVviPaper;
  createdAt?: unknown;
}
