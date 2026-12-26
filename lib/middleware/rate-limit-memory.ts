/**
 * In-Memory Rate Limiting
 *
 * @remarks
 * Each server instance keeps its own counters, so across several serverless
 * instances this limit is looser than the configured one. It is used for local
 * development without Redis, and as the fallback when Redis is missing or
 * failing, so that a Redis outage never leaves the API with no limit at all.
 */

import { NextRequest } from 'next/server';
import { RateLimitConfig, RateLimitResult } from '@/lib/types/rate-limit';
import { RATE_LIMIT_KEY_PREFIX } from '@/lib/constants/redis';
import { getClientIdentifier } from '@/lib/utils/client-identifier';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

const CLEANUP_INTERVAL_MS = 60000;

const rateLimitStore = new Map<string, RateLimitRecord>();

// Drop finished windows so the map cannot grow without bound
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitStore.entries()) {
    if (now > record.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS);
// Don't keep the process (or a test run) alive for this timer
cleanupTimer.unref?.();

/** Builds the counter key: one counter per endpoint and client */
export function buildRateLimitKey(request: NextRequest, config: RateLimitConfig): string {
  return `${RATE_LIMIT_KEY_PREFIX}${config.name}:${getClientIdentifier(request)}`;
}

/**
 * Check if a request should be rate limited (in-memory)
 */
export function checkRateLimitInMemory(
  request: NextRequest,
  config: RateLimitConfig
): RateLimitResult {
  const key = buildRateLimitKey(request, config);
  const now = Date.now();
  const record = rateLimitStore.get(key);

  if (!record || now > record.resetTime) {
    const resetTime = now + config.windowMs;
    rateLimitStore.set(key, { count: 1, resetTime });
    return { allowed: true, remaining: config.maxRequests - 1, resetTime };
  }

  if (record.count >= config.maxRequests) {
    return { allowed: false, remaining: 0, resetTime: record.resetTime };
  }

  record.count++;
  return {
    allowed: true,
    remaining: config.maxRequests - record.count,
    resetTime: record.resetTime,
  };
}

/** Clears all counters (for tests) */
export function resetInMemoryRateLimits(): void {
  rateLimitStore.clear();
}
