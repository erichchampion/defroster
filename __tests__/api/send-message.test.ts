// Create mock functions that will be reused
const mockSaveMessage = jest.fn();
const mockGetDevicesInRadius = jest.fn();
const mockInitialize = jest.fn();

// Create a mock data service instance
const mockRecordNotifications = jest.fn();
const mockRemoveDevices = jest.fn();
const mockSendEachForMulticast = jest.fn();

const mockDataService = {
  saveMessage: mockSaveMessage,
  getDevicesInRadius: mockGetDevicesInRadius,
  recordNotifications: mockRecordNotifications,
  removeDevices: mockRemoveDevices,
  initialize: mockInitialize,
};

jest.mock('@/lib/services/data-service-singleton', () => ({
  getDataService: jest.fn(() => mockDataService),
  resetDataService: jest.fn(),
  setDataService: jest.fn(),
}));

jest.mock('@/lib/firebase/admin', () => ({
  adminMessaging: { sendEachForMulticast: (...args: unknown[]) => mockSendEachForMulticast(...args) },
}));

jest.mock('geofire-common', () => ({
  geohashForLocation: jest.fn(() => 'mock_geohash'),
}));

jest.mock('@/lib/middleware/rate-limit-upstash', () => ({
  checkAndApplyRateLimit: jest.fn(() => null), // Return null means no rate limit error
  RATE_LIMITS: {
    SEND_MESSAGE: { name: 'send-message', maxRequests: 5, windowMs: 60000 },
  },
}));

const mockVerifyTurnstile = jest.fn();

jest.mock('@/lib/middleware/turnstile', () => ({
  verifyTurnstile: (...args: unknown[]) => mockVerifyTurnstile(...args),
}));

jest.mock('@/lib/middleware/auth', () => ({
  validateOrigin: jest.fn(() => null), // Return null means valid origin
}));

// Mock NextResponse
jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((data, init) => {
      return {
        json: async () => data,
        status: init?.status || 200,
        ok: (init?.status || 200) >= 200 && (init?.status || 200) < 300,
      };
    }),
  },
}));

import { POST } from '@/app/api/send-message/route';
import { resetDataService } from '@/lib/services/data-service-singleton';

// Helper to create mock NextRequest
function createMockRequest(body: Record<string, unknown>) {
  return {
    json: async () => body,
    headers: {
      get: (key: string) => {
        if (key === 'origin') {
          return process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
        }
        return null;
      },
    },
  } as unknown as Parameters<typeof POST>[0];
}

