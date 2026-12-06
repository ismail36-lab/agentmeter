import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import { verifyApiKey } from "@/lib/auth/meterix";
import { checkRateLimitAsync, RateLimitResult } from "@/lib/rate-limiter";
import { checkMonthlyQuota } from "@/lib/quota";
import { getCacheReadMultiplier } from "@/lib/pricing";
import { dispatchWebhookAlert } from "@/lib/webhooks";
import { sendBudgetAlert } from "@/lib/budget-alerts";
import { sendAnomalyAlert } from "@/lib/anomaly-alerts";
import { apiErrorResponse, getRequestId, logger } from "@/lib/logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ModelPricingRow {
  model: string;
  provider: string;
  input_price_per_million: number;
  output_price_per_million: number;
  is_active: boolean;
}

export interface ResolvedPricing {
  active: ModelPricingRow | null;
  fallback: ModelPricingRow | null;
}

export interface CostComputation {
  roundedCost: number;
  cacheSavingsUSD: number;
  isEstimated: boolean;
  warning?: string;
  finalProvider: string;
}

export interface SingleIngestOptions {
  includeUserId?: boolean;
  preCheckBudget?: boolean;
  inferProviderFromModel?: boolean;
  logPrefix?: string;
}

// ---------------------------------------------------------------------------
// CORS Headers
// ---------------------------------------------------------------------------
export function getIngestionCorsHeaders(
  allowHeaders: string = "Content-Type, Authorization, x-api-key, x-internal-test, x-key-id, x-idempotency-key, idempotency-key"
): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": allowHeaders,
  };
}

// ---------------------------------------------------------------------------
// Pricing Cache (short TTL: 60s)
// ---------------------------------------------------------------------------
const PRICING_CACHE_TTL_MS = 60_000;
const pricingCacheStore = new Map<string, { value: ResolvedPricing; expiresAt: number }>();

/** Clears the in-memory model pricing cache (useful for unit tests). */
export function clearPricingCache(): void {
  pricingCacheStore.clear();
}

function normalizePricingRow(row: any): ModelPricingRow {
  return {
    model: row.model ?? row.model_name,
    provider: row.provider,
    input_price_per_million: row.input_price_per_million,
    output_price_per_million: row.output_price_per_million,
    is_active: row.is_active,
  };
}

/**
 * Resolves active or last-known pricing for a normalized model key,
 * using a 60-second in-memory TTL cache to avoid repeated DB roundtrips.
 */
