import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dispatchWebhookAlert } from "@/lib/webhooks";
import { verifyApiKey } from "@/lib/auth/meterix";
import { getCacheReadMultiplier } from "@/lib/pricing";
import crypto from "crypto";
import { sendBudgetAlert } from "@/lib/budget-alerts";
import { sendAnomalyAlert } from "@/lib/anomaly-alerts";
import { checkMonthlyQuota } from "@/lib/quota";
import { checkRateLimitAsync } from "@/lib/rate-limiter";

export const dynamic = "force-dynamic";

async function getOwnerEmail(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data: userData } = await supabaseAdmin.auth.admin.getUserById(userId);
    return userData?.user?.email || null;
  } catch (e) {
    console.warn("[batch-telemetry] Failed to resolve owner email:", { userId, error: e });
    return null;
  }
}

const MAX_BATCH_SIZE = 200;

/** Shape returned by the model_pricing table */
type ModelPricingRow = {
  model: string;
  provider: string;
  input_price_per_million: number;
  output_price_per_million: number;
  is_active: boolean;
};

function getCorsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
  };
}

export async function OPTIONS() {
  return NextResponse.json({}, { headers: getCorsHeaders() });
}

// ── Auth helper: shared with single-event telemetry ──────────────────────────
async function resolveApiKey(
  apiKey: string
): Promise<{ userId: string | null; apiKeyRecord: any | null; error?: string }> {
  const authResult = await verifyApiKey(apiKey);
  if (!authResult.success || !authResult.apiKeyRecord) {
    return {
      userId: null,
      apiKeyRecord: null,
      error: authResult.error || "Unauthorized: Invalid or inactive API Key",
    };
  }

  const data = authResult.apiKeyRecord;
  const isActive = data.is_active !== false && data.status !== "inactive";
  if (!isActive) {
    return { userId: null, apiKeyRecord: null, error: "Unauthorized: API Key is inactive" };
  }

  return { userId: authResult.userId ?? data.user_id ?? null, apiKeyRecord: data };
}

// ── Quota helper ──────────────────────────────────────────────────────────────
async function getUserPlan(userId: string): Promise<string> {
  try {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("plan")
      .eq("id", userId)
      .maybeSingle();
    if (profile?.plan) return String(profile.plan).toLowerCase();
  } catch (err) {
    console.warn("[batch-telemetry] Failed to fetch user plan, defaulting to free:", { userId, err });
  }
  return "free";
}


// ── Pricing lookup helper (mirrors single telemetry route) ────────────────────
async function resolveModelPricing(
  modelKey: string
): Promise<{ active: ModelPricingRow | null; fallback: ModelPricingRow | null }> {
  const normalize = (row: any): ModelPricingRow => ({
    model: row.model ?? row.model_name,
    provider: row.provider,
    input_price_per_million: row.input_price_per_million,
    output_price_per_million: row.output_price_per_million,
    is_active: row.is_active,
  });

  // Active lookup (by model column, then model_name column)
  let { data: activeRow } = await supabaseAdmin
    .from("model_pricing")
    .select("model, provider, input_price_per_million, output_price_per_million, is_active")
    .eq("model", modelKey)
    .eq("is_active", true)
    .maybeSingle();

  if (!activeRow) {
    const { data: r } = await supabaseAdmin
      .from("model_pricing")
      .select("model_name, provider, input_price_per_million, output_price_per_million, is_active")
      .eq("model_name", modelKey)
      .eq("is_active", true)
      .maybeSingle();
    if (r) activeRow = normalize(r) as any;
  }

  if (activeRow) return { active: normalize(activeRow), fallback: null };

  // Fallback: last-known / inactive
  let { data: fallbackRow } = await supabaseAdmin
    .from("model_pricing")
    .select("model, provider, input_price_per_million, output_price_per_million, is_active")
    .eq("model", modelKey)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!fallbackRow) {
    const { data: r } = await supabaseAdmin
      .from("model_pricing")
      .select("model_name, provider, input_price_per_million, output_price_per_million, is_active")
      .eq("model_name", modelKey)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (r) fallbackRow = normalize(r) as any;
  }

  return { active: null, fallback: fallbackRow ? normalize(fallbackRow) : null };
}

// ── Cost calculation helper ───────────────────────────────────────────────────
function computeCost(
  pricing: ModelPricingRow,
  pTokens: number,
  cTokens: number,
  cachedTokens: number,
  cacheCreationTokens: number
): { cost: number; cacheSavings: number } {
  const inputRate = pricing.input_price_per_million / 1_000_000;
  const outputRate = pricing.output_price_per_million / 1_000_000;
  const cacheReadMultiplier = getCacheReadMultiplier(pricing.provider, pricing.model);
  const cacheReadRate = inputRate * cacheReadMultiplier;
  const cacheWriteRate = inputRate * 1.25;

  const safeCached = Math.max(0, cachedTokens);
  const safeCreation = Math.max(0, cacheCreationTokens);
  const regularTokens = Math.max(0, pTokens - safeCached - safeCreation);

  const cost = Number(
    (
      regularTokens * inputRate +
      safeCached * cacheReadRate +
      safeCreation * cacheWriteRate +
      cTokens * outputRate
    ).toFixed(6)
  );
  const cacheSavings = Number((safeCached * (inputRate - cacheReadRate)).toFixed(6));
  return { cost, cacheSavings };
}

