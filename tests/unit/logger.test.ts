import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  redactLogData,
  getRequestId,
  isDebugAuthEnabled,
  apiErrorResponse,
} from '@/lib/logger';

describe('Central Logger & API Error Unit Tests', () => {
  it('redacts sensitive keys, bearer tokens, and masks emails', () => {
    const redacted = redactLogData({
      api_key: 'mx_live_1234567890abcdef',
      authorization: 'Bearer secret_jwt_token',
      email: 'alice@meterix.dev',
      note: 'Saw key mx_live_abcdef123456 in header',
    }) as Record<string, any>;

    assert.equal(redacted.api_key, '[REDACTED]');
    assert.equal(redacted.authorization, '[REDACTED]');
    assert.equal(redacted.email, 'a***@meterix.dev');
    assert.ok(String(redacted.note).includes('[REDACTED]'));
    assert.ok(!String(redacted.note).includes('abcdef123456'));
  });

  it('extracts x-request-id or generates a req_ UUID', () => {
    const withHeader = getRequestId({
      headers: new Headers({ 'x-request-id': 'req-custom-42' }),
    });
    assert.equal(withHeader, 'req-custom-42');

    const generated = getRequestId();
    assert.ok(generated.startsWith('req_'));
  });

  it('disables DEBUG_AUTH outside development', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDebug = process.env.DEBUG_AUTH;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      process.env.DEBUG_AUTH = 'true';
      assert.equal(isDebugAuthEnabled(), false);

      (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
      assert.equal(isDebugAuthEnabled(), true);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevDebug !== undefined) process.env.DEBUG_AUTH = prevDebug;
      else delete process.env.DEBUG_AUTH;
    }
  });

  it('returns standardized error JSON without leaking internal cause', async () => {
    const res = apiErrorResponse({
      status: 500,
      code: 'TEST_ERR',
      error: 'Internal Server Error',
      requestId: 'req_test_1',
      cause: new Error('secret pg connection string'),
    });

    assert.equal(res.status, 500);
    assert.equal(res.headers.get('x-request-id'), 'req_test_1');
    const body = await res.json();
    assert.deepEqual(body, {
      error: 'Internal Server Error',
      code: 'TEST_ERR',
      requestId: 'req_test_1',
    });
  });
});
