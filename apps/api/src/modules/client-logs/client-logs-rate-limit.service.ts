import { Injectable } from "@nestjs/common";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 30;
const MAX_TRACKED_KEYS = 1000;

@Injectable()
export class ClientLogsRateLimitService {
  private readonly buckets = new Map<string, RateLimitBucket>();

  isAllowed(
    clientKey: string,
    now: number = Date.now(),
    maxRequests: number = DEFAULT_MAX_REQUESTS,
    windowMs: number = DEFAULT_WINDOW_MS
  ): boolean {
    this.pruneIfNeeded(now);

    const key = clientKey || "unknown";
    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      this.buckets.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });
      return true;
    }

    if (existing.count >= maxRequests) {
      return false;
    }

    existing.count += 1;
    return true;
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneIfNeeded(now: number): void {
    if (this.buckets.size < MAX_TRACKED_KEYS) {
      return;
    }

    for (const [key, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }

    // If still above cap under flood, evict oldest entries
    if (this.buckets.size >= MAX_TRACKED_KEYS) {
      const overflow = this.buckets.size - Math.floor(MAX_TRACKED_KEYS / 2);
      let removed = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        removed += 1;
        if (removed >= overflow) {
          break;
        }
      }
    }
  }
}
