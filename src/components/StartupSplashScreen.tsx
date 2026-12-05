import { useEffect, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { SilaLogo } from './SilaLogo';

interface StartupSplashScreenProps {
  onComplete: () => void;
}

export function StartupSplashScreen({ onComplete }: StartupSplashScreenProps) {
  const { t } = useLanguage();
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 450 : 1350;
    const fadeMs = prefersReduced ? 150 : 320;

    let fadeTimer = 0;
    const holdTimer = window.setTimeout(() => {
      setExiting(true);
      fadeTimer = window.setTimeout(() => {
        onComplete();
      }, fadeMs);
    }, holdMs);

    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [onComplete]);

  const handleSkip = () => {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onComplete();
    }, 180);
  };

  return (
    <div
      role="status"
      aria-label="Sila edu"
      onClick={handleSkip}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] ps-[max(1.5rem,env(safe-area-inset-left,0px))] pe-[max(1.5rem,env(safe-area-inset-right,0px))] select-none transition-[opacity,transform] duration-300 ease-out cursor-pointer ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 38%, #074450 0%, #04323B 58%, #021F25 100%)',
      }}
    >
      <div className="flex flex-col items-center text-center gap-5 sila-splash-enter">
        <div className="p-3 rounded-full bg-white/5 ring-1 ring-white/10 shadow-2xl">
          <SilaLogo size={96} animated />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white font-display">
            <span>Sila </span>
            <span className="text-[#F3AC36]">edu</span>
          </h1>
          <p className="text-xs sm:text-sm text-teal-100/80 font-medium">
            {t('splashSubtitle')}
          </p>
        </div>

        <div className="w-28 h-1 rounded-full bg-white/15 overflow-hidden mt-2">
          <div className="h-full w-full bg-[#F3AC36] rounded-full sila-splash-progress" />
        </div>
      </div>
    </div>
  );
}
