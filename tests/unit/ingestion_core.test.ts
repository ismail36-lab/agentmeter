import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractApiKeyFromHeaders,
  inferProvider,
  resolveModelPricingCached,
  clearPricingCache,
  calculateModelCost,
} from '@/lib/ingestion-core';

describe('Ingestion Core Shared Helpers Unit Tests', () => {
  beforeEach(() => {
    clearPricingCache();
  });

  it('extracts and normalizes API keys from x-api-key and Authorization headers', () => {
    assert.equal(extractApiKeyFromHeaders('mx_live_abc', 'Bearer mx_live_other'), 'mx_live_abc');
    assert.equal(extractApiKeyFromHeaders(null, 'Bearer "mx_live_quoted"'), 'mx_live_quoted');
    assert.equal(extractApiKeyFromHeaders(null, 'mx_live_raw'), 'mx_live_raw');
    assert.equal(extractApiKeyFromHeaders(null, 'anonymous'), '');
    assert.equal(extractApiKeyFromHeaders(null, null), '');
  });

  it('infers provider from model identifier consistently', () => {
    assert.equal(inferProvider('gpt-4o'), 'openai');
    assert.equal(inferProvider('o3-mini'), 'openai');
    assert.equal(inferProvider('claude-3-5-sonnet'), 'anthropic');
    assert.equal(inferProvider('gemini-2.0-flash'), 'google');
    assert.equal(inferProvider('deepseek-chat'), 'custom');
  });

  it('caches model pricing lookups for short TTL to avoid duplicate DB calls', async () => {
    let supabaseCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : (input as Request)?.url || '';
      if (url.includes('model_pricing')) {
        supabaseCalls += 1;
        return new Response(
          JSON.stringify({
            model: 'gpt-4o',
            provider: 'openai',
            input_price_per_million: 2.5,
            output_price_per_million: 10,
            is_active: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return origFetch(input, init);
    };

    try {
      const first = await resolveModelPricingCached('gpt-4o');
      const second = await resolveModelPricingCached('gpt-4o');

      assert.equal(first.active?.model, 'gpt-4o');
      assert.equal(second.active?.model, 'gpt-4o');
      assert.equal(supabaseCalls, 1, 'Second lookup within TTL should hit in-memory cache');

      const cost = calculateModelCost(1000, 500, 0, 0, 'openai', 'gpt-4o', second);
      assert.equal(cost.isEstimated, false);
      assert.equal(cost.roundedCost, 0.0075);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
