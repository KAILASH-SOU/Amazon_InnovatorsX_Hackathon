/**
 * Top-level React error boundary preventing blank screens during unexpected render errors.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Avoid logging potentially sensitive React props to browser console in production demos.
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="app-shell">
          <section className="card">
            <h1>Something went wrong</h1>
            <p className="muted">
              An unexpected UI error occurred. Reload the page or open the offline Draw Lab.
            </p>
            <div className="row-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  window.location.reload();
                }}
              >
                Reload App
              </button>
              <a href="#/lab" className="ghost-btn" style={{ textDecoration: 'none' }}>
                Open Draw Lab
              </a>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
