import type { ComponentType } from 'react';
import { Headphones, Mail, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { ContactLinksConfig } from '../types/sila';

export type SocialPlatformId =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'youtube'
  | 'tiktok'
  | 'linkedin'
  | 'telegram'
  | 'whatsapp'
  | 'email';

export interface SocialPlatformMeta {
  id: SocialPlatformId;
  field: keyof Omit<ContactLinksConfig, 'updated_by' | 'updated_at'>;
  labelKey: TranslationKey;
  labelAr: string;
  labelEn: string;
  brandClass: string;
  Icon: ComponentType<{ className?: string }>;
}

function FacebookSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.6-1.5h1.7V4.9c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H8v3h2.4v8h3.1z" />
    </svg>
  );
}

function InstagramSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

function XTwitterSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function YouTubeSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z" />
    </svg>
  );
}

function TikTokSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.3 0 .59.05.86.12V9.01a6.34 6.34 0 0 0-.86-.06A6.34 6.34 0 0 0 3 15.28a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.76a4.85 4.85 0 0 1-.87-.07z" />
    </svg>
  );
}

function LinkedInSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

function TelegramSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M21.9 3.6a1.2 1.2 0 0 0-1.3-.2L2.8 10.6a1.1 1.1 0 0 0 .1 2.1l4.4 1.5 1.7 5.3a1 1 0 0 0 1.7.4l2.7-2.6 4.6 3.4a1.2 1.2 0 0 0 1.9-.7l3-15a1.2 1.2 0 0 0-1-1.4zM9.6 15.1l-.4 3.1-.9-3 9.7-6.9-8.4 6.8z" />
    </svg>
  );
}

function WhatsAppSvg({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.86 9.86 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.51 2 12.04 2zm5.77 14.07c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.2-1.18-1.57-1.18-2.99 0-1.42.74-2.12 1-2.41.26-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2 1.11.99 2.04 1.3 2.33 1.44.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.26.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.69-.17 1.37z" />
    </svg>
  );
}

export const SOCIAL_PLATFORMS: SocialPlatformMeta[] = [
  {
    id: 'whatsapp',
    field: 'whatsapp_url',
    labelKey: 'socialWhatsapp',
    labelAr: 'واتساب',
    labelEn: 'WhatsApp',
    brandClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-600 hover:text-white hover:border-emerald-600',
    Icon: WhatsAppSvg,
  },
  {
    id: 'facebook',
    field: 'facebook_url',
    labelKey: 'socialFacebook',
    labelAr: 'فيسبوك',
    labelEn: 'Facebook',
    brandClass: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-600 hover:text-white hover:border-blue-600',
    Icon: FacebookSvg,
  },
  {
    id: 'instagram',
    field: 'instagram_url',
    labelKey: 'socialInstagram',
    labelAr: 'إنستغرام',
    labelEn: 'Instagram',
    brandClass: 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-600 hover:text-white hover:border-pink-600',
    Icon: InstagramSvg,
  },
  {
    id: 'telegram',
    field: 'telegram_url',
    labelKey: 'socialTelegram',
    labelAr: 'تيليجرام',
    labelEn: 'Telegram',
    brandClass: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-600 hover:text-white hover:border-sky-600',
    Icon: TelegramSvg,
  },
  {
    id: 'youtube',
    field: 'youtube_url',
    labelKey: 'socialYoutube',
    labelAr: 'يوتيوب',
    labelEn: 'YouTube',
    brandClass: 'bg-red-50 text-red-700 border-red-200 hover:bg-red-600 hover:text-white hover:border-red-600',
    Icon: YouTubeSvg,
  },
  {
    id: 'tiktok',
    field: 'tiktok_url',
    labelKey: 'socialTiktok',
    labelAr: 'تيك توك',
    labelEn: 'TikTok',
    brandClass: 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-900 hover:text-white hover:border-slate-900',
    Icon: TikTokSvg,
  },
  {
    id: 'x',
    field: 'x_url',
    labelKey: 'socialX',
    labelAr: 'منصة X',
    labelEn: 'X',
    brandClass: 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-900 hover:text-white hover:border-slate-900',
    Icon: XTwitterSvg,
  },
  {
    id: 'linkedin',
    field: 'linkedin_url',
    labelKey: 'socialLinkedin',
    labelAr: 'لينكدإن',
    labelEn: 'LinkedIn',
    brandClass: 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-700 hover:text-white hover:border-blue-700',
    Icon: LinkedInSvg,
  },
  {
    id: 'email',
    field: 'support_email',
    labelKey: 'socialEmail',
    labelAr: 'البريد الرسمي',
    labelEn: 'Official Email',
    brandClass: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-700 hover:text-white hover:border-teal-700',
    Icon: Mail,
  },
];

export function resolveSafeContactHref(
  platform: SocialPlatformMeta,
  config: ContactLinksConfig
): string | null {
  const raw = (config[platform.field] || '').trim();
  if (!raw) return null;
  if (platform.id === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return null;
    return `mailto:${raw}`;
  }
  if (/^https?:\/\/.+/i.test(raw)) {
    return raw;
  }
  return null;
}

export function getActiveSocialLinks(config: ContactLinksConfig) {
  return SOCIAL_PLATFORMS.map((platform) => {
    const href = resolveSafeContactHref(platform, config);
    return href ? { platform, href } : null;
  }).filter((item): item is { platform: SocialPlatformMeta; href: string } => item !== null);
}

interface SocialIconsBarProps {
  config: ContactLinksConfig;
  size?: 'sm' | 'lg';
}

export function SocialIconsBar({ config, size = 'sm' }: SocialIconsBarProps) {
  const { t } = useLanguage();
  const activeLinks = getActiveSocialLinks(config);

  if (activeLinks.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {activeLinks.map(({ platform, href }) => {
        const Icon = platform.Icon;
        const label = t(platform.labelKey);
        return (
          <a
            key={platform.id}
            href={href}
            target={platform.id === 'email' ? undefined : '_blank'}
            rel={platform.id === 'email' ? undefined : 'noopener noreferrer'}
            aria-label={label}
            title={label}
            className={`inline-flex items-center justify-center rounded-xl border transition-all duration-150 cursor-pointer ${platform.brandClass} ${
              size === 'lg' ? 'w-12 h-12 shadow-xs hover:-translate-y-0.5' : 'w-9 h-9'
            }`}
          >
            <Icon className={size === 'lg' ? 'w-5 h-5' : 'w-4 h-4'} />
          </a>
        );
      })}
    </div>
  );
}

interface ContactUsModalProps {
  open: boolean;
  config: ContactLinksConfig;
  onClose: () => void;
}

export function ContactUsModal({ open, config, onClose }: ContactUsModalProps) {
  const { t } = useLanguage();

  if (!open) return null;

  const activeLinks = getActiveSocialLinks(config);

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
              <Headphones className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-slate-900 truncate">
              {t('contactModalTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeBtn')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 text-center">
          <p className="text-sm text-slate-600 leading-relaxed">
            {t('contactModalSubtitle')}
          </p>

          {activeLinks.length > 0 ? (
            <div className="py-2">
              <SocialIconsBar config={config} size="lg" />
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
              {t('contactModalEmpty')}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {t('closeBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
