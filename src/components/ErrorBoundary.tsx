import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught application error:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      let displayMessage = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as { error?: string; operationType?: string; path?: string };
        if (parsed && parsed.error) {
          displayMessage = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'} on ${parsed.path})` : ''}`;
        }
      } catch {
        // Keep raw message when not JSON
      }

      return (
        <div className="min-h-screen bg-[#F4F6F7] text-[#0E1C21] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-3xl bg-white border border-[#E4E8EB] shadow-sm p-6 sm:p-7 space-y-4">
            <div className="flex items-center gap-3 text-[#C94626]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-lg font-bold text-[#0E1C21]">
                Connection or Permission Issue
              </h1>
            </div>
            <p className="text-sm text-[#526068] leading-relaxed break-words">
              {displayMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full bg-[#C94626] text-white font-semibold text-sm hover:bg-[#B23B1E] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
