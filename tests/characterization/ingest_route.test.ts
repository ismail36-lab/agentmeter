import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as ingestPOST, OPTIONS as ingestOPTIONS } from '@/app/api/v1/ingest/route';
import { POST as telemetryPOST } from '@/app/api/v1/telemetry/route';

describe('Characterization: /api/v1/ingest delegating route', () => {
  it('handles OPTIONS requests with 200 and standard CORS headers', async () => {
    const res = await ingestOPTIONS();
    assert.equal(res.status, 200);

    const allowOrigin = res.headers.get('access-control-allow-origin');
    const allowMethods = res.headers.get('access-control-allow-methods');
    const allowHeaders = res.headers.get('access-control-allow-headers');

    assert.equal(allowOrigin, '*');
    assert.ok(allowMethods?.includes('POST'));
    assert.ok(allowMethods?.includes('OPTIONS'));
    assert.ok(allowHeaders?.includes('x-api-key'));
  });

  it('passes through 401 response status and error from canonical telemetry route on missing auth', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/ingest', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        prompt_tokens: 150,
        completion_tokens: 50,
      }),
    });

    const res = await ingestPOST(req);
    assert.equal(res.status, 401);

    const body = await res.json();
    assert.ok(body.error);
    assert.equal(body.error, 'Secret key missing or invalid, and no active user session found');
  });

  it('matches error status of telemetry route when invalid key is provided', async () => {
    const createReq = (path: string) => new NextRequest(`http://localhost:3000${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'mx_live_invalid_comparison_key',
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        prompt_tokens: 100,
        completion_tokens: 25,
      }),
    });

    const [resIngest, resTelemetry] = await Promise.all([
      ingestPOST(createReq('/api/v1/ingest')),
      telemetryPOST(createReq('/api/v1/telemetry')),
    ]);

    assert.equal(resIngest.status, resTelemetry.status);
    assert.equal(resIngest.status, 401);

    const [bodyIngest, bodyTelemetry] = await Promise.all([
      resIngest.json(),
      resTelemetry.json(),
    ]);

    assert.equal(bodyIngest.error, bodyTelemetry.error);
  });
});
