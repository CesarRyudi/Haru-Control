import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
  Post,
  Req,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import type { Request } from "express";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { ClientLogsRateLimitService } from "./client-logs-rate-limit.service";
import { CreateClientLogDto } from "./dto/create-client-log.dto";

export const MAX_CLIENT_LOG_BYTES = 4096;
const ALLOWED_CLIENT_LOG_KEYS = new Set([
  "message",
  "stack",
  "url",
  "userAgent",
]);

@Controller("api/client-logs")
export class ClientLogsController {
  constructor(
    @InjectPinoLogger(ClientLogsController.name)
    private readonly logger: PinoLogger,
    private readonly rateLimitService: ClientLogsRateLimitService
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  )
  ingestClientLog(
    @Body() dto: CreateClientLogDto,
    @Req() req: Request
  ): { accepted: true } {
    const clientIp = req.ip || req.socket?.remoteAddress || "unknown";

    if (!this.rateLimitService.isAllowed(clientIp)) {
      throw new HttpException(
        "Too many client error logs",
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    const rawBody = req.body as unknown;
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      throw new BadRequestException("Invalid client log payload");
    }

    const unknownKeys = Object.keys(rawBody as Record<string, unknown>).filter(
      (key) => !ALLOWED_CLIENT_LOG_KEYS.has(key)
    );
    if (unknownKeys.length > 0) {
      throw new BadRequestException(
        `Unexpected client log fields: ${unknownKeys.join(", ")}`
      );
    }

    const payloadSize = Buffer.byteLength(JSON.stringify(dto), "utf8");
    if (payloadSize > MAX_CLIENT_LOG_BYTES) {
      throw new PayloadTooLargeException(
        "Client log payload exceeds 4 KB limit"
      );
    }

    const headerUserAgent = req.headers?.["user-agent"];
    const fallbackUserAgent =
      typeof headerUserAgent === "string"
        ? headerUserAgent.slice(0, 300)
        : undefined;

    const message = dto.message.trim();
    const userAgent = dto.userAgent?.trim() || fallbackUserAgent;
    const url = dto.url?.trim() || undefined;
    const stack = dto.stack?.trim() || undefined;

    // Never trust auth headers/tokens or caller-supplied level/source
    this.logger.error(
      {
        source: "frontend",
        url,
        userAgent,
        message,
        stack,
      },
      message
    );

    return { accepted: true };
  }
}
