import {
  BadRequestException,
  Controller,
  Get,
  INestApplication,
  InternalServerErrorException,
  Req,
  Res,
  UnauthorizedException,
  ValidationPipe,
} from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { json, NextFunction, Request, Response } from "express";
import type { AddressInfo } from "net";
import { Writable } from "stream";
import { Logger, LoggerModule, PinoLogger } from "nestjs-pino";
import { __resetOutOfContextForTests } from "nestjs-pino/PinoLogger";
import { AllExceptionsFilter } from "../filters/all-exceptions.filter";
import {
  buildPinoHttpOptions,
  createBasePinoLogger,
  DEFAULT_SERVICE_NAME,
  getRequestPath,
  isHealthcheckPath,
  resolveRequestId,
} from "./logger.config";
import { ClientLogsModule } from "../../modules/client-logs/client-logs.module";
import { ClientLogsRateLimitService } from "../../modules/client-logs/client-logs-rate-limit.service";

@Controller()
class TestObservabilityController {
  @Get("ok")
  ok(@Res({ passthrough: true }) res: Response) {
    res.setHeader("Set-Cookie", "session=super-secret-cookie; HttpOnly");
    return { status: "ok" };
  }

  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("healthz")
  healthz() {
    return { status: "ok" };
  }

  @Get("api/health")
  apiHealth() {
    return { status: "ok" };
  }

  @Get("bad-request")
  badRequest() {
    throw new BadRequestException("Campo inválido");
  }

  @Get("unauthorized")
  unauthorized() {
    throw new UnauthorizedException("PIN inválido");
  }

  @Get("boom")
  boom() {
    throw new Error("Database connection exploded");
  }

  @Get("http-500")
  http500() {
    throw new InternalServerErrorException("Falha interna explícita");
  }

  @Get("echo-req-id")
  echoReqId(@Req() req: Request & { id?: string }) {
    return { requestId: req.id };
  }
}

function createMemoryStream(): { stream: Writable; lines: string[] } {
  const lines: string[] = [];
  let buffer = "";
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString("utf8");
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).trim();
        if (line.length > 0) {
          lines.push(line);
        }
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf("\n");
      }
      callback();
    },
  });
  return { stream, lines };
}

