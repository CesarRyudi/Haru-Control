import { Component, ErrorInfo, ReactNode } from "react";
import { reportClientError } from "../services/client-logger";
import "./ErrorBoundary.css";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportClientError(error, {
      componentStack: errorInfo.componentStack ?? undefined,
    });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-screen" role="alert">
          <div className="error-boundary-card">
            <img
              src="/icon.png"
              alt="Haru Control"
              className="haru-mascot-avatar haru-mascot-avatar-md"
            />
            <h1 className="error-boundary-title">Algo deu errado</h1>
            <p className="error-boundary-description">
              Ocorreu um erro inesperado na tela. Recarregue o aplicativo para
              continuar o atendimento.
            </p>
            <div className="error-boundary-actions">
              <button
                type="button"
                className="error-boundary-btn-primary"
                onClick={this.handleReload}
              >
                Recarregar aplicativo
              </button>
              <button
                type="button"
                className="error-boundary-btn-secondary"
                onClick={this.handleRetry}
              >
                Tentar novamente
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
