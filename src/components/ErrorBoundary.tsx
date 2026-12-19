import { TriangleAlert } from 'lucide-react';
import { Component, type ContextType, type ErrorInfo, type ReactNode } from 'react';
import { I18nContext } from '@/i18n/context';

interface State {
  error: Error | null;
}

/**
 * Keeps a failing page from blanking the whole app: the header and nav stay,
 * and the page area offers a retry. Keyed by route in Shell, so navigating resets it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  static contextType = I18nContext;
  declare context: ContextType<typeof I18nContext>;
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page error', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { t } = this.context;
    const staleBuild = /dynamically imported module|module script|Loading chunk/i.test(error.message);
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-16 text-center shadow-card">
        <TriangleAlert className="mb-3 size-6 text-fg-3" />
        <div className="text-[15px] font-medium text-fg">{t(staleBuild ? 'error.boundary.stale' : 'error.boundary.title')}</div>
        <p className="mt-1.5 max-w-md text-[13.5px] text-fg-2">
          {t(staleBuild ? 'error.boundary.staleBody' : 'error.boundary.body')}
        </p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={() => location.reload()} className="inline-flex h-8 items-center rounded-lg bg-fg px-3 text-[13px] font-medium text-bg hover:opacity-90">
            {t('common.reload')}
          </button>
          {!staleBuild && (
            <button type="button" onClick={() => this.setState({ error: null })} className="inline-flex h-8 items-center rounded-lg border border-line bg-surface px-3 text-[13px] font-medium text-fg hover:bg-surface-2">
              {t('common.tryAgain')}
            </button>
          )}
        </div>
      </div>
    );
  }
}
