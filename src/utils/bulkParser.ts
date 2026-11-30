import { OptionKey, QuizQuestion } from '../types';

const HINDI_OPT_MAP: Record<string, OptionKey> = {
  क: 'A',
  ख: 'B',
  ग: 'C',
  घ: 'D',
  अ: 'A',
  ब: 'B',
  स: 'C',
  द: 'D',
};

function mapOptionToken(rawToken: string): OptionKey {
  const upper = rawToken.trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  return HINDI_OPT_MAP[rawToken.trim()] || 'A';
}

/**
 * Splits lines that pack multiple options or an inline "Ans: X" on the same line:
 * e.g. "A) Patna  B) Gaya  C) Ara  D) Buxar  Ans: A"
 */
function expandInlineTokens(rawLines: string[]): string[] {
  const expanded: string[] = [];
  for (const raw of rawLines) {
    let line = raw.trim();
    if (!line) {
      expanded.push('');
      continue;
    }

    // Split inline Answer marker at end/middle of line onto its own line
    line = line.replace(
      /\s+(?=(?:Ans(?:wer)?|Correct(?:\s*Option)?|उत्तर|सही\s*उत्तर)\s*[\:\-\=\.]?\s*\(?[A-Da-dकखगघअसबद]\)?)/gi,
      '\n'
    );

    // Split inline option markers (B), (B), B., B:, ख), etc.) when preceded by whitespace
    line = line.replace(
      /\s+(?=(?:\([A-Da-dकखगघअसबद]\)|[B-Db-dखगघबसद]\s*[\)\.\:\-])\s+\S)/g,
      '\n'
    );

    for (const part of line.split('\n')) {
      const t = part.trim();
      if (t) expanded.push(t);
    }
  }
  return expanded;
}

/**
 * Parses bulk MCQ text in Hindi, Hinglish, or English formats:
 * Q1. Question text...
 * A) Option 1   B) Option 2
 * C) Option 3   D) Option 4
 * Ans: B
 * Explanation: Optional explanation
 */
