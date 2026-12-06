import { register } from 'node:module';

register('./resolve-hook.mjs', import.meta.url);

// Ensure test environment variables are set so Supabase client doesn't throw during route tests
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://test-local.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'test_anon_key';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test_service_key';
process.env.NEXT_PUBLIC_APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

// Global non-networked mock fetch for unit and characterization tests
const originalFetch = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const url = typeof input === 'string' ? input : input?.url || '';

  if (url.includes('.supabase.co') || url.includes('test-local')) {
    // Fast mock response so tests don't timeout trying to reach external servers
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'content-range': '0-0/0',
      },
    });
  }

  return originalFetch(input, init);
};
