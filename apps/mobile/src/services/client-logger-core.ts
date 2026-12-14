export interface ClientErrorPayload {
  message: string;
  stack?: string;
  url?: string;
  userAgent?: string;
}

export interface ReportClientErrorContext {
  componentStack?: string;
  sourceLocation?: string;
  url?: string;
}

export interface ClientErrorReporterOptions {
  isEnabled: () => boolean;
  getEndpoint: () => string;
  maxErrorsPerMinute?: number;
  windowMs?: number;
  dedupWindowMs?: number;
  maxPayloadBytes?: number;
  now?: () => number;
  getCurrentUrl?: () => string | undefined;
  getUserAgent?: () => string | undefined;
  sendBeacon?: (url: string, data: BodyInit | null) => boolean;
  fetchFn?: typeof fetch;
}

export interface ClientErrorReporter {
  reportClientError: (error: unknown, context?: ReportClientErrorContext) => boolean;
  reset: () => void;
}

const DEFAULT_MAX_ERRORS_PER_MINUTE = 10;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_PAYLOAD_BYTES = 3900;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_STACK_LENGTH = 2500;
const MAX_URL_LENGTH = 500;
const MAX_USER_AGENT_LENGTH = 300;
const SENSITIVE_QUERY_KEYS = /^(token|refresh_?token|password|secret|api_?key|authorization|pin|cookie)$/i;

export function resolveClientLogsEnabled(
  envFlag: string | boolean | undefined,
  isProd: boolean
): boolean {
  if (envFlag === false || envFlag === "false" || envFlag === "0") {
    return false;
  }
  if (envFlag === true || envFlag === "true" || envFlag === "1") {
    return true;
  }
  return Boolean(isProd);
}

function truncateString(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

export function sanitizeClientUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== "string") {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.test(key)) {
        parsed.searchParams.set(key, "[REDACTED]");
      }
    }
    return truncateString(parsed.toString(), MAX_URL_LENGTH);
  } catch {
    return truncateString(trimmed, MAX_URL_LENGTH);
  }
}

function normalizeUnknownError(
  error: unknown,
  context?: ReportClientErrorContext
): { message: string; stack?: string } {
  let message = "Unknown client error";
  let stack: string | undefined;

  if (error instanceof Error) {
    message = error.message || error.name || message;
    stack = error.stack;
  } else if (typeof error === "string") {
    message = error;
  } else if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      message = record.message;
    } else {
      try {
        message = JSON.stringify(error);
      } catch {
        message = String(error);
      }
    }
    if (typeof record.stack === "string") {
      stack = record.stack;
    }
  } else if (error !== undefined && error !== null) {
    message = String(error);
  }

  const extraStackParts: string[] = [];
  if (stack) {
    extraStackParts.push(stack.trim());
  }
  if (context?.sourceLocation) {
    extraStackParts.push(`Location: ${context.sourceLocation.trim()}`);
  }
  if (context?.componentStack) {
    extraStackParts.push(`ComponentStack:${context.componentStack.trim()}`);
  }

  const combinedStack =
    extraStackParts.length > 0 ? truncateString(extraStackParts.join("\n"), MAX_STACK_LENGTH) : undefined;

  return {
    message: truncateString(message.trim() || "Unknown client error", MAX_MESSAGE_LENGTH),
    stack: combinedStack,
  };
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

function serializeWithinLimit(payload: ClientErrorPayload, maxBytes: number): string {
  const candidate: ClientErrorPayload = { ...payload };
  let serialized = JSON.stringify(candidate);

  if (getUtf8ByteLength(serialized) <= maxBytes) {
    return serialized;
  }

  if (candidate.stack) {
    const originalStack = candidate.stack;
    let stackLen = originalStack.length;
    while (stackLen > 0 && getUtf8ByteLength(serialized) > maxBytes) {
      stackLen = Math.max(0, stackLen - 250);
      candidate.stack =
        stackLen > 0 ? truncateString(originalStack, stackLen) : undefined;
      serialized = JSON.stringify(candidate);
    }
  }

  if (getUtf8ByteLength(serialized) > maxBytes) {
    let msgLen = candidate.message.length;
    while (msgLen > 64 && getUtf8ByteLength(serialized) > maxBytes) {
      msgLen = Math.max(64, msgLen - 100);
      candidate.message = truncateString(candidate.message, msgLen);
      serialized = JSON.stringify(candidate);
    }
  }

  return serialized;
}