export function parseBulkQuestions(rawText: string): QuizQuestion[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const rawLines = normalized.split('\n').map((l) => l.trim());
  const lines = expandInlineTokens(rawLines);
  const parsed: QuizQuestion[] = [];

  let currentQ: (Partial<QuizQuestion> & {
    options: { A: string; B: string; C: string; D: string };
    extraUnlabelledLines?: string[];
  }) | null = null;
  let lastField: 'question' | 'A' | 'B' | 'C' | 'D' | 'explanation' | null = null;

  const pushCurrent = () => {
    if (!currentQ || !currentQ.question?.trim()) return;

    // Fallback: if user pasted a question with 2-4 plain option lines without A/B/C/D labels
    const hasLabelledOption = Boolean(
      currentQ.options.A || currentQ.options.B || currentQ.options.C || currentQ.options.D
    );
    if (!hasLabelledOption && currentQ.extraUnlabelledLines && currentQ.extraUnlabelledLines.length >= 2) {
      const keys: OptionKey[] = ['A', 'B', 'C', 'D'];
      keys.forEach((k, i) => {
        if (currentQ?.extraUnlabelledLines?.[i]) {
          currentQ.options[k] = currentQ.extraUnlabelledLines[i];
        }
      });
    }

    const hasAnyOption = Boolean(
      currentQ.options.A || currentQ.options.B || currentQ.options.C || currentQ.options.D
    );
    if (!hasAnyOption) return;

    parsed.push({
      id: `q-${Date.now()}-${parsed.length + 1}`,
      question: currentQ.question.trim(),
      options: {
        A: currentQ.options.A.trim() || 'Option A',
        B: currentQ.options.B.trim() || 'Option B',
        C: currentQ.options.C.trim() || 'Option C',
        D: currentQ.options.D.trim() || 'Option D',
      },
      correctOption: currentQ.correctOption || 'A',
      explanation: currentQ.explanation?.trim() || '',
    });
  };

  const qStartRegex =
    /^(?:(?:Q(?:ues(?:tion)?)?|प्र(?:श्न)?)(?:\s*[\.\:\-]?\s*\d+\s*[\.\:\-\)]?|\s*[\.\:\-\)])\s+|\(?\d+\)?\s*[\.\)\:\-]\s*)(.+)$/i;
  const optRegex =
    /^(?:\(([A-Da-dकखगघअसबद])\)|([A-Da-dकखगघअसबद])\s*[\.\)\:\-])\s*(.+)$/;
  const numericOptRegex = /^(?:\(([1-4])\)|([1-4])\s*[\.\)\:\-])\s*(.+)$/;
  const ansRegex =
    /^(?:Ans(?:wer)?|Correct(?:\s*Option)?|उत्तर|सही\s*उत्तर)\s*[\.\:\-\=]?\s*\(?([A-Da-dकखगघअसबद])\)?.*$/i;
  const expRegex = /^(?:Exp(?:lanation)?|Note|Solution|व्याख्या|हल)\s*[\:\-\=]\s*(.+)$/i;

  for (const line of lines) {
    if (!line) {
      // Blank line ends plain continuation so next paragraph can start a new question if needed
      if (currentQ && (currentQ.options.A || currentQ.options.B || currentQ.options.C || currentQ.options.D)) {
        lastField = null;
      }
      continue;
    }

    const ansMatch = line.match(ansRegex);
    if (ansMatch && currentQ) {
      currentQ.correctOption = mapOptionToken(ansMatch[1]);
      lastField = null;
      continue;
    }

    const expMatch = line.match(expRegex);
    if (expMatch && currentQ) {
      currentQ.explanation = expMatch[1];
      lastField = 'explanation';
      continue;
    }

    const optMatch = line.match(optRegex);
    if (optMatch && currentQ) {
      const key = mapOptionToken(optMatch[1] || optMatch[2]);
      currentQ.options[key] = optMatch[3];
      lastField = key;
      continue;
    }

    // Inside an active question that doesn't yet have A-D options, treat 1) 2) 3) 4) as options A-D
    if (currentQ && (lastField === 'question' || lastField === 'A' || lastField === 'B' || lastField === 'C')) {
      const numOptMatch = line.match(numericOptRegex);
      if (numOptMatch) {
        const num = Number(numOptMatch[1] || numOptMatch[2]);
        const key = (['A', 'B', 'C', 'D'] as OptionKey[])[num - 1];
        if (key && !currentQ.options[key]) {
          currentQ.options[key] = numOptMatch[3];
          lastField = key;
          continue;
        }
      }
    }

    const qMatch = line.match(qStartRegex);
    if (qMatch) {
      pushCurrent();
      currentQ = {
        question: qMatch[1],
        options: { A: '', B: '', C: '', D: '' },
        correctOption: 'A',
        explanation: '',
        extraUnlabelledLines: [],
      };
      lastField = 'question';
      continue;
    }

    // Continuation or unnumbered question line
    if (!currentQ) {
      currentQ = {
        question: line,
        options: { A: '', B: '', C: '', D: '' },
        correctOption: 'A',
        explanation: '',
        extraUnlabelledLines: [],
      };
      lastField = 'question';
    } else if (lastField === 'question') {
      const hasExplicitOpt = Boolean(
        currentQ.options.A || currentQ.options.B || currentQ.options.C || currentQ.options.D
      );
      if (!hasExplicitOpt && (currentQ.extraUnlabelledLines?.length || 0) < 4) {
        currentQ.extraUnlabelledLines = [...(currentQ.extraUnlabelledLines || []), line];
      } else {
        currentQ.question = `${currentQ.question} ${line}`;
      }
    } else if (lastField === 'explanation') {
      currentQ.explanation = `${currentQ.explanation} ${line}`;
    } else if (lastField && ['A', 'B', 'C', 'D'].includes(lastField)) {
      currentQ.options[lastField] = `${currentQ.options[lastField]} ${line}`;
    } else {
      // Likely a new unnumbered question after previous answer / blank line
      pushCurrent();
      currentQ = {
        question: line,
        options: { A: '', B: '', C: '', D: '' },
        correctOption: 'A',
        explanation: '',
        extraUnlabelledLines: [],
      };
      lastField = 'question';
    }
  }

  pushCurrent();
  return parsed;
}
