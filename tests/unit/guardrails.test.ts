import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enforceIngestionGuardrails } from '@/lib/ingestion-core';

describe('Ingestion Guardrails Unit Tests', () => {
  it('allows ingestion when key spend is under the budget cap', async () => {
    const apiKeyRecord = {
      id: `key_budget_ok_${Date.now()}`,
      budget_cap_usd: 100.00,
      current_period_spend_usd: 45.50,
      budget_action: 'block_new_logs',
    };

    const result = await enforceIngestionGuardrails('user_123', apiKeyRecord, 'free');
    assert.equal(result.error, null);
  });

  it('triggers budget_exceeded when current spend reaches or exceeds cap with block_new_logs', async () => {
    const apiKeyRecord = {
      id: `key_budget_exceeded_${Date.now()}`,
      budget_cap_usd: 50.00,
      current_period_spend_usd: 50.05,
      budget_action: 'block_new_logs',
    };

    const result = await enforceIngestionGuardrails('user_123', apiKeyRecord, 'free');
    assert.equal(result.error, 'budget_exceeded');
    assert.equal(result.action, 'block_new_logs');
    assert.equal(result.budgetCap, 50.00);
  });

  it('triggers budget_exceeded when action is revoke_key', async () => {
    const apiKeyRecord = {
      id: `key_revoke_${Date.now()}`,
      budget_cap_usd: 25.00,
      current_period_spend_usd: 30.00,
      budget_action: 'revoke_key',
    };

    const result = await enforceIngestionGuardrails('user_123', apiKeyRecord, 'free');
    assert.equal(result.error, 'budget_exceeded');
    assert.equal(result.action, 'revoke_key');
  });

  it('does not block ingestion if budget action is alert_only', async () => {
    const apiKeyRecord = {
      id: `key_alert_only_${Date.now()}`,
      budget_cap_usd: 20.00,
      current_period_spend_usd: 25.00,
      budget_action: 'alert_only',
    };

    const result = await enforceIngestionGuardrails('user_123', apiKeyRecord, 'free');
    assert.equal(result.error, null);
  });

  it('allows ingestion when no budget cap is configured on key', async () => {
    const apiKeyRecord = {
      id: `key_no_cap_${Date.now()}`,
      budget_cap_usd: null,
      current_period_spend_usd: 1500.00,
    };

    const result = await enforceIngestionGuardrails('user_123', apiKeyRecord, 'pro');
    assert.equal(result.error, null);
  });
});
