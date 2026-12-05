import React, { useEffect, useRef, useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { onSnapshot } from '../lib/firestoreReadAudit';
import { registerListener } from '../lib/listenerRegistry';
import { useAppLifecycleState } from '../lib/appLifecycle';
import { AlertCircle, Check, MessageCircle, Pencil, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { db } from '../lib/firebase';
import { formatFirestoreUiError } from '../lib/firestoreErrors';
import { formatDateTime, toDate } from '../lib/utils';
import { addListingComment, deleteListingComment, updateListingComment } from '../services/silaData';
import { Listing, ListingComment } from '../types/sila';
import { SafeInput, SafeTextarea, flushFieldValue } from './SafeTextField';
import { FeatureDisabledNotice } from './FeatureDisabledNotice';
import { getSafeRemoteNumber, REMOTE_LIMIT_BOUNDS } from '../lib/remoteConfig';

interface ListingCommentsPanelProps {
  listing: Listing;
  onOpenAuth: () => void;
  defaultExpanded?: boolean;
  commentsEnabled?: boolean;
  disabledMessage?: string;
  maxCommentsPerListing?: number;
}

export function ListingCommentsPanel({
  listing,
  onOpenAuth,
  defaultExpanded = true,
  commentsEnabled = true,
  disabledMessage,
  maxCommentsPerListing,
}: ListingCommentsPanelProps) {
  const { lang, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile, isSuperAdmin } = useAuth();
  const { isBackgrounded } = useAppLifecycleState();

  const [comments, setComments] = useState<ListingComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const contentRef = useRef<HTMLInputElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setErrorMsg('');
    setEditingId(null);
    setEditingContent('');
    setConfirmDeleteId(null);
  }, [listing.id]);

  useEffect(() => {
    if (!defaultExpanded || isBackgrounded) return;
    setLoading(true);
    const q = query(
      collection(db, 'listings', listing.id, 'comments'),
      where('listing_id', '==', listing.id)
    );
    const unsub = registerListener(
      {
        key: 'marketplace:listing_comments',
        path: `listings/${listing.id}/comments`,
        screen: 'marketplace',
        essential: false,
      },
      () =>
        onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => {
              const data = d.data({ serverTimestamps: 'estimate' });
              return {
                id: d.id,
                listing_id: String(data.listing_id),
                listing_creator_id: String(data.listing_creator_id),
                author_id: String(data.author_id),
                author_name: String(data.author_name),
                author_username: data.author_username ? String(data.author_username) : undefined,
                content: String(data.content),
                created_at: toDate(data.created_at),
                updated_at: data.updated_at ? toDate(data.updated_at) : undefined,
              };
            });
            list.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
            setComments(list);
            setLoading(false);
          },
          (err) => {
            console.error('Comments listener error:', err);
            setLoading(false);
            setErrorMsg(formatFirestoreUiError(err, lang));
          }
        )
    );
    return () => unsub();
  }, [listing.id, defaultExpanded, isBackgrounded, lang]);

  const isPostAuthor = profile?.uid === listing.creator_id;
  const safeMaxComments = getSafeRemoteNumber(
    maxCommentsPerListing,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.fallback,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.min,
    REMOTE_LIMIT_BOUNDS.max_comments_per_listing.max
  );
  const reachedCommentsLimit = comments.length >= safeMaxComments;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!commentsEnabled) {
      setErrorMsg(disabledMessage || t('commentsPausedError'));
      return;
    }
    if (reachedCommentsLimit) {
      setErrorMsg(t('commentsLimitReachedError', { max: safeMaxComments }));
      return;
    }
    if (!firebaseUser || !profile) {
      onOpenAuth();
      return;
    }
    if (!isEmailVerified) {
      setErrorMsg(t('verifyEmailBeforeCommentError'));
      return;
    }
    const trimmed = flushFieldValue(contentRef, content).trim();
    if (!trimmed) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      await addListingComment({
        listing,
        author: profile,
        content: trimmed,
      });
      setContent('');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent, commentId: string) => {
    e.preventDefault();
    if (editBusy) return;
    const trimmed = flushFieldValue(editTextareaRef, editingContent).trim();
    if (!trimmed) return;
    setErrorMsg('');
    setEditBusy(true);
    try {
      await updateListingComment({
        listingId: listing.id,
        commentId,
        content: trimmed,
      });
      setEditingId(null);
      setEditingContent('');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (deletingId) return;
    setErrorMsg('');
    setDeletingId(commentId);
    try {
      await deleteListingComment(listing.id, commentId);
      setConfirmDeleteId(null);
      if (editingId === commentId) {
        setEditingId(null);
        setEditingContent('');
      }
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, lang));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="pt-4 border-t border-slate-100 space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
          <MessageCircle className="w-3.5 h-3.5 text-teal-700" />
          <span>{t('commentsTitle')}</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="tabular-nums text-slate-500">{comments.length}</span>
        </span>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span dir="auto" className="break-words">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label={t('closeBtn')}
            className="p-0.5 text-red-500 hover:text-red-800 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
      ) : comments.length === 0 ? (
        <p className="text-xs text-slate-500">{t('noCommentsYet')}</p>
      ) : (
        <div className="space-y-2.5 max-h-72 overflow-y-auto">
          {comments.map((c) => {
            const canEdit = profile?.uid === c.author_id;
            const canDelete = profile?.uid === c.author_id || isSuperAdmin;
            const authorIsOwner = c.author_id === listing.creator_id;
            const isEditing = editingId === c.id;
            const isConfirmingDelete = confirmDeleteId === c.id;

            return (
              <div
                key={c.id}
                className="bg-slate-50 rounded-lg px-3 py-2.5 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center flex-wrap gap-1.5 text-slate-600 min-w-0">
                    <span dir="auto" className="font-semibold text-slate-900 truncate">
                      {c.author_name}
                    </span>
                    {c.author_username && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          @{c.author_username}
                        </span>
                      </>
                    )}
                    {authorIsOwner && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-teal-700">{t('postAuthorBadge')}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatDateTime(c.created_at, lang)}
                    </span>
                    {c.updated_at && (
                      <span className="text-[10px] italic text-slate-400">
                        ({t('editedLabel')})
                      </span>
                    )}
                  </div>

                  {(canEdit || canDelete) && !isEditing && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-md px-1.5 py-0.5">
                          <span className="text-[10px] font-semibold text-red-700">
                            {t('deleteCommentConfirm')}
                          </span>
                          <button
                            type="button"
                            disabled={deletingId === c.id}
                            onClick={() => void handleDelete(c.id)}
                            className="px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {deletingId === c.id ? '...' : t('deleteBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold cursor-pointer"
                          >
                            {t('cancelBtn')}
                          </button>
                        </div>
                      ) : (
                        <>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setEditingId(c.id);
                                setEditingContent(c.content);
                              }}
                              aria-label={t('editBtn')}
                              title={t('editBtn')}
                              className="p-1 text-slate-400 hover:text-teal-700 rounded cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setConfirmDeleteId(c.id);
                              }}
                              aria-label={t('deleteBtn')}
                              title={t('deleteBtn')}
                              className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <form onSubmit={(e) => void handleSaveEdit(e, c.id)} className="space-y-2 pt-1">
                    <SafeTextarea
                      ref={editTextareaRef}
                      rows={2}
                      value={editingContent}
                      onValueChange={setEditingContent}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-teal-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="submit"
                        disabled={editBusy || !editingContent.trim()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        <span>{editBusy ? '...' : t('saveEditBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditingContent('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>{t('cancelBtn')}</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <p dir="auto" className="text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                    {c.content}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!commentsEnabled ? (
        <FeatureDisabledNotice
          compact
          message={disabledMessage || t('commentsPausedError')}
        />
      ) : reachedCommentsLimit ? (
        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 font-medium">
          {t('commentsLimitReachedError', { max: safeMaxComments })}
        </div>
      ) : firebaseUser && isEmailVerified && profile ? (
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2 pt-1">
          <SafeInput
            ref={contentRef}
            type="text"
            value={content}
            onValueChange={setContent}
            placeholder={isPostAuthor ? t('replyPlaceholder') : t('addCommentPlaceholder')}
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
          />
          <button
            type="submit"
            disabled={submitting || !content.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{t('postCommentBtn')}</span>
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={onOpenAuth}
          className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
        >
          {t('commentSignInPrompt')}
        </button>
      )}
    </div>
  );
}
