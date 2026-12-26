/**
 * Rate Limiting Type Definitions
 */

/**
 * Rate limit configuration
 */
export interface RateLimitConfig {
  /** Names the limit, so each endpoint counts its own requests */
  name: string;
  /** Maximum number of requests allowed in the time window */
  maxRequests: number;
  /** Time window in milliseconds */
  windowMs: number;
}

/**
 * Result of a rate limit check
 */
export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Number of requests remaining in the current window */
  remaining: number;
  /** Timestamp (in milliseconds) when the rate limit resets */
  resetTime: number;
}
