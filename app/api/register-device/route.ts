import { NextRequest, NextResponse } from 'next/server';
import { geohashForLocation } from 'geofire-common';
import { getDataService } from '@/lib/services/data-service-singleton';
import { adminMessaging } from '@/lib/firebase/admin';
import { isDeadTokenError } from '@/lib/services/notification-sender';
import {
  isRequestBodyTooLarge,
  validateDeviceGeohash,
  validateDeviceId,
  validateFcmTokenFormat,
  validateLocation,
} from '@/lib/utils/validation';
import { GEOHASH_PRECISION_DEVICE } from '@/lib/constants/app';
import { validateOrigin } from '@/lib/middleware/auth';
import { checkAndApplyRateLimit, RATE_LIMITS } from '@/lib/middleware/rate-limit-upstash';
import { logger } from '@/lib/utils/logger';

const dataService = getDataService();
const LOG_CONTEXT = 'API:register-device';

/**
 * Asks FCM whether a token is real, without delivering anything.
 * Made-up tokens are refused here, so the device list cannot be filled with
 * registrations that no notification could ever reach.
 */
async function isTokenKnownToFcm(token: string): Promise<boolean> {
  if (!adminMessaging) return true;

  try {
    await adminMessaging.send({ token, data: {} }, true);
    return true;
  } catch (error) {
    if (isDeadTokenError(error)) return false;
    // FCM being unreachable must not stop real devices from registering
    logger.error(LOG_CONTEXT, 'Could not verify device token with FCM:', error);
    return true;
  }
}

export async function POST(request: NextRequest) {
  // Apply origin validation
  const authError = validateOrigin(request);
  if (authError) return authError;

  // Apply rate limiting
  const rateLimitError = await checkAndApplyRateLimit(request, RATE_LIMITS.REGISTER_DEVICE);
  if (rateLimitError) return rateLimitError;

  if (isRequestBodyTooLarge(request)) {
    return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
  }

  try {
    const body = await request.json();
    const { token, deviceId, geohash: clientGeohash, location } = body;

    if (!token || typeof token !== 'string') {
      return NextResponse.json(
        { error: 'Device token is required' },
        { status: 400 }
      );
    }

    if (!validateFcmTokenFormat(token)) {
      return NextResponse.json(
        { error: 'Invalid device token format' },
        { status: 400 }
      );
    }

    if (!deviceId || typeof deviceId !== 'string') {
      return NextResponse.json(
        { error: 'Device ID is required' },
        { status: 400 }
      );
    }

    if (!validateDeviceId(deviceId)) {
      return NextResponse.json(
        { error: 'Invalid device ID format (must be UUID v4)' },
        { status: 400 }
      );
    }

    // Current clients send only their coarse cell. Clients cached from before
    // that change still send coordinates, which are reduced to the cell here
    // and not stored.
    let geohash: string;
    if (validateDeviceGeohash(clientGeohash)) {
      geohash = clientGeohash;
    } else if (clientGeohash === undefined && validateLocation(location)) {
      geohash = geohashForLocation([location.latitude, location.longitude], GEOHASH_PRECISION_DEVICE);
    } else {
      return NextResponse.json(
        { error: 'Valid location is required' },
        { status: 400 }
      );
    }

    if (!(await isTokenKnownToFcm(token))) {
      return NextResponse.json(
        { error: 'Invalid device token' },
        { status: 400 }
      );
    }

    await dataService.registerDevice({
      deviceId,
      token,
      geohash,
      updatedAt: Date.now(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error(LOG_CONTEXT, 'Error registering device:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
