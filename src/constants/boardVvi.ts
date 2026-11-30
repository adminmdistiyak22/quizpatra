import type { BoardClassLevel, BoardName, BoardSubject } from '../types';

export const BOARD_OPTIONS: Array<{ value: BoardName; label: string; subtitle: string }> = [
  { value: 'Bihar Board', label: 'Bihar Board (BSEB)', subtitle: 'BSEB Official 5–7 Yr Pattern' },
  { value: 'CBSE', label: 'CBSE Board', subtitle: 'NCERT / CBSE Latest Sample & PYQ' },
];

export const CLASS_LEVEL_OPTIONS: BoardClassLevel[] = ['9', '10', '11', '12'];

export const BOARD_SUBJECT_OPTIONS: Array<{ value: BoardSubject; label: string }> = [
  { value: 'Physics', label: 'Physics' },
  { value: 'Chemistry', label: 'Chemistry' },
  { value: 'Maths', label: 'Maths' },
  { value: 'Biology', label: 'Biology' },
  { value: 'English', label: 'English' },
  { value: 'Hindi', label: 'Hindi' },
  { value: 'Urdu', label: 'Urdu' },
  { value: 'SST', label: 'SST (Social Science)' },
  { value: 'Sanskrit', label: 'Sanskrit' },
];

export const SUBJECT_QUESTION_TYPES: Record<BoardSubject, string[]> = {
  Physics: ['MCQ', 'Short Question', 'Long Question'],
  Chemistry: ['MCQ', 'Short Question', 'Long Question'],
  Biology: ['MCQ', 'Short Question', 'Long Question'],
  Maths: ['MCQ', 'Short Question', 'Long Question', 'Numerical / Problem'],
  English: ['MCQ', 'Short Question', 'Essay', 'Letter', 'Application'],
  Hindi: ['MCQ', 'Short Question', 'Nibandh', 'Patra', 'Kahani'],
  Urdu: ['MCQ', 'Short Question', 'Mazmoon (Essay)', 'Khat (Letter)', 'Tarjuma (Translation)'],
  SST: ['MCQ', 'Short Question', 'Long Question', 'Map Work'],
  Sanskrit: ['MCQ', 'Short Question', 'Long Question', 'Anuvad'],
};

export const QUICK_COUNT_PRESETS = [10, 20, 50] as const;

export const SUBJECT_CHAPTER_SUGGESTIONS: Record<BoardSubject, string[]> = {
  Physics: ['Light: Reflection & Refraction', 'Electricity & Ohm\'s Law', 'Magnetic Effects of Current', 'Electrostatics / Optics'],
  Chemistry: ['Chemical Reactions & Equations', 'Acids, Bases and Salts', 'Carbon and its Compounds', 'Electrochemistry & Solutions'],
  Maths: ['Trigonometry', 'Quadratic Equations', 'Arithmetic Progressions', 'Calculus / Matrices'],
  Biology: ['Life Processes', 'Control & Coordination', 'Heredity & Evolution', 'Human Reproduction'],
  English: ['Prose & Poetry Comprehension', 'Grammar & Tense', 'Formal Writing (Essay/Letter/Application)'],
  Hindi: ['गद्य एवं पद्य खंड', 'हिन्दी व्याकरण (संधि, समास)', 'निबंध, पत्र एवं कहानी लेखन'],
  Urdu: ['نثر اور نظم (Prose & Poetry)', 'قواعد و انشاء (Grammar)', 'مضمون، خط اور ترجمہ'],
  SST: ['History: Nationalism in India', 'Geography: Resources & Agriculture', 'Civics: Power Sharing & Democracy', 'Economics: Sectors of Economy'],
  Sanskrit: ['पाटलिपुत्रवैभवम् / अलसकथा', 'संस्कृत व्याकरण (सन्धि, समास, कारक)', 'अनुवाद एवं अपठित गद्यांश'],
};
