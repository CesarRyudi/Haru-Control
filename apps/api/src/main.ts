import { HttpStatus, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  json,
  NextFunction,
  Request,
  Response,
  urlencoded,
} from "express";
import { Logger, PinoLogger } from "nestjs-pino";
import { AppModule } from "./app.module";
import {
  getRequestPath,
  resolveRequestId,
} from "./common/logging/logger.config";

interface ExpressBodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });

  const logger = app.get(Logger);
  app.useLogger(logger);

  // Enforce strict 4 KB body limit on client-logs (accepts both JSON and sendBeacon text/plain)
  app.use(
    "/api/client-logs",
    json({ limit: "4kb", type: ["application/json", "text/plain"] })
  );
  app.use(json());
  app.use(urlencoded({ extended: true }));

  // Handle Express body-parser errors (e.g. 413 Payload Too Large, 400 Invalid JSON) with structured JSON logs
  app.use(
    (
      err: ExpressBodyParserError,
      req: Request,
      res: Response,
      next: NextFunction
    ) => {
      if (!err) {
        return next();
      }
      const statusCode =
        typeof err.status === "number"
          ? err.status
          : typeof err.statusCode === "number"
          ? err.statusCode
          : HttpStatus.BAD_REQUEST;
      const requestId = resolveRequestId(req);
      const path = getRequestPath(req);
      const method = req.method || "UNKNOWN";

      if (!res.headersSent && !res.getHeader("x-request-id")) {
        res.setHeader("x-request-id", requestId);
      }

      const rootLogger = PinoLogger.root;
      const logPayload = {
        err,
        requestId,
        method,
        path,
        statusCode,
      };
      if (rootLogger) {
        if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
          rootLogger.error(
            logPayload,
            `Body parser error on ${method} ${path} (${statusCode})`
          );
        } else {
          rootLogger.warn(
            logPayload,
            `Body parser error on ${method} ${path} (${statusCode})`
          );
        }
      }

      if (!res.headersSent) {
        res.status(statusCode).json({
          statusCode,
          message:
            statusCode === HttpStatus.PAYLOAD_TOO_LARGE
              ? "Payload exceeds size limit"
              : statusCode >= HttpStatus.INTERNAL_SERVER_ERROR
              ? "Internal server error"
              : "Invalid request payload",
        });
      }
    }
  );

  app.enableCors({
    origin: true,
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
    credentials: true,
    allowedHeaders:
      "Content-Type, Accept, Authorization, X-Requested-With, X-Request-Id, Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    exposedHeaders: ["X-Request-Id"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    })
  );

  const port = process.env.PORT || 3000;
  await app.listen(port, "0.0.0.0");

  logger.log(`API running on http://localhost:${port}`, "Bootstrap");
}

bootstrap().catch((err: unknown) => {
  const error = err instanceof Error ? err : new Error(String(err));
  const rootLogger = PinoLogger.root;
  if (rootLogger) {
    rootLogger.fatal({ err: error }, "Fatal error during API bootstrap");
  }
  process.exit(1);
});
