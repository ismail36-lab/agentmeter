import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getStartOfCurrentMonthISO, checkMonthlyQuota, MONTHLY_PLAN_LIMITS } from '@/lib/quota';

describe('Monthly Quota Unit Tests', () => {
  it('correctly calculates start of current month in UTC (00:00:00.000 on day 1)', () => {
    const isoString = getStartOfCurrentMonthISO();
    const parsedDate = new Date(isoString);

    assert.equal(parsedDate.getUTCDate(), 1, 'Should be 1st day of the month');
    assert.equal(parsedDate.getUTCHours(), 0, 'Should be 0 hours');
    assert.equal(parsedDate.getUTCMinutes(), 0, 'Should be 0 minutes');
    assert.equal(parsedDate.getUTCSeconds(), 0, 'Should be 0 seconds');
    assert.equal(parsedDate.getUTCMilliseconds(), 0, 'Should be 0 milliseconds');

    const now = new Date();
    assert.equal(parsedDate.getUTCFullYear(), now.getUTCFullYear());
    assert.equal(parsedDate.getUTCMonth(), now.getUTCMonth());
  });

  it('enforces plan quota ceilings per tier specification', () => {
    assert.equal(MONTHLY_PLAN_LIMITS.free, 5_000, 'Free plan limit is 5,000 logs/mo');
    assert.equal(MONTHLY_PLAN_LIMITS.pro, 500_000, 'Pro plan limit is 500,000 logs/mo');
    assert.equal(MONTHLY_PLAN_LIMITS.enterprise, 1_000_000, 'Enterprise plan limit is 1,000,000 logs/mo');
  });

  it('handles null/unauthenticated user safely in checkMonthlyQuota', async () => {
    const freeResult = await checkMonthlyQuota(null, 'free');
    assert.equal(freeResult.allowed, true);
    assert.equal(freeResult.currentCount, 0);
    assert.equal(freeResult.monthlyLimit, 5_000);
    assert.equal(freeResult.plan, 'free');

    const proResult = await checkMonthlyQuota(null, 'pro');
    assert.equal(proResult.allowed, true);
    assert.equal(proResult.monthlyLimit, 500_000);
    assert.equal(proResult.plan, 'pro');
  });

  it('falls back to free tier when unrecognized plan is supplied', async () => {
    const fallbackResult = await checkMonthlyQuota(null, 'unknown-custom-plan');
    assert.equal(fallbackResult.monthlyLimit, 5_000);
  });
});
