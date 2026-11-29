import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkInMemoryRateLimit,
  checkRateLimitAsync,
  checkRateLimitSync,
  RATE_LIMITS,
} from '@/lib/rate-limiter';

describe('Rate Limiter Unit Tests', () => {
  it('defines correct plan rate limits per minute', () => {
    assert.equal(RATE_LIMITS.free, 60, 'Free plan limit is 60 req/min');
    assert.equal(RATE_LIMITS.pro, 1_000, 'Pro plan limit is 1,000 req/min');
    assert.equal(RATE_LIMITS.enterprise, Infinity, 'Enterprise plan is unlimited');
  });

  it('enforces free tier sliding window limit (60 allowed, 61st rejected with 429 metadata)', () => {
    const testKey = `unit_test_free_${Date.now()}_${Math.random()}`;

    // First 60 requests should succeed
    for (let i = 1; i <= 60; i++) {
      const res = checkInMemoryRateLimit(testKey, 60);
      assert.equal(res.allowed, true, `Request #${i} should be allowed`);
      assert.equal(res.current, i);
      assert.equal(res.remaining, 60 - i);
    }

    // 61st request should be rejected
    const blockedRes = checkInMemoryRateLimit(testKey, 60);
    assert.equal(blockedRes.allowed, false, '61st request must be blocked');
    assert.equal(blockedRes.remaining, 0);
    assert.equal(blockedRes.current, 60);
    assert.ok(blockedRes.retryAfterMs > 0, 'Must include positive retryAfterMs');
  });

  it('allows pro tier requests up to 1,000 req/min', async () => {
    const testKey = `unit_test_pro_${Date.now()}_${Math.random()}`;

    // Send 70 requests; all must pass since Pro ceiling is 1000
    for (let i = 1; i <= 70; i++) {
      const res = await checkRateLimitAsync(testKey, 'pro');
      assert.equal(res.allowed, true, `Pro request #${i} should be allowed`);
    }
  });

  it('allows enterprise plan requests without throttling', async () => {
    const testKey = `unit_test_enterprise_${Date.now()}_${Math.random()}`;
    const res = await checkRateLimitAsync(testKey, 'enterprise');
    assert.equal(res.allowed, true);
    assert.equal(res.limit, Infinity);
    assert.equal(res.remaining, Infinity);
    assert.equal(res.retryAfterMs, 0);
  });

  it('checkRateLimitSync handles free and pro limits synchronously', () => {
    const testKey = `unit_test_sync_${Date.now()}_${Math.random()}`;
    const res = checkRateLimitSync(testKey, 'free');
    assert.equal(res.allowed, true);
    assert.equal(res.limit, 60);
    assert.equal(res.remaining, 59);
  });
});
