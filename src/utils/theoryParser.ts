import { TopicNoteDocument, TopicNoteSection } from '../types';

export type TheoryContentType = 'theory' | 'long_qa' | 'short_qa';

function splitLongParagraphToBullets(text: string): { summary: string; bullets: string[] } {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const summaryLines: string[] = [];
  const bullets: string[] = [];

  for (const line of lines) {
    const bulletMatch = line.match(/^(?:[-*•▪▫◦]|\d+[\.\)])\s+(.+)$/);
    if (bulletMatch) {
      bullets.push(bulletMatch[1].trim());
    } else {
      summaryLines.push(line);
    }
  }

  return {
    summary: summaryLines.join(' ').trim(),
    bullets,
  };
}

/**
 * Converts teacher-typed or pasted Theory, Long Question-Answer, or Short Question-Answer
 * text verbatim into a TopicNoteDocument without inventing or altering wording.
 * Never creates MCQ options.
 */
export function parseTheoryTextToNote(
  rawText: string,
  options?: {
    contentType?: TheoryContentType;
    fallbackTitle?: string;
    fallbackSubject?: string;
  }
): TopicNoteDocument | null {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const contentType = options?.contentType || 'theory';
  const defaultSubject =
    contentType === 'long_qa'
      ? 'Long Question-Answer'
      : contentType === 'short_qa'
      ? 'Short Question-Answer'
      : 'Theory & Class Notes';

  const lines = normalized.split('\n');
  let customTitle = '';
  let customSubject = '';
  const bodyLines: string[] = [];

  for (const rawLine of lines) {
    const t = rawLine.trim();
    if (!customTitle && /^Title\s*[:\-]\s*(.+)$/i.test(t)) {
      customTitle = t.replace(/^Title\s*[:\-]\s*/i, '').trim();
      continue;
    }
    if (!customSubject && /^Subject\s*[:\-]\s*(.+)$/i.test(t)) {
      customSubject = t.replace(/^Subject\s*[:\-]\s*/i, '').trim();
      continue;
    }
    bodyLines.push(rawLine);
  }

  const cleanedText = bodyLines.join('\n').trim();
  if (!cleanedText) return null;

  const baseTs = Date.now();
  const sections: TopicNoteSection[] = [];

  // 1. Check if text uses explicit Q&A structure (Q1., Q., Ques:, Question:, प्र., प्रश्न:)
  const qaQuestionLineRegex =
    /^(?:(?:Q(?:ues(?:tion)?)?|प्र(?:श्न)?)\s*[\.\:\-]?\s*\d*\s*[\.\:\-\)]|\(\d+\)|\d+\s*[\.\)\:])\s*(.+)$/i;
  const answerPrefixRegex =
    /^(?:Ans(?:wer)?|Sol(?:ution)?|उत्तर|व्याख्या|हल)\s*[\.\:\-\=]?\s*(.*)$/i;

  const trimmedLines = cleanedText.split('\n').map((l) => l.trim());
  const qaMatchesCount = trimmedLines.filter((l) => qaQuestionLineRegex.test(l)).length;
  const ansMatchesCount = trimmedLines.filter((l) => answerPrefixRegex.test(l)).length;

  if (qaMatchesCount >= 1 && (ansMatchesCount >= 1 || contentType !== 'theory')) {
    let currentHeading = '';
    let currentBody: string[] = [];

    const flushQa = () => {
      if (!currentHeading && currentBody.length === 0) return;
      const { summary, bullets } = splitLongParagraphToBullets(currentBody.join('\n'));
      sections.push({
        id: `sec-${baseTs}-${sections.length + 1}`,
        heading: currentHeading || `Question ${sections.length + 1}`,
        summary,
        bulletPoints: bullets,
        keyFormulaOrFact: '',
        example: '',
      });
    };

    for (const line of trimmedLines) {
      if (!line) {
        if (currentBody.length > 0) currentBody.push('');
        continue;
      }
      const qMatch = line.match(qaQuestionLineRegex);
      if (qMatch) {
        flushQa();
        currentHeading = line;
        currentBody = [];
        continue;
      }
      const aMatch = line.match(answerPrefixRegex);
      if (aMatch) {
        const rest = (aMatch[1] || '').trim();
        if (rest) currentBody.push(rest);
        continue;
      }
      if (!currentHeading) {
        currentHeading = line;
      } else {
        currentBody.push(line);
      }
    }
    flushQa();
  } else {
    // 2. Parse markdown headings (# / ##) or paragraph blocks separated by blank lines
    const blocks = cleanedText.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    blocks.forEach((block, idx) => {
      const bLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (bLines.length === 0) return;

      let heading = '';
      let restLines = bLines;

      const first = bLines[0];
      if (/^#{1,3}\s+/.test(first)) {
        heading = first.replace(/^#{1,3}\s+/, '').trim();
        restLines = bLines.slice(1);
      } else if (bLines.length > 1 && first.length <= 100 && (first.endsWith(':') || first.endsWith('?'))) {
        heading = first.replace(/:$/, '').trim();
        restLines = bLines.slice(1);
      } else if (first.length <= 90 && bLines.length === 1 && idx === 0 && blocks.length > 1 && !customTitle) {
        customTitle = first;
        return;
      }

      if (!heading) {
        heading =
          contentType === 'long_qa'
            ? `Long Answer Part ${sections.length + 1}`
            : contentType === 'short_qa'
            ? `Short Note ${sections.length + 1}`
            : `Section ${sections.length + 1}`;
      }

      const { summary, bullets } = splitLongParagraphToBullets(restLines.join('\n'));
      if (!summary && bullets.length === 0 && heading) {
        sections.push({
          id: `sec-${baseTs}-${sections.length + 1}`,
          heading,
          summary: '',
          bulletPoints: [],
          keyFormulaOrFact: '',
          example: '',
        });
      } else {
        sections.push({
          id: `sec-${baseTs}-${sections.length + 1}`,
          heading,
          summary,
          bulletPoints: bullets,
          keyFormulaOrFact: '',
          example: '',
        });
      }
    });
  }

  if (sections.length === 0) return null;

  const derivedTitle =
    customTitle ||
    (sections.length === 1
      ? sections[0].heading.slice(0, 120)
      : options?.fallbackTitle || defaultSubject);

  return {
    id: `topic-${baseTs}`,
    title: derivedTitle,
    subject: customSubject || options?.fallbackSubject || defaultSubject,
    overview: '',
    sections,
    examTip: '',
  };
}
