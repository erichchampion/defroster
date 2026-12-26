/**
 * Distributed Rate Limiting using Upstash Redis
 *
 * Counters live in Redis so the limit holds across serverless instances.
 * When Redis is not configured or a call fails, the in-memory limiter takes
 * over: requests are then still limited per instance instead of not at all.
 */

import { Redis } from '@upstash/redis';
import { NextRequest, NextResponse } from 'next/server';
import { RateLimitConfig, RateLimitResult } from '@/lib/types/rate-limit';
import { buildRateLimitKey, checkRateLimitInMemory } from '@/lib/middleware/rate-limit-memory';

/**
 * Increments the counter and sets its expiry in one atomic step, so a counter
 * can never be left without an expiry (which would lock a client out for good).
 * Returns the count and the remaining lifetime in milliseconds.
 */
const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

let redis: Redis | null = null;
let warnedNotConfigured = false;

/**
 * Gets or creates the Redis client
 * Returns null if Upstash Redis is not configured
 */
function getRedisClient(): Redis | null {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    if (!warnedNotConfigured) {
      warnedNotConfigured = true;
      console.warn('⚠️  Upstash Redis not configured - using per-instance in-memory rate limiting');
    }
    return null;
  }

  if (!redis) {
    redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }

  return redis;
}

/**
 * Checks if a request is within rate limits
 *
 * @param request - The incoming request
 * @param config - Rate limit configuration
 * @returns RateLimitResult indicating if request is allowed
 */
export async function checkRateLimit(
  request: NextRequest,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const client = getRedisClient();

  if (!client) {
    return checkRateLimitInMemory(request, config);
  }

  try {
    const [count, ttlMs] = (await client.eval(
      INCREMENT_SCRIPT,
      [buildRateLimitKey(request, config)],
      [config.windowMs.toString()]
    )) as [number, number];

    return {
      allowed: count <= config.maxRequests,
      remaining: Math.max(0, config.maxRequests - count),
      resetTime: Date.now() + ttlMs,
    };
  } catch (error) {
    console.error('Redis rate limit check failed, using in-memory limiter:', error);
    return checkRateLimitInMemory(request, config);
  }
}

/**
 * Checks rate limits and returns a 429 response when the limit is exceeded
 *
 * @param request - The incoming request
 * @param config - Rate limit configuration
 * @returns NextResponse with 429 status if rate limit exceeded, null if allowed
 */
export async function checkAndApplyRateLimit(
  request: NextRequest,
  config: RateLimitConfig
): Promise<NextResponse | null> {
  const result = await checkRateLimit(request, config);

  if (!result.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((result.resetTime - Date.now()) / 1000));

    return NextResponse.json(
      {
        error: 'Too many requests',
        retryAfter: retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          'Retry-After': retryAfterSeconds.toString(),
          'X-RateLimit-Limit': config.maxRequests.toString(),
          'X-RateLimit-Remaining': result.remaining.toString(),
          'X-RateLimit-Reset': result.resetTime.toString(),
        },
      }
    );
  }

  return null;
}

// Re-export RATE_LIMITS for backwards compatibility
export { RATE_LIMITS } from '@/lib/constants/rate-limits';
