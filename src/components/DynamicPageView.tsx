import React from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { DynamicPage } from '../types';

interface DynamicPageViewProps {
  page: DynamicPage;
  onBack: () => void;
}

function toSafeExternalUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export const DynamicPageView: React.FC<DynamicPageViewProps> = ({ page, onBack }) => {
  const safeExternalUrl = toSafeExternalUrl(page.externalUrl);
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-500 rounded-lg transition-colors whitespace-nowrap"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back
      </button>

      <article className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-6 sm:p-8 space-y-4">
        <div className="space-y-2 border-b border-slate-200 dark:border-slate-700 pb-4">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            {page.title}
          </h1>
          {page.summary && (
            <p className="text-sm text-slate-600 dark:text-slate-300">{page.summary}</p>
          )}
        </div>

        <div className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
          {page.content}
        </div>

        {safeExternalUrl && (
          <div className="pt-4">
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
            >
              Open Resource Link
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </article>
    </div>
  );
};
