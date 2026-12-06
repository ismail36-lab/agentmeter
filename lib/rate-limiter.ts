import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { isProductionRuntime } from "@/lib/env";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  allowed: boolean;
  current: number;
  retryAfterMs: number;
}

// ---------------------------------------------------------------------------
// Plan → requests-per-minute limits
// ---------------------------------------------------------------------------
export const RATE_LIMITS: Record<string, number> = {
  free: 60,
  pro: 1_000,
  enterprise: Infinity,
};

// ---------------------------------------------------------------------------
// In-process sliding-window fallback (strictly for local development / tests)
// ---------------------------------------------------------------------------
const memoryStore = new Map<string, number[]>();

export function checkInMemoryRateLimit(
  identifier: string,
  maxLimit: number = 60
): RateLimitResult {
  if (isProductionRuntime()) {
    console.error(
      "[rate-limiter] In-memory rate limiting is disabled in production; Upstash Redis must be configured."
    );
    return {
      success: false,
      allowed: false,
      limit: maxLimit,
      remaining: 0,
      current: maxLimit,
      retryAfterMs: 60_000,
    };
  }

  try {
    const now = Date.now();
    const windowMs = 60 * 1000;

    const timestamps = (memoryStore.get(identifier) || []).filter(
      (t) => now - t < windowMs
    );

    if (timestamps.length >= maxLimit) {
      return {
        success: false,
        allowed: false,
        limit: maxLimit,
        remaining: 0,
        current: timestamps.length,
        retryAfterMs: Math.max(0, (timestamps[0] || now) + windowMs - now),
      };
    }

    timestamps.push(now);
    memoryStore.set(identifier, timestamps);

    return {
      success: true,
      allowed: true,
      limit: maxLimit,
      remaining: maxLimit - timestamps.length,
      current: timestamps.length,
      retryAfterMs: 0,
    };
  } catch (err) {
    console.error("[rate-limiter] In-memory limiter threw — failing CLOSED:", err);
    return {
      success: false,
      allowed: false,
      limit: maxLimit,
      remaining: 0,
      current: maxLimit,
      retryAfterMs: 60_000,
    };
  }
}

// ---------------------------------------------------------------------------
// Upstash Redis (required in production — optional in local development)
// ---------------------------------------------------------------------------
let redisClient: Redis | null = null;
const limiterCache = new Map<number, Ratelimit>();

function getRedisClient(): Redis | null {
  if (redisClient) return redisClient;

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!redisUrl || !redisToken) return null;

  try {
    redisClient = new Redis({ url: redisUrl, token: redisToken });
    return redisClient;
  } catch (err) {
    console.error("[rate-limiter] Failed to initialize Upstash Redis client:", err);
    return null;
  }
}

function getUpstashLimiter(limit: number): Ratelimit | null {
  const client = getRedisClient();
  if (!client) return null;

  const cached = limiterCache.get(limit);
  if (cached) return cached;

  try {
    const instance = new Ratelimit({
      redis: client,
      limiter: Ratelimit.slidingWindow(limit, "1 m"),
      analytics: true,
      prefix: `rate_limit:${limit}`,
    });
    limiterCache.set(limit, instance);
    return instance;
  } catch (err) {
    console.error(`[rate-limiter] Failed to construct Ratelimit for limit=${limit}:`, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Core async check (Upstash in production; in-memory only in local dev/test)
// ---------------------------------------------------------------------------
export async function checkRateLimit(
  identifier: string,
  customLimit: number = 60
): Promise<RateLimitResult> {
  const hasEnvVars = Boolean(
    (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
    (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)
  );

  const limiter = getUpstashLimiter(customLimit);

  if (limiter) {
    try {
      const res = await limiter.limit(identifier);
      const remaining = Math.max(0, res.remaining);

      return {
        success: res.success,
        allowed: res.success,
        limit: customLimit,
        remaining,
        current: customLimit - remaining,
        retryAfterMs: Math.max(0, res.reset - Date.now()),
      };
    } catch (err) {
      console.error("[rate-limiter] Upstash Redis call threw error:", err);
      if (hasEnvVars || isProductionRuntime()) {
        return {
          success: false,
          allowed: false,
          limit: customLimit,
          remaining: 0,
          current: customLimit,
          retryAfterMs: 60_000,
        };
      }
    }
  }

  if (!hasEnvVars && !isProductionRuntime()) {
    return checkInMemoryRateLimit(identifier, customLimit);
  }

  if (isProductionRuntime() && !hasEnvVars) {
    console.error(
      "[rate-limiter] Missing Upstash Redis credentials in production — failing CLOSED."
    );
  }

  return {
    success: false,
    allowed: false,
    limit: customLimit,
    remaining: 0,
    current: customLimit,
    retryAfterMs: 60_000,
  };
}

// ---------------------------------------------------------------------------
// Plan-aware wrappers (used by API routes)
// ---------------------------------------------------------------------------
export async function checkRateLimitAsync(keyId: string, plan: string = "free"): Promise<RateLimitResult> {
  const limit = RATE_LIMITS[plan] ?? RATE_LIMITS.free;

  if (!isFinite(limit)) {
    return { success: true, allowed: true, current: 0, limit: Infinity, remaining: Infinity, retryAfterMs: 0 };
  }

  return checkRateLimit(keyId, limit);
}

export function checkRateLimitSync(keyId: string, plan: string = "free"): RateLimitResult {
  const limit = RATE_LIMITS[plan] ?? RATE_LIMITS.free;

  if (!isFinite(limit)) {
    return { success: true, allowed: true, current: 0, limit: Infinity, remaining: Infinity, retryAfterMs: 0 };
  }

  return checkInMemoryRateLimit(keyId, limit);
}

/** @deprecated Use checkRateLimitAsync instead */
export const legacyRatelimit = {
  async limit(identifier: string) {
    return checkRateLimit(identifier, 60);
  },
};