export function createClientErrorReporter(
  options: ClientErrorReporterOptions
): ClientErrorReporter {
  const maxErrorsPerMinute = options.maxErrorsPerMinute ?? DEFAULT_MAX_ERRORS_PER_MINUTE;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const dedupWindowMs = options.dedupWindowMs ?? DEFAULT_WINDOW_MS;
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const now = options.now ?? (() => Date.now());

  const recentTimestamps: number[] = [];
  const recentFingerprints = new Map<string, number>();

  const pruneState = (currentTime: number) => {
    while (recentTimestamps.length > 0 && currentTime - recentTimestamps[0] >= windowMs) {
      recentTimestamps.shift();
    }
    for (const [key, timestamp] of recentFingerprints.entries()) {
      if (currentTime - timestamp >= dedupWindowMs) {
        recentFingerprints.delete(key);
      }
    }
  };

  const reportClientError = (error: unknown, context?: ReportClientErrorContext): boolean => {
    try {
      if (!options.isEnabled()) {
        return false;
      }

      const normalized = normalizeUnknownError(error, context);

      // Avoid infinite loops if reporting itself fails
      if (
        normalized.message.includes("/api/client-logs") ||
        (normalized.stack && normalized.stack.includes("/api/client-logs"))
      ) {
        return false;
      }

      const currentTime = now();
      pruneState(currentTime);

      if (recentTimestamps.length >= maxErrorsPerMinute) {
        return false;
      }

      const rawUrl =
        context?.url ??
        (options.getCurrentUrl
          ? options.getCurrentUrl()
          : typeof window !== "undefined"
          ? window.location.href
          : undefined);
      const url = sanitizeClientUrl(rawUrl);

      const firstStackLine = normalized.stack ? normalized.stack.split("\n")[0] : "";
      const fingerprint = `${normalized.message}|${firstStackLine}|${url ?? ""}`;
      if (recentFingerprints.has(fingerprint)) {
        return false;
      }

      const rawUserAgent = options.getUserAgent
        ? options.getUserAgent()
        : typeof navigator !== "undefined"
        ? navigator.userAgent
        : undefined;
      const userAgent = rawUserAgent
        ? truncateString(rawUserAgent.trim(), MAX_USER_AGENT_LENGTH)
        : undefined;

      const payload: ClientErrorPayload = {
        message: normalized.message,
        ...(normalized.stack ? { stack: normalized.stack } : {}),
        ...(url ? { url } : {}),
        ...(userAgent ? { userAgent } : {}),
      };

      const serialized = serializeWithinLimit(payload, maxPayloadBytes);
      const endpoint = options.getEndpoint();

      recentTimestamps.push(currentTime);
      recentFingerprints.set(fingerprint, currentTime);

      const sendBeaconFn =
        options.sendBeacon ??
        (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function"
          ? (targetUrl: string, body: BodyInit | null) => navigator.sendBeacon(targetUrl, body)
          : undefined);

      if (sendBeaconFn) {
        try {
          // Use CORS-safelisted text/plain so cross-origin sendBeacon works reliably without preflight failure
          const body =
            typeof Blob !== "undefined"
              ? new Blob([serialized], { type: "text/plain;charset=UTF-8" })
              : serialized;
          if (sendBeaconFn(endpoint, body)) {
            return true;
          }
        } catch {
          // Fallback to fetch keepalive below
        }
      }

      const fetchFn =
        options.fetchFn ?? (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);

      if (fetchFn) {
        void fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: serialized,
          keepalive: true,
        }).catch(() => undefined);
        return true;
      }

      return false;
    } catch {
      return false;
    }
  };

  const reset = () => {
    recentTimestamps.length = 0;
    recentFingerprints.clear();
  };

  return {
    reportClientError,
    reset,
  };
}
