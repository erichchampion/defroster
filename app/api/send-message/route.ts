import { NextRequest, NextResponse } from 'next/server';
import { geohashForLocation } from 'geofire-common';
import { getDataService } from '@/lib/services/data-service-singleton';
import { adminMessaging } from '@/lib/firebase/admin';
import { sendToDevices } from '@/lib/services/notification-sender';
import { Message, SightingType } from '@/lib/types/message';
import { isRequestBodyTooLarge, sanitizeLocation, validateLocation } from '@/lib/utils/validation';
import { DEFAULT_RADIUS_MILES, GEOHASH_PRECISION_MESSAGE } from '@/lib/constants/app';
import { MESSAGE_EXPIRATION_MS, TIMESTAMP_TOLERANCE_MS } from '@/lib/constants/time';
import { validateOrigin } from '@/lib/middleware/auth';
import { verifyTurnstile } from '@/lib/middleware/turnstile';
import { TURNSTILE_ACTION_REPORT } from '@/lib/constants/turnstile';
import { checkAndApplyRateLimit, RATE_LIMITS } from '@/lib/middleware/rate-limit-upstash';
import { logger } from '@/lib/utils/logger';

const SIGHTING_TYPES: readonly SightingType[] = ['ICE', 'Army', 'Police'];
const LOG_CONTEXT = 'API:send-message';

export async function POST(request: NextRequest) {
  // Get service instance inside function for better testability
  const dataService = getDataService();
  // Apply origin validation
  const authError = validateOrigin(request);
  if (authError) return authError;

  // Apply rate limiting
  const rateLimitError = await checkAndApplyRateLimit(request, RATE_LIMITS.SEND_MESSAGE);
  if (rateLimitError) return rateLimitError;

  if (isRequestBodyTooLarge(request)) {
    return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
  }

  try {
    const body = await request.json();
    const { sightingType, location: rawLocation, timestamp, turnstileToken } = body;

    if (!validateLocation(rawLocation)) {
      return NextResponse.json(
        { error: 'Valid sighting location is required' },
        { status: 400 }
      );
    }

    // Validate sighting type
    if (!SIGHTING_TYPES.includes(sightingType)) {
      return NextResponse.json(
        { error: 'Valid sighting type is required (ICE, Army, or Police)' },
        { status: 400 }
      );
    }

    // Validate timestamp (if provided, ensure it's within reasonable bounds)
    const serverTime = Date.now();

    if (timestamp !== undefined && timestamp !== null) {
      if (
        typeof timestamp !== 'number' ||
        !Number.isFinite(timestamp) ||
        Math.abs(timestamp - serverTime) > TIMESTAMP_TOLERANCE_MS
      ) {
        return NextResponse.json(
          { error: 'Invalid timestamp: too far from server time' },
          { status: 400 }
        );
      }
    }

    // Checked after the cheap validations, so a malformed request does not
    // use up the reporter's single-use token
    const verificationError = await verifyTurnstile(request, turnstileToken, TURNSTILE_ACTION_REPORT);
    if (verificationError) return verificationError;

    // Keep only the coordinates: nothing else from the client is stored or sent on
    const location = sanitizeLocation(rawLocation);

    const geohash = geohashForLocation([
      location.latitude,
      location.longitude,
    ], GEOHASH_PRECISION_MESSAGE);

    // Always use server timestamp to prevent manipulation
    const now = serverTime;
    const expiresAt = now + MESSAGE_EXPIRATION_MS;

    const message: Message = {
      sightingType,
      location,
      timestamp: now,
      geohash,
      expiresAt,
    };

    // Save message to database
    const messageId = await dataService.saveMessage(message);

    // Find devices within radius
    const devices = await dataService.getDevicesInRadius(location, DEFAULT_RADIUS_MILES);

    // Send notifications to nearby devices
    if (devices.length > 0 && adminMessaging) {
      try {
        const { notifiedDeviceIds, deadDeviceIds } = await sendToDevices(adminMessaging, devices, {
          id: messageId,
          sightingType,
          location: JSON.stringify(location),
          timestamp: now.toString(),
          geohash,
          expiresAt: expiresAt.toString(),
        });
        logger.info(LOG_CONTEXT, `Sent ${notifiedDeviceIds.length} of ${devices.length} notifications`);

        // Record only the devices that were reached, so the periodic
        // function retries the rest and does not notify anyone twice
        await dataService.recordNotifications(messageId, notifiedDeviceIds);

        // Stop sending to tokens FCM has rejected for good
        await dataService.removeDevices(deadDeviceIds);
      } catch (error) {
        logger.error(LOG_CONTEXT, 'Error sending notifications:', error);
      }
    } else if (devices.length > 0) {
      logger.warn(LOG_CONTEXT, 'Firebase Admin Messaging not initialized - notifications not sent');
    }

    // The number of nearby devices is deliberately not returned: it would let
    // anyone measure how many people use the app around a chosen point
    return NextResponse.json({
      success: true,
      messageId,
    });
  } catch (error) {
    logger.error(LOG_CONTEXT, 'Error in send-message:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
