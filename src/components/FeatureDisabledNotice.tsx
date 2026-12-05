import { PauseCircle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

interface FeatureDisabledNoticeProps {
  title?: string;
  message: string;
  compact?: boolean;
}

export function FeatureDisabledNotice({
  title,
  message,
  compact = false,
}: FeatureDisabledNoticeProps) {
  const { t } = useLanguage();
  const heading = title || t('featurePausedHeading');

  if (compact) {
    return (
      <div
        role="status"
        className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/80 text-xs text-amber-950"
      >
        <PauseCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-0.5">
          <p className="font-bold">{heading}</p>
          <p dir="auto" className="text-amber-900 leading-relaxed">
            {message}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="bg-amber-50/70 border border-amber-200 rounded-2xl p-6 text-center space-y-2.5"
    >
      <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
        <PauseCircle className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-bold text-slate-900">{heading}</h3>
      <p dir="auto" className="text-xs text-slate-700 max-w-md mx-auto leading-relaxed">
        {message}
      </p>
    </div>
  );
}
