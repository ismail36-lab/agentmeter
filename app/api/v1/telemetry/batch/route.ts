import { NextRequest, NextResponse } from "next/server";
import { checkRateLimitAsync } from "@/lib/rate-limiter";
import { checkMonthlyQuota } from "@/lib/quota";
import { apiErrorResponse, getRequestId } from "@/lib/logger";
import {
  getIngestionCorsHeaders,
  resolveIngestionAuth,
  buildRateLimitResponse,
  buildQuotaExceededResponse,
  resolveModelPricingCached,
  calculateModelCost,
  checkAndChargeBudget,
  dispatchAnomalyAlertIfNeeded,
  insertUsageLogWithIdempotency,
} from "@/lib/ingestion-core";

export const dynamic = "force-dynamic";

const MAX_BATCH_SIZE = 200;
const BATCH_CORS_HEADERS = "Content-Type, Authorization, x-api-key";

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
  idempotency_key?: string;
  metadata?: Record<string, unknown>;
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

export async function OPTIONS() {
  return NextResponse.json({}, { headers: getIngestionCorsHeaders(BATCH_CORS_HEADERS) });
}

async function processBatchEvent(
  event: BatchEvent,
  index: number,
  userId: string | null,
  batchSessionId: string | null
): Promise<EventResult> {
  try {
    const { model, metadata } = event;
    if (!model) {
      return { index, success: false, error: "Missing required field: model" };
    }

    const pTokens = Number(event.prompt_tokens ?? event.input_tokens ?? 0);
    const cTokens = Number(event.completion_tokens ?? event.output_tokens ?? 0);
    const cachedTokens = Number(event.cached_tokens ?? (metadata as any)?.cached_tokens ?? 0);
    const cacheCreationTokens = Number(event.cache_creation_tokens ?? 0);

    const modelKey = String(model).toLowerCase().trim();
    const envTag = String((metadata as any)?.environment ?? "production").toLowerCase();
    const agentTag = String((metadata as any)?.agent_name ?? "default-agent");
    const endUserTag = String((metadata as any)?.user_id ?? userId ?? "anonymous");
    const sessionId =
      String(
        event.session_id ??
          event.sessionId ??
          batchSessionId ??
          (metadata as any)?.session_id ??
          (metadata as any)?.sessionId ??
          ""
      ).trim() || null;

    const resolvedPricing = await resolveModelPricingCached(modelKey);
    const { roundedCost, isEstimated, warning, finalProvider } = calculateModelCost(
      pTokens,
      cTokens,
      cachedTokens,
      cacheCreationTokens,
      event.provider ?? "custom",
      modelKey,
      resolvedPricing
    );

    const nowIso = new Date().toISOString();
    const idempotencyKey = event.idempotency_key ? String(event.idempotency_key).trim() : null;

    dispatchAnomalyAlertIfNeeded({
      userId,
      projectName: "Meterix Batch Project",
      model: modelKey,
      cost: roundedCost,
      spikeThreshold: 1.0,
      statusCode: 200,
      timestamp: nowIso,
      reason: `Batch event cost ($${roundedCost.toFixed(4)}) exceeded spike threshold ($1.0000)`,
    });

    const logPayload: Record<string, any> = {
      user_id: userId,
      provider: finalProvider,
      model: modelKey,
      input_tokens: pTokens,
      output_tokens: cTokens,
      cached_tokens: cachedTokens,
      cache_creation_tokens: cacheCreationTokens,
      environment: envTag,
      agent_name: agentTag,
      end_user_id: endUserTag,
      session_id: sessionId,
      metadata:
        metadata ?? {
          environment: envTag,
          agent_name: agentTag,
          ...(sessionId && { session_id: sessionId }),
        },
      total_cost_usd: roundedCost,
      is_estimated: isEstimated,
      latency_ms: Number(event.latency_ms ?? 0) || 0,
      status_code: 200,
      timestamp: nowIso,
      created_at: nowIso,
      ...(idempotencyKey && { idempotency_key: idempotencyKey }),
    };

    const insertResult = await insertUsageLogWithIdempotency({
      payload: logPayload,
      idempotencyKey,
      logPrefix: "batch-telemetry",
    });

    if (insertResult.errorMessage || !insertResult.row?.id) {
      return {
        index,
        success: false,
        error: insertResult.errorMessage ?? "Database write failed: persisted row ID was not returned",
      };
    }

    if (insertResult.replay) {
      const existing = insertResult.row;
      return {
        index,
        success: true,
        idempotent_replay: true,
        log_id: existing.id,
        model: existing.model || modelKey,
        calculated_cost: Number(existing.total_cost_usd ?? existing.cost_usd ?? roundedCost),
        is_estimated: Boolean(existing.is_estimated ?? isEstimated),
        ...(warning && { warning }),
      };
    }

    return {
      index,
      success: true,
      log_id: insertResult.row.id,
      model: modelKey,
      calculated_cost: roundedCost,
      is_estimated: isEstimated,
      ...(warning && { warning }),
    };
  } catch (err: any) {
    return { index, success: false, error: err?.message ?? "Unexpected error processing event" };
  }
}

