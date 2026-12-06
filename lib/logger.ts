import crypto from "crypto";
import { NextResponse } from "next/server";

export type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|x-api-key|api_?key|secret|password|token|access_token|refresh_token|key_hash|cron_secret|webhook_secret|service_role)$/i;
const EMAIL_KEY_RE = /^(email|to|inviter|invitee|owner_email)$/i;

const INLINE_SECRET_RE = /\b(mx_(?:live|test)_[A-Za-z0-9_]+|re_[A-Za-z0-9_]+)\b/g;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._-]+/gi;

function maskEmail(email: string): string {
  const parts = email.split("@");
  if (parts.length !== 2) return "[REDACTED_EMAIL]";
  const [local, domain] = parts;
  const visible = local.slice(0, 1);
  return `${visible}***@${domain}`;
}

export function redactString(input: string): string {
  return input
    .replace(INLINE_SECRET_RE, (m) => `${m.slice(0, 8)}***[REDACTED]`)
    .replace(BEARER_RE, "$1[REDACTED]");
}

/**
 * Recursively redacts secrets, tokens, and PII fields from structured log metadata.
 */
export function redactLogData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;

  if (typeof value === "string") {
    return redactString(value);
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactLogData(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else if (EMAIL_KEY_RE.test(k) && typeof v === "string") {
        out[k] = maskEmail(v);
      } else {
        out[k] = redactLogData(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}

/**
 * Extracts `x-request-id` from incoming headers or generates a correlation ID.
 */
export function getRequestId(req?: { headers?: { get(name: string): string | null } }): string {
  const existing = req?.headers?.get("x-request-id")?.trim();
  if (existing) return existing.slice(0, 128);
  return `req_${crypto.randomUUID()}`;
}

/**
 * Auth debug logging is strictly limited to local development (`NODE_ENV === "development"`).
 */
export function isDebugAuthEnabled(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEBUG_AUTH === "true";
}

function emitLog(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  if (level === "debug" && process.env.NODE_ENV === "production") {
    return;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message: redactString(message),
    ...(context ? (redactLogData(context) as Record<string, unknown>) : {}),
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emitLog("debug", message, context),
  info: (message: string, context?: Record<string, unknown>) => emitLog("info", message, context),
  warn: (message: string, context?: Record<string, unknown>) => emitLog("warn", message, context),
  error: (message: string, context?: Record<string, unknown>) => emitLog("error", message, context),
};

export interface ApiErrorOptions {
  status: number;
  code: string;
  error: string;
  requestId: string;
  headers?: Record<string, string>;
  cause?: unknown;
  logContext?: Record<string, unknown>;
}

/**
 * Logs full error details server-side with requestId correlation and returns a
 * safe, standardized JSON error payload without leaking internal stack/DB messages.
 */
export function apiErrorResponse(options: ApiErrorOptions): NextResponse<any> {
  const { status, code, error, requestId, headers = {}, cause, logContext } = options;

  logger.error(error, {
    requestId,
    code,
    status,
    ...(cause !== undefined && { cause }),
    ...(logContext ?? {}),
  });

  return NextResponse.json(
    {
      error,
      code,
      requestId,
    },
    {
      status,
      headers: {
        ...headers,
        "x-request-id": requestId,
      },
    }
  );
}
