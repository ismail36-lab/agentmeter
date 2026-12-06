import crypto from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isDebugAuthEnabled, logger } from "@/lib/logger";

export interface AuthenticatedApiKey {
  id: string;
  name: string;
  user_id: string;
  is_active: boolean;
  status?: string;
  budget_cap_usd?: number | null;
  current_period_spend_usd?: number | null;
  budget_action?: string | null;
  budget_cap_action?: string | null;
  budget_alert_sent?: boolean;
  [key: string]: any;
}

export interface VerifyApiKeyResult {
  success: boolean;
  apiKeyRecord?: AuthenticatedApiKey | null;
  userId?: string | null;
  error?: string;
}

/**
 * Validates an incoming raw API key against Supabase api_keys table.
 * Computes SHA-256 hash of raw key and queries api_keys where key_hash = computedHash AND is_active = true using service-role client.
 */
export async function verifyApiKey(rawKey: string): Promise<VerifyApiKeyResult> {
  const cleanKey = (rawKey || "").replace(/^["']|["']$/g, "").trim();
  const debugAuth = isDebugAuthEnabled();

  if (!cleanKey) {
    if (debugAuth) {
      logger.debug("[telemetry-auth] Missing API Key in request headers");
    }
    return { success: false, error: "Unauthorized: Missing API Key" };
  }

  if (cleanKey.includes("...")) {
    if (debugAuth) {
      logger.debug("[telemetry-auth] Truncated masked placeholder received", {
        prefix: cleanKey.slice(0, 12),
      });
    }
    return {
      success: false,
      error: "Unauthorized: Invalid API Key — received a masked placeholder instead of the full secret key.",
    };
  }

  // Calculate SHA-256 hash from incoming raw key
  const computedHash = crypto.createHash("sha256").update(cleanKey).digest("hex");
  const prefix = cleanKey.slice(0, 12);

  if (debugAuth) {
    logger.debug("[telemetry-auth] Verifying API key", { prefix });
  }

  const { data, error } = await supabaseAdmin
    .from("api_keys")
    .select("*")
    .eq("key_hash", computedHash)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    logger.warn("[telemetry-auth] DB lookup query error", { error: error.message });
    return { success: false, error: "Unauthorized: Key validation database error" };
  }

  if (!data) {
    if (debugAuth) {
      logger.debug("[telemetry-auth] Key not found in DB", { prefix });
    }
    return { success: false, error: "Unauthorized: Invalid API Key" };
  }

  if (debugAuth) {
    logger.debug("[telemetry-auth] Key verified", { keyId: data.id, userId: data.user_id });
  }

  return {
    success: true,
    apiKeyRecord: data as AuthenticatedApiKey,
    userId: data.user_id ?? null,
  };
}