export async function POST(req: NextRequest) {
  const corsHeaders = getIngestionCorsHeaders(BATCH_CORS_HEADERS);

  try {
    const authHeader = req.headers.get("authorization");
    const xApiKey = req.headers.get("x-api-key");

    if (!xApiKey?.trim() && !authHeader?.trim()) {
      return NextResponse.json(
        { error: "Unauthorized: Missing API Key in Authorization header or x-api-key" },
        { status: 401, headers: corsHeaders }
      );
    }

    const { userId, apiKeyRecord, userPlan, authError } = await resolveIngestionAuth(
      xApiKey,
      authHeader,
      null,
      { allowSessionFallback: false }
    );

    if (!apiKeyRecord || apiKeyRecord.is_active === false || apiKeyRecord.status === "inactive") {
      return NextResponse.json(
        {
          error:
            authError ||
            (apiKeyRecord
              ? "Unauthorized: API Key is inactive"
              : "Unauthorized: Invalid or inactive API Key"),
        },
        { status: 401, headers: corsHeaders }
      );
    }

    const rateLimitResult = await checkRateLimitAsync(
      `telemetry:${apiKeyRecord.id || userId || "anonymous"}`,
      userPlan
    );
    if (!rateLimitResult.allowed || rateLimitResult.success === false) {
      return buildRateLimitResponse(rateLimitResult, corsHeaders);
    }

    if (userId) {
      const quotaResult = await checkMonthlyQuota(userId, userPlan);
      if (!quotaResult.allowed) {
        return buildQuotaExceededResponse(quotaResult, userPlan, corsHeaders);
      }
    }

    const body = await req.json();
    const events: BatchEvent[] = body?.events;
    const batchSessionId = String(body?.session_id ?? body?.sessionId ?? "").trim() || null;

    if (!Array.isArray(events) || events.length === 0) {
      return NextResponse.json(
        { error: "Bad Request: 'events' must be a non-empty array" },
        { status: 400, headers: corsHeaders }
      );
    }

    if (events.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Bad Request: Batch size exceeds maximum of ${MAX_BATCH_SIZE} events` },
        { status: 400, headers: corsHeaders }
      );
    }

    const results: EventResult[] = await Promise.all(
      events.map((event, index) => processBatchEvent(event, index, userId, batchSessionId))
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
        { status: 500, headers: corsHeaders }
      );
    }

    const budgetCheck = await checkAndChargeBudget({
      userId,
      apiKeyRecord,
      spendAmount: totalBatchSpend,
      logPrefix: "batch-telemetry",
    });

    if (budgetCheck.blocked) {
      return NextResponse.json(budgetCheck.body, {
        status: budgetCheck.status ?? 402,
        headers: corsHeaders,
      });
    }

    return NextResponse.json(
      {
        success: true,
        processed,
        failed,
        total: events.length,
        ...(budgetCheck.budgetWarning && { budget_warning: budgetCheck.budgetWarning }),
        results,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error: any) {
    return apiErrorResponse({
      status: 500,
      code: "BATCH_INGEST_FAILED",
      error: "Internal Server Error",
      requestId: getRequestId(req),
      headers: corsHeaders,
      cause: error,
    });
  }
}
