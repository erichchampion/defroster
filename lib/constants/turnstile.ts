/**
 * Cloudflare Turnstile settings
 */

export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Names the protected surface; the server checks a token was issued for it */
export const TURNSTILE_ACTION_REPORT = 'report-sighting';

export const TURNSTILE_TOKEN_MAX_LENGTH = 2048; // Longest token Turnstile issues
export const TURNSTILE_VERIFY_TIMEOUT_MS = 10_000; // Server wait for siteverify
export const TURNSTILE_CHALLENGE_TIMEOUT_MS = 15_000; // Browser wait for a token
