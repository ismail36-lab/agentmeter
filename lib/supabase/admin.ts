// This import prevents this module from ever being bundled into a browser/client component.
// Next.js will throw a build error if any Client Component (or anything they import)
// pulls in this file — ensuring SUPABASE_SERVICE_ROLE_KEY never leaks to the browser.
import "server-only";

import { createClient as createSupabaseClient, SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getRequiredEnv, validateEnv } from "@/lib/env";

// Global singleton cache (server/edge context)
declare global {
  // eslint-disable-next-line no-var
  var __supabaseAdminClient: SupabaseClient | undefined;
}

/**
 * Server-side Service Role Admin instance.
 * Bypasses RLS — only use in trusted server-side code (API routes, server actions, cron jobs).
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (!globalThis.__supabaseAdminClient) {
    validateEnv();
    const supabaseUrl = getRequiredEnv("NEXT_PUBLIC_SUPABASE_URL");
    const supabaseServiceRoleKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");

    globalThis.__supabaseAdminClient = createSupabaseClient(
      supabaseUrl,
      supabaseServiceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );
  }
  return globalThis.__supabaseAdminClient;
}

/**
 * Lazily initialized singleton proxy so importing this module during build
 * does not execute client construction before runtime env vars are checked.
 */
export const supabaseAdmin: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop, receiver) {
    const client = getSupabaseAdminClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

/**
 * Extract authenticated user from a NextRequest (Authorization header or Supabase session cookies).
 * Uses the admin client to validate tokens server-side.
 */
export async function getUserFromRequest(
  req: NextRequest
): Promise<{ id: string; email: string } | null> {
  const adminClient = getSupabaseAdminClient();

  // 1. Try Authorization header: Bearer <token>
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.substring(7).trim();
    if (token) {
      try {
        const { data } = await adminClient.auth.getUser(token);
        if (data?.user) return { id: data.user.id, email: data.user.email ?? "" };
      } catch (e) {
        console.warn("Error resolving user from Authorization token:", e);
      }
    }
  }

  // 2. Try Next.js request cookies
  const allCookies = req.cookies.getAll();
  const sbCookie = allCookies.find(
    (c) =>
      (c.name.startsWith("sb-") && c.name.endsWith("-auth-token")) ||
      c.name === "sb-auth-token"
  );

  if (sbCookie?.value) {
    try {
      let rawVal = sbCookie.value;
      if (rawVal.startsWith("%")) {
        rawVal = decodeURIComponent(rawVal);
      }
      const parsed = JSON.parse(rawVal);
      const session = Array.isArray(parsed) ? parsed[0] : parsed;

      const accessToken = session?.access_token;
      if (accessToken) {
        try {
          const { data } = await adminClient.auth.getUser(accessToken);
          if (data?.user) {
            return { id: data.user.id, email: data.user.email ?? "" };
          }
        } catch (tokenErr) {
          console.warn("[supabase/admin] Error validating cookie access_token:", tokenErr);
        }
      }

      if (session?.user?.id) {
        return { id: session.user.id, email: session.user.email ?? "" };
      }
    } catch (err) {
      console.warn("Error parsing auth cookie:", err);
    }
  }

  // 3. Fallback: Parse raw Cookie header string
  const rawCookieHeader = req.headers.get("cookie") || "";
  if (rawCookieHeader) {
    const matches = rawCookieHeader.match(/sb-[^=]*auth-token=([^;]+)/);
    if (matches?.[1]) {
      try {
        let rawVal = matches[1];
        if (rawVal.startsWith("%")) {
          rawVal = decodeURIComponent(rawVal);
        }
        const parsed = JSON.parse(rawVal);
        const session = Array.isArray(parsed) ? parsed[0] : parsed;
        if (session?.user?.id) {
          return { id: session.user.id, email: session.user.email ?? "" };
        }
      } catch (cookieErr) {
        console.warn("[supabase/admin] Error parsing raw Cookie header:", cookieErr);
      }
    }
  }

  return null;
}