describe('POST /api/send-message', () => {
  beforeAll(() => {
    // Set base URL for origin validation tests
    process.env.NEXT_PUBLIC_BASE_URL = 'http://localhost:3000';
  });

  beforeEach(() => {
    jest.clearAllMocks();

    // Reset data service singleton
    (resetDataService as jest.Mock).mockClear();

    // Reset mock implementations
    mockSaveMessage.mockResolvedValue('message_123');
    mockGetDevicesInRadius.mockResolvedValue([]);
    mockVerifyTurnstile.mockResolvedValue(null);
    mockRecordNotifications.mockResolvedValue(undefined);
    mockRemoveDevices.mockResolvedValue(undefined);
    mockSendEachForMulticast.mockImplementation(async ({ tokens }: { tokens: string[] }) => ({
      responses: tokens.map(() => ({ success: true })),
    }));
  });

  describe('Validation', () => {
    it('should reject request without sighting location', async () => {
      const request = createMockRequest({
        sightingType: 'ICE',
        timestamp: Date.now(),
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('Valid sighting location is required');
    });

    it('should reject request with invalid sighting type', async () => {
      const request = createMockRequest({
        sightingType: 'INVALID',
        location: { latitude: 37.7849, longitude: -122.4294 },
        timestamp: Date.now(),
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe('Valid sighting type is required (ICE, Army, or Police)');
    });
  });

  describe('Verification', () => {
    it('should verify the token for the report action', async () => {
      const request = createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
        turnstileToken: 'token-from-widget',
      });

      await POST(request);

      expect(mockVerifyTurnstile).toHaveBeenCalledWith(request, 'token-from-widget', 'report-sighting');
    });

    it('should not save or notify when verification fails', async () => {
      mockVerifyTurnstile.mockResolvedValue({ status: 403, json: async () => ({ error: 'Verification failed' }) });

      const response = await POST(createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
      }));

      expect(response.status).toBe(403);
      expect(mockSaveMessage).not.toHaveBeenCalled();
      expect(mockGetDevicesInRadius).not.toHaveBeenCalled();
    });

    it('should not spend a token on a malformed request', async () => {
      await POST(createMockRequest({ sightingType: 'INVALID', location: { latitude: 1, longitude: 1 } }));

      expect(mockVerifyTurnstile).not.toHaveBeenCalled();
    });
  });

  describe('Sanitization', () => {
    it('should store only the coordinates of the location', async () => {
      const request = createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.78491234567, longitude: -122.4294, note: 'x'.repeat(1000) },
      });

      await POST(request);

      expect(mockSaveMessage.mock.calls[0][0].location).toEqual({
        latitude: 37.78491,
        longitude: -122.4294,
      });
    });

    it('should reject a timestamp that is not a number', async () => {
      const response = await POST(createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
        timestamp: 'now',
      }));

      expect(response.status).toBe(400);
    });

    it('should reject an oversized body before reading it', async () => {
      const request = createMockRequest({ sightingType: 'ICE' });
      (request.headers as { get: (key: string) => string | null }).get = (key: string) =>
        key === 'content-length' ? '1000000' : null;

      const response = await POST(request);

      expect(response.status).toBe(413);
      expect(mockSaveMessage).not.toHaveBeenCalled();
    });
  });

  describe('Message Creation', () => {
    it('should successfully save a sighting', async () => {
      const request = createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.messageId).toBe('message_123');
      expect(mockSaveMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          sightingType: 'ICE',
          location: { latitude: 37.7849, longitude: -122.4294 },
          geohash: 'mock_geohash',
        })
      );
    });

    it('should use server timestamp', async () => {
      const beforeTimestamp = Date.now();

      const request = createMockRequest({
        sightingType: 'Police',
        location: { latitude: 37.7849, longitude: -122.4294 },
      });

      await POST(request);

      const afterTimestamp = Date.now();
      const callArgs = mockSaveMessage.mock.calls[0][0];

      expect(callArgs.timestamp).toBeGreaterThanOrEqual(beforeTimestamp);
      expect(callArgs.timestamp).toBeLessThanOrEqual(afterTimestamp);
    });
  });

  describe('Device Notification', () => {
    it('should query for devices within 5-mile radius', async () => {
      const location = { latitude: 37.7849, longitude: -122.4294 };
      const request = createMockRequest({
        sightingType: 'Army',
        location,
      });

      await POST(request);

      expect(mockGetDevicesInRadius).toHaveBeenCalledWith(location, 5);
    });

    it('should not reveal how many devices are nearby', async () => {
      mockGetDevicesInRadius.mockResolvedValue([
        { deviceId: 'device1', token: 'token1', geohash: 'hash1', updatedAt: Date.now() },
        { deviceId: 'device2', token: 'token2', geohash: 'hash2', updatedAt: Date.now() },
      ]);

      const request = createMockRequest({
        sightingType: 'Police',
        location: { latitude: 37.7849, longitude: -122.4294 },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(data).toEqual({ success: true, messageId: 'message_123' });
    });

    it('should send to more devices than FCM accepts in one call', async () => {
      const devices = Array.from({ length: 1201 }, (_, i) => ({
        deviceId: `device${i}`,
        token: `token${i}`,
        geohash: 'hash',
        updatedAt: Date.now(),
      }));
      mockGetDevicesInRadius.mockResolvedValue(devices);

      await POST(createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
      }));

      const groupSizes = mockSendEachForMulticast.mock.calls.map(([message]) => message.tokens.length);
      expect(groupSizes).toEqual([500, 500, 201]);
      expect(mockRecordNotifications.mock.calls[0][1]).toHaveLength(1201);
    });

    it('should record only reached devices and remove dead tokens', async () => {
      mockGetDevicesInRadius.mockResolvedValue([
        { deviceId: 'reached', token: 'token1', geohash: 'hash', updatedAt: Date.now() },
        { deviceId: 'dead', token: 'token2', geohash: 'hash', updatedAt: Date.now() },
        { deviceId: 'retry', token: 'token3', geohash: 'hash', updatedAt: Date.now() },
      ]);
      mockSendEachForMulticast.mockResolvedValue({
        responses: [
          { success: true },
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
          { success: false, error: { code: 'messaging/internal-error' } },
        ],
      });

      await POST(createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
      }));

      expect(mockRecordNotifications).toHaveBeenCalledWith('message_123', ['reached']);
      expect(mockRemoveDevices).toHaveBeenCalledWith(['dead']);
    });
  });

  describe('Error Handling', () => {
    it('should return 500 when database save fails', async () => {
      mockSaveMessage.mockRejectedValue(new Error('Database error'));

      const request = createMockRequest({
        sightingType: 'ICE',
        location: { latitude: 37.7849, longitude: -122.4294 },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe('Internal server error');
    });

    it('should return 500 when getDevicesInRadius fails', async () => {
      mockGetDevicesInRadius.mockRejectedValue(new Error('Query error'));

      const request = createMockRequest({
        sightingType: 'Police',
        location: { latitude: 37.7849, longitude: -122.4294 },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe('Internal server error');
    });
  });
});
