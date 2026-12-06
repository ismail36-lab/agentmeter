import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeterixClient, MeterixSession, flushWithWaitUntil } from '@/lib/meterix';
import { MeterixClient as PackageMeterixClient } from '../../packages/sdk-ts/src/index';

describe('Meterix TypeScript SDK Package Unit Tests', () => {
  it('re-exports canonical MeterixClient from @/lib/meterix', () => {
    assert.equal(MeterixClient, PackageMeterixClient);
    assert.equal(typeof flushWithWaitUntil, 'function');
  });

  it('queues usage events and supports scoped sessions without throwing', () => {
    const client = new MeterixClient({
      apiKey: 'mx_test_123',
      endpoint: 'https://meterix.dev',
      registerShutdownHandlers: false,
    });
    const session = client.session('sess_test_1');
    assert.ok(session instanceof MeterixSession);

    const queued = session.logUsage({
      model: 'gpt-4o',
      promptTokens: 100,
      completionTokens: 50,
    });
    assert.deepEqual(queued, { queued: true });
    client.destroy();
  });

  it('supports AGENTMETER_API_KEY and AGENTMETER_ENDPOINT as deprecated aliases', () => {
    const prevKey = process.env.METERIX_API_KEY;
    const prevEndpoint = process.env.METERIX_ENDPOINT;
    const prevLegacyKey = process.env.AGENTMETER_API_KEY;
    const prevLegacyEndpoint = process.env.AGENTMETER_ENDPOINT;

    try {
      delete process.env.METERIX_API_KEY;
      delete process.env.METERIX_ENDPOINT;
      process.env.AGENTMETER_API_KEY = 'mx_legacy_key';
      process.env.AGENTMETER_ENDPOINT = 'https://meterix.dev';

      const client = new MeterixClient({ registerShutdownHandlers: false });
      assert.ok(client instanceof MeterixClient);
      client.destroy();
    } finally {
      if (prevKey !== undefined) process.env.METERIX_API_KEY = prevKey;
      else delete process.env.METERIX_API_KEY;
      if (prevEndpoint !== undefined) process.env.METERIX_ENDPOINT = prevEndpoint;
      else delete process.env.METERIX_ENDPOINT;
      if (prevLegacyKey !== undefined) process.env.AGENTMETER_API_KEY = prevLegacyKey;
      else delete process.env.AGENTMETER_API_KEY;
      if (prevLegacyEndpoint !== undefined) process.env.AGENTMETER_ENDPOINT = prevLegacyEndpoint;
      else delete process.env.AGENTMETER_ENDPOINT;
    }
  });
});
