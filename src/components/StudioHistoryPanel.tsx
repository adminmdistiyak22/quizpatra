import React from 'react';
import {
  BookmarkPlus,
  Download,
  Eye,
  History,
  Loader2,
  Trash2,
} from 'lucide-react';

export interface StudioHistoryCardItem {
  id: string;
  title: string;
  metaLine: string;
  source?: string;
  updatedAt: string;
  isActive?: boolean;
}

interface StudioHistoryPanelProps {
  title: string;
  subtitle: string;
  items: StudioHistoryCardItem[];
  emptyText: string;
  canSaveCurrent?: boolean;
  onSaveCurrent?: () => void;
  onClose: () => void;
  onLoadItem: (id: string) => void;
  onDownloadItem?: (id: string) => void;
  downloadLabel?: string;
  downloadingId?: string | null;
  onDeleteItem?: (id: string) => void;
  extraContent?: React.ReactNode;
}

function formatHistoryDate(iso?: string): string {
  if (!iso) return 'Saved';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Saved';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const StudioHistoryPanel: React.FC<StudioHistoryPanelProps> = ({
  title,
  subtitle,
  items,
  emptyText,
  canSaveCurrent = false,
  onSaveCurrent,
  onClose,
  onLoadItem,
  onDownloadItem,
  downloadLabel = 'Download PDF',
  downloadingId = null,
  onDeleteItem,
  extraContent,
}) => {
  return (
    <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/80 rounded-2xl p-4 sm:p-5 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            {title} ({items.length})
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canSaveCurrent && onSaveCurrent && (
            <button
              type="button"
              onClick={onSaveCurrent}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Save Current
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
          >
            Close
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="p-6 text-center rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
          {emptyText}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
          {items.map((item) => {
            const isDownloading = downloadingId === item.id;
            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                  item.isActive
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-500'
                    : 'bg-slate-50/70 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                      {item.title}
                    </span>
                    <span className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
                      {formatHistoryDate(item.updatedAt)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate">{item.metaLine}</span>
                    {item.source && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700/80 text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                        {item.source}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadItem(item.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Dekhein / Load
                  </button>
                  {onDownloadItem && (
                    <button
                      type="button"
                      disabled={isDownloading}
                      onClick={() => onDownloadItem(item.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                    >
                      {isDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      {isDownloading ? 'PDF...' : downloadLabel}
                    </button>
                  )}
                  {onDeleteItem && (
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                      title="History se hatayein"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {extraContent}
    </div>
  );
};
