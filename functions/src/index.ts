import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, Firestore, DocumentReference } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { timingSafeEqual } from 'crypto';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onRequest } from 'firebase-functions/v2/https';
import { geohashQueryBounds } from 'geofire-common';
import {
  MILES_TO_KM,
  NOTIFICATION_WINDOW_MS,
  TWO_HOURS_MS,
  ONE_WEEK_MS,
  GEOHASH_PRECISION_DEVICE,
  MESSAGES_COLLECTION,
  DEVICES_COLLECTION,
  NOTIFICATIONS_COLLECTION,
  DEFAULT_RADIUS_MILES,
  FCM_MULTICAST_LIMIT,
  FIRESTORE_BATCH_LIMIT,
  MAX_MESSAGES_PER_RUN,
  MAX_DEVICES_PER_QUERY,
} from './constants';
import { logger } from './logger';

// Initialize Firebase Admin
initializeApp();

/** Error codes that mean a token will never work again */
const DEAD_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

function chunk<T>(items: readonly T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    groups.push(items.slice(i, i + size));
  }
  return groups;
}

/** Deletes documents in batches Firestore accepts. Returns the number deleted. */
async function deleteInBatches(
  db: Firestore,
  refs: DocumentReference[]
): Promise<number> {
  for (const group of chunk(refs, FIRESTORE_BATCH_LIMIT)) {
    const batch = db.batch();
    group.forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
  return refs.length;
}

/** Compares two secrets without leaking where they differ */
function secretsMatch(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided, 'utf-8');
  const expectedBuffer = Buffer.from(expected, 'utf-8');
  return (
    providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer)
  );
}

/**
 * Scheduled function to send notifications to newly-in-range devices
 * Runs every 15 minutes
 */
