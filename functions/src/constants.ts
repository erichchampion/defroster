// Conversion constants
export const MILES_TO_KM = 1.60934;
export const KM_TO_MILES = 0.621371;

// Time constants
export const ONE_MINUTE_MS = 60 * 1000;
export const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
export const ONE_DAY_MS = 24 * ONE_HOUR_MS;
export const ONE_WEEK_MS = 7 * ONE_DAY_MS;

export const NOTIFICATION_WINDOW_MS = 30 * ONE_MINUTE_MS; // 30 minutes
export const TWO_HOURS_MS = 2 * ONE_HOUR_MS; // For notification expiry

// Geohash precision
// Devices are stored only as a ~5km cell (keep in sync with lib/constants/app.ts)
export const GEOHASH_PRECISION_DEVICE = 5;
export const GEOHASH_PRECISION_AREA = 5; // ~5km precision for area grouping

// Collection names
export const MESSAGES_COLLECTION = 'messages';
export const DEVICES_COLLECTION = 'devices';
export const NOTIFICATIONS_COLLECTION = 'notifications';

// App constants
export const DEFAULT_RADIUS_MILES = 5;

// Service limits
export const FCM_MULTICAST_LIMIT = 500; // sendEachForMulticast rejects more tokens per call
export const FIRESTORE_BATCH_LIMIT = 500; // Firestore rejects more writes per batch

// Bounds on one periodic run, so a flood of sightings or registrations cannot
// make the job run out of time or money
export const MAX_MESSAGES_PER_RUN = 200;
export const MAX_DEVICES_PER_QUERY = 5000;