// ── Single event processor ────────────────────────────────────────────────────
interface BatchEvent {
  model: string;
  prompt_tokens?: number;
  input_tokens?: number;
  completion_tokens?: number;
  output_tokens?: number;
  cached_tokens?: number;
  cache_creation_tokens?: number;
  latency_ms?: number;
  session_id?: string;
  sessionId?: string;
  metadata?: Record<string, unknown>;
  cost?: number;
  total_cost_usd?: number;
  calculated_cost?: number;
  provider?: string;
}

interface EventResult {
  index: number;
  success: boolean;
  idempotent_replay?: boolean;
  log_id?: string;
  model?: string;
  calculated_cost?: number;
  is_estimated?: boolean;
  warning?: string;
  error?: string;
}

async function processEvent(
  event: BatchEvent,
  index: number,
  userId: string | null,
  batchSessionId: string | null = null
): Promise<EventResult> {
  try {
    const { model, metadata } = event;

    if (!model) return { index, success: false, error: "Missing required field: model" };

    const pTokens = Number(event.prompt_tokens ?? event.input_tokens ?? 0);
    const cTokens = Number(event.completion_tokens ?? event.output_tokens ?? 0);
    const cachedTokens = Number(event.cached_tokens ?? (metadata as any)?.cached_tokens ?? 0);
    const cacheCreationTokens = Number(event.cache_creation_tokens ?? 0);

    const modelKey = String(model).toLowerCase().trim();
    const envTag = String(
      (metadata as any)?.environment ?? "production"
    ).toLowerCase();
    const agentTag = String((metadata as any)?.agent_name ?? "default-agent");
    const endUserTag = String((metadata as any)?.user_id ?? userId ?? "anonymous");
    const sessionId = String(
      event.session_id ?? event.sessionId ?? batchSessionId ?? (metadata as any)?.session_id ?? (metadata as any)?.sessionId ?? ""
    ).trim() || null;
    let provider = event.provider ?? "custom";

    const { active: activePricing, fallback: fallbackPricing } =
      await resolveModelPricing(modelKey);

    let roundedCost = 0;
    let isEstimated = false;
    let warning: string | undefined;

    if (activePricing) {
      provider = activePricing.provider || provider;
      const { cost } = computeCost(activePricing, pTokens, cTokens, cachedTokens, cacheCreationTokens);
      roundedCost = cost;
      isEstimated = false;
    } else if (fallbackPricing) {
      provider = fallbackPricing.provider || provider;
      isEstimated = true;
      warning = "model deprecated or unrecognized, cost is an estimate";
      const { cost } = computeCost(fallbackPricing, pTokens, cTokens, cachedTokens, cacheCreationTokens);
      roundedCost = cost;
    } else {
      isEstimated = true;
      warning = "model deprecated or unrecognized, cost is an estimate";
      const explicit = event.cost ?? event.total_cost_usd ?? event.calculated_cost;
      if (explicit !== undefined && explicit !== null && !isNaN(Number(explicit))) {
        roundedCost = Number(Number(explicit).toFixed(6));
      } else {
        roundedCost = Number((pTokens * (1.0 / 1_000_000) + cTokens * (3.0 / 1_000_000)).toFixed(6));
      }
    }

    const nowIso = new Date().toISOString();
    const logPayload = {
      user_id: userId,
      provider,
      model: modelKey,
      input_tokens: pTokens,
      output_tokens: cTokens,
      cached_tokens: cachedTokens,
      cache_creation_tokens: cacheCreationTokens,
      environment: envTag,
      agent_name: agentTag,
      end_user_id: endUserTag,
      session_id: sessionId,
      metadata: metadata ?? { environment: envTag, agent_name: agentTag, ...(sessionId && { session_id: sessionId }) },
      total_cost_usd: roundedCost,
      is_estimated: isEstimated,
      latency_ms: Number(event.latency_ms ?? 0) || 0,
      status_code: 200,
      timestamp: nowIso,
      created_at: nowIso,
    };

    // Anomaly cost spike check for batch event
    if (roundedCost >= 1.0) {
      (async () => {
        const ownerEmail = await getOwnerEmail(userId);
        if (ownerEmail) {
          await sendAnomalyAlert({
            to: ownerEmail,
            projectName: "Meterix Batch Project",
            model: modelKey,
            estimatedCost: roundedCost,
            spikeThresholdUSD: 1.0,
            timestamp: nowIso,
            userId,
            reason: `Batch event cost ($${roundedCost.toFixed(4)}) exceeded spike threshold ($1.0000)`,
          });
        }
      })().catch((err) => console.error("[anomaly-alerts] Non-blocking batch anomaly email dispatch error:", err));
    }

    const { data: logData, error: logError } = await supabaseAdmin
      .from("usage_logs")
      .insert([logPayload])
      .select()
      .single();

    if (logError) {
      const isUniqueViolation = logError?.code === "23505" || logError?.message?.includes("23505") || logError?.details?.includes("23505");
      const keyToQuery = (logPayload as any)?.idempotency_key;

      if (isUniqueViolation && keyToQuery) {
        try {
          const { data: existingLog } = await supabaseAdmin
            .from("usage_logs")
            .select("*")
            .eq("idempotency_key", keyToQuery)
            .maybeSingle();

          if (existingLog) {
            return {
              index,
              success: true,
              idempotent_replay: true,
              log_id: existingLog.id,
              model: existingLog.model || modelKey,
              calculated_cost: Number(existingLog.total_cost_usd ?? existingLog.cost_usd ?? roundedCost),
              is_estimated: Boolean(existingLog.is_estimated ?? isEstimated),
              ...(warning && { warning }),
            };
          }
        } catch (replayErr) {
          console.error("[batch-telemetry] Idempotency replay lookup failed:", {
            index,
            idempotencyKey: keyToQuery,
            error: replayErr,
          });
        }
      }

      console.error("[batch-telemetry] Supabase usage_logs insert failed:", {
        index,
        message: logError.message,
        code: logError.code,
        details: logError.details,
        userId,
        model: modelKey,
      });

      return {
        index,
        success: false,
        error: `Database write failed: ${logError.message}`,
      };
    }

    if (!logData?.id) {
      console.error("[batch-telemetry] Supabase usage_logs insert returned no row ID:", {
        index,
        userId,
        model: modelKey,
      });
      return {
        index,
        success: false,
        error: "Database write failed: persisted row ID was not returned",
      };
    }

    return {
      index,
      success: true,
      log_id: logData.id,
      model: modelKey,
      calculated_cost: roundedCost,
      is_estimated: isEstimated,
      ...(warning && { warning }),
    };
  } catch (err: any) {
    return { index, success: false, error: err?.message ?? "Unexpected error processing event" };
  }
}

