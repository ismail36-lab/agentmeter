import { createBrowserClient as createSsrBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// Global singleton cache (browser context only)
declare global {
  // eslint-disable-next-line no-var
  var __supabaseBrowserClient: SupabaseClient | undefined;
}

function getBrowserSupabaseConfig(): { supabaseUrl: string; supabaseAnonKey: string } {
  // Direct property access is required so Next.js inlines NEXT_PUBLIC_* env vars in client bundles.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Missing required browser environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY"
    );
  }

  return { supabaseUrl, supabaseAnonKey };
}

/**
 * Synchronizes the Supabase session token to browser document.cookie
 * so Next.js edge middleware can validate authentication without localStorage access.
 */
export function syncSessionCookie(session: any) {
  if (typeof window === "undefined") return;
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const match = url.match(/https?:\/\/([^.]+)\./);
    const ref = match?.[1] ?? "";
    const cookieName = ref ? `sb-${ref}-auth-token` : "sb-auth-token";

    if (session?.access_token) {
      const cookieVal = encodeURIComponent(JSON.stringify(session));
      const maxAge = session.expires_in || 604800;
      document.cookie = `${cookieName}=${cookieVal}; path=/; max-age=${maxAge}; SameSite=Lax`;
    } else {
      document.cookie = `${cookieName}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch (e) {
    console.warn("Error syncing session cookie:", e);
  }
}

/**
 * Singleton factory for the browser Supabase client.
 * Guarantees only ONE GoTrueClient / Supabase client instance exists in the browser session.
 */
export function createBrowserClient(): SupabaseClient {
  const { supabaseUrl, supabaseAnonKey } = getBrowserSupabaseConfig();

  if (typeof window === "undefined") {
    return createSsrBrowserClient(supabaseUrl, supabaseAnonKey);
  }

  if (!globalThis.__supabaseBrowserClient) {
    const client = createSsrBrowserClient(supabaseUrl, supabaseAnonKey);
    globalThis.__supabaseBrowserClient = client;

    // Automatically sync auth state to cookie whenever session changes
    client.auth.onAuthStateChange((_event, session) => {
      syncSessionCookie(session);
    });

    // Sync initial session on creation if available
    client.auth
      .getSession()
      .then(({ data, error }) => {
        if (data?.session && !error) {
          syncSessionCookie(data.session);
        } else if (error) {
          syncSessionCookie(null);
        }
      })
      .catch((err) => {
        console.warn("[supabase] Failed to load initial browser session:", err);
        syncSessionCookie(null);
      });
  }

  return globalThis.__supabaseBrowserClient!;
}

/** Alias for createBrowserClient */
export const createClient = createBrowserClient;

/**
 * Exported lazily-initialized singleton proxy for direct import usage:
 * `import { supabase } from "@/lib/supabase"`
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    const client = createBrowserClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export default supabase;
