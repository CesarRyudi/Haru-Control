import { randomUUID } from "crypto";
import type { IncomingMessage, ServerResponse } from "http";
import {
  DestinationStream,
  Logger as BasePinoLogger,
  LoggerOptions,
  pino,
  stdSerializers,
  stdTimeFunctions,
} from "pino";
import type { Options as PinoHttpOptions } from "pino-http";

export const DEFAULT_SERVICE_NAME = "haru-control";

export const LOG_REDACT_PATHS: string[] = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  "*.password",
  "*.token",
  "*.refreshToken",
  "*.secret",
  "*.apiKey",
  "password",
  "token",
  "refreshToken",
  "secret",
  "apiKey",
  "*.*.password",
  "*.*.token",
  "*.*.refreshToken",
  "*.*.secret",
  "*.*.apiKey",
];

const VALID_LOG_LEVELS = new Set([
  "trace",
  "debug",
  "info",
  "warn",
  "error",
  "fatal",
  "silent",
]);

const IGNORED_HEALTHCHECK_PATHS = new Set([
  "/health",
  "/healthz",
  "/api/health",
]);

export interface RequestLike {
  id?: string | number | object;
  method?: string;
  url?: string;
  originalUrl?: string;
  headers?: IncomingMessage["headers"];
}

export interface ResponseWithLocals extends ServerResponse {
  locals?: {
    exceptionLogged?: boolean;
    [key: string]: unknown;
  };
}

export interface LoggerConfigEnv {
  NODE_ENV?: string;
  LOG_LEVEL?: string;
  SERVICE_NAME?: string;
  [key: string]: string | undefined;
}

export function getRequestPath(req: RequestLike): string {
  const raw = req.originalUrl || req.url || "/";
  const queryIndex = raw.indexOf("?");
  return queryIndex === -1 ? raw : raw.slice(0, queryIndex);
}

export function isHealthcheckPath(req: RequestLike): boolean {
  const path = getRequestPath(req).replace(/\/+$/, "") || "/";
  return IGNORED_HEALTHCHECK_PATHS.has(path);
}

export function resolveRequestId(req: RequestLike): string {
  if (typeof req.id === "string" && req.id.trim().length > 0) {
    return req.id.trim();
  }

  const headerValue = req.headers?.["x-request-id"];
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (
    typeof candidate === "string" &&
    candidate.trim().length > 0 &&
    candidate.trim().length <= 128 &&
    /^[\x21-\x7E]+$/.test(candidate.trim())
  ) {
    return candidate.trim();
  }

  return randomUUID();
}

export function resolveLogLevel(
  env: LoggerConfigEnv = process.env
): string {
  const nodeEnv = env.NODE_ENV || "development";
  const isProd = nodeEnv === "production";
  const configured = (env.LOG_LEVEL || (isProd ? "info" : "debug"))
    .toLowerCase()
    .trim();
  return VALID_LOG_LEVELS.has(configured) ? configured : "info";
}

function canResolvePinoPretty(): boolean {
  try {
    require.resolve("pino-pretty");
    return true;
  } catch {
    return false;
  }
}

export function buildPinoLoggerOptions(
  env: LoggerConfigEnv = process.env,
  options?: { disablePretty?: boolean }
): LoggerOptions {
  const nodeEnv = env.NODE_ENV || "development";
  const isProd = nodeEnv === "production";
  const isTest = nodeEnv === "test";
  const service = (env.SERVICE_NAME || DEFAULT_SERVICE_NAME).trim() || DEFAULT_SERVICE_NAME;
  const level = resolveLogLevel(env);

  const usePretty =
    !isProd &&
    !isTest &&
    !options?.disablePretty &&
    canResolvePinoPretty();

  const baseOptions: LoggerOptions = {
    level,
    base: {
      service,
      env: nodeEnv,
    },
    timestamp: stdTimeFunctions.isoTime,
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: "[REDACTED]",
    },
    serializers: {
      err: stdSerializers.err,
      req: stdSerializers.req,
      res: stdSerializers.res,
    },
    mixin(mergeObject: Record<string, unknown>) {
      if (mergeObject && "source" in mergeObject) {
        return {};
      }
      return { source: "backend" };
    },
  };

  if (usePretty) {
    return {
      ...baseOptions,
      transport: {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "SYS:standard",
          ignore: "pid,hostname",
        },
      },
    };
  }

  return {
    ...baseOptions,
    formatters: {
      level(label: string) {
        return { level: label };
      },
    },
  };
}

export function createBasePinoLogger(
  env: LoggerConfigEnv = process.env,
  stream?: DestinationStream,
  options?: { disablePretty?: boolean }
): BasePinoLogger {
  const pinoOptions = buildPinoLoggerOptions(env, {
    disablePretty: options?.disablePretty ?? Boolean(stream),
  });
  return stream ? pino(pinoOptions, stream) : pino(pinoOptions);
}

export function buildPinoHttpOptions(
  env: LoggerConfigEnv = process.env,
  stream?: DestinationStream
): PinoHttpOptions {
  const baseLogger = createBasePinoLogger(env, stream);

  return {
    logger: baseLogger,
    quietReqLogger: true,
    quietResLogger: false,
    customAttributeKeys: {
      req: "req",
      res: "res",
      err: "err",
      reqId: "requestId",
      responseTime: "durationMs",
    },
    genReqId(req, res) {
      const requestId = resolveRequestId(req as RequestLike);
      if (!res.headersSent) {
        res.setHeader("x-request-id", requestId);
      }
      return requestId;
    },
    autoLogging: {
      ignore(req) {
        return isHealthcheckPath(req as RequestLike);
      },
    },
    customLogLevel(_req, res, err) {
      if (err || res.statusCode >= 500) {
        return "error";
      }
      if (res.statusCode >= 400) {
        return "warn";
      }
      return "info";
    },
    customSuccessObject(req, res, val) {
      return {
        ...val,
        method: req.method,
        path: getRequestPath(req as RequestLike),
        statusCode: res.statusCode,
      };
    },
    customErrorObject(req, res, err, val) {
      const responseWithLocals = res as ResponseWithLocals;
      const base = {
        ...val,
        method: req.method,
        path: getRequestPath(req as RequestLike),
        statusCode: res.statusCode,
      };
      if (responseWithLocals.locals?.exceptionLogged) {
        const cleaned: Record<string, unknown> = { ...base };
        delete cleaned.err;
        return cleaned;
      }
      return {
        ...base,
        err,
      };
    },
    customSuccessMessage(req, res) {
      return `${req.method} ${getRequestPath(req as RequestLike)} ${res.statusCode}`;
    },
    customErrorMessage(req, res, err) {
      const suffix = err?.message ? ` - ${err.message}` : "";
      return `${req.method} ${getRequestPath(req as RequestLike)} ${res.statusCode}${suffix}`;
    },
  };
}
