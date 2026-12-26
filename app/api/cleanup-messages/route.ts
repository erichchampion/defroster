import { NextRequest, NextResponse } from 'next/server';
import { getDataService } from '@/lib/services/data-service-singleton';
import { validateCronSecret } from '@/lib/middleware/auth';
import { checkAndApplyRateLimit, RATE_LIMITS } from '@/lib/middleware/rate-limit-upstash';
import { logger } from '@/lib/utils/logger';

const dataService = getDataService();

async function runCleanup(request: NextRequest) {
  // Apply cron secret authentication
  const authError = validateCronSecret(request);
  if (authError) return authError;

  // Apply rate limiting
  const rateLimitError = await checkAndApplyRateLimit(request, RATE_LIMITS.CLEANUP);
  if (rateLimitError) return rateLimitError;

  try {
    const deletedCount = await dataService.deleteExpiredMessages();
    const deletedNotificationCount = await dataService.deleteExpiredNotifications();

    return NextResponse.json({
      success: true,
      deletedCount,
      deletedNotificationCount,
    });
  } catch (error) {
    logger.error('API:cleanup-messages', 'Error cleaning up messages:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// Vercel Cron calls its path with GET. POST stays for manual runs.
export const GET = runCleanup;
export const POST = runCleanup;
