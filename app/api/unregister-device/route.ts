import { NextRequest, NextResponse } from 'next/server';
import { getDataService } from '@/lib/services/data-service-singleton';
import { isRequestBodyTooLarge, validateDeviceId, validateFcmTokenFormat } from '@/lib/utils/validation';
import { validateOrigin } from '@/lib/middleware/auth';
import { checkAndApplyRateLimit, RATE_LIMITS } from '@/lib/middleware/rate-limit-upstash';
import { logger } from '@/lib/utils/logger';

const dataService = getDataService();

/**
 * Removes a device registration, so the server no longer holds the device's
 * push token or area. The caller must present the token stored for the device.
 */
export async function POST(request: NextRequest) {
  const authError = validateOrigin(request);
  if (authError) return authError;

  const rateLimitError = await checkAndApplyRateLimit(request, RATE_LIMITS.UNREGISTER_DEVICE);
  if (rateLimitError) return rateLimitError;

  if (isRequestBodyTooLarge(request)) {
    return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
  }

  try {
    const body = await request.json();
    const { token, deviceId } = body;

    if (!validateDeviceId(deviceId) || !validateFcmTokenFormat(token)) {
      return NextResponse.json(
        { error: 'Valid device ID and token are required' },
        { status: 400 }
      );
    }

    await dataService.removeDeviceIfTokenMatches(deviceId, token);

    // The same answer whether or not a device was removed, so the endpoint
    // cannot be used to test which device IDs exist
    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error('API:unregister-device', 'Error unregistering device:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
