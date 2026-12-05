import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { getTranslation } from '../i18n/translations';
import {
  getLanguageDirection,
  normalizeAppLanguage,
  readStoredOrInitialLanguage,
} from '../lib/languages';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string | number;
  variant?: 'app' | 'section';
  lang?: string;
  onGoHome?: () => void;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, State> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || '',
    };
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  override componentDidCatch(error: Error) {
    console.error('Sila ErrorBoundary caught:', error);
  }

  override render() {
    if (this.state.hasError) {
      const { variant = 'app', lang, onGoHome } = this.props;
      const resolvedLang = normalizeAppLanguage(lang, readStoredOrInitialLanguage());
      const dir = getLanguageDirection(resolvedLang);
      let parsedError =
        this.state.message || getTranslation(resolvedLang, 'errBoundaryAppDefaultMsg');
      try {
        const obj = JSON.parse(this.state.message) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (obj.error) {
          parsedError = `${obj.error}${obj.path ? ` (${obj.operationType ?? 'op'} on ${obj.path})` : ''}`;
        }
      } catch {
        // plain string message
      }

      if (variant === 'section') {
        return (
          <div className="max-w-2xl mx-auto px-4 py-12" dir={dir}>
            <div className="bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
              <div className="flex items-center gap-3 text-amber-700">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h2 className="text-lg font-bold text-slate-900">
                  {getTranslation(resolvedLang, 'errBoundarySectionTitle')}
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed break-words">
                {getTranslation(resolvedLang, 'errBoundarySectionDesc')}
              </p>
              {parsedError && (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-words">
                  {parsedError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '' })}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{getTranslation(resolvedLang, 'errBoundaryRetryBtn')}</span>
                </button>
                {onGoHome && (
                  <button
                    type="button"
                    onClick={() => {
                      this.setState({ hasError: false, message: '' });
                      onGoHome();
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                    <span>{getTranslation(resolvedLang, 'errBoundaryBackAdsBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6" dir={dir}>
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5">
            <div className="flex items-center gap-3 text-amber-700">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-semibold text-slate-900">
                {getTranslation(resolvedLang, 'errBoundaryAppTitle')}
              </h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed break-words">{parsedError}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{getTranslation(resolvedLang, 'errBoundaryReloadBtn')}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
