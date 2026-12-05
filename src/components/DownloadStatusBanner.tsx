import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  DownloadStatusEvent,
  SILA_DOWNLOAD_STATUS_EVENT,
} from '../lib/fileDownloader';

export function DownloadStatusBanner() {
  const { dir, t } = useLanguage();
  const [status, setStatus] = useState<DownloadStatusEvent | null>(null);

  useEffect(() => {
    const onDownloadStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<DownloadStatusEvent>).detail;
      if (!detail) return;
      setStatus(detail);
    };
    window.addEventListener(SILA_DOWNLOAD_STATUS_EVENT, onDownloadStatus);
    return () => {
      window.removeEventListener(SILA_DOWNLOAD_STATUS_EVENT, onDownloadStatus);
    };
  }, []);

  useEffect(() => {
    if (!status) return;
    if (status.phase === 'preparing' || status.phase === 'downloading' || status.phase === 'error') {
      return;
    }
    const timer = window.setTimeout(() => {
      setStatus((prev) => (prev?.id === status.id ? null : prev));
    }, 14000);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (!status) return null;

  const isLoading = status.phase === 'preparing' || status.phase === 'downloading';
  const isError = status.phase === 'error';
  const directHref = status.fallbackUrl || status.externalUrl;

  return (
    <div
      role="status"
      aria-live="polite"
      dir={dir}
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] inset-x-4 sm:inset-x-auto sm:end-4 sm:w-[400px] z-[80]"
    >
      <div
        className={`rounded-2xl border shadow-lg p-3.5 flex items-start gap-3 text-xs backdrop-blur-sm ${
          isError
            ? 'bg-red-50/95 border-red-200 text-red-900'
            : isLoading
            ? 'bg-slate-900/95 border-slate-700 text-white'
            : 'bg-white/95 border-teal-200 text-slate-900'
        }`}
      >
        <div className="shrink-0 mt-0.5">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          ) : isError ? (
            <AlertCircle className="w-4 h-4 text-red-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-teal-700" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-bold leading-snug break-words" dir="auto">
            {status.message || status.fileName}
          </p>

          {!isLoading && directHref && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {status.fallbackUrl && (
                <a
                  href={status.fallbackUrl}
                  download={status.fileName}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('downloadSaveManualBtn')}</span>
                </a>
              )}
              {status.externalUrl && (
                <a
                  href={status.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t('downloadOpenDirectBtn')}</span>
                </a>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setStatus(null)}
          aria-label={t('closeBtn')}
          className={`p-1 rounded-lg shrink-0 cursor-pointer transition-colors ${
            isLoading
              ? 'text-slate-300 hover:bg-slate-800'
              : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
          }`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