export async function resolveModelPricingCached(modelKey: string): Promise<ResolvedPricing> {
  const now = Date.now();
  const cached = pricingCacheStore.get(modelKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  let active: ModelPricingRow | null = null;
  let fallback: ModelPricingRow | null = null;

  try {
    const { data: activeByModel } = await supabaseAdmin
      .from("model_pricing")
      .select("model, provider, input_price_per_million, output_price_per_million, is_active")
      .eq("model", modelKey)
      .eq("is_active", true)
      .maybeSingle();

    if (activeByModel) {
      active = normalizePricingRow(activeByModel);
    } else {
      const { data: activeByName } = await supabaseAdmin
        .from("model_pricing")
        .select("model_name, provider, input_price_per_million, output_price_per_million, is_active")
        .eq("model_name", modelKey)
        .eq("is_active", true)
        .maybeSingle();
      if (activeByName) {
        active = normalizePricingRow(activeByName);
      }
    }

    if (!active) {
      const { data: fallbackByModel } = await supabaseAdmin
        .from("model_pricing")
        .select("model, provider, input_price_per_million, output_price_per_million, is_active")
        .eq("model", modelKey)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (fallbackByModel) {
        fallback = normalizePricingRow(fallbackByModel);
      } else {
        const { data: fallbackByName } = await supabaseAdmin
          .from("model_pricing")
          .select("model_name, provider, input_price_per_million, output_price_per_million, is_active")
          .eq("model_name", modelKey)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (fallbackByName) {
          fallback = normalizePricingRow(fallbackByName);
        }
      }
    }
  } catch (err) {
    console.warn("[ingestion-core] model_pricing DB lookup notice:", err);
  }

  const resolved: ResolvedPricing = { active, fallback };
  pricingCacheStore.set(modelKey, { value: resolved, expiresAt: now + PRICING_CACHE_TTL_MS });
  return resolved;
}

// ---------------------------------------------------------------------------
// Cost Calculation
// ---------------------------------------------------------------------------
/** Infers LLM provider name from a model identifier when omitted by caller. */
export function inferProvider(model: string): string {
  const m = (model || "").toLowerCase().trim();
  if (m.startsWith("gpt") || m.startsWith("o1") || m.startsWith("o3")) return "openai";
  if (m.startsWith("claude")) return "anthropic";
  if (m.startsWith("gemini") || m.startsWith("palm")) return "google";
  if (m.startsWith("llama") || m.startsWith("mistral") || m.startsWith("deepseek") || m.startsWith("qwen")) return "custom";
  return "openai";
}

function computeFromPricingRow(
  pricing: { provider: string; input_price_per_million: number; output_price_per_million: number },
  pTokens: number,
  cTokens: number,
  cachedTokens: number,
  cacheCreationTokens: number,
  modelKey: string
): { roundedCost: number; cacheSavingsUSD: number } {
  const inputRate = pricing.input_price_per_million / 1_000_000;
  const outputRate = pricing.output_price_per_million / 1_000_000;
  const cacheReadMultiplier = getCacheReadMultiplier(pricing.provider, modelKey);
  const cacheReadRate = inputRate * cacheReadMultiplier;
  const cacheWriteRate = inputRate * 1.25;

  const safeCached = Math.max(0, cachedTokens);
  const safeCreation = Math.max(0, cacheCreationTokens);
  const regularTokens = Math.max(0, pTokens - safeCached - safeCreation);

  const calculatedCost =
    regularTokens * inputRate +
    safeCached * cacheReadRate +
    safeCreation * cacheWriteRate +
    cTokens * outputRate;

  return {
    roundedCost: Number(calculatedCost.toFixed(6)),
    cacheSavingsUSD: Number((safeCached * (inputRate - cacheReadRate)).toFixed(6)),
  };
}

/**
 * Computes server-side token cost from resolved DB pricing or fallback rates.
 */
export function calculateModelCost(
  pTokens: number,
  cTokens: number,
  cachedTokens: number,
  cacheCreationTokens: number,
  provider: string,
  modelKey: string,
  resolved: ResolvedPricing
): CostComputation {
  if (resolved.active) {
    const finalProvider = resolved.active.provider || provider;
    const { roundedCost, cacheSavingsUSD } = computeFromPricingRow(
      { ...resolved.active, provider: finalProvider },
      pTokens,
      cTokens,
      cachedTokens,
      cacheCreationTokens,
      modelKey
    );
    return { roundedCost, cacheSavingsUSD, isEstimated: false, finalProvider };
  }

  if (resolved.fallback) {
    const finalProvider = resolved.fallback.provider || provider;
    const { roundedCost, cacheSavingsUSD } = computeFromPricingRow(
      { ...resolved.fallback, provider: finalProvider },
      pTokens,
      cTokens,
      cachedTokens,
      cacheCreationTokens,
      modelKey
    );
    return {
      roundedCost,
      cacheSavingsUSD,
      isEstimated: true,
      warning: "model deprecated or unrecognized, cost is an estimate",
      finalProvider,
    };
  }

  const defaultInputRate = 1.0 / 1_000_000;
  const defaultOutputRate = 3.0 / 1_000_000;
  const roundedCost = Number((pTokens * defaultInputRate + cTokens * defaultOutputRate).toFixed(6));

  return {
    roundedCost,
    cacheSavingsUSD: 0,
    isEstimated: true,
    warning: "model deprecated or unrecognized, cost is an estimate",
    finalProvider: provider,
  };
}

/**
 * Pure cost calculation helper operating over an array of pricing rows.
 * Kept compatible with unit tests.
 */
export function calculateIngestionCost(
  pTokens: number,
  cTokens: number,
  cachedTokens: number,
  cacheCreationTokens: number,
  provider: string,
  modelKey: string,
  pricingCache: any[]
): CostComputation {
  const exact = pricingCache.find(
    (p) => p.model_name === modelKey && p.provider.toLowerCase() === provider.toLowerCase()
  );
  const fallback = pricingCache.find((p) => p.model_name === modelKey);

  return calculateModelCost(pTokens, cTokens, cachedTokens, cacheCreationTokens, provider, modelKey, {
    active: exact ? normalizePricingRow(exact) : null,
    fallback: !exact && fallback ? normalizePricingRow(fallback) : null,
  });
}

// ---------------------------------------------------------------------------
// Authentication & Plan Resolution
// ---------------------------------------------------------------------------
/** Extracts raw API key from `x-api-key` or `Authorization` headers. */
export function extractApiKeyFromHeaders(
  xApiKey: string | null,
  authHeader: string | null
): string {
  let apiKey = "";
  if (xApiKey && xApiKey.trim()) {
    apiKey = xApiKey.trim();
  } else if (authHeader && authHeader.startsWith("Bearer ")) {
    apiKey = authHeader.substring(7).trim();
  } else if (authHeader && authHeader !== "anonymous") {
    apiKey = authHeader.trim();
  }
  return apiKey.replace(/^["']|["']$/g, "").trim();
}

/** Resolves caller's plan tier from `public.profiles` (defaults to `"free"`). */
export async function resolveUserPlan(userId: string | null): Promise<string> {
  if (!userId) return "free";
  try {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .maybeSingle();
    if (profile?.plan) return String(profile.plan).toLowerCase();
  } catch (err) {
    console.warn("[ingestion-core] Could not fetch user plan, defaulting to free:", err);
  }
  return "free";
}

/**
 * Resolves API key or dashboard session/JWT authentication for telemetry ingestion.
 */
export async function resolveIngestionAuth(
  xApiKey: string | null,
  authHeader: string | null,
  requestedKeyIdHeader: string | null,
  options: { allowSessionFallback?: boolean } = { allowSessionFallback: true }
) {
  const apiKey = extractApiKeyFromHeaders(xApiKey, authHeader);

  let userId: string | null = null;
  let apiKeyRecord: any = null;
  let authError: string | undefined;

  if (apiKey) {
    const authResult = await verifyApiKey(apiKey);
    if (authResult.success && authResult.apiKeyRecord) {
      apiKeyRecord = authResult.apiKeyRecord;
      userId = authResult.userId ?? apiKeyRecord.user_id ?? null;
    } else {
      authError = authResult.error;
    }
  }

  if (!apiKeyRecord && options.allowSessionFallback !== false) {
    try {
      const supabase = createClient();
      const { data: { user: sessionUser } } = await supabase.auth.getUser();
      if (sessionUser) userId = sessionUser.id;
    } catch (err) {
      console.warn("[ingestion-core] Notice reading session cookies:", err);
    }

    if (!userId && authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.substring(7).trim();
      if (token && !token.startsWith("mx_")) {
        const { data: { user: jwtUser } } = await supabaseAdmin.auth.getUser(token);
        if (jwtUser) userId = jwtUser.id;
      }
    }

    if (userId) {
      if (requestedKeyIdHeader) {
        const { data: foundKey } = await supabaseAdmin
          .from("api_keys")
          .select("*")
          .eq("id", requestedKeyIdHeader)
          .eq("user_id", userId)
          .maybeSingle();
        if (foundKey) apiKeyRecord = foundKey;
      }
      if (!apiKeyRecord) {
        const { data: primaryKey } = await supabaseAdmin
          .from("api_keys")
          .select("*")
          .eq("user_id", userId)
          .eq("is_active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (primaryKey) {
          apiKeyRecord = primaryKey;
        } else {
          apiKeyRecord = {
            id: requestedKeyIdHeader || `internal-tester:${userId}`,
            user_id: userId,
            name: "Dashboard Tester",
            is_active: true,
          };
        }
      }
    }
  }

  const userPlan = await resolveUserPlan(userId);
  return { userId, apiKeyRecord, userPlan, authError };
}

// ---------------------------------------------------------------------------
// Guardrails, Rate Limiting, Budget & Alerts
// ---------------------------------------------------------------------------
export async function enforceIngestionGuardrails(
  userId: string,
  apiKeyRecord: any,
  userPlan: string
) {
  const rateLimitIdentifier = `telemetry:${apiKeyRecord?.id || userId}`;
  const rateLimitResult = await checkRateLimitAsync(rateLimitIdentifier, userPlan);
  if (!rateLimitResult.allowed) return { error: "rate_limit", rateLimitResult };

  const quotaCheck = await checkMonthlyQuota(userId, userPlan);
  if (!quotaCheck.allowed) return { error: "quota", quotaCheck };

  const currentSpend = Number(apiKeyRecord?.current_period_spend_usd ?? 0);
  const budgetCap = apiKeyRecord?.budget_cap_usd !== null && apiKeyRecord?.budget_cap_usd !== undefined
    ? Number(apiKeyRecord.budget_cap_usd)
    : null;
  const action = String(apiKeyRecord?.budget_action || apiKeyRecord?.budget_cap_action || "block_new_logs").toLowerCase();

  if (budgetCap !== null && budgetCap > 0 && currentSpend >= budgetCap) {
    if (action === "block_new_logs" || action === "revoke_key") {
      return { error: "budget_exceeded", action, budgetCap, currentSpend };
    }
  }

  return { error: null };
}

export function buildRateLimitResponse(
  rateLimitResult: RateLimitResult,
  corsHeaders: Record<string, string>
): NextResponse {
  const retryAfterSec = Math.ceil((rateLimitResult.retryAfterMs || 60000) / 1000);
  return NextResponse.json(
    { error: "Too Many Requests", message: "Rate limit exceeded." },
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Retry-After": String(retryAfterSec),
        "X-RateLimit-Limit": String(rateLimitResult.limit),
        "X-RateLimit-Remaining": String(Math.max(0, rateLimitResult.remaining)),
        "X-RateLimit-Reset": String(Math.ceil((Date.now() + (rateLimitResult.retryAfterMs || 60000)) / 1000)),
      },
    }
  );
}

export function buildQuotaExceededResponse(
  quotaResult: { monthlyLimit: number; currentCount: number },
  userPlan: string,
  corsHeaders: Record<string, string>
): NextResponse {
  return NextResponse.json(
    {
      error: "Monthly log limit reached",
      message: `Monthly limit of ${quotaResult.monthlyLimit.toLocaleString()} logs reached for ${userPlan} plan. Resets at the start of next month.`,
      plan: userPlan,
      usage: quotaResult.currentCount,
      limit: quotaResult.monthlyLimit,
    },
    { status: 429, headers: corsHeaders }
  );
}

async function getOwnerEmail(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data: userData } = await supabaseAdmin.auth.admin.getUserById(userId);
    return userData?.user?.email || null;
  } catch (e) {
    console.warn("[ingestion-core] Failed to resolve owner email:", { userId, error: e });
    return null;
  }
}

