import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCacheReadMultiplier } from '@/lib/pricing';
import { calculateIngestionCost } from '@/lib/ingestion-core';

describe('Pricing & Cache Multipliers Unit Tests', () => {
  it('returns correct cache read discount multipliers per provider', () => {
    // Anthropic / Claude: 90% discount -> 0.10x
    assert.equal(getCacheReadMultiplier('anthropic'), 0.10);
    assert.equal(getCacheReadMultiplier('Anthropic'), 0.10);
    assert.equal(getCacheReadMultiplier(undefined, 'claude-3-5-sonnet'), 0.10);
    assert.equal(getCacheReadMultiplier(undefined, 'claude-3-opus'), 0.10);

    // Gemini / Google: 75% discount -> 0.25x
    assert.equal(getCacheReadMultiplier('gemini'), 0.25);
    assert.equal(getCacheReadMultiplier('google'), 0.25);
    assert.equal(getCacheReadMultiplier(undefined, 'gemini-1.5-pro'), 0.25);
    assert.equal(getCacheReadMultiplier(undefined, 'gemini-2.0-flash'), 0.25);

    // OpenAI and default fallback: 50% discount -> 0.50x
    assert.equal(getCacheReadMultiplier('openai'), 0.50);
    assert.equal(getCacheReadMultiplier('OpenAI'), 0.50);
    assert.equal(getCacheReadMultiplier('custom'), 0.50);
    assert.equal(getCacheReadMultiplier(undefined, 'gpt-4o'), 0.50);
    assert.equal(getCacheReadMultiplier(), 0.50);
  });

  it('calculates ingestion cost accurately for known model and exact provider', () => {
    const mockPricing = [
      {
        model_name: 'gpt-4o',
        provider: 'openai',
        input_price_per_million: 2.50,   // $2.50 / 1M = 0.0000025 per token
        output_price_per_million: 10.00, // $10.00 / 1M = 0.00001 per token
      },
    ];

    // 1000 prompt tokens, 500 completion tokens, 0 cached
    // Cost = (1000 * 0.0000025) + (500 * 0.00001) = 0.0025 + 0.005 = 0.0075
    const result = calculateIngestionCost(
      1000, // pTokens
      500,  // cTokens
      0,    // cachedTokens
      0,    // cacheCreationTokens
      'openai',
      'gpt-4o',
      mockPricing
    );

    assert.equal(result.isEstimated, false);
    assert.equal(result.roundedCost, 0.0075);
    assert.equal(result.cacheSavingsUSD, 0);
    assert.equal(result.warning, undefined);
  });

  it('calculates prompt caching discounts and savings correctly', () => {
    const mockPricing = [
      {
        model_name: 'claude-3-5-sonnet',
        provider: 'anthropic',
        input_price_per_million: 3.00,   // $3.00 / 1M = 0.000003 per token
        output_price_per_million: 15.00, // $15.00 / 1M = 0.000015 per token
      },
    ];

    // Total 1000 prompt tokens, of which 800 are cached (read at 0.10x rate = 0.0000003)
    // Regular tokens = 1000 - 800 = 200 (at 0.000003 = 0.0006)
    // Cached tokens = 800 * (0.000003 * 0.10) = 800 * 0.0000003 = 0.00024
    // Output tokens = 100 * 0.000015 = 0.0015
    // Total = 0.0006 + 0.00024 + 0.0015 = 0.00234
    // Cache savings = 800 * (0.000003 - 0.0000003) = 800 * 0.0000027 = 0.00216
    const result = calculateIngestionCost(
      1000,
      100,
      800,
      0,
      'anthropic',
      'claude-3-5-sonnet',
      mockPricing
    );

    assert.equal(result.isEstimated, false);
    assert.equal(result.roundedCost, 0.00234);
    assert.equal(result.cacheSavingsUSD, 0.00216);
  });

  it('falls back to default estimated pricing for unknown models', () => {
    // Unknown model with empty pricing cache
    // Default: $1.00/1M input ($0.000001) + $3.00/1M output ($0.000003)
    // 1000 input tokens = $0.001
    // 500 output tokens = $0.0015
    // Total = $0.0025
    const result = calculateIngestionCost(
      1000,
      500,
      0,
      0,
      'custom',
      'my-custom-fine-tuned-model',
      []
    );

    assert.equal(result.isEstimated, true);
    assert.equal(result.roundedCost, 0.0025);
    assert.ok(result.warning?.includes('estimate'));
  });
});
