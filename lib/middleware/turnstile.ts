/**
 * Cloudflare Turnstile verification
 *
 * Confirms that a request comes from a real browser session on this site.
 * The Origin check alone cannot do that: any script can send an Origin header.
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  TURNSTILE_SITEVERIFY_URL,
  TURNSTILE_TOKEN_MAX_LENGTH,
  TURNSTILE_VERIFY_TIMEOUT_MS,
} from '@/lib/constants/turnstile';
import { UNKNOWN_CLIENT_ID } from '@/lib/constants/redis';
import { getClientIdentifier } from '@/lib/utils/client-identifier';

interface SiteverifyResult {
  success?: boolean;
  action?: string;
  hostname?: string;
  'error-codes'?: string[];
}

function forbidden(): NextResponse {
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
}

/** Frontend hostnames this deployment accepts tokens from */
function getExpectedHostnames(): Set<string> {
  return new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? '')
      .split(',')
      .map((hostname) => hostname.trim())
      .filter(Boolean)
  );
}

/**
 * Verifies a Turnstile token for one protected action.
 *
 * Fails closed: a missing token, an unreachable verification service or a
 * production deployment without a secret all reject the request. Outside
 * production, a missing secret skips the check so the app runs without keys.
 *
 * @returns NextResponse with 403 status if verification fails, null if it passes
 */
export async function verifyTurnstile(
  request: NextRequest,
  token: unknown,
  expectedAction: string
): Promise<NextResponse | null> {
  const secret = process.env.TURNSTILE_SECRET;

  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      console.error('CRITICAL: TURNSTILE_SECRET not configured');
      return forbidden();
    }
    return null;
  }

  const expectedHostnames = getExpectedHostnames();

  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > TURNSTILE_TOKEN_MAX_LENGTH ||
    expectedHostnames.size === 0
  ) {
    return forbidden();
  }

  const body = new URLSearchParams({ secret, response: token });
  const clientIp = getClientIdentifier(request);
  if (clientIp !== UNKNOWN_CLIENT_ID) {
    body.set('remoteip', clientIp);
  }

  let result: SiteverifyResult;
  try {
    const response = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(TURNSTILE_VERIFY_TIMEOUT_MS),
      body,
    });
    if (!response.ok) throw new Error(`siteverify ${response.status}`);
    result = await response.json();
  } catch (error) {
    console.error('Turnstile verification could not be completed:', error);
    return forbidden();
  }

  if (
    result.success !== true ||
    result.action !== expectedAction ||
    !result.hostname ||
    !expectedHostnames.has(result.hostname)
  ) {
    return forbidden();
  }

  return null;
}
