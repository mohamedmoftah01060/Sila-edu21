import React, { useEffect, useState } from 'react';
import { Download, Loader2, Video } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  downloadAttachment,
  isStoredFileUrl,
  resolveAttachmentDisplayUrl,
} from '../lib/storageUpload';

interface ResolvedAttachmentVideoProps {
  url: string;
  name?: string;
  className?: string;
}

export function ResolvedAttachmentVideo({
  url,
  name = 'intro_video.mp4',
  className = 'w-full max-h-80 rounded-xl bg-slate-950 object-contain',
}: ResolvedAttachmentVideoProps) {
  const { t } = useLanguage();
  const [resolvedSrc, setResolvedSrc] = useState<string>(() => (isStoredFileUrl(url) ? '' : url));
  const [loading, setLoading] = useState<boolean>(() => isStoredFileUrl(url));
  const [playbackError, setPlaybackError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    setPlaybackError(false);
    if (!isStoredFileUrl(url)) {
      setResolvedSrc(url);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void resolveAttachmentDisplayUrl(url)
      .then((objUrl) => {
        if (active) {
          setResolvedSrc(objUrl);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setResolvedSrc('');
          setLoading(false);
          setPlaybackError(true);
        }
      });
    return () => {
      active = false;
    };
  }, [url]);

  if (loading) {
    return (
      <div className="w-full h-44 rounded-xl bg-slate-100 border border-slate-200 flex flex-col items-center justify-center gap-2 text-xs text-slate-600">
        <Loader2 className="w-5 h-5 text-teal-700 animate-spin" />
        <span>{t('loadingVideoLabel')}</span>
      </div>
    );
  }

  if (playbackError || !resolvedSrc) {
    const handleDownloadVideo = async () => {
      if (downloading) return;
      setDownloading(true);
      setDownloadError('');
      try {
        await downloadAttachment(url, name);
      } catch (err) {
        setDownloadError(err instanceof Error ? err.message : t('downloadVideoError'));
      } finally {
        setDownloading(false);
      }
    };

    return (
      <div className="w-full p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Video className="w-5 h-5 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <p dir="auto" className="text-xs font-semibold text-slate-800 truncate">
                {name}
              </p>
              <p className="text-[11px] text-slate-500">{t('introVideoUnsupportedPreview')}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadVideo()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
          >
            {downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>
              {downloading ? t('downloadingBusyLabel') : t('downloadFileBtn')}
            </span>
          </button>
        </div>
        {downloadError && (
          <p dir="auto" className="text-xs text-red-600 font-medium">
            {downloadError}
          </p>
        )}
      </div>
    );
  }

  return (
    <video
      key={resolvedSrc}
      src={resolvedSrc}
      controls
      playsInline
      preload="metadata"
      onError={() => setPlaybackError(true)}
      className={className}
    />
  );
}
