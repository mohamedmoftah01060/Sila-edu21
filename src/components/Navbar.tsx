import type { ComponentType } from 'react';
import {
  Bell,
  FilePenLine,
  Globe,
  GraduationCap,
  Headphones,
  LogIn,
  LogOut,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { getLanguageMeta } from '../lib/languages';
import { cn } from '../lib/utils';
import { SilaLogo } from './SilaLogo';
import type { WorkspaceTab } from './WorkspaceView';

export type AppSection = 'marketplace' | 'mypage' | 'workspace' | 'classroom' | 'settings' | 'admin';

interface NavbarProps {
  activeSection: AppSection;
  activeWorkspaceTab?: WorkspaceTab;
  unreadNotificationsCount: number;
  chatsCount?: number;
  onNavigate: (section: AppSection) => void;
  onOpenChats: () => void;
  onOpenMyProfile: () => void;
  onOpenProfileSettings: () => void;
  onOpenNotifications: () => void;
  onOpenContact: () => void;
  onOpenAuth: () => void;
  onOpenLanguageSettings?: () => void;
  isVerificationLocked?: boolean;
}

export function Navbar({
  activeSection,
  activeWorkspaceTab = 'chats',
  unreadNotificationsCount,
  chatsCount = 0,
  onNavigate,
  onOpenChats,
  onOpenMyProfile,
  onOpenProfileSettings,
  onOpenNotifications,
  onOpenContact,
  onOpenAuth,
  onOpenLanguageSettings,
  isVerificationLocked = false,
}: NavbarProps) {
  const { lang, toggleLang, t } = useLanguage();
  const { firebaseUser, isEmailVerified, profile, isSuperAdmin, signOut } = useAuth();
  const currentLangMeta = getLanguageMeta(lang);
  const lockNavigation = Boolean(isVerificationLocked || (firebaseUser && !isEmailVerified));

  const isProfileActive = activeSection === 'workspace' && activeWorkspaceTab === 'profile';
  const isChatsActive = activeSection === 'workspace' && activeWorkspaceTab !== 'profile';

  const currentSectionLabel =
    activeSection === 'marketplace'
      ? t('bottomTabMarketplace')
      : activeSection === 'mypage'
      ? t('bottomTabMyPage')
      : activeSection === 'classroom'
      ? t('bottomTabClassroom')
      : activeSection === 'settings'
      ? t('bottomTabSettings')
      : activeSection === 'admin'
      ? t('bottomTabAdmin')
      : isProfileActive
      ? t('bottomTabProfile')
      : t('bottomTabChats');

  const bottomTabs: {
    id: string;
    label: string;
    icon: ComponentType<{ className?: string }>;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      id: 'alerts',
      label: t('bottomTabAlerts'),
      icon: Bell,
      active: false,
      badge: unreadNotificationsCount,
      onClick: onOpenNotifications,
    },
    {
      id: 'chats',
      label: t('bottomTabChats'),
      icon: MessageSquare,
      active: isChatsActive,
      badge: chatsCount > 0 ? chatsCount : undefined,
      onClick: onOpenChats,
    },
    {
      id: 'classroom',
      label: t('bottomTabClassroom'),
      icon: GraduationCap,
      active: activeSection === 'classroom',
      onClick: () => onNavigate('classroom'),
    },
    {
      id: 'mypage',
      label: t('bottomTabMyPage'),
      icon: FilePenLine,
      active: activeSection === 'mypage',
      onClick: () => onNavigate('mypage'),
    },
    {
      id: 'marketplace',
      label: t('bottomTabMarketplace'),
      icon: Search,
      active: activeSection === 'marketplace',
      onClick: () => onNavigate('marketplace'),
    },
    {
      id: 'profile',
      label: t('bottomTabProfile'),
      icon: User,
      active: isProfileActive,
      onClick: onOpenMyProfile,
    },
    {
      id: 'settings',
      label: t('bottomTabSettings'),
      icon: Settings,
      active: activeSection === 'settings',
      onClick: () => onNavigate('settings'),
    },
  ];

  if (isSuperAdmin) {
    bottomTabs.push({
      id: 'admin',
      label: t('bottomTabAdmin'),
      icon: ShieldCheck,
      active: activeSection === 'admin',
      onClick: () => onNavigate('admin'),
    });
  }

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur border-b border-slate-200 pt-[env(safe-area-inset-top,0px)] ps-[env(safe-area-inset-left,0px)] pe-[env(safe-area-inset-right,0px)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-14 sm:min-h-16 py-2 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {/* Brand + Current Section Title */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                if (!lockNavigation) onNavigate('marketplace');
              }}
              className="inline-flex items-center gap-2 text-base sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-teal-700 rounded min-h-[40px]"
            >
              <SilaLogo size={28} />
              <span>Sila edu</span>
            </button>
            {!lockNavigation && activeSection !== 'marketplace' && (
              <>
                <span className="text-slate-300 select-none shrink-0" aria-hidden="true">
                  /
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-800 truncate">
                  {currentSectionLabel}
                </span>
              </>
            )}
          </div>

          {/* Right Utilities: Contact Us + Language toggle + Account + Sign out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
            <button
              type="button"
              onClick={onOpenContact}
              title={t('contactUsBtn')}
              aria-label={t('contactUsBtn')}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-medium text-teal-800 bg-teal-50/70 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Headphones className="w-4 h-4 text-teal-700 shrink-0" />
              <span className="hidden sm:inline">{t('contactUsBtn')}</span>
            </button>

            <button
              type="button"
              data-testid="navbar-language-btn"
              onClick={onOpenLanguageSettings ?? toggleLang}
              title={t('changeLanguageBtn')}
              aria-label={t('changeLanguageBtn')}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="hidden sm:inline">{currentLangMeta.nativeName}</span>
            </button>

            {firebaseUser ? (
              <div className="flex items-center gap-1.5 min-w-0">
                {!lockNavigation ? (
                  <button
                    type="button"
                    onClick={onOpenProfileSettings}
                    title={t('editAccountSecurityBtn')}
                    className="inline-flex items-center gap-2 ps-1.5 pe-2.5 py-1 min-h-[38px] rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors cursor-pointer max-w-[140px] sm:max-w-[200px]"
                  >
                    {profile?.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt={profile.full_name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center shrink-0">
                        {isSuperAdmin ? (
                          <ShieldCheck className="w-4 h-4" />
                        ) : (
                          <User className="w-3.5 h-3.5" />
                        )}
                      </span>
                    )}
                    <span className="truncate hidden sm:inline">
                      {profile?.full_name || firebaseUser.email}
                    </span>
                  </button>
                ) : (
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[38px] rounded-full border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900 max-w-[200px]">
                    <span className="truncate">{firebaseUser.email}</span>
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => void signOut()}
                  title={t('signOut')}
                  aria-label={t('signOut')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 min-h-[38px] text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span>{t('signIn')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Persistent Bottom Tab Navigation Bar (hidden until email verification is complete) */}
      {!lockNavigation && (
      <nav
        aria-label={t('bottomNavigationAria')}
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_20px_-8px_rgba(15,23,42,0.12)] pb-[env(safe-area-inset-bottom,0px)] ps-[env(safe-area-inset-left,0px)] pe-[env(safe-area-inset-right,0px)]"
      >
        <div className="max-w-4xl mx-auto px-1.5 sm:px-4 h-16 flex items-stretch justify-around gap-0.5">
          {bottomTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`bottom-tab-${tab.id}`}
                onClick={tab.onClick}
                aria-current={tab.active ? 'page' : undefined}
                className={cn(
                  'relative flex-1 flex flex-col items-center justify-center gap-1 py-1.5 px-0.5 sm:px-1 rounded-lg transition-colors cursor-pointer min-w-0',
                  tab.active
                    ? 'text-teal-800'
                    : 'text-slate-500 hover:text-slate-900'
                )}
              >
                {tab.active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-teal-700"
                  />
                )}
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={cn(
                      'w-5 h-5 transition-transform',
                      tab.active && 'stroke-[2.4]'
                    )}
                  />
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={cn(
                        'absolute -top-1.5 -end-2.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums',
                        tab.id === 'alerts'
                          ? 'bg-rose-600 text-white'
                          : 'bg-teal-700 text-white'
                      )}
                    >
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </span>
                <span
                  className={cn(
                    'text-[10px] sm:text-[11px] leading-tight truncate max-w-full',
                    tab.active ? 'font-bold text-teal-800' : 'font-medium'
                  )}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      )}
    </>
  );
}
