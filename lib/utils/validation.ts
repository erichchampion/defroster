/**
 * Validation utility functions
 */

import { GeoLocation } from '../types/message';
import {
  COORDINATE_DECIMALS,
  GEOHASH_PRECISION_DEVICE,
  MAX_RADIUS_MILES,
  MAX_REQUEST_BODY_BYTES,
} from '../constants/app';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// FCM web tokens: URL-safe base64 with ':' separators
const FCM_TOKEN_PATTERN = /^[A-Za-z0-9_:-]+$/;
const FCM_TOKEN_MIN_LENGTH = 100;
const FCM_TOKEN_MAX_LENGTH = 300;
const DEVICE_GEOHASH_PATTERN = new RegExp(`^[0-9b-hjkmnp-z]{${GEOHASH_PRECISION_DEVICE}}$`);

export function validateLocation(location: unknown): location is GeoLocation {
  if (!location || typeof location !== 'object') return false;

  const loc = location as GeoLocation;

  return (
    typeof loc.latitude === 'number' &&
    typeof loc.longitude === 'number' &&
    !isNaN(loc.latitude) &&
    !isNaN(loc.longitude) &&
    isFinite(loc.latitude) &&
    isFinite(loc.longitude) &&
    loc.latitude >= -90 &&
    loc.latitude <= 90 &&
    loc.longitude >= -180 &&
    loc.longitude <= 180
  );
}

/**
 * Returns a location holding only rounded coordinates.
 * Anything else a client put on the object is dropped, so it is never stored
 * or sent on to other users.
 */
export function sanitizeLocation(location: GeoLocation): GeoLocation {
  const factor = 10 ** COORDINATE_DECIMALS;
  return {
    latitude: Math.round(location.latitude * factor) / factor,
    longitude: Math.round(location.longitude * factor) / factor,
  };
}

export function validateCoordinate(value: number, type: 'latitude' | 'longitude'): boolean {
  if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) return false;

  if (type === 'latitude') {
    return value >= -90 && value <= 90;
  } else {
    return value >= -180 && value <= 180;
  }
}

export function validateRadius(radius: unknown): radius is number {
  if (typeof radius !== 'number' || isNaN(radius) || !isFinite(radius)) {
    return false;
  }

  return radius > 0 && radius <= MAX_RADIUS_MILES;
}

export function validateDeviceId(deviceId: unknown): deviceId is string {
  return typeof deviceId === 'string' && UUID_V4_PATTERN.test(deviceId);
}

export function validateFcmTokenFormat(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length >= FCM_TOKEN_MIN_LENGTH &&
    token.length <= FCM_TOKEN_MAX_LENGTH &&
    FCM_TOKEN_PATTERN.test(token)
  );
}

/** A device's coarse cell: a geohash of exactly GEOHASH_PRECISION_DEVICE characters */
export function validateDeviceGeohash(geohash: unknown): geohash is string {
  return typeof geohash === 'string' && DEVICE_GEOHASH_PATTERN.test(geohash);
}

/**
 * True when the request declares a body larger than any valid API body.
 * The platform enforces Content-Length, so this rejects oversized bodies
 * before they are read.
 */
export function isRequestBodyTooLarge(request: { headers: { get(name: string): string | null } }): boolean {
  const declared = Number(request.headers.get('content-length'));
  return Number.isFinite(declared) && declared > MAX_REQUEST_BODY_BYTES;
}
