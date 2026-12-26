/**
 * @jest-environment node
 */
import type { NextRequest } from 'next/server';
import { verifyTurnstile } from '@/lib/middleware/turnstile';

const ACTION = 'report-sighting';

const request = {
  headers: { get: (key: string) => (key === 'x-real-ip' ? '198.51.100.7' : null) },
} as unknown as NextRequest;

function mockSiteverify(result: Record<string, unknown>, ok = true) {
  const fetchMock = jest.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => result });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('verifyTurnstile', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      TURNSTILE_SECRET: 'test-secret',
      TURNSTILE_HOSTNAMES: 'www.example.org, example.org',
    };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('passes a valid token for the expected action and hostname', async () => {
    const fetchMock = mockSiteverify({ success: true, action: ACTION, hostname: 'www.example.org' });

    expect(await verifyTurnstile(request, 'valid-token', ACTION)).toBeNull();

    const sent = fetchMock.mock.calls[0][1].body as URLSearchParams;
    expect(sent.get('secret')).toBe('test-secret');
    expect(sent.get('response')).toBe('valid-token');
    expect(sent.get('remoteip')).toBe('198.51.100.7');
  });

  it.each([
    ['a rejected token', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
    ['a token issued for another action', { success: true, action: 'login', hostname: 'www.example.org' }],
    ['a token issued on another site', { success: true, action: ACTION, hostname: 'evil.example' }],
  ])('rejects %s', async (_name, result) => {
    mockSiteverify(result);

    const response = await verifyTurnstile(request, 'token', ACTION);

    expect(response?.status).toBe(403);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['not a string', { token: 'x' }],
    ['too long', 'x'.repeat(2049)],
  ])('rejects a %s token without calling siteverify', async (_name, token) => {
    const fetchMock = mockSiteverify({ success: true, action: ACTION, hostname: 'www.example.org' });

    const response = await verifyTurnstile(request, token, ACTION);

    expect(response?.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects when siteverify cannot be reached', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    expect((await verifyTurnstile(request, 'token', ACTION))?.status).toBe(403);
  });

  it('rejects when siteverify answers with an error status', async () => {
    mockSiteverify({}, false);

    expect((await verifyTurnstile(request, 'token', ACTION))?.status).toBe(403);
  });

  it('rejects when no hostnames are configured', async () => {
    process.env.TURNSTILE_HOSTNAMES = '';
    mockSiteverify({ success: true, action: ACTION, hostname: 'www.example.org' });

    expect((await verifyTurnstile(request, 'token', ACTION))?.status).toBe(403);
  });

  it('rejects in production when the secret is missing', async () => {
    delete process.env.TURNSTILE_SECRET;
    (process.env as Record<string, string>).NODE_ENV = 'production';

    expect((await verifyTurnstile(request, 'token', ACTION))?.status).toBe(403);
  });

  it('skips verification outside production when the secret is missing', async () => {
    delete process.env.TURNSTILE_SECRET;

    expect(await verifyTurnstile(request, undefined, ACTION)).toBeNull();
  });
});
