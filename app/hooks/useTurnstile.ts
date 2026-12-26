'use client';

import { useCallback, useEffect, useRef } from 'react';
import { TURNSTILE_CHALLENGE_TIMEOUT_MS, TURNSTILE_SCRIPT_URL } from '@/lib/constants/turnstile';

type TurnstileWidgetId = string;

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      'error-callback': (errorCode: string) => boolean;
      'expired-callback': () => void;
    }
  ) => TurnstileWidgetId;
  reset: (widgetId: TurnstileWidgetId) => void;
  remove: (widgetId: TurnstileWidgetId) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

let scriptPromise: Promise<TurnstileApi> | null = null;

/** Loads the Turnstile script once for the whole page */
function loadTurnstile(): Promise<TurnstileApi> {
  if (!scriptPromise) {
    scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        if (window.turnstile) {
          resolve(window.turnstile);
        } else {
          reject(new Error('Turnstile did not initialize'));
        }
      };
      script.onerror = () => {
        // Allow a later attempt, for example after the connection returns
        scriptPromise = null;
        script.remove();
        reject(new Error('Turnstile failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

interface TokenWaiter {
  resolve: (token: string) => void;
  reject: (error: Error) => void;
}

/**
 * Runs an invisible Turnstile challenge for one action and hands out its token.
 *
 * The challenge starts when the component mounts, so a token is usually ready
 * by the time the user submits. Tokens work once: call `reset` after every
 * submission attempt to get a fresh one.
 *
 * When no site key is configured (local development without keys), `getToken`
 * resolves to null and the server skips verification.
 */
export function useTurnstile(action: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<TurnstileWidgetId | null>(null);
  const tokenRef = useRef<string | null>(null);
  const failureRef = useRef<Error | null>(null);
  const waitersRef = useRef<TokenWaiter[]>([]);

  useEffect(() => {
    if (!SITE_KEY) return undefined;

    let cancelled = false;

    const fail = (error: Error) => {
      tokenRef.current = null;
      failureRef.current = error;
      waitersRef.current.splice(0).forEach((waiter) => waiter.reject(error));
    };

    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !containerRef.current) return;

        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          action,
          callback: (token) => {
            tokenRef.current = token;
            failureRef.current = null;
            waitersRef.current.splice(0).forEach((waiter) => waiter.resolve(token));
          },
          'error-callback': (errorCode) => {
            fail(new Error(`Turnstile error ${errorCode}`));
            return true; // Handled here; the caller shows the message
          },
          'expired-callback': () => {
            // Turnstile issues a replacement by itself; drop the stale token
            tokenRef.current = null;
          },
        });
      })
      .catch(fail);

    return () => {
      cancelled = true;
      if (widgetIdRef.current !== null) {
        window.turnstile?.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [action]);

  /** Resolves with a token, or null when Turnstile is not configured */
  const getToken = useCallback((): Promise<string | null> => {
    if (!SITE_KEY) return Promise.resolve(null);
    if (tokenRef.current) return Promise.resolve(tokenRef.current);
    if (failureRef.current) return Promise.reject(failureRef.current);

    return new Promise<string>((resolve, reject) => {
      const waiter: TokenWaiter = {
        resolve: (token) => {
          clearTimeout(timer);
          resolve(token);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = setTimeout(() => {
        waitersRef.current = waitersRef.current.filter((entry) => entry !== waiter);
        reject(new Error('Turnstile challenge timed out'));
      }, TURNSTILE_CHALLENGE_TIMEOUT_MS);
      waitersRef.current.push(waiter);
    });
  }, []);

  /** Discards the current token and starts a new challenge */
  const reset = useCallback(() => {
    tokenRef.current = null;
    failureRef.current = null;
    if (widgetIdRef.current !== null) {
      window.turnstile?.reset(widgetIdRef.current);
    }
  }, []);

  return { containerRef, getToken, reset };
}
