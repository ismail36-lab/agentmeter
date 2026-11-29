import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as batchPOST, OPTIONS as batchOPTIONS } from '@/app/api/v1/telemetry/batch/route';

describe('Characterization: /api/v1/telemetry/batch route', () => {
  it('handles OPTIONS requests with 200 and standard CORS headers', async () => {
    const res = await batchOPTIONS();
    assert.equal(res.status, 200);

    const allowOrigin = res.headers.get('access-control-allow-origin');
    const allowMethods = res.headers.get('access-control-allow-methods');
    const allowHeaders = res.headers.get('access-control-allow-headers');

    assert.equal(allowOrigin, '*');
    assert.ok(allowMethods?.includes('POST'));
    assert.ok(allowMethods?.includes('OPTIONS'));
    assert.ok(allowHeaders?.includes('x-api-key'));
  });

  it('rejects unauthenticated batch requests with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/telemetry/batch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        events: [
          { model: 'gpt-4o', prompt_tokens: 100, completion_tokens: 50 },
        ],
      }),
    });

    const res = await batchPOST(req);
    assert.equal(res.status, 401);

    const body = await res.json();
    assert.ok(body.error);
    assert.ok(body.error.toLowerCase().includes('missing api key') || body.error.toLowerCase().includes('unauthorized'));
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });

  it('rejects batch requests with invalid or nonexistent API key with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/telemetry/batch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'mx_live_invalid_nonexistent_batch_key',
      },
      body: JSON.stringify({
        events: [
          { model: 'gpt-4o', prompt_tokens: 100, completion_tokens: 50 },
        ],
      }),
    });

    const res = await batchPOST(req);
    assert.equal(res.status, 401);

    const body = await res.json();
    assert.ok(body.error);
  });
});
