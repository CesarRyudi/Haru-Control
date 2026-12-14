import { Module } from "@nestjs/common";
import { ClientLogsController } from "./client-logs.controller";
import { ClientLogsRateLimitService } from "./client-logs-rate-limit.service";

@Module({
  controllers: [ClientLogsController],
  providers: [ClientLogsRateLimitService],
})
export class ClientLogsModule {}
