import { getApiBaseUrl } from "./api";
import {
  createClientErrorReporter,
  ReportClientErrorContext,
  resolveClientLogsEnabled,
} from "./client-logger-core";

const defaultReporter = createClientErrorReporter({
  isEnabled: () =>
    resolveClientLogsEnabled(
      import.meta.env.VITE_CLIENT_LOGS_ENABLED,
      import.meta.env.PROD
    ),
  getEndpoint: () => `${getApiBaseUrl()}/api/client-logs`,
});

export function reportClientError(
  error: unknown,
  context?: ReportClientErrorContext
): boolean {
  return defaultReporter.reportClientError(error, context);
}

let uninstallGlobalHandlers: (() => void) | null = null;

export function installGlobalErrorHandlers(): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  if (uninstallGlobalHandlers) {
    return uninstallGlobalHandlers;
  }

  const handleWindowError = (event: ErrorEvent) => {
    if (!event.error && !event.message) {
      return;
    }
    const location =
      event.filename && event.lineno
        ? `${event.filename}:${event.lineno}:${event.colno || 0}`
        : undefined;

    reportClientError(event.error ?? new Error(event.message), {
      sourceLocation: location,
    });
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    reportClientError(
      event.reason ?? new Error("Unhandled promise rejection")
    );
  };

  window.addEventListener("error", handleWindowError);
  window.addEventListener("unhandledrejection", handleUnhandledRejection);

  uninstallGlobalHandlers = () => {
    window.removeEventListener("error", handleWindowError);
    window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    uninstallGlobalHandlers = null;
  };

  return uninstallGlobalHandlers;
}
