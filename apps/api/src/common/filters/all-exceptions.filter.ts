import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import {
  getRequestPath,
  resolveRequestId,
  ResponseWithLocals,
} from "../logging/logger.config";

interface HttpLikeError {
  status?: number;
  statusCode?: number;
  message?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @InjectPinoLogger(AllExceptionsFilter.name)
    private readonly logger: PinoLogger
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response & ResponseWithLocals>();

    const method = req?.method || "UNKNOWN";
    const path = getRequestPath(req || {});
    const requestId = resolveRequestId(req || {});

    if (res && !res.headersSent && !res.getHeader("x-request-id")) {
      res.setHeader("x-request-id", requestId);
    }

    const { statusCode, responsePayload, errorObject } =
      this.normalizeException(exception);

    const logPayload = {
      err: errorObject,
      requestId,
      method,
      path,
      statusCode,
    };

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        logPayload,
        `Unhandled exception on ${method} ${path} (${statusCode})`
      );
    } else if (statusCode >= HttpStatus.BAD_REQUEST) {
      this.logger.warn(
        logPayload,
        `HTTP exception on ${method} ${path} (${statusCode})`
      );
    }

    if (res) {
      if (!res.locals) {
        res.locals = {};
      }
      res.locals.exceptionLogged = true;

      if (!res.headersSent) {
        res.status(statusCode).json(responsePayload);
      }
    }
  }

  private normalizeException(exception: unknown): {
    statusCode: number;
    responsePayload: Record<string, unknown>;
    errorObject: Error;
  } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const rawResponse = exception.getResponse();
      const responsePayload =
        typeof rawResponse === "string"
          ? { statusCode, message: rawResponse }
          : (rawResponse as Record<string, unknown>);

      return {
        statusCode,
        responsePayload,
        errorObject: exception,
      };
    }

    if (exception instanceof Error) {
      const httpLike = exception as Error & HttpLikeError;
      const candidateStatus = httpLike.status ?? httpLike.statusCode;
      if (
        typeof candidateStatus === "number" &&
        candidateStatus >= 400 &&
        candidateStatus < 600
      ) {
        return {
          statusCode: candidateStatus,
          responsePayload: {
            statusCode: candidateStatus,
            message:
              candidateStatus >= 500
                ? "Internal server error"
                : exception.message || "Request error",
          },
          errorObject: exception,
        };
      }

      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        responsePayload: {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: "Internal server error",
        },
        errorObject: exception,
      };
    }

    const fallbackMessage =
      typeof exception === "string" && exception.trim().length > 0
        ? exception
        : "Unhandled non-Error exception";

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      responsePayload: {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Internal server error",
      },
      errorObject: new Error(fallbackMessage),
    };
  }
}