describe("Observability & Structured JSON Logging Contract", () => {
  describe("Pino base logger contract (NODE_ENV=production)", () => {
    it("emits 1 valid JSON line per log with required fields, string level, ISO time, and no duplicate source key", () => {
      const { stream, lines } = createMemoryStream();
      const logger = createBasePinoLogger(
        {
          NODE_ENV: "production",
          LOG_LEVEL: "debug",
          SERVICE_NAME: "haru-control-api",
        },
        stream
      );

      logger.debug("debug message");
      logger.info("info message");
      logger.warn("warn message");
      logger.error({ err: new Error("Boom!") }, "error message");
      logger.error(
        {
          source: "frontend",
          url: "https://app.example.com/stock",
          userAgent: "TestAgent/1.0",
          message: "UI crash",
          stack: "Error: UI crash\n  at Stock.tsx:10",
        },
        "UI crash"
      );

      expect(lines).toHaveLength(5);

      const parsed = lines.map((line) => JSON.parse(line));

      expect(parsed[0]).toMatchObject({
        service: "haru-control-api",
        env: "production",
        level: "debug",
        source: "backend",
        msg: "debug message",
      });
      expect(parsed[1].level).toBe("info");
      expect(parsed[2].level).toBe("warn");
      expect(parsed[3].level).toBe("error");
      expect(parsed[3].err).toMatchObject({
        type: "Error",
        message: "Boom!",
      });
      expect(typeof parsed[3].err.stack).toBe("string");

      // Frontend log must override source without duplicating keys in raw JSON
      expect(parsed[4]).toMatchObject({
        service: "haru-control-api",
        env: "production",
        level: "error",
        source: "frontend",
        url: "https://app.example.com/stock",
        userAgent: "TestAgent/1.0",
        message: "UI crash",
        msg: "UI crash",
      });
      expect((lines[4].match(/"source":/g) || []).length).toBe(1);

      for (const entry of parsed) {
        expect(typeof entry.level).toBe("string");
        expect(entry.time).toMatch(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
        );
      }
    });

    it("falls back to kebab-case default service name when SERVICE_NAME is omitted", () => {
      const { stream, lines } = createMemoryStream();
      const logger = createBasePinoLogger({ NODE_ENV: "production" }, stream);

      logger.info("boot");

      const entry = JSON.parse(lines[0]);
      expect(entry.service).toBe(DEFAULT_SERVICE_NAME);
      expect(entry.env).toBe("production");
      expect(entry.source).toBe("backend");
    });

    it("redacts mandatory sensitive headers and secret fields", () => {
      const { stream, lines } = createMemoryStream();
      const logger = createBasePinoLogger({ NODE_ENV: "production" }, stream);

      logger.info(
        {
          req: {
            headers: {
              authorization: "Bearer top-secret",
              cookie: "sid=abc123",
              "x-safe": "ok",
            },
          },
          res: {
            statusCode: 200,
            getHeaders: () => ({
              "set-cookie": "sid=xyz789; HttpOnly",
            }),
          },
          payload: {
            password: "my-password",
            token: "jwt-token",
            refreshToken: "refresh-token",
            secret: "shh",
            apiKey: "key-123",
            safe: "visible",
          },
          token: "top-level-token",
        },
        "redaction test"
      );

      const raw = lines[0];
      expect(raw).not.toContain("top-secret");
      expect(raw).not.toContain("abc123");
      expect(raw).not.toContain("xyz789");
      expect(raw).not.toContain("my-password");
      expect(raw).not.toContain("jwt-token");
      expect(raw).not.toContain("refresh-token");
      expect(raw).not.toContain("shh");
      expect(raw).not.toContain("key-123");
      expect(raw).not.toContain("top-level-token");

      const entry = JSON.parse(raw);
      expect(entry.req.headers.authorization).toBe("[REDACTED]");
      expect(entry.req.headers.cookie).toBe("[REDACTED]");
      expect(entry.req.headers["x-safe"]).toBe("ok");
      expect(entry.res.headers["set-cookie"]).toBe("[REDACTED]");
      expect(entry.payload.password).toBe("[REDACTED]");
      expect(entry.payload.token).toBe("[REDACTED]");
      expect(entry.payload.refreshToken).toBe("[REDACTED]");
      expect(entry.payload.secret).toBe("[REDACTED]");
      expect(entry.payload.apiKey).toBe("[REDACTED]");
      expect(entry.payload.safe).toBe("visible");
      expect(entry.token).toBe("[REDACTED]");
    });

    it("identifies ignored healthcheck paths with or without query params", () => {
      expect(isHealthcheckPath({ url: "/health" })).toBe(true);
      expect(isHealthcheckPath({ url: "/health?probe=1" })).toBe(true);
      expect(isHealthcheckPath({ url: "/healthz" })).toBe(true);
      expect(isHealthcheckPath({ url: "/api/health" })).toBe(true);
      expect(isHealthcheckPath({ url: "/api/health/" })).toBe(true);
      expect(isHealthcheckPath({ url: "/products" })).toBe(false);
    });
  });

  describe("NestJS HTTP integration (pino-http, AllExceptionsFilter & POST /api/client-logs)", () => {
    let app: INestApplication;
    let baseUrl: string;
    let logLines: string[];
    let rateLimitService: ClientLogsRateLimitService;

    beforeAll(async () => {
      __resetOutOfContextForTests();
      const mem = createMemoryStream();
      logLines = mem.lines;

      const moduleRef = await Test.createTestingModule({
        imports: [
          LoggerModule.forRoot({
            pinoHttp: buildPinoHttpOptions(
              {
                NODE_ENV: "production",
                LOG_LEVEL: "info",
                SERVICE_NAME: "haru-control",
              },
              mem.stream
            ),
          }),
          ClientLogsModule,
        ],
        controllers: [TestObservabilityController],
        providers: [
          {
            provide: APP_FILTER,
            useClass: AllExceptionsFilter,
          },
        ],
      }).compile();

      app = moduleRef.createNestApplication({
        bufferLogs: true,
        bodyParser: false,
      });
      app.useLogger(app.get(Logger));
      app.use(
        "/api/client-logs",
        json({ limit: "4kb", type: ["application/json", "text/plain"] })
      );
      app.use(json());
      app.use(
        (
          err: Error & { status?: number; statusCode?: number },
          req: Request,
          res: Response,
          next: NextFunction
        ) => {
          if (!err) return next();
          const statusCode = err.status || err.statusCode || 400;
          const requestId = resolveRequestId(req);
          res.setHeader("x-request-id", requestId);
          PinoLogger.root?.warn(
            {
              err,
              requestId,
              method: req.method,
              path: getRequestPath(req),
              statusCode,
            },
            `Body parser error on ${req.method} ${getRequestPath(req)} (${statusCode})`
          );
          res.status(statusCode).json({ statusCode, message: err.message });
        }
      );
      app.useGlobalPipes(
        new ValidationPipe({ whitelist: true, transform: true })
      );

      rateLimitService = app.get(ClientLogsRateLimitService);

      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${address.port}`;
    });

    beforeEach(() => {
      logLines.length = 0;
      rateLimitService.reset();
    });

    afterAll(async () => {
      await app.close();
      __resetOutOfContextForTests();
    });

    it("logs HTTP requests with requestId, method, path, statusCode, durationMs and redacts auth/cookie/set-cookie headers", async () => {
      const response = await fetch(`${baseUrl}/ok`, {
        headers: {
          "x-request-id": "req-custom-123",
          Authorization: "Bearer secret-jwt",
          Cookie: "session=secret-session",
        },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("x-request-id")).toBe("req-custom-123");

      const parsed = logLines.map((line) => JSON.parse(line));
      const httpLog = parsed.find((entry) => entry.path === "/ok");

      expect(httpLog).toBeDefined();
      expect(httpLog).toMatchObject({
        service: "haru-control",
        env: "production",
        level: "info",
        source: "backend",
        requestId: "req-custom-123",
        method: "GET",
        path: "/ok",
        statusCode: 200,
      });
      expect(typeof httpLog.durationMs).toBe("number");
      expect(httpLog.req.headers.authorization).toBe("[REDACTED]");
      expect(httpLog.req.headers.cookie).toBe("[REDACTED]");
      expect(httpLog.res.headers["set-cookie"]).toBe("[REDACTED]");
      expect(httpLog.req.body).toBeUndefined();
    });

    it("generates a UUID x-request-id when not provided by client", async () => {
      const response = await fetch(`${baseUrl}/echo-req-id`);
      const headerReqId = response.headers.get("x-request-id");
      const body = (await response.json()) as { requestId: string };

      expect(headerReqId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      );
      expect(body.requestId).toBe(headerReqId);
    });

    it("does not emit automatic request logs for /health, /healthz, or /api/health", async () => {
      for (const path of ["/health", "/healthz", "/api/health"]) {
        const res = await fetch(`${baseUrl}${path}`);
        expect(res.status).toBe(200);
      }

      expect(logLines).toHaveLength(0);
    });

    it("logs unhandled 5xx exceptions as error with err, requestId and statusCode without leaking stack to client", async () => {
      const res = await fetch(`${baseUrl}/boom`, {
        headers: { "x-request-id": "req-500-test" },
      });

      expect(res.status).toBe(500);
      expect(res.headers.get("x-request-id")).toBe("req-500-test");
      const body = await res.json();
      expect(body).toEqual({
        statusCode: 500,
        message: "Internal server error",
      });

      const parsed = logLines.map((line) => JSON.parse(line));
      const filterLog = parsed.find(
        (entry) => entry.context === "AllExceptionsFilter"
      );

      expect(filterLog).toMatchObject({
        service: "haru-control",
        env: "production",
        level: "error",
        source: "backend",
        requestId: "req-500-test",
        method: "GET",
        path: "/boom",
        statusCode: 500,
      });
      expect(filterLog.err).toMatchObject({
        type: "Error",
        message: "Database connection exploded",
      });
      expect(typeof filterLog.err.stack).toBe("string");
    });

    it("logs 4xx HttpExceptions as warn and preserves NestJS error body", async () => {
      const res = await fetch(`${baseUrl}/unauthorized`, {
        headers: { "x-request-id": "req-401-test" },
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toMatchObject({
        statusCode: 401,
        message: "PIN inválido",
      });

      const parsed = logLines.map((line) => JSON.parse(line));
      const filterLog = parsed.find(
        (entry) => entry.context === "AllExceptionsFilter"
      );

      expect(filterLog).toMatchObject({
        level: "warn",
        requestId: "req-401-test",
        statusCode: 401,
        path: "/unauthorized",
      });
      expect(filterLog.err.message).toBe("PIN inválido");
    });

    it("accepts valid POST /api/client-logs (JSON and text/plain sendBeacon) and logs source=frontend level=error", async () => {
      const res = await fetch(`${baseUrl}/api/client-logs`, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=UTF-8",
          Authorization: "Bearer ignored-token",
        },
        body: JSON.stringify({
          message: "Cannot read properties of undefined",
          stack: "TypeError: Cannot read properties of undefined\n  at OrderBoard.tsx:42",
          url: "https://app.harucookies.com/",
          userAgent: "Mozilla/5.0 Pixel 7",
        }),
      });

      expect(res.status).toBe(202);

      const parsed = logLines.map((line) => JSON.parse(line));
      const frontendLog = parsed.find((entry) => entry.source === "frontend");

      expect(frontendLog).toBeDefined();
      expect(frontendLog).toMatchObject({
        service: "haru-control",
        env: "production",
        level: "error",
        source: "frontend",
        url: "https://app.harucookies.com/",
        userAgent: "Mozilla/5.0 Pixel 7",
        message: "Cannot read properties of undefined",
        msg: "Cannot read properties of undefined",
      });
      expect(frontendLog.stack).toContain("OrderBoard.tsx:42");
      // Ensure auth header token is never leaked in any log line
      for (const raw of logLines) {
        expect(raw).not.toContain("ignored-token");
      }
    });

    it("rejects unknown/forged properties and missing message on POST /api/client-logs with 400", async () => {
      const forgedRes = await fetch(`${baseUrl}/api/client-logs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Forged attempt",
          source: "backend",
          level: "info",
        }),
      });
      expect(forgedRes.status).toBe(400);

      const emptyRes = await fetch(`${baseUrl}/api/client-logs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "" }),
      });
      expect(emptyRes.status).toBe(400);

      const parsed = logLines.map((line) => JSON.parse(line));
      expect(parsed.some((entry) => entry.source === "frontend")).toBe(false);
    });

    it("rejects payloads exceeding 4 KB on POST /api/client-logs with 413", async () => {
      const oversized = JSON.stringify({
        message: "huge payload",
        stack: "x".repeat(5000),
      });

      const res = await fetch(`${baseUrl}/api/client-logs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversized,
      });

      expect(res.status).toBe(413);
    });

    it("enforces basic per-IP rate limiting on POST /api/client-logs (429)", async () => {
      let lastStatus = 0;
      for (let i = 0; i < 31; i += 1) {
        const res = await fetch(`${baseUrl}/api/client-logs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: `Error #${i}` }),
        });
        lastStatus = res.status;
        if (i < 30) {
          expect(res.status).toBe(202);
        }
      }
      expect(lastStatus).toBe(429);
    });
  });
});
