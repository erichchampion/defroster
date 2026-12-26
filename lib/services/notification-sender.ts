/**
 * Sends a sighting to devices through Firebase Cloud Messaging.
 * Server-side only.
 */

import type { Messaging } from 'firebase-admin/messaging';
import { UserDevice } from '@/lib/types/message';
import { FCM_MULTICAST_LIMIT } from '@/lib/constants/app';
import { chunk } from '@/lib/utils/chunk';
import { logger } from '@/lib/utils/logger';

/** Error codes that mean a token will never work again */
const DEAD_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

const LOG_CONTEXT = 'NotificationSender';

export function isDeadTokenError(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code;
  return typeof code === 'string' && DEAD_TOKEN_ERROR_CODES.has(code);
}

export interface SendResult {
  /** Devices whose token accepted the message */
  notifiedDeviceIds: string[];
  /** Devices whose token is no longer valid and should be removed */
  deadDeviceIds: string[];
}

/**
 * Sends one data message to every device.
 *
 * FCM accepts a limited number of tokens per call, so tokens are sent in
 * groups. A group that fails as a whole is logged and skipped: its devices are
 * reported as neither notified nor dead, so a later run can retry them.
 */
export async function sendToDevices(
  messagingClient: Messaging,
  devices: UserDevice[],
  data: Record<string, string>
): Promise<SendResult> {
  // Several registrations can share one token (a device re-registered under a
  // new ID). Send to each token once, and report on all of its registrations.
  const deviceIdsByToken = new Map<string, string[]>();
  for (const device of devices) {
    const ids = deviceIdsByToken.get(device.token);
    if (ids) {
      ids.push(device.deviceId);
    } else {
      deviceIdsByToken.set(device.token, [device.deviceId]);
    }
  }

  const result: SendResult = { notifiedDeviceIds: [], deadDeviceIds: [] };

  for (const tokens of chunk([...deviceIdsByToken.keys()], FCM_MULTICAST_LIMIT)) {
    try {
      const response = await messagingClient.sendEachForMulticast({ data, tokens });

      response.responses.forEach((sendResponse, index) => {
        const deviceIds = deviceIdsByToken.get(tokens[index]) ?? [];
        if (sendResponse.success) {
          result.notifiedDeviceIds.push(...deviceIds);
        } else if (isDeadTokenError(sendResponse.error)) {
          result.deadDeviceIds.push(...deviceIds);
        }
      });
    } catch (error) {
      logger.error(LOG_CONTEXT, `Failed to send to a group of ${tokens.length} tokens:`, error);
    }
  }

  return result;
}