export async function applyBudgetCharge(apiKeyRecordId: string, roundedCost: number): Promise<void> {
  try {
    const { error: rpcErr } = await supabaseAdmin.rpc("increment_key_spend", {
      key_id: apiKeyRecordId,
      amount: roundedCost,
    });
    if (rpcErr) {
      console.warn("[ingestion-core] increment_key_spend RPC error:", rpcErr.message);
    }
  } catch (rpcErr) {
    console.warn("[ingestion-core] increment_key_spend RPC exception:", rpcErr);
  }
}

function getKeyBudgetCap(apiKeyRecord: any): number | null {
  if (apiKeyRecord?.max_budget_usd !== null && apiKeyRecord?.max_budget_usd !== undefined) {
    return Number(apiKeyRecord.max_budget_usd);
  }
  if (apiKeyRecord?.budget_cap_usd !== null && apiKeyRecord?.budget_cap_usd !== undefined) {
    return Number(apiKeyRecord.budget_cap_usd);
  }
  return null;
}

/**
 * Evaluates key budget cap, triggers webhook/email alerts when thresholds are crossed,
 * suspends key if `revoke_key`, or blocks if `block_new_logs`.
 */
export async function checkAndChargeBudget(params: {
  userId: string | null;
  apiKeyRecord: any;
  spendAmount: number;
  logPrefix: string;
  chargeOnAllowed?: boolean;
}): Promise<{
  blocked: boolean;
  status?: number;
  body?: Record<string, unknown>;
  budgetWarning?: string;
}> {
  const { userId, apiKeyRecord, spendAmount, logPrefix, chargeOnAllowed = true } = params;
  if (!apiKeyRecord?.id) return { blocked: false };

  const budgetCap = getKeyBudgetCap(apiKeyRecord);
  const currentSpend = Number(apiKeyRecord.current_period_spend_usd ?? 0);
  const action = String(apiKeyRecord.budget_action || apiKeyRecord.budget_cap_action || "block_new_logs").toLowerCase();
  const newSpend = Number((currentSpend + spendAmount).toFixed(6));
  const budgetAlertSent = Boolean(apiKeyRecord.budget_alert_sent);
  const projectName = apiKeyRecord.name || "API Key Project";

  if (budgetCap !== null && budgetCap > 0 && newSpend > budgetCap) {
    dispatchWebhookAlert({
      event: "budget_exceeded",
      apiKeyName: projectName,
      currentSpend: newSpend,
      budgetCap,
      userId,
    }).catch((err) => console.error(`[${logPrefix}] Non-blocking budget_exceeded webhook error:`, err));

    if (action === "block_new_logs" || action === "revoke_key") {
      (async () => {
        const ownerEmail = await getOwnerEmail(userId);
        if (ownerEmail) {
          await sendBudgetAlert({
            to: ownerEmail,
            projectName,
            currentSpend: newSpend,
            budgetCap,
            actionType: action,
            isCritical: true,
          });
        }
      })().catch((err) => console.error("[budget-alerts] Non-blocking critical email dispatch error:", err));

      if (!budgetAlertSent) {
        await supabaseAdmin
          .from("api_keys")
          .update({ budget_alert_sent: true })
          .eq("id", apiKeyRecord.id);
      }
    }

    if (action === "revoke_key") {
      await supabaseAdmin
        .from("api_keys")
        .update({ is_active: false, status: "suspended" })
        .eq("id", apiKeyRecord.id);

      return {
        blocked: true,
        status: 403,
        body: { error: "Budget cap exceeded: API key has been suspended", action: "revoke_key" },
      };
    }

    if (action === "alert_only") {
      if (chargeOnAllowed && spendAmount > 0) {
        await applyBudgetCharge(apiKeyRecord.id, spendAmount);
      }
      return { blocked: false, budgetWarning: "Budget cap exceeded for this API key" };
    }

    return {
      blocked: true,
      status: 402,
      body: { error: "Budget cap exceeded", action: "block_new_logs" },
    };
  }

  if (budgetCap !== null && budgetCap > 0 && newSpend >= budgetCap * 0.8 && !budgetAlertSent) {
    await supabaseAdmin
      .from("api_keys")
      .update({ budget_alert_sent: true })
      .eq("id", apiKeyRecord.id);

    dispatchWebhookAlert({
      event: "budget_alert",
      apiKeyName: projectName,
      currentSpend: newSpend,
      budgetCap,
      userId,
    }).catch((err) => console.error(`[${logPrefix}] Non-blocking budget_alert webhook error:`, err));

    (async () => {
      const ownerEmail = await getOwnerEmail(userId);
      if (ownerEmail) {
        await sendBudgetAlert({
          to: ownerEmail,
          projectName,
          currentSpend: newSpend,
          budgetCap,
          actionType: action,
          isCritical: false,
        });
      }
    })().catch((err) => console.error("[budget-alerts] Non-blocking warning email dispatch error:", err));
  }

  if (chargeOnAllowed && spendAmount > 0) {
    await applyBudgetCharge(apiKeyRecord.id, spendAmount);
  }

  return { blocked: false };
}