export const sendPeriodicNotifications = onSchedule({
  schedule: 'every 15 minutes',
  timeZone: 'America/New_York',
}, async (event) => {
    const db = getFirestore();
    const messaging = getMessaging();
    const now = Timestamp.now();

    try {
      logger.info('Function:sendPeriodicNotifications', 'Starting periodic notification job...');

      // Only get messages from the last 30 minutes (notification window)
      // This prevents notification spam for older messages
      const nowMillis = Date.now();
      const notificationWindowStart = Timestamp.fromMillis(
        nowMillis - NOTIFICATION_WINDOW_MS
      );

      const messagesSnapshot = await db
        .collection(MESSAGES_COLLECTION)
        .where('timestamp', '>', notificationWindowStart)
        .where('expiresAt', '>', now)
        .limit(MAX_MESSAGES_PER_RUN)
        .get();

      if (messagesSnapshot.empty) {
        logger.info('Function:sendPeriodicNotifications', 'No messages in notification window (last 30 minutes)');
        return;
      }

      logger.info('Function:sendPeriodicNotifications', `Found ${messagesSnapshot.size} messages in notification window (last 30 minutes)`);
      let totalNotificationsSent = 0;

      // Process each message
      for (const messageDoc of messagesSnapshot.docs) {
        const messageData = messageDoc.data();
        const messageId = messageDoc.id;
        const location = messageData.location;

        // Find devices in radius using geohash
        const center: [number, number] = [location.latitude, location.longitude];
        const radiusInKm = DEFAULT_RADIUS_MILES * MILES_TO_KM;
        const bounds = geohashQueryBounds(center, radiusInKm * 1000);

        const devicePromises = [];
        for (const bound of bounds) {
          const q = db
            .collection(DEVICES_COLLECTION)
            .where('geohash', '>=', bound[0].substring(0, GEOHASH_PRECISION_DEVICE))
            .where('geohash', '<=', bound[1].substring(0, GEOHASH_PRECISION_DEVICE) + '~')
            .limit(MAX_DEVICES_PER_QUERY);
          devicePromises.push(q.get());
        }

        const deviceSnapshots = await Promise.all(devicePromises);
        const devicesInRange: Array<{ deviceId: string; token: string }> = [];
        const seenDeviceIds = new Set<string>();

        // Devices are matched by geohash cell; they store no finer location
        for (const snap of deviceSnapshots) {
          for (const deviceDoc of snap.docs) {
            const deviceData = deviceDoc.data();
            // Truncated geohash ranges can overlap, so a device may match twice
            if (seenDeviceIds.has(deviceData.deviceId)) continue;
            seenDeviceIds.add(deviceData.deviceId);
            devicesInRange.push({
              deviceId: deviceData.deviceId,
              token: deviceData.token,
            });
          }
        }

        if (devicesInRange.length === 0) {
          continue;
        }

        // Filter out devices that have already been notified
        const notificationChecks = await Promise.all(
          devicesInRange.map(async (device) => {
            const notifDoc = await db
              .collection(NOTIFICATIONS_COLLECTION)
              .doc(`${messageId}_${device.deviceId}`)
              .get();
            return { device, alreadyNotified: notifDoc.exists };
          })
        );

        const devicesToNotify = notificationChecks
          .filter((check) => !check.alreadyNotified)
          .map((check) => check.device);

        if (devicesToNotify.length === 0) {
          logger.info('Function:sendPeriodicNotifications', `No new devices to notify for message ${messageId}`);
          continue;
        }

        logger.info('Function:sendPeriodicNotifications', `Sending notifications to ${devicesToNotify.length} devices for message ${messageId}`);

        // Several registrations can share one token; send to each token once
        const deviceIdsByToken = new Map<string, string[]>();
        for (const device of devicesToNotify) {
          const ids = deviceIdsByToken.get(device.token);
          if (ids) {
            ids.push(device.deviceId);
          } else {
            deviceIdsByToken.set(device.token, [device.deviceId]);
          }
        }

        const data = {
          id: messageId,
          sightingType: messageData.sightingType,
          location: JSON.stringify(messageData.location),
          timestamp: messageData.timestamp.toMillis().toString(),
          geohash: messageData.geohash,
          expiresAt: messageData.expiresAt.toMillis().toString(),
        };

        const notifiedDeviceIds: string[] = [];
        const deadDeviceIds: string[] = [];

        // FCM accepts a limited number of tokens per call
        for (const tokens of chunk([...deviceIdsByToken.keys()], FCM_MULTICAST_LIMIT)) {
          try {
            const response = await messaging.sendEachForMulticast({ data, tokens });
            logger.info('Function:sendPeriodicNotifications', `Sent ${response.successCount} notifications, ${response.failureCount} failures`);
            totalNotificationsSent += response.successCount;

            response.responses.forEach((sendResponse, index) => {
              const deviceIds = deviceIdsByToken.get(tokens[index]) ?? [];
              if (sendResponse.success) {
                notifiedDeviceIds.push(...deviceIds);
              } else if (sendResponse.error && DEAD_TOKEN_ERROR_CODES.has(sendResponse.error.code)) {
                deadDeviceIds.push(...deviceIds);
              }
            });
          } catch (error) {
            logger.error('Function:sendPeriodicNotifications', `Error sending notifications for message ${messageId}:`, error);
          }
        }

        try {
          // Record only the devices that were reached, so the rest are retried
          const notificationExpiry = Timestamp.fromMillis(
            nowMillis + TWO_HOURS_MS
          );

          for (const group of chunk(notifiedDeviceIds, FIRESTORE_BATCH_LIMIT)) {
            const batch = db.batch();
            group.forEach((deviceId) => {
              batch.set(db.collection(NOTIFICATIONS_COLLECTION).doc(`${messageId}_${deviceId}`), {
                messageId,
                deviceId,
                sentAt: Timestamp.now(),
                expiresAt: notificationExpiry,
              });
            });
            await batch.commit();
          }

          // Stop sending to tokens FCM has rejected for good
          await deleteInBatches(
            db,
            deadDeviceIds.map((deviceId) => db.collection(DEVICES_COLLECTION).doc(deviceId))
          );
          logger.info('Function:sendPeriodicNotifications', `Recorded ${notifiedDeviceIds.length} notification records, removed ${deadDeviceIds.length} dead devices`);
        } catch (error) {
          logger.error('Function:sendPeriodicNotifications', `Error recording notifications for message ${messageId}:`, error);
        }
      }

      logger.info('Function:sendPeriodicNotifications', `Periodic notification job complete. Sent ${totalNotificationsSent} total notifications`);
    } catch (error) {
      logger.error('Function:sendPeriodicNotifications', 'Error in periodic notification job:', error);
      throw error;
    }
  });

