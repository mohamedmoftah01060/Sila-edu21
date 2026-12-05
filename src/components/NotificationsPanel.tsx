import { User } from 'firebase/auth';
import {
  Bell,
  BellRing,
  CalendarClock,
  CheckCheck,
  Clock,
  CreditCard,
  MessageCircle,
  MessageSquare,
  Settings,
  ShieldAlert,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatDateTime } from '../lib/utils';
import {
  dismissNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/silaData';
import { AppNotification } from '../types/sila';
import { AppSection } from './Navbar';

interface NotificationsPanelProps {
  open: boolean;
  firebaseUser: User | null;
  notifications: AppNotification[];
  onClose: () => void;
  onNavigate: (section: AppSection, relatedId?: string, type?: AppNotification['type']) => void;
  onOpenSettings?: () => void;
  onMarkRead?: (notificationId: string) => void;
  onDismiss?: (notificationId: string) => void;
  onMarkAllRead?: () => void;
}

export function NotificationsPanel({
  open,
  firebaseUser,
  notifications,
  onClose,
  onNavigate,
  onOpenSettings,
  onMarkRead,
  onDismiss,
  onMarkAllRead,
}: NotificationsPanelProps) {
  const { lang, t } = useLanguage();

  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const renderTypeIcon = (type: AppNotification['type']) => {
    if (type === 'new_chat' || type === 'new_message') {
      return <MessageSquare className="w-4 h-4 text-teal-700 shrink-0" />;
    }
    if (type === 'new_enrollment') {
      return <Upload className="w-4 h-4 text-amber-700 shrink-0" />;
    }
    if (type === 'payment_approved') {
      return <CreditCard className="w-4 h-4 text-emerald-700 shrink-0" />;
    }
    if (type === 'group_added') {
      return <Users className="w-4 h-4 text-teal-700 shrink-0" />;
    }
    if (type === 'class_reminder') {
      return <CalendarClock className="w-4 h-4 text-blue-600 shrink-0" />;
    }
    if (type === 'new_comment') {
      return <MessageCircle className="w-4 h-4 text-slate-700 shrink-0" />;
    }
    if (type === 'subscription_update') {
      return <Clock className="w-4 h-4 text-amber-600 shrink-0" />;
    }
    if (type === 'admin_notice') {
      return <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />;
    }
    return <Bell className="w-4 h-4 text-teal-700 shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/30 backdrop-blur-[1px] flex items-start justify-end p-4 sm:p-5 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('notificationsTitle')}
        data-testid="notifications-panel"
        className="mt-14 w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[82dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="w-4 h-4 text-teal-700 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">{t('notificationsTitle')}</h3>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 text-[11px] font-bold bg-teal-700 text-white rounded-md tabular-nums">
                {unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (onMarkAllRead) {
                    onMarkAllRead();
                  } else {
                    void markAllNotificationsRead(notifications, firebaseUser?.uid);
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-teal-800 hover:bg-teal-50 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t('markAllReadBtn')}</span>
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                title={t('bottomTabSettings')}
                aria-label={t('bottomTabSettings')}
                className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('closeBtn')}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Notifications List */}
        <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
          {notifications.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Bell className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-500">{t('noNotificationsYet')}</p>
            </div>
          ) : (
            notifications.map((item) => (
              <div
                key={item.id}
                className={`flex items-stretch transition-colors ${
                  item.is_read ? 'bg-white hover:bg-slate-50' : 'bg-teal-50/50 hover:bg-teal-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!item.is_read) {
                      if (onMarkRead) {
                        onMarkRead(item.id);
                      } else {
                        void markNotificationRead(item.id);
                      }
                    }
                    onNavigate(item.target_section, item.related_id, item.type);
                    onClose();
                  }}
                  className="flex-1 text-start px-4 py-3.5 flex items-start gap-3 min-w-0 cursor-pointer"
                >
                  <div className="mt-0.5">{renderTypeIcon(item.type)}</div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p dir="auto" className="text-xs font-bold text-slate-900 break-words">{item.title}</p>
                      {!item.is_read && (
                        <span className="w-2 h-2 rounded-full bg-teal-700 shrink-0 mt-1" />
                      )}
                    </div>
                    <p dir="auto" className="text-xs text-slate-600 line-clamp-2 break-words">{item.body}</p>
                    <p dir="auto" className="text-[10px] text-slate-400 tabular-nums">
                      {item.sender_name} · {formatDateTime(item.created_at, lang)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onDismiss) {
                      onDismiss(item.id);
                    } else {
                      void dismissNotification(item.id);
                    }
                  }}
                  aria-label={t('dismissNotificationAria')}
                  title={t('dismissBtn')}
                  className="px-2.5 flex items-start pt-3.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100/70 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