/** Fires an asynchronous anomaly email alert if cost or status code exceeds threshold. */
export function dispatchAnomalyAlertIfNeeded(params: {
  userId: string | null;
  projectName: string;
  model: string;
  cost: number;
  spikeThreshold: number;
  statusCode: number;
  timestamp: string;
  reason?: string;
}): void {
  const { userId, projectName, model, cost, spikeThreshold, statusCode, timestamp, reason } = params;
  if (cost < spikeThreshold && statusCode < 500) return;

  (async () => {
    const ownerEmail = await getOwnerEmail(userId);
    if (ownerEmail) {
      await sendAnomalyAlert({
        to: ownerEmail,
        projectName,
        model,
        estimatedCost: cost,
        spikeThresholdUSD: spikeThreshold,
        timestamp,
        userId,
        reason:
          reason ??
          (statusCode >= 500
            ? `HTTP ${statusCode} Error Spike`
            : `Single Request Cost ($${cost.toFixed(4)}) exceeded threshold ($${spikeThreshold.toFixed(4)})`),
      });
    }
  })().catch((err) => console.error("[anomaly-alerts] Non-blocking anomaly email dispatch error:", err));
}

// ---------------------------------------------------------------------------
// Idempotency & DB Insertion
// ---------------------------------------------------------------------------
export async function findIdempotentLog(idempotencyKey: string): Promise<any | null> {
  try {
    const { data } = await supabaseAdmin
      .from("usage_logs")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    return data ?? null;
  } catch (err) {
    console.warn("[idempotency-check] Pre-ingest query notice:", err);
    return null;
  }
}

