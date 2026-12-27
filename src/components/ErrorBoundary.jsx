import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('UI ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const isChunkError =
        this.state.error?.message?.includes('dynamically imported module') ||
        this.state.error?.message?.includes('Loading chunk') ||
        this.state.error?.name === 'ChunkLoadError';

      return (
        <div className="glass-panel mx-auto my-8 max-w-lg rounded-2xl p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {isChunkError ? 'App updated — please reload' : 'Something went wrong'}
          </h2>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
            {isChunkError
              ? 'A newer version of Job Radar was deployed while this tab was open.'
              : 'This view hit an unexpected error. You can reload safely without losing saved data.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-600 dark:bg-white dark:text-slate-950 dark:hover:bg-indigo-400"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            Reload App
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
