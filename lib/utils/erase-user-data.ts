/**
 * Removes everything this app has stored about the user, on the device and on
 * the server.
 */

import { STORAGE_KEYS } from '@/lib/constants/app';
import type { ServicesContextValue } from '@/lib/contexts/ServicesContext';

/**
 * @returns true when every step succeeded. Local data is erased even when the
 * server cannot be reached; the server-side registration then expires by itself.
 */
export async function eraseUserData({ messagingService, storageService }: ServicesContextValue): Promise<boolean> {
  const deviceId = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
  const token = localStorage.getItem(STORAGE_KEYS.FCM_TOKEN);

  const steps: Array<Promise<unknown>> = [];

  // Server: drop the registration (push token and area)
  if (deviceId && token) {
    steps.push(
      fetch('/api/unregister-device', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, token }),
      }).then((response) => {
        if (!response.ok) throw new Error('Failed to unregister device');
      })
    );
  }

  // FCM: invalidate the push token itself
  if (token) {
    steps.push(messagingService.deleteToken());
  }

  // Device: cached sightings, saved location and app state
  steps.push(storageService.clearAll(), storageService.clearAppState());

  const results = await Promise.allSettled(steps);

  Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));

  return results.every((result) => result.status === 'fulfilled');
}