export async function insertUsageLogWithIdempotency(params: {
  payload: Record<string, any>;
  idempotencyKey: string | null;
  logPrefix: string;
}): Promise<{
  row?: any;
  replay?: boolean;
  errorMessage?: string;
}> {
  const { payload, idempotencyKey, logPrefix } = params;

  const { data: insertedData, error: logError } = await supabaseAdmin
    .from("usage_logs")
    .insert(payload)
    .select()
    .single();

  if (!logError && insertedData?.id) {
    return { row: insertedData, replay: false };
  }

  const isUniqueViolation =
    logError?.code === "23505" ||
    logError?.message?.includes("23505") ||
    logError?.details?.includes("23505");
  const keyToQuery = idempotencyKey || payload.idempotency_key;

  if (logError && (idempotencyKey || isUniqueViolation) && keyToQuery) {
    try {
      const { data: existingLog } = await supabaseAdmin
        .from("usage_logs")
        .select("*")
        .eq("idempotency_key", keyToQuery)
        .maybeSingle();
      if (existingLog) {
        return { row: existingLog, replay: true };
      }
    } catch (e) {
      console.error(`[${logPrefix}] Idempotency replay lookup failed:`, {
        idempotencyKey: keyToQuery,
        error: e,
      });
    }
  }

  console.error(`[${logPrefix}] Supabase insert error:`, {
    message: logError?.message ?? "No row ID returned after insert",
    code: logError?.code,
    details: logError?.details,
  });

  return {
    errorMessage: "Database write failed",
  };
}

