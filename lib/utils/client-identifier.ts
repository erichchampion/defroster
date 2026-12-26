/**
 * Client Identification Utility
 *
 * Extracts the client IP address for rate limiting.
 */

import { NextRequest } from 'next/server';
import { UNKNOWN_CLIENT_ID } from '@/lib/constants/redis';

/**
 * Gets a client identifier for rate limiting
 *
 * @remarks
 * Only headers the hosting platform sets itself are trusted. Vercel overwrites
 * `x-real-ip` and `x-forwarded-for` on every request, so a client cannot choose
 * their value. Headers from proxies that are not in front of this app (such as
 * `cf-connecting-ip`) pass through untouched and must not be read: a client
 * could set one to dodge its own limit or to use up someone else's.
 *
 * @param request - The incoming Next.js request
 * @returns Client IP address or 'unknown' if unable to determine
 */
export function getClientIdentifier(request: NextRequest): string {
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp.trim();
  }

  // May contain several IPs: the first is the client, the rest are proxies
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }

  return UNKNOWN_CLIENT_ID;
}
