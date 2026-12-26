/**
 * Application configuration constants
 */

import { MILES_TO_METERS } from './conversions';

// Radius settings
export const DEFAULT_RADIUS_MILES = 5;
export const RADIUS_OPTIONS = [1, 5, 10, 25] as const;
export const DEFAULT_RADIUS_METERS = DEFAULT_RADIUS_MILES * MILES_TO_METERS;

// Firestore collection names
export const MESSAGES_COLLECTION = 'messages';
export const DEVICES_COLLECTION = 'devices';
export const NOTIFICATIONS_COLLECTION = 'notifications';

// IndexedDB settings
export const DB_NAME = 'DefrosterDB';
export const DB_VERSION = 1;
export const MESSAGES_STORE = 'messages';

// LocalStorage keys
export const STORAGE_KEYS = {
  FCM_TOKEN: 'defroster_fcm_token',
  FCM_TOKEN_TIMESTAMP: 'defroster_fcm_token_timestamp',
  DEVICE_ID: 'defroster_device_id',
  DEVICE_ID_TIMESTAMP: 'defroster_device_id_timestamp',
} as const;

// Location tracking settings
export const SIGNIFICANT_LOCATION_CHANGE_MILES = 0.5; // Threshold for triggering location updates

// Geohash precision settings
export const GEOHASH_PRECISION_MESSAGE = 7; // ~150m cells for reported sightings (public data)
// Devices are stored only as a ~5km cell: enough to target a 5-mile radius,
// and too coarse to place a user at an address.
export const GEOHASH_PRECISION_DEVICE = 5;
export const GEOHASH_PRECISION_AREA = 5; // ~5km precision for area grouping

// Sighting coordinates are rounded to ~1m before they are stored
export const COORDINATE_DECIMALS = 5;

// Request and response bounds
export const MAX_RADIUS_MILES = 25; // Largest radius a client may query
export const MAX_MESSAGES_PER_RESPONSE = 500; // Newest messages win when an area has more
export const MAX_REQUEST_BODY_BYTES = 4096; // A few short fields plus a verification token of up to 2048 characters
export const MAX_DEVICES_PER_QUERY = 5000; // Per geohash range, bounds the cost of one sighting

// Service limits
export const FCM_MULTICAST_LIMIT = 500; // sendEachForMulticast rejects more tokens per call
export const FIRESTORE_BATCH_LIMIT = 500; // Firestore rejects more writes per batch

// Geolocation watch options (optimized for battery life)
export const LOCATION_WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: false, // Use network location for battery efficiency
  timeout: 30000, // 30 seconds
  maximumAge: 300000, // 5 minutes - allow cached location
};

// CARTO Basemaps vector style (rendered with MapLibre GL)
// CARTO requires a free API key since 25 September 2026 — https://carto.com/basemaps/apikey
export const CARTO_VECTOR_STYLE_URL_TEMPLATE =
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

export const buildCartoVectorStyleUrl = (key?: string): string =>
  key ? `${CARTO_VECTOR_STYLE_URL_TEMPLATE}?key=${key}` : CARTO_VECTOR_STYLE_URL_TEMPLATE;