function formatIdempotentReplayBody(existingLog: any, extraUserId?: string | null) {
  const logCost = Number(existingLog.total_cost_usd ?? existingLog.cost_usd ?? existingLog.cost ?? 0);
  const pToks = Number(existingLog.input_tokens || 0);
  const cToks = Number(existingLog.output_tokens || 0);

  return {
    success: true,
    idempotent_replay: true,
    log_id: existingLog.id,
    ...(extraUserId !== undefined && { user_id: extraUserId }),
    model: existingLog.model || "gpt-4o",
    prompt_tokens: pToks,
    completion_tokens: cToks,
    cached_tokens: Number(existingLog.cached_tokens || 0),
    cache_creation_tokens: Number(existingLog.cache_creation_tokens || 0),
    total_tokens: pToks + cToks,
    calculated_cost: logCost,
    total_cost_usd: logCost,
    cache_savings_usd: Number(existingLog.cache_savings_usd || 0),
    is_estimated: Boolean(existingLog.is_estimated ?? false),
    environment: existingLog.environment || "production",
    agent_name: existingLog.agent_name || "default-agent",
    ...(existingLog.session_id && { session_id: existingLog.session_id }),
    currency: "USD",
    timestamp: existingLog.created_at || new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Unified Single-Event HTTP Adapter
// ---------------------------------------------------------------------------
/**
 * Handles single-event telemetry ingestion for `/api/v1/telemetry`,
 * `/api/v1/ingest`, and `/api/v1/ingest/edge`.
 */
export async function ingestSingleEvent(
  req: NextRequest,
  options: SingleIngestOptions = {}
): Promise<NextResponse> {
  const corsHeaders = getIngestionCorsHeaders();
  const logPrefix = options.logPrefix ?? "telemetry-ingest";
  const requestId = getRequestId(req);

  try {
    // 1. Authenticate caller (API key or session/JWT fallback)
    const xApiKey = req.headers.get("x-api-key");
    const authHeader = req.headers.get("authorization");
    const requestedKeyIdHeader = req.headers.get("x-key-id");
    const headerIdempotencyKey =
      req.headers.get("x-idempotency-key") || req.headers.get("idempotency-key");

    const { userId, apiKeyRecord, userPlan } = await resolveIngestionAuth(
      xApiKey,
      authHeader,
      requestedKeyIdHeader,
      { allowSessionFallback: true }
    );

    if (!apiKeyRecord || !userId) {
      logger.info(`[${logPrefix}] Authentication failed`, { requestId });
      return NextResponse.json(
        { error: "Secret key missing or invalid, and no active user session found" },
        { status: 401, headers: { ...corsHeaders, "x-request-id": requestId } }
      );
    }

    // 2. Plan-based rate limiting
    const rateLimitResult = await checkRateLimitAsync(
      `telemetry:${apiKeyRecord.id || userId}`,
      userPlan
    );
    if (!rateLimitResult.allowed) {
      return buildRateLimitResponse(rateLimitResult, corsHeaders);
    }

    // 3. Optional pre-check on budget cap (used by edge route)
    if (options.preCheckBudget && apiKeyRecord?.id) {
      const maxBudget = getKeyBudgetCap(apiKeyRecord);
      const currentSpend = Number(apiKeyRecord.current_period_spend_usd ?? 0);
      const budgetAction = String(
        apiKeyRecord.budget_action || apiKeyRecord.budget_cap_action || "block_new_logs"
      ).toLowerCase();

      if (maxBudget !== null && maxBudget > 0 && currentSpend >= maxBudget) {
        if (budgetAction === "revoke_key") {
          await supabaseAdmin
            .from("api_keys")
            .update({ is_active: false, status: "suspended" })
            .eq("id", apiKeyRecord.id);
          return NextResponse.json(
            { error: "Budget cap exceeded: API key has been suspended", action: "revoke_key" },
            { status: 403, headers: corsHeaders }
          );
        }
        if (budgetAction !== "alert_only") {
          return NextResponse.json(
            { error: "Budget cap exceeded", action: "block_new_logs" },
            { status: 402, headers: corsHeaders }
          );
        }
      }
    }

    // 4. Parse body & check idempotency replay
    const body = await req.json().catch(() => ({}));
    const idempotencyKey =
      String(
        headerIdempotencyKey || body.idempotency_key || body.idempotencyKey || body.idempotency || ""
      ).trim() || null;

    const ownerUserId = apiKeyRecord?.user_id || userId || null;

    if (idempotencyKey) {
      const existingLog = await findIdempotentLog(idempotencyKey);
      if (existingLog) {
        return NextResponse.json(
          formatIdempotentReplayBody(existingLog, options.includeUserId ? ownerUserId : undefined),
          { status: 200, headers: corsHeaders }
        );
      }
    }

    // 5. Monthly quota check
    const quotaResult = await checkMonthlyQuota(userId, userPlan);
    if (!quotaResult.allowed) {
      return buildQuotaExceededResponse(quotaResult, userPlan, corsHeaders);
    }

    // 6. Validate required payload fields
    const { model, prompt_tokens, completion_tokens, input_tokens, output_tokens, metadata } = body;
    if (!model || (prompt_tokens === undefined && input_tokens === undefined)) {
      return NextResponse.json(
        {
          error:
            "Bad Request: Required fields missing. Must provide 'model', 'prompt_tokens' (or 'input_tokens'), and 'completion_tokens' (or 'output_tokens').",
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const pTokens = Number(prompt_tokens ?? input_tokens ?? 0);
    const cTokens = Number(completion_tokens ?? output_tokens ?? 0);
    const totalTokens = pTokens + cTokens;
    const cachedTokens = Number(
      body.cached_tokens ??
        body.cache_read_tokens ??
        body.cache_read_input_tokens ??
        metadata?.cached_tokens ??
        metadata?.cache_read_tokens ??
        0
    );
    const cacheCreationTokens = Number(
      body.cache_creation_tokens ??
        body.cache_creation_input_tokens ??
        metadata?.cache_creation_tokens ??
        0
    );

    const envTag = String(metadata?.environment ?? body.environment ?? body.env ?? "production").toLowerCase();
    const agentTag = String(metadata?.agent_name ?? body.agent_name ?? body.agent ?? "default-agent");
    const sessionIdTag =
      String(body.session_id ?? body.sessionId ?? metadata?.session_id ?? metadata?.sessionId ?? "").trim() ||
      null;

    // 7. Resolve model pricing (60s TTL cache) & calculate server-side cost
    const modelKey = String(model).toLowerCase().trim();
    const initialProvider = body.provider || (options.inferProviderFromModel ? inferProvider(modelKey) : "custom");
    const resolvedPricing = await resolveModelPricingCached(modelKey);
    const { roundedCost, cacheSavingsUSD, isEstimated, warning, finalProvider } = calculateModelCost(
      pTokens,
      cTokens,
      cachedTokens,
      cacheCreationTokens,
      initialProvider,
      modelKey,
      resolvedPricing
    );

    // 8. Budget cap & spend charging
    const budgetCheck = await checkAndChargeBudget({
      userId,
      apiKeyRecord,
      spendAmount: roundedCost,
      logPrefix,
    });

    if (budgetCheck.blocked) {
      return NextResponse.json(budgetCheck.body, {
        status: budgetCheck.status ?? 402,
        headers: corsHeaders,
      });
    }

    const nowIso = new Date().toISOString();
    const statusCode = Number(body.status_code || 200);

    // 9. Anomaly alert check (non-blocking)
    dispatchAnomalyAlertIfNeeded({
      userId,
      projectName: apiKeyRecord?.name || "Meterix Project",
      model: String(model),
      cost: roundedCost,
      spikeThreshold: Number(apiKeyRecord?.spike_threshold_usd ?? 1.0),
      statusCode,
      timestamp: nowIso,
    });

    // 10. Insert into usage_logs (preserving existing verified columns)
    const insertPayload: Record<string, any> = {
      user_id: ownerUserId,
      model: body.model,
      provider: body.provider || finalProvider || "openai",
      input_tokens: pTokens,
      output_tokens: cTokens,
      total_cost_usd: roundedCost,
      latency_ms: Number(body.latency_ms || body.latency || 0),
      status_code: statusCode,
      is_estimated: isEstimated,
      ...(sessionIdTag && { session_id: sessionIdTag }),
      ...(agentTag && { agent_name: agentTag }),
      ...(idempotencyKey && { idempotency_key: idempotencyKey }),
    };

    const insertResult = await insertUsageLogWithIdempotency({
      payload: insertPayload,
      idempotencyKey,
      logPrefix,
    });

    if (insertResult.errorMessage || !insertResult.row?.id) {
      return apiErrorResponse({
        status: 500,
        code: "TELEMETRY_PERSIST_FAILED",
        error: "Database write failed",
        requestId,
        headers: corsHeaders,
        cause: insertResult.errorMessage,
        logContext: { logPrefix, userId, model: modelKey },
      });
    }

    if (insertResult.replay) {
      return NextResponse.json(
        formatIdempotentReplayBody(insertResult.row, options.includeUserId ? ownerUserId : undefined),
        { status: 200, headers: corsHeaders }
      );
    }

    return NextResponse.json(
      {
        success: true,
        log_id: insertResult.row.id,
        ...(options.includeUserId && { user_id: ownerUserId }),
        model: modelKey,
        prompt_tokens: pTokens,
        completion_tokens: cTokens,
        cached_tokens: cachedTokens,
        cache_creation_tokens: cacheCreationTokens,
        total_tokens: totalTokens,
        calculated_cost: roundedCost,
        total_cost_usd: roundedCost,
        cache_savings_usd: cacheSavingsUSD,
        is_estimated: isEstimated,
        ...(warning && { warning }),
        ...(warning && { pricing_warning: warning }),
        ...(budgetCheck.budgetWarning && { budget_warning: budgetCheck.budgetWarning }),
        environment: envTag,
        agent_name: agentTag || "default-agent",
        ...(sessionIdTag && { session_id: sessionIdTag }),
        currency: "USD",
        timestamp: nowIso,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error: any) {
    return apiErrorResponse({
      status: 500,
      code: "INTERNAL_ERROR",
      error: "Internal Server Error",
      requestId,
      headers: corsHeaders,
      cause: error,
      logContext: { logPrefix },
    });
  }
}
