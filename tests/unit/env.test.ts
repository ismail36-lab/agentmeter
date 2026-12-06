import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEnv,
  getRequiredEnv,
  isPlaceholderEnvValue,
  REQUIRED_ENV_VARS,
} from '@/lib/env';

describe('Environment Validation Unit Tests', () => {
  it('validates all required variables from .env.example', () => {
    assert.deepEqual([...REQUIRED_ENV_VARS], [
      'NEXT_PUBLIC_SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'NEXT_PUBLIC_APP_URL',
    ]);
  });

  it('passes when all required environment variables are set with real values', () => {
    const result = validateEnv({
      env: {
        NODE_ENV: 'production',
        NEXT_PUBLIC_SUPABASE_URL: 'https://abc123.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'real_anon_key_123',
        SUPABASE_SERVICE_ROLE_KEY: 'real_service_key_123',
        NEXT_PUBLIC_APP_URL: 'https://meterix.dev',
      },
    });

    assert.equal(result.valid, true);
    assert.deepEqual(result.missing, []);
    assert.deepEqual(result.placeholders, []);
  });

  it('throws in production runtime when required env vars are missing', () => {
    assert.throws(
      () =>
        validateEnv({
          env: {
            NODE_ENV: 'production',
            NEXT_PUBLIC_SUPABASE_URL: 'https://abc123.supabase.co',
          },
        }),
      /Missing|Invalid environment configuration/
    );
  });

  it('throws in production runtime when placeholder values are used', () => {
    assert.equal(isPlaceholderEnvValue('https://placeholder.supabase.co'), true);
    assert.equal(isPlaceholderEnvValue('placeholder_anon_key'), true);
    assert.equal(isPlaceholderEnvValue('https://abc123.supabase.co'), false);

    assert.throws(
      () =>
        validateEnv({
          env: {
            NODE_ENV: 'production',
            NEXT_PUBLIC_SUPABASE_URL: 'https://placeholder.supabase.co',
            NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder_anon_key',
            SUPABASE_SERVICE_ROLE_KEY: 'real_service_key',
            NEXT_PUBLIC_APP_URL: 'https://meterix.dev',
          },
        }),
      /placeholder values/
    );
  });

  it('warns without throwing in development when optional/missing vars are absent', () => {
    const result = validateEnv({
      env: {
        NODE_ENV: 'development',
      },
    });

    assert.equal(result.valid, false);
    assert.equal(result.missing.length, 4);
  });

  it('getRequiredEnv throws when variable is missing', () => {
    assert.throws(
      () => getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY', {}),
      /Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY/
    );
  });
});
