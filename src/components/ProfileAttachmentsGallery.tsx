import React, { useRef, useState } from 'react';
import { AlertCircle, Download, Eye, FileText, Loader2, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { downloadAttachment, isImageAttachment } from '../lib/storageUpload';
import { ProfileAttachment } from '../types/sila';
import { ResolvedAttachmentImage } from './ResolvedAttachmentImage';

interface ProfileAttachmentsGalleryProps {
  attachments: ProfileAttachment[];
  editable?: boolean;
  uploading?: boolean;
  uploadProgress?: number | null;
  error?: string;
  maxItems?: number;
  compact?: boolean;
  onAddFiles?: (files: FileList | null) => void;
  onRemove?: (index: number) => void;
  onPreviewImage?: (item: { url: string; name: string }) => void;
}

export function ProfileAttachmentsGallery({
  attachments,
  editable = false,
  uploading = false,
  uploadProgress = null,
  error = '',
  maxItems = 10,
  compact = false,
  onAddFiles,
  onRemove,
  onPreviewImage,
}: ProfileAttachmentsGalleryProps) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localPreview, setLocalPreview] = useState<{ url: string; name: string } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');

  const handleDownload = async (key: string, url: string, fileName: string) => {
    if (downloadingKey) return;
    setDownloadingKey(key);
    setDownloadError('');
    try {
      await downloadAttachment(url, fileName);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : t('downloadAttachmentError'));
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleOpenPreview = (item: ProfileAttachment) => {
    if (onPreviewImage) {
      onPreviewImage({ url: item.url, name: item.name });
    } else {
      setLocalPreview({ url: item.url, name: item.name });
    }
  };

  if (!editable && attachments.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center flex-wrap gap-2">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,.zip,.rar,.7z,.odt,.ods,.odp,audio/*,video/*"
              className="hidden"
              onChange={(e) => {
                onAddFiles?.(e.target.files);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploading || attachments.length >= maxItems}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 hover:border-teal-600 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 transition-colors"
            >
              {uploading ? (
                <Upload className="w-3.5 h-3.5 text-teal-700 animate-pulse" />
              ) : (
                <Paperclip className="w-3.5 h-3.5 text-teal-700" />
              )}
              <span>
                {uploading
                  ? uploadProgress !== null
                    ? `${t('uploadingAttachmentsLabel')} (${uploadProgress}%)`
                    : t('uploadingAttachmentsLabel')
                  : t('attachFileOrImageBtn')}
              </span>
            </button>
            <span className="text-[11px] text-slate-500">
              {t('attachMultipleHint')} ({attachments.length}/{maxItems})
            </span>
          </div>
        </div>
      )}

      {(error || downloadError) && (
        <p className="text-xs text-red-600 font-medium break-words flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error || downloadError}</span>
        </p>
      )}

      {attachments.length > 0 && (
        <div
          className={`grid gap-2 ${
            compact
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3'
          }`}
        >
          {attachments.map((att, idx) => {
            const isImg = isImageAttachment(att.url, att.content_type, att.name);
            if (isImg) {
              return (
                <div
                  key={`${att.name}_${idx}`}
                  className="group relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(att)}
                    className="relative w-full h-24 bg-slate-100 overflow-hidden cursor-pointer block"
                    title={t('openAttachmentBtn')}
                  >
                    <ResolvedAttachmentImage
                      src={att.url}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                    />
                    <span className="absolute bottom-1.5 end-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-900/70 text-white text-[10px] font-medium">
                      <Eye className="w-3 h-3" />
                    </span>
                  </button>
                  <div className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 bg-white border-t border-slate-100">
                    <span dir="auto" className="text-[11px] font-medium text-slate-700 truncate">
                      {att.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={downloadingKey === `img_${idx}`}
                        onClick={() => void handleDownload(`img_${idx}`, att.url, att.name)}
                        title={t('downloadFileBtn')}
                        aria-label={t('downloadFileBtn')}
                        className="p-1 rounded-md text-slate-500 hover:text-teal-700 hover:bg-teal-50 cursor-pointer disabled:opacity-50"
                      >
                        {downloadingKey === `img_${idx}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {editable && onRemove && (
                        <button
                          type="button"
                          onClick={() => onRemove(idx)}
                          title={t('removeAttachmentBtn')}
                          aria-label={t('removeAttachmentBtn')}
                          className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={`${att.name}_${idx}`}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <span dir="auto" className="text-xs font-medium text-slate-800 truncate">
                    {att.name}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingKey === `doc_${idx}`}
                    onClick={() => void handleDownload(`doc_${idx}`, att.url, att.name)}
                    title={t('downloadFileBtn')}
                    aria-label={t('downloadFileBtn')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 hover:border-teal-600 text-teal-800 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {downloadingKey === `doc_${idx}` ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Download className="w-3 h-3" />
                    )}
                  </button>
                  {editable && onRemove && (
                    <button
                      type="button"
                      onClick={() => onRemove(idx)}
                      title={t('removeAttachmentBtn')}
                      aria-label={t('removeAttachmentBtn')}
                      className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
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

      {localPreview && (
        <div
          onClick={() => setLocalPreview(null)}
          className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-4 space-y-3 max-h-[92dvh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2">
              <span dir="auto" className="text-xs font-bold text-slate-800 truncate">
                {localPreview.name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={downloadingKey === 'preview'}
                  onClick={() => void handleDownload('preview', localPreview.url, localPreview.name)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                >
                  {downloadingKey === 'preview' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {downloadingKey === 'preview'
                      ? t('downloadingBusyLabel')
                      : t('downloadFileBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setLocalPreview(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto flex items-center justify-center bg-slate-100 rounded-xl p-2">
              <ResolvedAttachmentImage
                src={localPreview.url}
                alt={localPreview.name}
                referrerPolicy="no-referrer"
                className="max-h-[75dvh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
