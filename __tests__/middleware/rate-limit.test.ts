/**
 * @jest-environment node
 */
import type { NextRequest } from 'next/server';
import { getClientIdentifier } from '@/lib/utils/client-identifier';
import { checkRateLimitInMemory, resetInMemoryRateLimits } from '@/lib/middleware/rate-limit-memory';
import { checkRateLimit } from '@/lib/middleware/rate-limit-upstash';
import { RATE_LIMITS } from '@/lib/constants/rate-limits';

function requestWithHeaders(headers: Record<string, string>): NextRequest {
  return {
    headers: { get: (key: string) => headers[key.toLowerCase()] ?? null },
  } as unknown as NextRequest;
}

describe('getClientIdentifier', () => {
  it('ignores headers a client can set itself', () => {
    const request = requestWithHeaders({
      'cf-connecting-ip': '203.0.113.9',
      'x-real-ip': '198.51.100.7',
    });

    expect(getClientIdentifier(request)).toBe('198.51.100.7');
  });

  it('falls back to the first forwarded address', () => {
    const request = requestWithHeaders({ 'x-forwarded-for': '198.51.100.7, 10.0.0.1' });

    expect(getClientIdentifier(request)).toBe('198.51.100.7');
  });
});

describe('rate limiting', () => {
  const request = requestWithHeaders({ 'x-real-ip': '198.51.100.7' });

  beforeEach(() => {
    resetInMemoryRateLimits();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('counts each endpoint separately', () => {
    for (let i = 0; i < RATE_LIMITS.GET_MESSAGES.maxRequests; i += 1) {
      checkRateLimitInMemory(request, RATE_LIMITS.GET_MESSAGES);
    }

    expect(checkRateLimitInMemory(request, RATE_LIMITS.GET_MESSAGES).allowed).toBe(false);
    expect(checkRateLimitInMemory(request, RATE_LIMITS.SEND_MESSAGE).allowed).toBe(true);
  });

  it('still limits requests when Redis is not configured', async () => {
    for (let i = 0; i < RATE_LIMITS.SEND_MESSAGE.maxRequests; i += 1) {
      expect((await checkRateLimit(request, RATE_LIMITS.SEND_MESSAGE)).allowed).toBe(true);
    }

    expect((await checkRateLimit(request, RATE_LIMITS.SEND_MESSAGE)).allowed).toBe(false);
  });
});