export const cleanupExpiredMessages = onSchedule({
  schedule: 'every 15 minutes',
  timeZone: 'America/New_York',
}, async (event) => {
    const db = getFirestore();
    const now = Timestamp.now();

    try {
      // Query for expired messages
      const snapshot = await db
        .collection(MESSAGES_COLLECTION)
        .where('expiresAt', '<=', now)
        .get();

      if (snapshot.empty) {
        logger.info('Function:cleanupExpiredMessages', 'No expired messages to clean up');
        return;
      }

      const deletedCount = await deleteInBatches(db, snapshot.docs.map((doc) => doc.ref));

      logger.info('Function:cleanupExpiredMessages', `Successfully deleted ${deletedCount} expired messages`);
    } catch (error) {
      logger.error('Function:cleanupExpiredMessages', 'Error cleaning up expired messages:', error);
      throw error;
    }
  });

/**
 * Scheduled function to clean up expired notification records
 * Runs every hour
 */
export const cleanupExpiredNotifications = onSchedule({
  schedule: 'every 1 hours',
  timeZone: 'America/New_York',
}, async (event) => {
    const db = getFirestore();
    const now = Timestamp.now();

    try {
      // Query for expired notification records
      const snapshot = await db
        .collection(NOTIFICATIONS_COLLECTION)
        .where('expiresAt', '<=', now)
        .get();

      if (snapshot.empty) {
        logger.info('Function:cleanupExpiredNotifications', 'No expired notification records to clean up');
        return;
      }

      const deletedCount = await deleteInBatches(db, snapshot.docs.map((doc) => doc.ref));

      logger.info('Function:cleanupExpiredNotifications', `Successfully deleted ${deletedCount} expired notification records`);
    } catch (error) {
      logger.error('Function:cleanupExpiredNotifications', 'Error cleaning up expired notification records:', error);
      throw error;
    }
  });

/**
 * Scheduled function to clean up old device registrations
 * Runs daily at 2 AM
 */
export const cleanupOldDevices = onSchedule({
  schedule: 'every day 02:00',
  timeZone: 'America/New_York',
}, async (event) => {
    const db = getFirestore();
    const sevenDaysAgo = Timestamp.fromMillis(
      Date.now() - ONE_WEEK_MS
    );

    try {
      // Query for devices not updated in 7 days
      const snapshot = await db
        .collection(DEVICES_COLLECTION)
        .where('updatedAt', '<=', sevenDaysAgo)
        .get();

      if (snapshot.empty) {
        logger.info('Function:cleanupOldDevices', 'No old devices to clean up');
        return;
      }

      const deletedCount = await deleteInBatches(db, snapshot.docs.map((doc) => doc.ref));

      logger.info('Function:cleanupOldDevices', `Successfully deleted ${deletedCount} old device registrations`);
    } catch (error) {
      logger.error('Function:cleanupOldDevices', 'Error cleaning up old devices:', error);
      throw error;
    }
  });

/**
 * HTTP-triggered function for manual cleanup (for testing/emergency)
 * Requires authentication
 */
export const manualCleanup = onRequest(async (req, res) => {
  // Verify authorization. Without a configured secret nothing is accepted.
  const authHeader = req.headers.authorization;
  const expectedToken = process.env.CLEANUP_SECRET;

  if (!expectedToken || !authHeader || !secretsMatch(authHeader, `Bearer ${expectedToken}`)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const db = getFirestore();
  const now = Timestamp.now();

  try {
    const messagesSnapshot = await db
      .collection(MESSAGES_COLLECTION)
      .where('expiresAt', '<=', now)
      .get();

    const messagesDeleted = await deleteInBatches(db, messagesSnapshot.docs.map((doc) => doc.ref));

    res.status(200).json({
      success: true,
      messagesDeleted,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error('Function:manualCleanup', 'Error in manual cleanup:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});
