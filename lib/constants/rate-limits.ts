/**
 * Rate Limit Configurations
 *
 * Centralized rate limit settings for all API endpoints.
 * Each limit applies per client IP address and per endpoint within its window.
 */

import { RateLimitConfig } from '@/lib/types/rate-limit';

export const RATE_LIMITS = {
  /** 5 requests per minute for sending sighting reports */
  SEND_MESSAGE: { name: 'send-message', maxRequests: 5, windowMs: 60000 },

  /** 3 requests per minute for device registration */
  REGISTER_DEVICE: { name: 'register-device', maxRequests: 3, windowMs: 60000 },

  /** 3 requests per minute for removing a device registration */
  UNREGISTER_DEVICE: { name: 'unregister-device', maxRequests: 3, windowMs: 60000 },

  /** 20 requests per minute for fetching messages */
  GET_MESSAGES: { name: 'get-messages', maxRequests: 20, windowMs: 60000 },

  /** 1 request per 5 minutes for cleanup operations */
  CLEANUP: { name: 'cleanup', maxRequests: 1, windowMs: 300000 },
} as const satisfies Record<string, RateLimitConfig>;
