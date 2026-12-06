import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as edgePOST, OPTIONS as edgeOPTIONS } from '@/app/api/v1/ingest/edge/route';

describe('Characterization: /api/v1/ingest/edge route', () => {
  it('handles OPTIONS requests with 200 and standard CORS headers', async () => {
    const res = await edgeOPTIONS();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.ok(res.headers.get('access-control-allow-methods')?.includes('POST'));
  });

  it('rejects unauthenticated requests with 401 and canonical error message', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/ingest/edge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o', prompt_tokens: 100, completion_tokens: 50 }),
    });

    const res = await edgePOST(req);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error, 'Secret key missing or invalid, and no active user session found');
  });
});
