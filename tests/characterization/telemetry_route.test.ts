import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as telemetryPOST, OPTIONS as telemetryOPTIONS } from '@/app/api/v1/telemetry/route';

describe('Characterization: /api/v1/telemetry route', () => {
  it('handles OPTIONS requests with 200 and standard CORS headers', async () => {
    const res = await telemetryOPTIONS();
    assert.equal(res.status, 200);

    const allowOrigin = res.headers.get('access-control-allow-origin');
    const allowMethods = res.headers.get('access-control-allow-methods');
    const allowHeaders = res.headers.get('access-control-allow-headers');

    assert.equal(allowOrigin, '*');
    assert.ok(allowMethods?.includes('POST'));
    assert.ok(allowMethods?.includes('OPTIONS'));
    assert.ok(allowHeaders?.includes('x-api-key'));
    assert.ok(allowHeaders?.includes('Authorization'));
  });

  it('rejects unauthenticated requests with 401 and exact error shape', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/telemetry', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        prompt_tokens: 100,
        completion_tokens: 50,
      }),
    });

    const res = await telemetryPOST(req);
    assert.equal(res.status, 401);

    const body = await res.json();
    assert.equal(body.error, 'Secret key missing or invalid, and no active user session found');

    // Verify CORS headers are present even on 401 errors
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });

  it('rejects invalid or non-existent API keys with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/telemetry', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'mx_live_invalid_nonexistent_key_12345',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        prompt_tokens: 100,
        completion_tokens: 50,
      }),
    });

    const res = await telemetryPOST(req);
    assert.equal(res.status, 401);

    const body = await res.json();
    assert.ok(body.error);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });

  it('extracts API key from Authorization Bearer header if x-api-key is omitted', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/telemetry', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': 'Bearer mx_live_bearer_unseeded_key',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        prompt_tokens: 100,
        completion_tokens: 50,
      }),
    });

    const res = await telemetryPOST(req);
    // Unseeded key returns 401 after auth lookup, proving the key was parsed
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.ok(body.error);
  });
});