// ── POST /api/v1/telemetry/batch ──────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    // 1. Extract API key
    const authHeader = req.headers.get("authorization");
    const xApiKey = req.headers.get("x-api-key");

    let apiKey = "";
    if (authHeader?.startsWith("Bearer ")) {
      apiKey = authHeader.substring(7).trim();
    } else if (xApiKey) {
      apiKey = xApiKey.trim();
    }

    if (!apiKey) {
      return NextResponse.json(
        { error: "Unauthorized: Missing API Key in Authorization header or x-api-key" },
        { status: 401, headers: getCorsHeaders() }
      );
    }

    // 2. Validate API key once for the entire batch
    const { userId, apiKeyRecord, error: authError } = await resolveApiKey(apiKey);
    if (authError) {
      return NextResponse.json({ error: authError }, { status: 401, headers: getCorsHeaders() });
    }

    const plan = userId ? await getUserPlan(userId) : "free";

    // 3. Post-Authentication Plan-Based Rate Limit Check (BEFORE monthly quota check)
    const rateLimitIdentifier = `telemetry:${apiKeyRecord?.id || userId || "anonymous"}`;
    const rateLimitResult = await checkRateLimitAsync(rateLimitIdentifier, plan);

    if (!rateLimitResult.allowed || rateLimitResult.success === false) {
      const retryAfterSec = Math.ceil((rateLimitResult.retryAfterMs || 60000) / 1000);
      return NextResponse.json(
        { error: "Too Many Requests", message: "Rate limit exceeded." },
        {
          status: 429,
          headers: {
            ...getCorsHeaders(),
            "Retry-After": String(retryAfterSec),
            "X-RateLimit-Limit": String(rateLimitResult.limit),
            "X-RateLimit-Remaining": String(Math.max(0, rateLimitResult.remaining)),
            "X-RateLimit-Reset": String(Math.ceil((Date.now() + (rateLimitResult.retryAfterMs || 60000)) / 1000)),
          },
        }
      );
    }

    // 4. Monthly Quota Enforcement
    if (userId) {
      const quotaResult = await checkMonthlyQuota(userId, plan);
      if (!quotaResult.allowed) {
        return NextResponse.json(
          {
            error: "Monthly log limit reached",
            message: `Monthly limit of ${quotaResult.monthlyLimit.toLocaleString()} logs reached for ${plan} plan. Resets at the start of next month.`,
            plan,
            usage: quotaResult.currentCount,
            limit: quotaResult.monthlyLimit,
          },
          { status: 429, headers: getCorsHeaders() }
        );
      }
    }

    // 4. Parse and validate body
    const body = await req.json();
    const events: BatchEvent[] = body?.events;
    const batchSessionId = String(body?.session_id ?? body?.sessionId ?? "").trim() || null;

    if (!Array.isArray(events) || events.length === 0) {
      return NextResponse.json(
        { error: "Bad Request: 'events' must be a non-empty array" },
        { status: 400, headers: getCorsHeaders() }
      );
    }

    if (events.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Bad Request: Batch size exceeds maximum of ${MAX_BATCH_SIZE} events` },
        { status: 400, headers: getCorsHeaders() }
      );
    }

    // 5. Process all events in parallel — partial failures don't abort the batch
    const results: EventResult[] = await Promise.all(
      events.map((event, index) => processEvent(event, index, userId, batchSessionId))
    );

    const processed = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;
    const totalBatchSpend = results
      .filter((r) => r.success)
      .reduce((acc, r) => acc + (r.calculated_cost ?? 0), 0);

    if (processed === 0 && failed > 0) {
      console.error("[batch-telemetry] All batch events failed to persist", {
        userId,
        total: events.length,
        failed,
      });
      return NextResponse.json(
        {
          success: false,
          error: "All batch events failed to persist",
          processed,
          failed,
          total: events.length,
          results,
        },
        { status: 500, headers: getCorsHeaders() }
      );
    }

    // 5b. Circuit Breaker Spend Check on api_keys for batch
    let budgetWarning: string | undefined;

    if (apiKeyRecord?.id) {
      const budgetCap = apiKeyRecord.budget_cap_usd !== null && apiKeyRecord.budget_cap_usd !== undefined
        ? Number(apiKeyRecord.budget_cap_usd)
        : null;
      const currentSpend = Number(apiKeyRecord.current_period_spend_usd ?? 0);
      const action = String(apiKeyRecord.budget_action || apiKeyRecord.budget_cap_action || "block_new_logs").toLowerCase();
      const newSpend = Number((currentSpend + totalBatchSpend).toFixed(6));
      const budgetAlertSent = Boolean(apiKeyRecord.budget_alert_sent);
      const projectName = apiKeyRecord.name || "API Key Project";

      if (budgetCap !== null && budgetCap > 0 && newSpend > budgetCap) {
        dispatchWebhookAlert({
          event: "budget_exceeded",
          apiKeyName: projectName,
          currentSpend: newSpend,
          budgetCap,
          userId,
        }).catch((err) => console.error("[batch-telemetry] Non-blocking budget_exceeded webhook error:", err));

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

          return NextResponse.json(
            { error: "Budget cap exceeded: API key has been suspended", action: "revoke_key" },
            { status: 403, headers: getCorsHeaders() }
          );
        } else if (action === "alert_only") {
          budgetWarning = "Budget cap exceeded for this API key";
          try {
            const { error: rpcErr } = await supabaseAdmin.rpc("increment_key_spend", {
              key_id: apiKeyRecord.id,
              amount: totalBatchSpend,
            });
            if (rpcErr) {
              console.warn("[batch-telemetry] increment_key_spend RPC error:", rpcErr.message);
            }
          } catch (rpcErr) {
            console.warn("[batch-telemetry] increment_key_spend RPC exception:", rpcErr);
          }
        } else {
          // Default: 'block_new_logs'
          return NextResponse.json(
            { error: "Budget cap exceeded", action: "block_new_logs" },
            { status: 402, headers: getCorsHeaders() }
          );
        }
      } else {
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
          }).catch((err) => console.error("[batch-telemetry] Non-blocking budget_alert webhook error:", err));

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

        try {
          const { error: rpcErr } = await supabaseAdmin.rpc("increment_key_spend", {
            key_id: apiKeyRecord.id,
            amount: totalBatchSpend,
          });
          if (rpcErr) {
            console.warn("[batch-telemetry] increment_key_spend RPC error:", rpcErr.message);
          }
        } catch (rpcErr) {
          console.warn("[batch-telemetry] increment_key_spend RPC exception:", rpcErr);
        }
      }
    }

    // 6. Return partial-success response
    return NextResponse.json(
      {
        success: true,
        processed,
        failed,
        total: events.length,
        ...(budgetWarning && { budget_warning: budgetWarning }),
        results,
      },
      { status: 200, headers: getCorsHeaders() }
    );
  } catch (error: any) {
    console.error("Batch Telemetry Ingestion Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error", details: error.message ?? String(error) },
      { status: 500, headers: getCorsHeaders() }
    );
  }
}
